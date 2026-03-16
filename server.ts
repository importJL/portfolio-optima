import 'dotenv/config';
import express from 'express';
import { createServer as createViteServer } from 'vite';
import * as math from 'mathjs';
import Database from 'better-sqlite3';

const app = express();
const PORT = 3000;

// Helper to sleep/delay
const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

let alphaVantageQueue = Promise.resolve();
let lastAlphaVantageFetchTime = 0;

async function fetchAlphaVantage(url: string): Promise<Response> {
  const executeFetch = async () => {
    const now = Date.now();
    const timeSinceLastFetch = now - lastAlphaVantageFetchTime;
    if (timeSinceLastFetch < 2000) {
      await sleep(2000 - timeSinceLastFetch);
    }
    lastAlphaVantageFetchTime = Date.now();
    return fetch(url);
  };

  const promise = alphaVantageQueue.then(executeFetch);
  alphaVantageQueue = promise.catch(() => {}) as Promise<any>;
  return promise;
}

app.use(express.json());

// Initialize Cache Database
const db = new Database('cache.db');
db.exec(`
  CREATE TABLE IF NOT EXISTS api_cache (
    ticker TEXT PRIMARY KEY,
    data TEXT,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
  )
`);

const getCachedData = db.prepare('SELECT data, updated_at FROM api_cache WHERE ticker = ?');
const setCachedData = db.prepare('INSERT OR REPLACE INTO api_cache (ticker, data, updated_at) VALUES (?, ?, CURRENT_TIMESTAMP)');

// Helper to calculate daily returns
function calculateReturns(prices: number[]): number[] {
  const returns = [];
  for (let i = 1; i < prices.length; i++) {
    returns.push((prices[i] - prices[i - 1]) / prices[i - 1]);
  }
  return returns;
}

// Helper to calculate covariance matrix
function calculateCovarianceMatrix(returnsMatrix: number[][]): number[][] {
  const numAssets = returnsMatrix.length;
  const numObs = returnsMatrix[0].length;
  
  const means = returnsMatrix.map(assetReturns => 
    assetReturns.reduce((sum, val) => sum + val, 0) / numObs
  );

  const covMatrix = Array(numAssets).fill(0).map(() => Array(numAssets).fill(0));

  for (let i = 0; i < numAssets; i++) {
    for (let j = 0; j < numAssets; j++) {
      let cov = 0;
      for (let k = 0; k < numObs; k++) {
        cov += (returnsMatrix[i][k] - means[i]) * (returnsMatrix[j][k] - means[j]);
      }
      covMatrix[i][j] = cov / (numObs - 1);
    }
  }

  return covMatrix;
}

// CVaR Optimization using Monte Carlo Simulation
// Minimizes CVaR (Conditional Value at Risk) at the given confidence level
function optimizeCVaR(
  returnsMatrix: number[][], // Each row is an asset, each column is a time period
  confidenceLevel: number = 0.95,
  targetReturn?: number
): { weights: number[], cvar: number, var: number, expectedReturn: number } {
  const numAssets = returnsMatrix.length;
  const numPeriods = returnsMatrix[0].length;
  const alpha = confidenceLevel;
  
  // Calculate expected returns (annualized)
  const expectedReturns = returnsMatrix.map(assetReturns => 
    (assetReturns.reduce((sum, val) => sum + val, 0) / assetReturns.length) * 252
  );
  
  // Monte Carlo simulation to find minimum CVaR portfolio
  const numPortfolios = 5000;
  let minCVaR = Infinity;
  let bestWeights = Array(numAssets).fill(1 / numAssets);
  let bestVaR = 0;
  let bestExpectedReturn = 0;
  
  for (let i = 0; i < numPortfolios; i++) {
    // Generate random weights
    let weights = Array(numAssets).fill(0).map(() => Math.random());
    const sum = weights.reduce((a, b) => a + b, 0);
    weights = weights.map(w => w / sum);
    
    // Calculate portfolio return for each time period
    const portfolioReturns: number[] = [];
    for (let t = 0; t < numPeriods; t++) {
      let portReturn = 0;
      for (let j = 0; j < numAssets; j++) {
        portReturn += weights[j] * returnsMatrix[j][t];
      }
      portfolioReturns.push(portReturn);
    }
    
    // Calculate expected return
    const portExpectedReturn = weights.reduce((sum, w, idx) => sum + w * expectedReturns[idx], 0);
    
    // If target return is specified, skip portfolios that don't meet the target
    if (targetReturn !== undefined && portExpectedReturn < targetReturn) {
      continue;
    }
    
    // Sort returns for VaR/CVaR calculation
    const sortedReturns = [...portfolioReturns].sort((a, b) => a - b);
    const varIndex = Math.floor((1 - alpha) * numPeriods);
    const varValue = -sortedReturns[varIndex];
    
    // Calculate CVaR (average of returns beyond VaR)
    const tailReturns = sortedReturns.slice(0, varIndex + 1);
    const cvarValue = -tailReturns.reduce((a, b) => a + b, 0) / tailReturns.length;
    
    // Check if this is the best CVaR
    if (cvarValue < minCVaR) {
      minCVaR = cvarValue;
      bestWeights = weights;
      bestVaR = varValue;
      bestExpectedReturn = portExpectedReturn;
    }
  }
  
  return {
    weights: bestWeights,
    cvar: minCVaR,
    var: bestVaR,
    expectedReturn: bestExpectedReturn
  };
}

