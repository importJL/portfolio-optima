import React, { useState, useEffect } from 'react';
import { Newspaper, Briefcase, Plus, Loader2, AlertCircle } from 'lucide-react';
import PortfolioWorkspace from './components/PortfolioWorkspace';

interface NewsArticle {
  title: string;
  date: string;
  content: string;
  tickers: string;
  image: string;
  link: string;
  author: string;
  site: string;
  extractedTickers: string[];
}

export default function App() {
  const [activeTab, setActiveTab] = useState<string>('custom');
  const [customTickers, setCustomTickers] = useState<string[]>(['AAPL', 'MSFT', 'GOOGL']);
  
  const [news, setNews] = useState<NewsArticle[]>([]);
  const [loadingNews, setLoadingNews] = useState(false);
  const [newsError, setNewsError] = useState<string | null>(null);
  
  // Cache portfolio data to persist across tab switches
  const [cachedPortfolioData, setCachedPortfolioData] = useState<any>(null);

  useEffect(() => {
    fetchNews();
  }, []);

  const fetchNews = async () => {
    setLoadingNews(true);
    setNewsError(null);
    try {
      const response = await fetch('/api/news');
      const contentType = response.headers.get("content-type");
      
      if (contentType && contentType.includes("application/json")) {
        const data = await response.json();
        if (!response.ok) {
          throw new Error(data.error || 'Failed to fetch news');
        }
        setNews(data.articles || []);
      } else {
        const text = await response.text();
        throw new Error(`Received non-JSON response from server: ${response.status} ${response.statusText}`);
      }
    } catch (err: any) {
      setNewsError(err.message);
    } finally {
      setLoadingNews(false);
    }
  };

  const handleAddTickersToCustom = (tickersToAdd: string[]) => {
    const newTickers = [...customTickers];
    let added = false;
    tickersToAdd.forEach(t => {
      if (!newTickers.includes(t)) {
        newTickers.push(t);
        added = true;
      }
    });
    if (added) {
      setCustomTickers(newTickers);
      setActiveTab('custom');
    }
  };

  const allExtractedTickers: string[] = Array.from(new Set(news.flatMap((article: NewsArticle) => article.extractedTickers)));

  return (
    <div className="min-h-screen bg-slate-100 font-sans flex flex-col h-screen">
      {/* Top Navigation */}
      <nav className="bg-slate-900 text-white px-6 py-3 flex items-center justify-between shrink-0">
        <div className="flex items-center gap-3 mr-8">
          <Briefcase className="w-6 h-6 text-emerald-400" />
          <span className="text-lg font-serif font-bold tracking-tight">Portfolio Optima</span>
        </div>
        <div className="flex gap-4 overflow-x-auto no-scrollbar">
          <button 
            onClick={() => setActiveTab('custom')}
            className={`px-4 py-2 rounded-sm text-sm font-medium transition-colors shrink-0 ${activeTab === 'custom' ? 'bg-emerald-600 text-white' : 'text-slate-300 hover:bg-slate-800'}`}
          >
            Custom Portfolio
          </button>
          {news.map((article, idx) => (
            <button
              key={idx}
              onClick={() => setActiveTab(`news-${idx}`)}
              className={`px-4 py-2 rounded-sm text-sm font-medium transition-colors max-w-[200px] truncate shrink-0 ${activeTab === `news-${idx}` ? 'bg-blue-600 text-white' : 'text-slate-300 hover:bg-slate-800'}`}
              title={article.title}
            >
              News: {article.title}
            </button>
          ))}
        </div>
      </nav>

      {/* Main Workspace */}
      {activeTab === 'custom' ? (
        <div className="flex-1 flex flex-col min-h-0">
          {allExtractedTickers.length > 0 && (
            <div className="bg-blue-50 border-b border-blue-100 px-6 py-3 shrink-0 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Newspaper className="w-4 h-4 text-blue-700" />
                <span className="text-sm text-blue-900 font-medium">Tickers extracted from recent news:</span>
                <div className="flex gap-1.5 ml-2 flex-wrap">
                  {allExtractedTickers.map(t => (
                    <span key={t} className="px-2 py-0.5 bg-white border border-blue-200 text-blue-800 text-xs font-bold rounded-sm">
                      {t}
                    </span>
                  ))}
                </div>
              </div>
              <button 
                onClick={() => handleAddTickersToCustom(allExtractedTickers)}
                className="text-xs font-medium bg-blue-600 text-white px-3 py-1.5 rounded-sm hover:bg-blue-700 transition-colors shrink-0 ml-4"
              >
                Add All to Custom
              </button>
            </div>
          )}
          {loadingNews && news.length === 0 && (
            <div className="bg-slate-50 border-b border-slate-200 px-6 py-2 shrink-0 flex items-center gap-2 text-sm text-slate-500">
              <Loader2 className="w-4 h-4 animate-spin" /> Fetching latest market news...
            </div>
          )}
          {newsError && (
            <div className="bg-red-50 border-b border-red-200 px-6 py-2 shrink-0 flex items-center gap-2 text-sm text-red-700">
              <AlertCircle className="w-4 h-4" /> {newsError}
            </div>
          )}
          <PortfolioWorkspace 
            initialTickers={customTickers} 
            cachedData={cachedPortfolioData}
            onDataUpdate={setCachedPortfolioData}
          />
        </div>
      ) : (
        news.map((article, idx) => {
          if (activeTab === `news-${idx}`) {
            return (
              <PortfolioWorkspace 
                initialTickers={article.extractedTickers}
                isNewsTab={true}
                articleTitle={article.title}
                onAddTickersToCustom={handleAddTickersToCustom}
                cachedData={cachedPortfolioData}
                onDataUpdate={setCachedPortfolioData}
              />
            );
          }
          return null;
        })
      )}
    </div>
  );
}