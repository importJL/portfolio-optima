import React, { useState, useEffect } from 'react';
import { LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, Legend, ResponsiveContainer, ScatterChart, Scatter, ZAxis } from 'recharts';
import { Plus, Trash2, TrendingUp, AlertCircle, Loader2, RotateCcw, BarChart3, PieChart as PieChartIcon, PanelLeftClose, PanelLeftOpen } from 'lucide-react';

type ViewType = 'absolute' | 'relative';

interface View {
  id: string;
  type: ViewType;
  asset: string;
  asset1: string;
  asset2: string;
  value: number;
}

interface PortfolioWorkspaceProps {
  initialTickers: string[];
  isNewsTab?: boolean;
  articleTitle?: string;
  onAddTickersToCustom?: (tickers: string[]) => void;
  cachedData?: any;
  onDataUpdate?: (data: any) => void;
}

export default function PortfolioWorkspace({ initialTickers, isNewsTab, articleTitle, onAddTickersToCustom, cachedData, onDataUpdate }: PortfolioWorkspaceProps) {
  const [tickers, setTickers] = useState<string[]>(initialTickers);
  const [newTicker, setNewTicker] = useState('');
  const [days, setDays] = useState<number>(365);
  
  const [views, setViews] = useState<View[]>([]);
  
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [data, setData] = useState<any>(cachedData || null);
  const [isSidebarOpen, setIsSidebarOpen] = useState(true);

  // Sync data changes back to parent for caching
  useEffect(() => {
    if (data && onDataUpdate) {
      onDataUpdate(data);
    }
  }, [data, onDataUpdate]);

  // Initialize data from cached prop if available and local state is null
  useEffect(() => {
    if (cachedData && !data) {
      setData(cachedData);
    }
  }, [cachedData]);

  // DEBUG: Log when initialTickers prop changes
  useEffect(() => {
    console.log('[DEBUG] PortfolioWorkspace: initialTickers changed:', initialTickers);
    console.log('[DEBUG] PortfolioWorkspace: current tickers state:', tickers);
    console.log('[DEBUG] PortfolioWorkspace: Are they different?', JSON.stringify(initialTickers) !== JSON.stringify(tickers));
  }, [initialTickers]);

  const handleAddTicker = (e: React.FormEvent) => {
    e.preventDefault();
    if (newTicker && !tickers.includes(newTicker.toUpperCase())) {
      setTickers([...tickers, newTicker.toUpperCase()]);
      setNewTicker('');
    }
  };

  const handleRemoveTicker = (ticker: string) => {
    setTickers(tickers.filter(t => t !== ticker));
  };

  const handleAddView = () => {
    setViews([
      ...views,
      {
        id: Math.random().toString(36).substring(7),
        type: 'absolute',
        asset: tickers[0] || '',
        asset1: tickers[0] || '',
        asset2: tickers[1] || '',
        value: 0.05
      }
    ]);
  };

  const handleRemoveView = (id: string) => {
    setViews(views.filter(v => v.id !== id));
  };

  const handleUpdateView = (id: string, field: keyof View, value: any) => {
    setViews(views.map(v => v.id === id ? { ...v, [field]: value } : v));
  };

  const handleOptimize = async () => {
    setLoading(true);
    setError(null);
    try {
      const response = await fetch('/api/portfolio', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          tickers,
          days,
          views
        })
      });
      
      const contentType = response.headers.get("content-type");
      if (contentType && contentType.includes("application/json")) {
        const result = await response.json();
        
        if (!response.ok) {
          throw new Error(result.error || 'Failed to optimize portfolio');
        }
        
        setData(result);
      } else {
        const text = await response.text();
        throw new Error(`Received non-JSON response from server: ${response.status} ${response.statusText}`);
      }
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  const handleReset = () => {
    setTickers(initialTickers);
    setNewTicker('');
    setDays(365);
    setViews([]);
    setData(null);
    setError(null);
  };

  const formatPercent = (val: number) => `${(val * 100).toFixed(2)}%`;

  let tangencyData: any[] = [];
  if (data && data.monteCarlo && data.markowitz) {
    const maxRisk = Math.max(...data.monteCarlo.portfolios.map((p: any) => p.risk));
    const maxSharpe = data.markowitz.metrics.sharpeRatio;
    const riskFreeRate = 0.02;
    tangencyData = [
      { risk: 0, return: riskFreeRate, isTangency: false },
      { risk: data.markowitz.metrics.risk, return: data.markowitz.metrics.expectedReturn, isTangency: true },
      { risk: maxRisk * 1.05, return: riskFreeRate + maxSharpe * (maxRisk * 1.05), isTangency: false }
    ];
  }

  return (
    <div className="flex-1 flex flex-col min-h-0">
      {/* Header */}
      <header className="bg-white border-b border-slate-200 px-6 py-4 flex items-center justify-between shrink-0">
        <div className="flex items-center gap-3">
          <div className="bg-slate-900 p-2 rounded-sm">
            <BarChart3 className="w-5 h-5 text-white" />
          </div>
          <div>
            <h1 className="text-xl font-serif font-bold text-slate-900 tracking-tight">
              {isNewsTab ? `News Portfolio: ${articleTitle}` : 'Portfolio Optimizer'}
            </h1>
            <p className="text-xs text-slate-500 font-medium uppercase tracking-wider mt-0.5">
              {isNewsTab ? 'Extracted from Alpha Vantage News' : 'Markowitz • Black-Litterman • Risk Parity'}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-4">
          {isNewsTab && onAddTickersToCustom && (
            <button
              onClick={() => onAddTickersToCustom(tickers)}
              className="px-4 py-2 bg-emerald-600 text-white text-sm font-medium rounded-sm hover:bg-emerald-700 transition-colors"
            >
              Add to Custom Portfolio
            </button>
          )}
          <button 
            onClick={() => setIsSidebarOpen(!isSidebarOpen)}
            className="flex items-center gap-2 px-3 py-2 text-sm font-medium text-slate-600 bg-slate-100 hover:bg-slate-200 rounded-sm transition-colors"
          >
            {isSidebarOpen ? (
              <><PanelLeftClose className="w-4 h-4" /> Hide Controls</>
            ) : (
              <><PanelLeftOpen className="w-4 h-4" /> Show Controls</>
            )}
          </button>
        </div>
      </header>

      {/* Main Content */}
      <div className="flex-1 overflow-hidden flex bg-slate-50">
        <div className="flex-1 overflow-y-auto p-6 flex gap-6">
          
          {/* Collapsible Sidebar */}
          <div className={`transition-all duration-300 ease-in-out overflow-hidden flex flex-col gap-6 shrink-0 ${isSidebarOpen ? 'w-80 opacity-100' : 'w-0 opacity-0'}`}>
            <div className="w-80 space-y-6">
            {/* Assets Panel */}
            <div className="bg-white p-5 rounded-sm shadow-sm border border-slate-200">
              <h2 className="text-sm font-bold text-slate-800 uppercase tracking-wider mb-4 flex items-center gap-2">
                <PieChartIcon className="w-4 h-4" /> Assets
              </h2>
              <form onSubmit={handleAddTicker} className="flex gap-2 mb-4">
                <input
                  type="text"
                  value={newTicker}
                  onChange={(e) => setNewTicker(e.target.value.toUpperCase())}
                  placeholder="e.g. TSLA"
                  className="flex-1 px-3 py-2 border border-slate-300 rounded-sm text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent uppercase"
                />
                <button 
                  type="submit"
                  disabled={!newTicker}
                  className="px-3 py-2 bg-slate-900 text-white rounded-sm hover:bg-slate-800 disabled:opacity-50 transition-colors"
                >
                  <Plus className="w-4 h-4" />
                </button>
              </form>
              <div className="flex flex-wrap gap-2">
                {tickers.map(ticker => (
                  <div key={ticker} className="flex items-center gap-1.5 bg-slate-100 px-2.5 py-1.5 rounded-sm border border-slate-200">
                    <span className="text-sm font-semibold text-slate-700">{ticker}</span>
                    <button 
                      onClick={() => handleRemoveTicker(ticker)}
                      className="text-slate-400 hover:text-red-600 transition-colors"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            </div>

            {/* Timeframe Panel */}
            <div className="bg-white p-5 rounded-sm shadow-sm border border-slate-200">
              <h2 className="text-sm font-bold text-slate-800 uppercase tracking-wider mb-4">Timeframe</h2>
              <select 
                value={days}
                onChange={(e) => setDays(Number(e.target.value))}
                className="w-full px-3 py-2 border border-slate-300 rounded-sm text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
              >
                <option value={90}>3 Months</option>
                <option value={180}>6 Months</option>
                <option value={365}>1 Year</option>
                <option value={730}>2 Years</option>
                <option value={1825}>5 Years</option>
              </select>
            </div>

            {/* Black-Litterman Views */}
            <div className="bg-white p-5 rounded-sm shadow-sm border border-slate-200">
              <div className="flex items-center justify-between mb-4">
                <h2 className="text-sm font-bold text-slate-800 uppercase tracking-wider">Market Views</h2>
                <button 
                  onClick={handleAddView}
                  className="text-xs font-medium text-blue-600 hover:text-blue-800 flex items-center gap-1"
                >
                  <Plus className="w-3 h-3" /> Add View
                </button>
              </div>
              
              <div className="space-y-4">
                {views.length === 0 ? (
                  <p className="text-xs text-slate-500 italic">No views added. Black-Litterman will match Markowitz.</p>
                ) : (
                  views.map(view => (
                    <div key={view.id} className="p-3 bg-slate-50 border border-slate-200 rounded-sm space-y-3 relative group">
                      <button 
                        onClick={() => handleRemoveView(view.id)}
                        className="absolute top-2 right-2 text-slate-400 hover:text-red-600 opacity-0 group-hover:opacity-100 transition-opacity"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                      
                      <select
                        value={view.type}
                        onChange={(e) => handleUpdateView(view.id, 'type', e.target.value)}
                        className="w-full px-2 py-1.5 border border-slate-300 rounded-sm text-xs focus:outline-none focus:ring-1 focus:ring-blue-500"
                      >
                        <option value="absolute">Absolute View</option>
                        <option value="relative">Relative View</option>
                      </select>

                      {view.type === 'absolute' ? (
                        <div className="flex gap-2 items-center">
                          <select
                            value={view.asset}
                            onChange={(e) => handleUpdateView(view.id, 'asset', e.target.value)}
                            className="flex-1 px-2 py-1.5 border border-slate-300 rounded-sm text-xs focus:outline-none focus:ring-1 focus:ring-blue-500"
                          >
                            {tickers.map(t => <option key={t} value={t}>{t}</option>)}
                          </select>
                          <span className="text-xs text-slate-500">will return</span>
                        </div>
                      ) : (
                        <div className="flex gap-2 items-center">
                          <select
                            value={view.asset1}
                            onChange={(e) => handleUpdateView(view.id, 'asset1', e.target.value)}
                            className="flex-1 px-2 py-1.5 border border-slate-300 rounded-sm text-xs focus:outline-none focus:ring-1 focus:ring-blue-500"
                          >
                            {tickers.map(t => <option key={t} value={t}>{t}</option>)}
                          </select>
                          <span className="text-xs text-slate-500">&gt;</span>
                          <select
                            value={view.asset2}
                            onChange={(e) => handleUpdateView(view.id, 'asset2', e.target.value)}
                            className="flex-1 px-2 py-1.5 border border-slate-300 rounded-sm text-xs focus:outline-none focus:ring-1 focus:ring-blue-500"
                          >
                            {tickers.map(t => <option key={t} value={t}>{t}</option>)}
                          </select>
                          <span className="text-xs text-slate-500">by</span>
                        </div>
                      )}
                      
                      <div className="flex items-center gap-2">
                        <input
                          type="number"
                          step="0.01"
                          value={view.value}
                          onChange={(e) => handleUpdateView(view.id, 'value', parseFloat(e.target.value))}
                          className="w-20 px-2 py-1.5 border border-slate-300 rounded-sm text-xs focus:outline-none focus:ring-1 focus:ring-blue-500"
                        />
                        <span className="text-xs text-slate-500">(e.g. 0.05 for 5%)</span>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>

            {/* Actions */}
            <div className="flex gap-3">
              <button
                onClick={handleOptimize}
                disabled={loading || tickers.length === 0}
                className="flex-1 bg-blue-700 hover:bg-blue-800 text-white font-medium py-2.5 px-4 rounded-sm transition-colors disabled:opacity-50 flex items-center justify-center gap-2 shadow-sm"
              >
                {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <TrendingUp className="w-4 h-4" />}
                Optimize Portfolio
              </button>
              <button
                onClick={handleReset}
                className="px-3 py-2.5 bg-white border border-slate-300 text-slate-600 hover:bg-slate-50 rounded-sm transition-colors shadow-sm"
                title="Reset"
              >
                <RotateCcw className="w-4 h-4" />
              </button>
            </div>
            
            {error && (
              <div className="p-4 bg-red-50 text-red-800 border border-red-200 rounded-sm flex items-start gap-3">
                <AlertCircle className="w-5 h-5 shrink-0 mt-0.5" />
                <p className="text-sm font-medium">{error}</p>
              </div>
            )}
            </div>
          </div>

          {/* Results Area */}
          <div className={`transition-all duration-300 ease-in-out flex-1 min-w-0 space-y-8 w-full`}>
            {data ? (
              <>
                {/* Warnings */}
                {data.warnings && data.warnings.length > 0 && (
                  <div className="bg-amber-50 p-4 rounded-sm border border-amber-200">
                    <h3 className="text-sm font-bold text-amber-800 flex items-center gap-2 mb-2">
                      <AlertCircle className="w-4 h-4" />
                      Some tickers could not be loaded
                    </h3>
                    <ul className="list-disc list-inside text-sm text-amber-700 space-y-1">
                      {data.warnings.map((w: any, idx: number) => (
                        <li key={idx}><strong>{w.ticker}</strong>: {w.reason}</li>
                      ))}
                    </ul>
                  </div>
                )}

                {/* Performance Metrics */}
                {!data.singleAsset && (
                  <div className="bg-white p-6 rounded-sm shadow-sm border border-slate-200">
                    <h2 className="text-xl font-serif font-semibold mb-6 text-slate-800 border-b border-slate-100 pb-4">Performance Metrics</h2>
                    <div className="overflow-x-auto">
                      <table className="w-full text-left border-collapse">
                        <thead>
                          <tr className="border-b-2 border-slate-800 text-slate-700">
                            <th className="pb-3 font-semibold">Model</th>
                            <th className="pb-3 font-semibold text-right">Expected Return</th>
                            <th className="pb-3 font-semibold text-right">Risk (Volatility)</th>
                            <th className="pb-3 font-semibold text-right">Sharpe Ratio</th>
                          </tr>
                        </thead>
                        <tbody>
                          <tr className="border-b border-slate-200 hover:bg-slate-50 transition-colors">
                            <td className="py-3 font-semibold text-slate-800">Markowitz</td>
                            <td className="py-3 text-right data-number">{formatPercent(data.markowitz.metrics.expectedReturn)}</td>
                            <td className="py-3 text-right data-number">{formatPercent(data.markowitz.metrics.risk)}</td>
                            <td className="py-3 text-right data-number font-semibold text-blue-800">{data.markowitz.metrics.sharpeRatio.toFixed(2)}</td>
                          </tr>
                          <tr className="border-b border-slate-200 hover:bg-slate-50 transition-colors">
                            <td className="py-3 font-semibold text-slate-800">Black-Litterman</td>
                            <td className="py-3 text-right data-number">{formatPercent(data.blackLitterman.metrics.expectedReturn)}</td>
                            <td className="py-3 text-right data-number">{formatPercent(data.blackLitterman.metrics.risk)}</td>
                            <td className="py-3 text-right data-number font-semibold text-blue-800">{data.blackLitterman.metrics.sharpeRatio.toFixed(2)}</td>
                          </tr>
                          <tr className="border-b border-slate-200 hover:bg-slate-50 transition-colors">
                            <td className="py-3 font-semibold text-slate-800">Risk Parity</td>
                            <td className="py-3 text-right data-number">{formatPercent(data.riskParity.metrics.expectedReturn)}</td>
                            <td className="py-3 text-right data-number">{formatPercent(data.riskParity.metrics.risk)}</td>
                            <td className="py-3 text-right data-number font-semibold text-blue-800">{data.riskParity.metrics.sharpeRatio.toFixed(2)}</td>
                          </tr>
                          <tr className="border-b border-slate-200 hover:bg-slate-50 transition-colors">
                            <td className="py-3 font-semibold text-slate-800">CVaR (95%)</td>
                            <td className="py-3 text-right data-number">{formatPercent(data.cvar?.confidenceLevel95?.metrics?.expectedReturn || 0)}</td>
                            <td className="py-3 text-right data-number">{formatPercent(data.cvar?.confidenceLevel95?.metrics?.risk || 0)}</td>
                            <td className="py-3 text-right data-number font-semibold text-blue-800">{data.cvar?.confidenceLevel95?.metrics?.sharpeRatio?.toFixed(2) || '0.00'}</td>
                          </tr>
                          <tr className="border-b border-slate-200 hover:bg-slate-50 transition-colors">
                            <td className="py-3 font-semibold text-slate-800">CVaR (99%)</td>
                            <td className="py-3 text-right data-number">{formatPercent(data.cvar?.confidenceLevel99?.metrics?.expectedReturn || 0)}</td>
                            <td className="py-3 text-right data-number">{formatPercent(data.cvar?.confidenceLevel99?.metrics?.risk || 0)}</td>
                            <td className="py-3 text-right data-number font-semibold text-blue-800">{data.cvar?.confidenceLevel99?.metrics?.sharpeRatio?.toFixed(2) || '0.00'}</td>
                          </tr>
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}

                {/* Weights Comparison */}
                {!data.singleAsset && (
                  <div className="bg-white p-6 rounded-sm shadow-sm border border-slate-200">
                    <h2 className="text-xl font-serif font-semibold mb-6 text-slate-800 border-b border-slate-100 pb-4">Optimal Portfolio Weights</h2>
                    <div className="overflow-x-auto">
                      <table className="w-full text-left border-collapse">
                        <thead>
                          <tr className="border-b-2 border-slate-800 text-slate-700">
                            <th className="pb-3 font-semibold">Asset</th>
                            <th className="pb-3 font-semibold text-right">Markowitz</th>
                            <th className="pb-3 font-semibold text-right">Black-Litterman</th>
                            <th className="pb-3 font-semibold text-right">Risk Parity</th>
                            <th className="pb-3 font-semibold text-right">CVaR (95%)</th>
                            <th className="pb-3 font-semibold text-right">Implied Return (BL)</th>
                          </tr>
                        </thead>
                        <tbody>
                          {data.optimizedTickers.map((ticker: string, idx: number) => (
                            <tr key={ticker} className="border-b border-slate-200 hover:bg-slate-50 transition-colors">
                              <td className="py-3 font-semibold text-slate-800">{ticker}</td>
                              <td className="py-3 text-right data-number">{formatPercent(data.markowitz.weights[idx])}</td>
                              <td className="py-3 text-right data-number font-semibold text-blue-800">
                                {formatPercent(data.blackLitterman.weights[idx])}
                              </td>
                              <td className="py-3 text-right data-number text-emerald-700">
                                {formatPercent(data.riskParity.weights[idx])}
                              </td>
                              <td className="py-3 text-right data-number text-orange-700">
                                {formatPercent(data.cvar?.confidenceLevel95?.weights?.[idx] || 0)}
                              </td>
                              <td className="py-3 text-right data-number text-slate-500">
                                {formatPercent(data.blackLitterman.expectedReturns[idx])}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}

                {/* Monte Carlo Efficient Frontier */}
                {!data.singleAsset && (
                  <div className="bg-white p-6 rounded-sm shadow-sm border border-slate-200">
                    <h2 className="text-xl font-serif font-semibold mb-6 text-slate-800 border-b border-slate-100 pb-4">Monte Carlo Simulation (Efficient Frontier)</h2>
                    <div className="h-[400px] w-full">
                      <ResponsiveContainer width="100%" height="100%">
                        <ScatterChart margin={{ top: 20, right: 20, bottom: 20, left: 20 }}>
                          <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e2e8f0" />
                          <XAxis 
                            type="number" 
                            dataKey="risk" 
                            name="Risk (Std Dev)" 
                            unit="%" 
                            domain={[0, 'auto']}
                            label={{ value: 'Risk (Annualized Std Dev)', position: 'bottom', offset: 0, style: { fontSize: 12, fill: '#475569' } }}
                            tickFormatter={(val) => (val * 100).toFixed(1)}
                            tick={{ fontSize: 12, fill: '#475569', fontFamily: 'var(--font-mono)' }}
                          />
                          <YAxis 
                            type="number" 
                            dataKey="return" 
                            name="Return" 
                            unit="%" 
                            label={{ value: 'Expected Return', angle: -90, position: 'insideLeft', style: { fontSize: 12, fill: '#475569' } }}
                            tickFormatter={(val) => (val * 100).toFixed(1)}
                            tick={{ fontSize: 12, fill: '#475569', fontFamily: 'var(--font-mono)' }}
                          />
                          <ZAxis type="number" dataKey="sharpe" range={[20, 20]} name="Sharpe Ratio" />
                          <Tooltip 
                            cursor={{ strokeDasharray: '3 3' }}
                            contentStyle={{ borderRadius: '4px', border: '1px solid #cbd5e1', boxShadow: '0 4px 6px -1px rgb(0 0 0 / 0.1)', fontFamily: 'var(--font-mono)', fontSize: '13px' }}
                            formatter={(value: any, name: string) => [
                              name === 'sharpe' ? value.toFixed(2) : `${(value * 100).toFixed(2)}%`,
                              name === 'Capital Allocation Line' ? 'CAL Return' : name.charAt(0).toUpperCase() + name.slice(1)
                            ]}
                          />
                          <Scatter 
                            name="Simulated Portfolios" 
                            data={data.monteCarlo.portfolios} 
                            fill="#1e40af" 
                            fillOpacity={0.4}
                          />
                          <Scatter 
                            name="Capital Allocation Line" 
                            data={tangencyData} 
                            line={{ stroke: '#be123c', strokeWidth: 2, strokeDasharray: '5 5' }}
                            shape={(props: any) => {
                              if (props.payload.isTangency) {
                                return <circle cx={props.cx} cy={props.cy} r={6} fill="#be123c" stroke="#fff" strokeWidth={2} />;
                              }
                              return <circle cx={props.cx} cy={props.cy} r={0} />;
                            }}
                          />
                        </ScatterChart>
                      </ResponsiveContainer>
                    </div>
                    <p className="text-sm text-slate-500 mt-4 italic">
                      Each dot represents a randomly generated portfolio allocation. The red dashed line is the Capital Allocation Line (CAL), illustrating the optimal risk-adjusted return.
                    </p>
                  </div>
                )}

                {/* Historical Price Chart */}
                <div className="bg-white p-6 rounded-sm shadow-sm border border-slate-200">
                  <h2 className="text-xl font-serif font-semibold mb-6 text-slate-800 border-b border-slate-100 pb-4">Historical Prices (Normalized)</h2>
                  <div className="h-[400px] w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <LineChart
                        data={data.commonDates.map((date: string, i: number) => {
                          const point: any = { date };
                          data.optimizedTickers.forEach((ticker: string) => {
                            // Normalize to base 100
                            const basePrice = data.historicalData[ticker]?.find((d: any) => d.date === data.commonDates[0])?.price || 1;
                            const currentPrice = data.historicalData[ticker]?.find((d: any) => d.date === date)?.price || 1;
                            point[ticker] = (currentPrice / basePrice) * 100;
                          });
                          return point;
                        })}
                        margin={{ top: 5, right: 30, left: 20, bottom: 5 }}
                      >
                        <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e2e8f0" />
                        <XAxis 
                          dataKey="date" 
                          tick={{ fontSize: 12, fill: '#475569', fontFamily: 'var(--font-mono)' }}
                          tickFormatter={(val) => new Date(val).toLocaleDateString(undefined, { month: 'short', year: '2-digit' })}
                          minTickGap={30}
                        />
                        <YAxis 
                          tick={{ fontSize: 12, fill: '#475569', fontFamily: 'var(--font-mono)' }}
                          domain={['auto', 'auto']}
                        />
                        <Tooltip 
                          contentStyle={{ borderRadius: '4px', border: '1px solid #cbd5e1', boxShadow: '0 4px 6px -1px rgb(0 0 0 / 0.1)', fontFamily: 'var(--font-mono)', fontSize: '13px' }}
                          formatter={(value: number) => value.toFixed(2)}
                        />
                        <Legend wrapperStyle={{ fontSize: '13px', paddingTop: '10px' }} />
                        {data.optimizedTickers.map((ticker: string, i: number) => {
                          // Professional color palette for lines
                          const colors = ['#1e40af', '#047857', '#b91c1c', '#d97706', '#6d28d9', '#0f766e', '#be123c'];
                          return (
                            <Line 
                              key={ticker} 
                              type="monotone" 
                              dataKey={ticker} 
                              stroke={colors[i % colors.length]} 
                              strokeWidth={2}
                              dot={false}
                              activeDot={{ r: 6 }}
                            />
                          );
                        })}
                      </LineChart>
                    </ResponsiveContainer>
                  </div>
                </div>

                {/* Historical Prices Table */}
                <div className="bg-white p-6 rounded-sm shadow-sm border border-slate-200">
                  <h2 className="text-xl font-serif font-semibold mb-6 text-slate-800 border-b border-slate-100 pb-4">Daily Prices</h2>
                  <div className="overflow-x-auto max-h-[400px] overflow-y-auto">
                    <table className="w-full text-left border-collapse">
                      <thead className="sticky top-0 bg-white shadow-sm">
                        <tr className="border-b-2 border-slate-800 text-slate-700">
                          <th className="pb-3 pt-2 font-semibold">Date</th>
                          {data.optimizedTickers.map((ticker: string) => (
                            <th key={ticker} className="pb-3 pt-2 font-semibold text-right">{ticker}</th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {[...data.commonDates].reverse().map((date: string) => (
                          <tr key={date} className="border-b border-slate-200 hover:bg-slate-50 transition-colors">
                            <td className="py-2 text-sm text-slate-600 data-number">
                              {new Date(date).toLocaleDateString()}
                            </td>
                            {data.optimizedTickers.map((ticker: string) => {
                              const price = data.historicalData[ticker]?.find((d: any) => d.date === date)?.price;
                              return (
                                <td key={ticker} className="py-2 text-right text-sm data-number">
                                  {price ? `$${price.toFixed(2)}` : '-'}
                                </td>
                              );
                            })}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </>
            ) : (
              <div className="h-full min-h-[400px] flex flex-col items-center justify-center text-slate-400 border border-dashed border-slate-300 bg-white rounded-sm p-12 text-center">
                <TrendingUp className="w-12 h-12 mb-4 opacity-20 text-blue-800" />
                <p className="text-lg font-serif font-medium text-slate-600">No Data Yet</p>
                <p className="max-w-sm mt-2 text-sm">Add your assets, configure your market views, and click Optimize to generate your portfolio allocation.</p>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}