app.post('/api/portfolio', async (req, res) => {
  try {
    let { tickers, days, views } = req.body;
    
    if (!tickers || !Array.isArray(tickers) || tickers.length === 0) {
      return res.status(400).json({ error: 'Tickers array is required' });
    }

    const period1 = new Date();
    period1.setDate(period1.getDate() - days);
    const period1Time = period1.getTime();
    
    const historicalData: Record<string, any[]> = {};
    const validTickers: string[] = [];
    const failedTickers: { ticker: string, reason: string }[] = [];
    
    // Fetch data for all tickers using Alpha Vantage with Caching
    let fetchCount = 0;
    for (const ticker of tickers) {
      try {
        let rawData: any = null;
        const cached = getCachedData.get(ticker) as { data: string, updated_at: string } | undefined;
        
        // Cache is valid for 12 hours
        const isCacheValid = cached && (new Date().getTime() - new Date(cached.updated_at).getTime() < 12 * 60 * 60 * 1000);

        if (isCacheValid) {
          console.log(`Using cached data for ${ticker}`);
          rawData = JSON.parse(cached.data);
        } else {
          console.log(`Queueing fresh data fetch for ${ticker} from Alpha Vantage`);
          fetchCount++;
          const apiKey = process.env.ALPHA_VANTAGE_API_KEY;
          if (!apiKey) {
            throw new Error('ALPHA_VANTAGE_API_KEY is not configured');
          }
          
          const url = `https://www.alphavantage.co/query?function=TIME_SERIES_DAILY&symbol=${ticker}&outputsize=compact&apikey=${apiKey}`;
          const response = await fetchAlphaVantage(url);
          
          if (!response.ok) {
            throw new Error(`Alpha Vantage HTTP error! Status: ${response.status}`);
          }

          rawData = await response.json();
          
          if (rawData['Error Message']) {
             throw new Error(`Alpha Vantage Error: ${rawData['Error Message']}`);
          }
          if (rawData['Note']) {
             throw new Error('Alpha Vantage API limit reached (5 calls per minute / 500 per day for free tier)');
          }
          if (rawData['Information']) {
             throw new Error(`Alpha Vantage Info: ${rawData['Information']}`);
          }
          
          if (!rawData['Time Series (Daily)']) {
            const keys = Object.keys(rawData).join(', ');
            console.error(`Unexpected Alpha Vantage response for ${ticker}. Keys: ${keys}`, JSON.stringify(rawData).substring(0, 500));
            throw new Error(`Invalid response structure from Alpha Vantage. Received keys: ${keys || 'none'}. Please check your API key and ticker.`);
          }

          // Save to cache
          setCachedData.run(ticker, JSON.stringify(rawData));
        }
        
        const timeSeries = rawData['Time Series (Daily)'];
        const parsedData = [];
        
        for (const [dateStr, values] of Object.entries(timeSeries)) {
          const dateObj = new Date(dateStr);
          if (dateObj.getTime() >= period1Time) {
            const price = parseFloat((values as any)['4. close']);
            parsedData.push({
              date: dateStr,
              price: price
            });
          }
        }
        
        if (parsedData.length === 0) {
          throw new Error('No data found in the requested timeframe');
        }
        
        // Sort parsed data by date ascending
        parsedData.sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime());
        historicalData[ticker] = parsedData;
        validTickers.push(ticker);

      } catch (alphaErr: any) {
        console.error(`Alpha Vantage failed for ${ticker}:`, alphaErr);
        failedTickers.push({ ticker, reason: alphaErr.message });
      }
    }

    if (validTickers.length === 0) {
      const reasons = failedTickers.map(f => `${f.ticker} (${f.reason})`).join(', ');
      return res.status(400).json({ error: `Failed to fetch data for any tickers. Reasons: ${reasons}` });
    }

    // Update tickers to only include valid ones
    tickers = validTickers;

    // Align dates
    let commonDates = historicalData[tickers[0]].map(d => d.date);
    for (let i = 1; i < tickers.length; i++) {
      const tickerDates = new Set(historicalData[tickers[i]].map(d => d.date));
      commonDates = commonDates.filter(d => tickerDates.has(d));
    }

    if (commonDates.length < 2) {
      return res.status(400).json({ error: 'Not enough overlapping historical data among selected valid assets' });
    }

    // Sort dates chronologically
    commonDates.sort((a, b) => new Date(a).getTime() - new Date(b).getTime());

    if (tickers.length === 1) {
      return res.json({
        optimizedTickers: tickers,
        historicalData,
        commonDates,
        singleAsset: true,
        warnings: failedTickers.length > 0 ? failedTickers : undefined
      });
    }

    // Build aligned prices matrix
    const pricesMatrix: number[][] = [];
    for (const ticker of tickers) {
      const alignedPrices = commonDates.map(date => {
        const record = historicalData[ticker].find(d => d.date === date);
        return record!.price;
      });
      pricesMatrix.push(alignedPrices);
    }

    // Calculate returns
    const returnsMatrix = pricesMatrix.map(calculateReturns);
    
    // Annualized expected returns (mean of daily returns * 252)
    const expectedReturns = returnsMatrix.map(assetReturns => 
      (assetReturns.reduce((sum, val) => sum + val, 0) / assetReturns.length) * 252
    );

    // Annualized covariance matrix
    const dailyCovMatrix = calculateCovarianceMatrix(returnsMatrix);
    const covMatrix = dailyCovMatrix.map(row => row.map(val => val * 252));

    // Markowitz Optimization (Max Sharpe via Monte Carlo)
    const numPortfolios = 10000;
    const riskFreeRate = 0.02; // Assume 2% risk free rate
    
    let maxSharpe = -Infinity;
    let bestWeights = Array(tickers.length).fill(0);
    let bestReturn = 0;
    let bestRisk = 0;
    const simulatedPortfolios: any[] = [];
    
    for (let i = 0; i < numPortfolios; i++) {
      let weights = Array(tickers.length).fill(0).map(() => Math.random());
      const sum = weights.reduce((a, b) => a + b, 0);
      weights = weights.map(w => w / sum);
      
      const portReturn = weights.reduce((sum, w, idx) => sum + w * expectedReturns[idx], 0);
      
      let portVar = 0;
      for (let j = 0; j < tickers.length; j++) {
        for (let k = 0; k < tickers.length; k++) {
          portVar += weights[j] * weights[k] * covMatrix[j][k];
        }
      }
      
      const portStdDev = Math.sqrt(portVar);
      const sharpe = (portReturn - riskFreeRate) / portStdDev;
      
      if (sharpe > maxSharpe) {
        maxSharpe = sharpe;
        bestWeights = weights;
        bestReturn = portReturn;
        bestRisk = portStdDev;
      }

      // Save a subset for the frontend visualization
      if (i % 10 === 0) {
        simulatedPortfolios.push({
          return: portReturn,
          risk: portStdDev,
          sharpe: sharpe
        });
      }
    }

    // Risk Parity (Equal Risk Contribution)
    // Simple heuristic: w_i = (1/sigma_i) / sum(1/sigma_j)
    const volatilities = tickers.map((_, i) => Math.sqrt(covMatrix[i][i]));
    const invVols = volatilities.map(v => 1 / v);
    const sumInvVols = invVols.reduce((a, b) => a + b, 0);
    const riskParityWeights = invVols.map(v => v / sumInvVols);

    const rpReturn = riskParityWeights.reduce((sum, w, idx) => sum + w * expectedReturns[idx], 0);
    let rpVar = 0;
    for (let j = 0; j < tickers.length; j++) {
      for (let k = 0; k < tickers.length; k++) {
        rpVar += riskParityWeights[j] * riskParityWeights[k] * covMatrix[j][k];
      }
    }
    const rpRisk = Math.sqrt(rpVar);
    const rpSharpe = (rpReturn - riskFreeRate) / rpRisk;

    // Black-Litterman Model
    let blWeights = [...bestWeights];
    let blExpectedReturns = [...expectedReturns];
    let bestReturnBL = bestReturn;
    let bestRiskBL = bestRisk;
    let maxSharpeBL = maxSharpe;
    
    // Filter out views that reference invalid tickers
    const validViews = (views || []).filter((view: any) => {
      if (view.type === 'absolute') {
        return tickers.includes(view.asset);
      } else if (view.type === 'relative') {
        return tickers.includes(view.asset1) && tickers.includes(view.asset2);
      }
      return false;
    });

    if (validViews.length > 0) {
      try {
        const tau = 0.05;
        
        // Use bestWeights as market portfolio proxy
        const w_mkt = bestWeights;
        
        // Calculate implied equilibrium returns (Pi)
        const portVarMkt = math.multiply(math.multiply(w_mkt, covMatrix), w_mkt) as number;
        const portRetMkt = w_mkt.reduce((sum, w, idx) => sum + w * expectedReturns[idx], 0);
        const lambda = (portRetMkt - riskFreeRate) / portVarMkt;
        
        const Pi = math.multiply(math.multiply(lambda, covMatrix), w_mkt) as number[];
        
        const P = Array(validViews.length).fill(0).map(() => Array(tickers.length).fill(0));
        const Q = Array(validViews.length).fill(0);
        
        validViews.forEach((view: any, i: number) => {
          if (view.type === 'absolute') {
            const assetIdx = tickers.indexOf(view.asset);
            if (assetIdx !== -1) {
              P[i][assetIdx] = 1;
              Q[i] = view.value;
            }
          } else if (view.type === 'relative') {
            const asset1Idx = tickers.indexOf(view.asset1);
            const asset2Idx = tickers.indexOf(view.asset2);
            if (asset1Idx !== -1 && asset2Idx !== -1) {
              P[i][asset1Idx] = 1;
              P[i][asset2Idx] = -1;
              Q[i] = view.value;
            }
          }
        });
        
        const tauSigma = math.multiply(tau, covMatrix) as any;
        const P_matrix = math.matrix(P);
        const P_T = math.transpose(P_matrix);
        
        const Omega_full = math.multiply(math.multiply(P_matrix, tauSigma), P_T) as any;
        let Omega;
        if (validViews.length === 1) {
           Omega = math.matrix([[Omega_full as unknown as number]]);
        } else {
           Omega = math.diag(math.diag(Omega_full));
        }
        
        const tauSigmaInv = math.inv(tauSigma) as any;
        const OmegaInv = math.inv(Omega) as any;
        
        const term1 = math.add(tauSigmaInv, math.multiply(math.multiply(P_T, OmegaInv), P_matrix)) as any;
        const term1Inv = math.inv(term1) as any;
        
        const term2 = math.add(
          math.multiply(tauSigmaInv, Pi),
          math.multiply(math.multiply(P_T, OmegaInv), Q)
        ) as any;
        
        blExpectedReturns = math.multiply(term1Inv, term2).valueOf() as number[];
        
        // Re-optimize with BL expected returns
        let maxSharpeBL_temp = -Infinity;
        for (let i = 0; i < numPortfolios; i++) {
          let weights = Array(tickers.length).fill(0).map(() => Math.random());
          const sum = weights.reduce((a, b) => a + b, 0);
          weights = weights.map(w => w / sum);
          
          const portReturn = weights.reduce((sum, w, idx) => sum + w * blExpectedReturns[idx], 0);
          
          let portVar = 0;
          for (let j = 0; j < tickers.length; j++) {
            for (let k = 0; k < tickers.length; k++) {
              portVar += weights[j] * weights[k] * covMatrix[j][k];
            }
          }
          
          const portStdDev = Math.sqrt(portVar);
          const sharpe = (portReturn - riskFreeRate) / portStdDev;
          
          if (sharpe > maxSharpeBL_temp) {
            maxSharpeBL_temp = sharpe;
            blWeights = weights;
            bestReturnBL = portReturn;
            bestRiskBL = portStdDev;
          }
        }
        maxSharpeBL = maxSharpeBL_temp;
      } catch (e) {
        console.error("Error in BL calculation:", e);
      }
    }

    // CVaR Optimization
    // Calculate daily returns for CVaR (not annualized)
    const dailyReturnsMatrix = returnsMatrix;
    
    // Optimize for minimum CVaR at 95% confidence level
    let cvarResult95;
    try {
      cvarResult95 = optimizeCVaR(dailyReturnsMatrix, 0.95);
    } catch (e) {
      console.error('CVaR 95% optimization error:', e);
      cvarResult95 = {
        weights: Array(tickers.length).fill(1 / tickers.length),
        cvar: 0,
        var: 0,
        expectedReturn: expectedReturns.reduce((a, b) => a + b, 0) / expectedReturns.length
      };
    }
    
    // Calculate risk metrics for CVaR portfolio (95%)
    const cvar95Weights = cvarResult95.weights;
    const cvar95Return = cvar95Weights.reduce((sum, w, idx) => sum + w * expectedReturns[idx], 0);
    let cvar95Var = 0;
    for (let j = 0; j < tickers.length; j++) {
      for (let k = 0; k < tickers.length; k++) {
        cvar95Var += cvar95Weights[j] * cvar95Weights[k] * covMatrix[j][k];
      }
    }
    const cvar95Risk = Math.sqrt(cvar95Var);
    const cvar95Sharpe = cvar95Risk > 0 ? (cvar95Return - riskFreeRate) / cvar95Risk : 0;
    
    // Also optimize at 99% confidence level for comparison
    let cvarResult99;
    try {
      cvarResult99 = optimizeCVaR(dailyReturnsMatrix, 0.99);
    } catch (e) {
      console.error('CVaR 99% optimization error:', e);
      cvarResult99 = {
        weights: Array(tickers.length).fill(1 / tickers.length),
        cvar: 0,
        var: 0,
        expectedReturn: expectedReturns.reduce((a, b) => a + b, 0) / expectedReturns.length
      };
    }
    const cvar99Weights = cvarResult99.weights;
    const cvar99Return = cvar99Weights.reduce((sum, w, idx) => sum + w * expectedReturns[idx], 0);
    let cvar99Var = 0;
    for (let j = 0; j < tickers.length; j++) {
      for (let k = 0; k < tickers.length; k++) {
        cvar99Var += cvar99Weights[j] * cvar99Weights[k] * covMatrix[j][k];
      }
    }
    const cvar99Risk = Math.sqrt(cvar99Var);
    const cvar99Sharpe = cvar99Risk > 0 ? (cvar99Return - riskFreeRate) / cvar99Risk : 0;

    res.json({
      optimizedTickers: tickers,
      historicalData,
      commonDates,
      warnings: failedTickers.length > 0 ? failedTickers : undefined,
      markowitz: {
        weights: bestWeights,
        expectedReturns,
        metrics: {
          expectedReturn: bestReturn,
          risk: bestRisk,
          sharpeRatio: maxSharpe
        }
      },
      blackLitterman: {
        weights: blWeights,
        expectedReturns: blExpectedReturns,
        metrics: {
          expectedReturn: bestReturnBL,
          risk: bestRiskBL,
          sharpeRatio: maxSharpeBL
        }
      },
      riskParity: {
        weights: riskParityWeights,
        metrics: {
          expectedReturn: rpReturn,
          risk: rpRisk,
          sharpeRatio: rpSharpe
        }
      },
      cvar: {
        confidenceLevel95: {
          weights: cvar95Weights,
          metrics: {
            expectedReturn: cvar95Return,
            risk: cvar95Risk,
            sharpeRatio: cvar95Sharpe,
            cvar: cvarResult95.cvar,
            var: cvarResult95.var
          }
        },
        confidenceLevel99: {
          weights: cvar99Weights,
          metrics: {
            expectedReturn: cvar99Return,
            risk: cvar99Risk,
            sharpeRatio: cvar99Sharpe,
            cvar: cvarResult99.cvar,
            var: cvarResult99.var
          }
        }
      },
      monteCarlo: {
        portfolios: simulatedPortfolios
      }
    });
  } catch (error: any) {
    console.error(error);
    res.status(500).json({ error: error.message || 'An error occurred' });
  }
});

app.get('/api/news', async (req, res) => {
  try {
    const apiKey = process.env.ALPHA_VANTAGE_API_KEY;
    if (!apiKey) {
      return res.status(500).json({ error: 'ALPHA_VANTAGE_API_KEY is not configured' });
    }
    
    // Check cache first - use 'news' as the ticker key
    const cached = getCachedData.get('news') as { data: string, updated_at: string } | undefined;
    const isCacheValid = cached && (new Date().getTime() - new Date(cached.updated_at).getTime() < 12 * 60 * 60 * 1000);
    
    let data;
    if (isCacheValid) {
      console.log('Using cached news data');
      data = JSON.parse(cached.data);
    } else {
      console.log('Fetching fresh news data from Alpha Vantage');
      const response = await fetch(`https://www.alphavantage.co/query?function=NEWS_SENTIMENT&limit=50&apikey=${apiKey}`);
      
      if (!response.ok) {
        const text = await response.text();
        throw new Error(`Alpha Vantage API error: ${response.status} ${response.statusText} - ${text.substring(0, 500)}`);
      }
      
      const contentType = response.headers.get("content-type");
      if (contentType && contentType.includes("application/json")) {
        data = await response.json();
      } else {
        const text = await response.text();
        throw new Error(`Alpha Vantage API returned non-JSON: ${text.substring(0, 100)}`);
      }
      
      if (data['Information']) {
        throw new Error(`Alpha Vantage API limit reached: ${data['Information']}`);
      }
      if (data['Error Message']) {
        throw new Error(`Alpha Vantage API Error: ${data['Error Message']}`);
      }
      
      // Save to cache
      setCachedData.run('news', JSON.stringify(data));
    }
    
    // Process articles
    const articles = data.feed || [];
    const processedArticles = articles.map((article: any) => {
      // Extract tickers from ticker_sentiment
      const extractedTickers = (article.ticker_sentiment || [])
        .filter((ts: any) => parseFloat(ts.relevance_score) > 0.1) // Only reasonably relevant tickers
        .map((ts: any) => ts.ticker);
        
      // Format date from YYYYMMDDTHHMMSS
      let formattedDate = article.time_published;
      if (formattedDate && formattedDate.length >= 8) {
        const year = formattedDate.substring(0, 4);
        const month = formattedDate.substring(4, 6);
        const day = formattedDate.substring(6, 8);
        formattedDate = `${year}-${month}-${day}`;
      }
      
      return {
        title: article.title,
        date: formattedDate,
        content: article.summary,
        tickers: extractedTickers.join(','),
        image: article.banner_image,
        link: article.url,
        author: article.authors ? article.authors.join(', ') : '',
        site: article.source,
        extractedTickers
      };
    }).filter((article: any) => article.extractedTickers.length > 0);

    res.json({ articles: processedArticles });
  } catch (error: any) {
    console.error('Error fetching news:', error);
    res.status(500).json({ error: error.message || 'Failed to fetch news' });
  }
});

async function startServer() {
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    app.use(express.static('dist'));
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server running on http://localhost:${PORT}`);
  });
}

startServer();
