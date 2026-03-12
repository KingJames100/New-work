/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useMemo, useCallback, useEffect } from 'react';
import { 
  BarChart, 
  Bar, 
  XAxis, 
  YAxis, 
  CartesianGrid, 
  Tooltip, 
  ResponsiveContainer, 
  Cell 
} from 'recharts';
import { 
  TrendingDown, 
  TrendingUp, 
  AlertTriangle, 
  DollarSign, 
  Calendar, 
  Package, 
  RefreshCw,
  Info,
  ChevronRight,
  LayoutDashboard,
  ShieldAlert,
  Download,
  MessageSquare,
  Send,
  X,
  Bot,
  User,
  History,
  Save,
  Trash2,
  FolderOpen,
  Sparkles,
  Menu
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';
import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import { GoogleGenAI } from "@google/genai";
import Markdown from 'react-markdown';

// Utility for tailwind class merging
function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

// --- Types ---

const CURRENCIES = [
  { code: 'USD', symbol: '$', name: 'US Dollar' },
  { code: 'EUR', symbol: '€', name: 'Euro' },
  { code: 'GBP', symbol: '£', name: 'British Pound' },
  { code: 'JPY', symbol: '¥', name: 'Japanese Yen' },
  { code: 'CAD', symbol: 'C$', name: 'Canadian Dollar' },
  { code: 'AUD', symbol: 'A$', name: 'Australian Dollar' },
];

const formatCurrency = (value: number, currencyCode: string = 'USD') => {
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: currencyCode,
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(value);
};

interface SimulationResults {
  finalBalances: number[];
  crisisCount: number;
  avgFinalBalance: number;
  medianFinalBalance: number;
  minFinalBalance: number;
  maxFinalBalance: number;
  histogramData: { 
    bin: string; 
    count: number; 
    isNegative: boolean;
    minInBin: number;
    maxInBin: number;
  }[];
  probabilityOfCrisis: number;
  requiredBuffer: number;
  minBalances: number[];
}

interface SimulationInputs {
  initialCash: number;
  dso: number;
  demandUncertainty: number;
  inflation: number;
  monthlySales: number;
  fixedCosts: number;
  grossMargin: number;
}

interface SavedScenario {
  name: string;
  inputs: SimulationInputs;
  results: SimulationResults;
}

interface UserProfile {
  username: string;
  email: string;
  plan?: 'Starter' | 'Growth' | 'Agency';
}

// --- Simulation Engine ---

const runMonteCarlo = (inputs: SimulationInputs, iterations: number = 5000): SimulationResults => {
  const { 
    initialCash, 
    dso, 
    demandUncertainty, 
    inflation, 
    monthlySales, 
    fixedCosts, 
    grossMargin 
  } = inputs;

  const days = 90;
  const dailySalesBase = monthlySales / 30;
  const dailyFixedCosts = fixedCosts / 30;
  const cogsRatio = 1 - (grossMargin / 100);
  
  const finalBalances: number[] = [];
  const minBalances: number[] = [];
  let crisisCount = 0;

  for (let i = 0; i < iterations; i++) {
    let currentCash = initialCash;
    let minCash = initialCash;
    let hadCrisis = false;
    
    const receivables: Map<number, number> = new Map();
    
    for (let day = 1; day <= days; day++) {
      const fluctuation = (Math.random() * 2 - 1) * (demandUncertainty / 100);
      const actualSales = dailySalesBase * (1 + fluctuation);
      
      if (dso === 0) {
        currentCash += actualSales;
      } else {
        receivables.set(day + dso, actualSales);
        const collected = receivables.get(day) || 0;
        currentCash += collected;
        receivables.delete(day);
      }

      currentCash -= dailyFixedCosts;
      const baseCogs = actualSales * cogsRatio;
      const replacementCost = baseCogs * (1 + inflation / 100);
      currentCash -= replacementCost;

      if (fluctuation < 0) {
        const excessStockValue = Math.abs(fluctuation) * dailySalesBase * cogsRatio;
        const holdingCostRate = 0.02;
        currentCash -= excessStockValue * holdingCostRate;
      }

      if (currentCash < minCash) minCash = currentCash;
      if (currentCash < 0) hadCrisis = true;
    }

    finalBalances.push(currentCash);
    minBalances.push(minCash);
    if (hadCrisis) crisisCount++;
  }

  // Calculate Stats
  const sorted = [...finalBalances].sort((a, b) => a - b);
  const sortedMin = [...minBalances].sort((a, b) => a - b);
  const avg = finalBalances.reduce((a, b) => a + b, 0) / iterations;
  const median = sorted[Math.floor(iterations / 2)];
  const min = sorted[0];
  const max = sorted[iterations - 1];

  // Required Buffer for 95% survival (5th percentile of min balances)
  // If the 5th percentile min balance is -10k, we need 10k more cash.
  const fifthPercentileMin = sortedMin[Math.floor(iterations * 0.05)];
  const requiredBuffer = fifthPercentileMin < 0 ? Math.abs(fifthPercentileMin) : 0;

  // Histogram Data
  const binCount = 20;
  const range = max - min;
  const binSize = range / binCount;
  const bins: { [key: number]: { count: number; min: number; max: number } } = {};

  for (let i = 0; i < binCount; i++) {
    bins[i] = { count: 0, min: Infinity, max: -Infinity };
  }

  finalBalances.forEach(val => {
    const binIdx = Math.min(Math.floor((val - min) / binSize), binCount - 1);
    bins[binIdx].count++;
    if (val < bins[binIdx].min) bins[binIdx].min = val;
    if (val > bins[binIdx].max) bins[binIdx].max = val;
  });

  const histogramData = Object.entries(bins).map(([idx, data]) => {
    const binVal = min + (parseInt(idx) * binSize) + (binSize / 2);
    return {
      bin: binVal > 1000000 ? `${(binVal / 1000000).toFixed(1)}M` : `${(binVal / 1000).toFixed(0)}k`,
      rawBin: binVal,
      count: data.count,
      isNegative: binVal < 0,
      minInBin: data.min === Infinity ? 0 : data.min,
      maxInBin: data.max === -Infinity ? 0 : data.max
    };
  });

  return {
    finalBalances,
    minBalances,
    crisisCount,
    avgFinalBalance: avg,
    medianFinalBalance: median,
    minFinalBalance: min,
    maxFinalBalance: max,
    histogramData,
    probabilityOfCrisis: (crisisCount / iterations) * 100,
    requiredBuffer
  };
};

// --- Components ---

const HelpTooltip = ({ text }: { text: string }) => (
  <div className="group relative inline-block ml-1.5 align-middle">
    <Info size={14} className="text-slate-300 hover:text-indigo-500 cursor-help transition-colors" />
    <div className="absolute bottom-full left-1/2 -translate-x-1/2 mb-2 w-48 p-2 bg-slate-800 text-white text-[10px] leading-relaxed rounded-lg opacity-0 group-hover:opacity-100 pointer-events-none transition-opacity z-50 shadow-xl">
      {text}
      <div className="absolute top-full left-1/2 -translate-x-1/2 border-8 border-transparent border-t-slate-800" />
    </div>
  </div>
);

const MetricCard = ({ title, value, icon: Icon, color, subtitle, tooltip }: { 
  title: string; 
  value: string; 
  icon: any; 
  color: string;
  subtitle?: string;
  tooltip?: string;
}) => (
  <div className="bg-white p-3 sm:p-5 rounded-2xl border border-slate-100 shadow-sm hover:shadow-lg hover:-translate-y-1 transition-all duration-300 cursor-default group">
    <div className="flex items-start justify-between gap-2">
      <div className="min-w-0 flex-1">
        <div className="flex items-center">
          <p className="text-slate-500 text-[9px] sm:text-xs font-semibold uppercase tracking-wider mb-1 group-hover:text-indigo-600 transition-colors truncate">{title}</p>
          {tooltip && <HelpTooltip text={tooltip} />}
        </div>
        <h3 className="text-sm sm:text-lg lg:text-xl xl:text-2xl font-bold text-slate-900 truncate" title={value}>{value}</h3>
        {subtitle && <p className="text-slate-400 text-[9px] sm:text-xs mt-1 truncate">{subtitle}</p>}
      </div>
      <div className={cn("p-1.5 sm:p-2 rounded-xl transition-transform duration-300 group-hover:scale-110 shadow-sm shrink-0", color)}>
        <Icon size={16} className="text-white sm:w-5 sm:h-5" />
      </div>
    </div>
  </div>
);

const SliderInput = ({ label, value, onChange, min, max, step = 1, suffix = "", tooltip, currencyCode = 'USD' }: {
  label: string;
  value: number;
  onChange: (val: number) => void;
  min: number;
  max: number;
  step?: number;
  suffix?: string;
  tooltip?: string;
  currencyCode?: string;
}) => {
  const [inputValue, setInputValue] = useState(value.toString());
  const currency = CURRENCIES.find(c => c.code === currencyCode) || CURRENCIES[0];

  // Update local input when prop value changes (e.g. from slider)
  useEffect(() => {
    setInputValue(value.toString());
  }, [value]);

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const val = e.target.value;
    setInputValue(val);
    
    const num = parseFloat(val);
    if (!isNaN(num)) {
      // Clamp value between min and max
      const clamped = Math.max(min, Math.min(max, num));
      onChange(clamped);
    }
  };

  const handleBlur = () => {
    // On blur, ensure the input reflects the actual clamped value
    setInputValue(value.toString());
  };

  return (
    <div className="space-y-2">
      <div className="flex justify-between items-center">
        <div className="flex items-center">
          <label className="text-xs sm:text-sm font-medium text-slate-700">{label}</label>
          {tooltip && <HelpTooltip text={tooltip} />}
        </div>
        <div className="flex items-center gap-1 bg-indigo-50 px-2 py-0.5 rounded border border-indigo-100 focus-within:border-indigo-300 transition-colors">
          {suffix === "$" && <span className="text-xs sm:text-sm font-mono font-bold text-indigo-400">{currency.symbol}</span>}
          <input 
            type="number"
            value={inputValue}
            onChange={handleInputChange}
            onBlur={handleBlur}
            min={min}
            max={max}
            step={step}
            className="w-16 sm:w-20 bg-transparent text-xs sm:text-sm font-mono font-bold text-indigo-600 outline-none text-right [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
          />
          {suffix !== "$" && <span className="text-xs sm:text-sm font-mono font-bold text-indigo-400">{suffix}</span>}
        </div>
      </div>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(parseFloat(e.target.value))}
        className="w-full h-1.5 bg-slate-200 rounded-lg appearance-none cursor-pointer accent-indigo-600"
      />
      <div className="flex justify-between text-[10px] font-bold text-slate-400 uppercase tracking-widest px-1">
        <span>{suffix === "$" ? formatCurrency(min, currencyCode) : `${min.toLocaleString()}${suffix}`}</span>
        <span>{suffix === "$" ? formatCurrency(max, currencyCode) : `${max.toLocaleString()}${suffix}`}</span>
      </div>
    </div>
  );
};

const CustomTooltip = ({ active, payload, currencyCode = 'USD' }: any) => {
  if (active && payload && payload.length) {
    const data = payload[0].payload;
    return (
      <div className="bg-white p-3 rounded-xl shadow-xl border border-slate-100 min-w-[180px]">
        <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-1">Cash Outcome Range</p>
        <p className="text-sm font-bold text-slate-900 mb-2">~ {formatCurrency(data.rawBin, currencyCode)}</p>
        
        <div className="space-y-2">
          <div className="flex items-center gap-2">
            <div className={cn("w-2 h-2 rounded-full", data.isNegative ? "bg-rose-500" : "bg-indigo-500")} />
            <p className="text-xs text-slate-600">
              <span className="font-bold text-slate-900">{data.count.toLocaleString()}</span> iterations
            </p>
          </div>
          
          <div className="pt-2 border-t border-slate-50 grid grid-cols-2 gap-2">
            <div>
              <p className="text-[8px] font-bold text-slate-400 uppercase tracking-tighter">Min in Bin</p>
              <p className="text-[10px] font-mono font-bold text-slate-700">{formatCurrency(data.minInBin, currencyCode)}</p>
            </div>
            <div>
              <p className="text-[8px] font-bold text-slate-400 uppercase tracking-tighter">Max in Bin</p>
              <p className="text-[10px] font-mono font-bold text-slate-700">{formatCurrency(data.maxInBin, currencyCode)}</p>
            </div>
          </div>
        </div>
      </div>
    );
  }
  return null;
};

const HeatmapCell = ({ prob }: any) => {
  const getHeatColor = (p: number) => {
    if (p < 5) return 'bg-emerald-500/20';
    if (p < 15) return 'bg-emerald-500/40';
    if (p < 30) return 'bg-amber-500/60';
    if (p < 50) return 'bg-rose-500/60';
    return 'bg-rose-600';
  };

  return (
    <div 
      className={cn("w-full h-8 rounded-sm transition-all hover:scale-110 hover:z-10 cursor-help border border-white/5", getHeatColor(prob))}
      title={`Crisis Prob: ${prob.toFixed(1)}%`}
    />
  );
};

const SensitivityHeatmap = ({ inputs }: { inputs: SimulationInputs }) => {
  const heatmapData = useMemo(() => {
    const dsoSteps = [0, 10, 20, 30, 40, 50, 60, 70, 80, 90];
    const inflationSteps = [0, 5, 10, 15, 20, 25, 30];
    
    return dsoSteps.map(dso => {
      return inflationSteps.map(inf => {
        // Run a faster simulation for the heatmap
        const res = runMonteCarlo({ ...inputs, dso, inflation: inf }, 200);
        return res.probabilityOfCrisis;
      });
    });
  }, [inputs]);

  return (
    <div className="bg-white p-4 sm:p-6 rounded-3xl border border-slate-200 shadow-sm">
      <div className="mb-6">
        <div className="flex items-center">
          <h3 className="text-base sm:text-lg font-bold text-slate-800">Sensitivity Heatmap</h3>
          <HelpTooltip text="Visualizes how changing DSO and Inflation simultaneously affects your risk. Darker red areas are high-risk 'Danger Zones'." />
        </div>
        <p className="text-[10px] sm:text-sm text-slate-500">Crisis Probability: DSO (Y-axis) vs. Inflation (X-axis)</p>
      </div>
      
      <div className="flex gap-2 sm:gap-4">
        {/* Y-Axis Label */}
        <div className="flex flex-col justify-between py-4 sm:py-8 text-[8px] sm:text-[10px] font-bold text-slate-400 uppercase tracking-widest [writing-mode:vertical-lr] rotate-180">
          Days Sales Outstanding (DSO)
        </div>
        
        <div className="flex-1">
          <div className="grid grid-cols-7 gap-0.5 sm:gap-1">
            {heatmapData.map((row, i) => (
              row.map((prob, j) => (
                <HeatmapCell key={`${i}-${j}`} prob={prob} />
              ))
            ))}
          </div>
          
          {/* X-Axis Labels */}
          <div className="flex justify-between mt-2 px-1 text-[8px] sm:text-[10px] font-bold text-slate-400 uppercase tracking-widest">
            <span>0% Inf</span>
            <span>30% Inf</span>
          </div>
        </div>
      </div>
      
      <div className="mt-6 flex items-center justify-between text-[8px] sm:text-[10px] font-bold text-slate-400 uppercase tracking-widest">
        <span>Danger Zone Legend</span>
        <div className="flex gap-1">
          <div className="w-3 h-1.5 sm:w-4 sm:h-2 bg-emerald-500/20 rounded-full" />
          <div className="w-3 h-1.5 sm:w-4 sm:h-2 bg-amber-500/60 rounded-full" />
          <div className="w-3 h-1.5 sm:w-4 sm:h-2 bg-rose-600 rounded-full" />
        </div>
      </div>
    </div>
  );
};

const ChatBot = ({ inputs, results, selectedCurrency }: { inputs: SimulationInputs; results: SimulationResults | null; selectedCurrency: string }) => {
  const [isOpen, setIsOpen] = useState(false);
  const [messages, setMessages] = useState<{ role: 'user' | 'assistant'; content: string }[]>([
    { role: 'assistant', content: "Hi! I'm your LiquidityGuard AI assistant. I can help you interpret your simulation results or suggest ways to improve your cash flow. What's on your mind?" }
  ]);
  const [input, setInput] = useState('');
  const [isLoading, setIsLoading] = useState(false);

  const handleSend = async () => {
    if (!input.trim() || isLoading) return;

    const userMessage = input.trim();
    setInput('');
    setMessages(prev => [...prev, { role: 'user', content: userMessage }]);
    setIsLoading(true);

    try {
      const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
      const model = ai.models.get({ model: "gemini-3-flash-latest" });

      const context = `
        You are a financial advisor assistant for "LiquidityGuard", a Monte Carlo simulation tool for business cash flow.
        The user is currently looking at their dashboard.
        The selected currency is ${selectedCurrency}.
        
        Current Inputs:
        - Initial Cash: ${formatCurrency(inputs.initialCash, selectedCurrency)}
        - Monthly Sales: ${formatCurrency(inputs.monthlySales, selectedCurrency)}
        - DSO: ${inputs.dso} days
        - Demand Uncertainty: ${inputs.demandUncertainty}%
        - Inflation: ${inputs.inflation}%
        - Fixed Costs: ${formatCurrency(inputs.fixedCosts, selectedCurrency)}
        - Gross Margin: ${inputs.grossMargin}%
        
        ${results ? `
        Current Simulation Results (5,000 iterations):
        - Insolvency Risk: ${results.probabilityOfCrisis.toFixed(1)}%
        - Strategic Buffer Needed: ${formatCurrency(results.requiredBuffer, selectedCurrency)}
        - Median Final Cash: ${formatCurrency(results.medianFinalBalance, selectedCurrency)}
        - Min Final Cash: ${formatCurrency(results.minFinalBalance, selectedCurrency)}
        - Max Final Cash: ${formatCurrency(results.maxFinalBalance, selectedCurrency)}
        ` : 'No simulation has been run yet.'}
        
        Provide concise, actionable advice. Use markdown for formatting.
        If the user asks about the simulation, explain that it runs 5,000 random scenarios to find the probability of running out of cash.
      `;

      const chat = ai.chats.create({
        model: "gemini-3-flash-latest",
        config: {
          systemInstruction: context,
        },
        history: messages.map(m => ({
          role: m.role === 'user' ? 'user' : 'model',
          parts: [{ text: m.content }]
        }))
      });

      const response = await chat.sendMessage({ message: userMessage });
      const text = response.text;

      setMessages(prev => [...prev, { role: 'assistant', content: text || "I'm sorry, I couldn't process that." }]);
    } catch (error) {
      console.error("Chat error:", error);
      setMessages(prev => [...prev, { role: 'assistant', content: "Sorry, I encountered an error. Please try again later." }]);
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <>
      <button
        onClick={() => setIsOpen(true)}
        className="fixed bottom-6 right-6 bg-indigo-600 text-white p-4 rounded-full shadow-2xl hover:bg-indigo-700 transition-all z-40 group flex items-center gap-2"
      >
        <Sparkles size={24} className="group-hover:rotate-12 transition-transform" />
        <span className="max-w-0 overflow-hidden group-hover:max-w-xs transition-all duration-500 font-bold whitespace-nowrap">
          Ask AI Advisor
        </span>
      </button>

      <AnimatePresence>
        {isOpen && (
          <motion.div
            initial={{ opacity: 0, y: 100, scale: 0.9 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 100, scale: 0.9 }}
            className="fixed bottom-24 right-6 w-[calc(100vw-3rem)] sm:w-[400px] h-[600px] max-h-[calc(100vh-8rem)] bg-white rounded-3xl shadow-2xl border border-slate-200 z-50 flex flex-col overflow-hidden"
          >
            {/* Header */}
            <div className="bg-indigo-600 p-4 text-white flex items-center justify-between">
              <div className="flex items-center gap-2">
                <div className="bg-white/20 p-1.5 rounded-lg">
                  <Bot size={20} />
                </div>
                <div>
                  <h3 className="font-bold text-sm">Liquidity Advisor</h3>
                  <p className="text-[10px] opacity-80">Powered by Gemini AI</p>
                </div>
              </div>
              <button onClick={() => setIsOpen(false)} className="hover:bg-white/20 p-1 rounded-lg transition-colors">
                <X size={20} />
              </button>
            </div>

            {/* Messages */}
            <div className="flex-1 overflow-y-auto p-4 space-y-4 bg-slate-50">
              {messages.map((m, i) => (
                <div key={i} className={cn("flex gap-2", m.role === 'user' ? "flex-row-reverse" : "flex-row")}>
                  <div className={cn("p-2 rounded-lg shrink-0 h-8 w-8 flex items-center justify-center", m.role === 'user' ? "bg-indigo-100 text-indigo-600" : "bg-white text-slate-400 border border-slate-200")}>
                    {m.role === 'user' ? <User size={16} /> : <Bot size={16} />}
                  </div>
                  <div className={cn("max-w-[80%] p-3 rounded-2xl text-sm shadow-sm", m.role === 'user' ? "bg-indigo-600 text-white rounded-tr-none" : "bg-white text-slate-700 border border-slate-100 rounded-tl-none")}>
                    <div className="markdown-body">
                      <Markdown>{m.content}</Markdown>
                    </div>
                  </div>
                </div>
              ))}
              {isLoading && (
                <div className="flex gap-2">
                  <div className="p-2 rounded-lg bg-white text-slate-400 border border-slate-200 h-8 w-8 flex items-center justify-center">
                    <Bot size={16} className="animate-pulse" />
                  </div>
                  <div className="bg-white p-3 rounded-2xl rounded-tl-none border border-slate-100 shadow-sm">
                    <div className="flex gap-1">
                      <div className="w-1.5 h-1.5 bg-slate-300 rounded-full animate-bounce" />
                      <div className="w-1.5 h-1.5 bg-slate-300 rounded-full animate-bounce [animation-delay:0.2s]" />
                      <div className="w-1.5 h-1.5 bg-slate-300 rounded-full animate-bounce [animation-delay:0.4s]" />
                    </div>
                  </div>
                </div>
              )}
            </div>

            {/* Input */}
            <div className="p-4 bg-white border-t border-slate-100">
              <div className="relative">
                <input
                  type="text"
                  value={input}
                  onChange={(e) => setInput(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && handleSend()}
                  placeholder="Ask about your risk profile..."
                  className="w-full pl-4 pr-12 py-3 bg-slate-100 border-none rounded-2xl text-sm focus:ring-2 focus:ring-indigo-500 transition-all"
                />
                <button
                  onClick={handleSend}
                  disabled={!input.trim() || isLoading}
                  className="absolute right-2 top-1/2 -translate-y-1/2 p-2 text-indigo-600 hover:bg-indigo-50 rounded-xl transition-colors disabled:opacity-50"
                >
                  <Send size={18} />
                </button>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
};

export default function App() {
  const [inputs, setInputs] = useState<SimulationInputs>({
    initialCash: 50000,
    dso: 30,
    demandUncertainty: 20,
    inflation: 5,
    monthlySales: 100000,
    fixedCosts: 20000,
    grossMargin: 40
  });

  const [results, setResults] = useState<SimulationResults | null>(null);
  const [selectedCurrency, setSelectedCurrency] = useState('USD');
  const [isSimulating, setIsSimulating] = useState(false);
  const [savedScenario, setSavedScenario] = useState<SavedScenario | null>(null);
  const [exportsUsed, setExportsUsed] = useState(0);
  const [showProModal, setShowProModal] = useState(false);
  const [exportMessage, setExportMessage] = useState<string | null>(null);
  const [savedScenarios, setSavedScenarios] = useState<SavedScenario[]>(() => {
    const saved = localStorage.getItem('lg_scenarios');
    return saved ? JSON.parse(saved) : [];
  });
  const [scenarioName, setScenarioName] = useState('');
  const [showSaveModal, setShowSaveModal] = useState(false);
  
  // Auth & View State
  const [user, setUser] = useState<UserProfile | null>(() => {
    const saved = localStorage.getItem('lg_user');
    return saved ? JSON.parse(saved) : null;
  });
  const [view, setView] = useState<'landing' | 'auth'>('landing');
  const [authMode, setAuthMode] = useState<'login' | 'signup'>('login');
  const [authForm, setAuthForm] = useState({ email: '', username: '', password: '' });
  const [rememberMe, setRememberMe] = useState(false);
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState(false);
  
  const currentPlan = user?.plan || 'Starter';
  const [authErrors, setAuthErrors] = useState<{ email?: string; password?: string; username?: string }>({});

  // Load remembered user
  useEffect(() => {
    const remembered = localStorage.getItem('lg_remembered_email');
    if (remembered) {
      setAuthForm(prev => ({ ...prev, email: remembered }));
      setRememberMe(true);
    }
  }, []);

  const validateAuth = () => {
    const errors: any = {};
    if (!authForm.email.includes('@')) errors.email = "Invalid email address";
    if (authForm.password.length < 6) errors.password = "Password must be at least 6 characters";
    if (authMode === 'signup' && !authForm.username) errors.username = "Username is required";
    setAuthErrors(errors);
    return Object.keys(errors).length === 0;
  };

  const handleLogin = (e: React.FormEvent) => {
    e.preventDefault();
    if (!validateAuth()) return;

    const profile = { 
      username: authForm.username || authForm.email.split('@')[0], 
      email: authForm.email 
    };
    setUser(profile);
    localStorage.setItem('lg_user', JSON.stringify(profile));
    
    if (rememberMe) {
      localStorage.setItem('lg_remembered_email', authForm.email);
    } else {
      localStorage.removeItem('lg_remembered_email');
    }
  };

  const handleLogout = () => {
    setUser(null);
    localStorage.removeItem('lg_user');
  };

  useEffect(() => {
    localStorage.setItem('lg_scenarios', JSON.stringify(savedScenarios));
  }, [savedScenarios]);

  const handleSaveScenario = () => {
    if (!results || !scenarioName.trim()) return;
    
    const newScenario: SavedScenario = {
      name: scenarioName.trim(),
      inputs: { ...inputs },
      results: { ...results }
    };
    
    setSavedScenarios(prev => [newScenario, ...prev]);
    setScenarioName('');
    setShowSaveModal(false);
  };

  const handleLoadScenario = (scenario: SavedScenario) => {
    setInputs(scenario.inputs);
    setResults(scenario.results);
    setIsMenuOpen(false);
  };

  const handleDeleteScenario = (index: number) => {
    setSavedScenarios(prev => prev.filter((_, i) => i !== index));
  };

  const handleExportPDF = useCallback(() => {
    if (!results) return;
    
    if (exportsUsed >= 1) {
      setShowProModal(true);
      return;
    }

    // Increment exports used
    setExportsUsed(prev => prev + 1);

    // Display remaining exports message
    setExportMessage(`You have ${0} free exports remaining this month.`);
    
    // Clear message after a few seconds
    setTimeout(() => setExportMessage(null), 4000);

    const doc = new jsPDF();
    const timestamp = new Date().toLocaleString();

    // Title
    doc.setFontSize(20);
    doc.setTextColor(79, 70, 229); // Indigo-600
    doc.text('LiquidityGuard Simulation Report', 14, 22);
    
    doc.setFontSize(10);
    doc.setTextColor(100);
    doc.text(`Generated on: ${timestamp}`, 14, 30);

    // Section: Simulation Summary
    doc.setFontSize(14);
    doc.setTextColor(0);
    doc.text('Simulation Summary', 14, 45);
    
    autoTable(doc, {
      startY: 50,
      head: [['Category', 'Metric', 'Value']],
      body: [
        ['Input', 'Initial Cash', formatCurrency(inputs.initialCash, selectedCurrency)],
        ['Input', 'Monthly Sales', formatCurrency(inputs.monthlySales, selectedCurrency)],
        ['Input', 'DSO', `${inputs.dso} days`],
        ['Result', 'Insolvency Risk', `${results.probabilityOfCrisis.toFixed(2)}%`],
        ['Result', 'Strategic Buffer', formatCurrency(results.requiredBuffer, selectedCurrency)],
        ['Result', 'Median Final Cash', formatCurrency(results.medianFinalBalance, selectedCurrency)],
      ],
      theme: 'grid',
      headStyles: { fillColor: [79, 70, 229] }
    });

    // Section: Detailed Parameters
    const paramsY = (doc as any).lastAutoTable.finalY + 15;
    doc.text('Detailed Parameters', 14, paramsY);
    
    autoTable(doc, {
      startY: paramsY + 5,
      head: [['Parameter', 'Value', 'Description']],
      body: [
        ['Initial Cash', formatCurrency(inputs.initialCash, selectedCurrency), 'Starting liquid capital'],
        ['Monthly Sales', formatCurrency(inputs.monthlySales, selectedCurrency), 'Baseline monthly revenue'],
        ['DSO', `${inputs.dso} days`, 'Avg. collection time'],
        ['Demand Uncertainty', `${inputs.demandUncertainty}%`, 'Daily sales volatility'],
        ['Inflation', `${inputs.inflation}%`, 'Inventory replacement cost increase'],
        ['Fixed Costs', formatCurrency(inputs.fixedCosts, selectedCurrency), 'Monthly overhead'],
        ['Gross Margin', `${inputs.grossMargin}%`, 'Profit after COGS'],
      ],
      theme: 'striped',
      headStyles: { fillColor: [79, 70, 229] }
    });

    // Section: Detailed Results
    const resultsY = (doc as any).lastAutoTable.finalY + 15;
    doc.text('Detailed Results', 14, resultsY);

    autoTable(doc, {
      startY: resultsY + 5,
      head: [['Metric', 'Value', 'Status']],
      body: [
        ['Insolvency Risk', `${results.probabilityOfCrisis.toFixed(2)}%`, results.probabilityOfCrisis > 20 ? 'CRITICAL' : 'STABLE'],
        ['Strategic Buffer Needed', formatCurrency(results.requiredBuffer, selectedCurrency), results.requiredBuffer > 0 ? 'ACTION REQUIRED' : 'OPTIMAL'],
        ['Median Final Balance', formatCurrency(results.medianFinalBalance, selectedCurrency), 'PROJECTION'],
        ['Minimum Final Balance', formatCurrency(results.minFinalBalance, selectedCurrency), 'WORST CASE'],
        ['Maximum Final Balance', formatCurrency(results.maxFinalBalance, selectedCurrency), 'BEST CASE'],
      ],
      theme: 'grid',
      headStyles: { fillColor: [79, 70, 229] }
    });

    // Section: Risk Exposure Summary
    const riskY = (doc as any).lastAutoTable.finalY + 15;
    doc.text('Risk Exposure Summary', 14, riskY);

    const squeezeImpact = inputs.dso > 45 
      ? `Critical collection delay: Your DSO of ${inputs.dso} days means you are effectively providing interest-free loans to customers for over 6 weeks. `
      : `Manageable receivables: Your DSO of ${inputs.dso} days is within healthy limits, but still requires monitoring. `;
    
    const inflationImpact = inputs.inflation > 15
      ? `With ${inputs.inflation}% inflation, your replacement inventory is becoming a "wealth destroyer"—you are selling old stock at prices that can't buy back the same volume of new stock.`
      : `Combined with ${inputs.inflation}% inflation, your cost structure remains relatively stable for now.`;

    autoTable(doc, {
      startY: riskY + 5,
      body: [
        ['The Squeeze Impact', squeezeImpact + inflationImpact],
        ['Strategic Target', `Based on your current DSO and inflation, your business requires an additional ${formatCurrency(results.requiredBuffer, selectedCurrency)} in cash reserves to maintain a 95% survival probability.`]
      ],
      theme: 'grid',
      columnStyles: {
        0: { fontStyle: 'bold', cellWidth: 40 },
        1: { cellWidth: 'auto' }
      }
    });

    // Section: Actionable Mitigation Plan
    const planY = (doc as any).lastAutoTable.finalY + 15;
    doc.text('Actionable Mitigation Plan', 14, planY);

    const recommendations = [
      inputs.dso > 30 
        ? `Implement invoice factoring or 2/10 net 30 discounts to pull forward ${formatCurrency(inputs.monthlySales * (inputs.dso/30) * 0.5, selectedCurrency)} in trapped cash.` 
        : "Maintain current collection discipline; consider automated reminders to keep DSO below 30.",
      inputs.inflation > 10 
        ? `Execute a ${ (inputs.inflation / 2).toFixed(1) }% immediate price increase to protect gross margins against supply chain spikes.` 
        : "Monitor supplier pricing monthly; current inflation doesn't require aggressive repricing.",
      results.probabilityOfCrisis > 10 
        ? `Convert ${formatCurrency(inputs.fixedCosts * 0.2, selectedCurrency)} of fixed costs into variable costs (e.g., 3PL instead of warehouse lease) to lower your break-even point.` 
        : "Fixed cost structure is optimized for your current revenue scale.",
      results.minFinalBalance < 0 
        ? `Secure a ${formatCurrency(Math.abs(results.minFinalBalance * 0.5), selectedCurrency)} revolving line of credit now, while solvent, to bridge the identified 90-day liquidity gaps.` 
        : "Liquidity buffer is sufficient; focus on reinvesting surplus cash into high-margin inventory."
    ];

    autoTable(doc, {
      startY: planY + 5,
      head: [['#', 'Recommendation']],
      body: recommendations.map((rec, i) => [i + 1, rec]),
      theme: 'striped',
      headStyles: { fillColor: [79, 70, 229] },
      columnStyles: {
        0: { cellWidth: 10 },
        1: { cellWidth: 'auto' }
      }
    });

    // Section: Iteration Sample
    const finalY2 = (doc as any).lastAutoTable.finalY + 15;
    if (finalY2 > 250) doc.addPage(); // Simple page break check
    const startY2 = finalY2 > 250 ? 20 : finalY2;
    doc.text('Iteration Sample (Detailed Outcomes)', 14, startY2);
    
    const balanceSample = results.finalBalances.slice(0, 50).map((val, idx) => [
      `Iteration ${idx + 1}`,
      formatCurrency(val, selectedCurrency),
      val < 0 ? 'INSOLVENT' : 'SOLVENT'
    ]);

    autoTable(doc, {
      startY: finalY2 + 5,
      head: [['Iteration ID', 'Final Cash Balance', 'Outcome']],
      body: balanceSample,
      theme: 'plain',
      headStyles: { fillColor: [79, 70, 229], textColor: [255, 255, 255] },
      styles: { fontSize: 8 }
    });

    doc.save(`LiquidityGuard_Report_${new Date().getTime()}.pdf`);
    
    // Increment usage and show Pro modal
    setExportsUsed(prev => prev + 1);
    setTimeout(() => setShowProModal(true), 1000);
  }, [results, inputs, exportsUsed]);

  const handleRunSimulation = useCallback(() => {
    setIsSimulating(true);
    // Small delay to show loading state
    setTimeout(() => {
      const res = runMonteCarlo(inputs);
      setResults(res);
      setIsSimulating(false);
    }, 600);
  }, [inputs]);

  const getRiskLevel = (prob: number) => {
    if (prob < 5) return { label: "Low Risk", color: "text-emerald-600", bg: "bg-emerald-50", border: "border-emerald-100" };
    if (prob < 20) return { label: "Moderate Risk", color: "text-amber-600", bg: "bg-amber-50", border: "border-amber-100" };
    return { label: "High Risk", color: "text-rose-600", bg: "bg-rose-50", border: "border-rose-100" };
  };

  const risk = results ? getRiskLevel(results.probabilityOfCrisis) : null;

  if (!user) {
    if (view === 'landing') {
      return (
        <div className="min-h-screen bg-[#0f172a] flex flex-col items-center justify-center p-4 relative overflow-hidden">
          {/* Background decorative elements */}
          <div className="absolute top-[-20%] left-[-20%] sm:top-[-10%] sm:left-[-10%] w-[100%] h-[100%] sm:w-[40%] sm:h-[40%] bg-indigo-600/20 blur-[120px] rounded-full" />
          <div className="absolute bottom-[-20%] right-[-20%] sm:bottom-[-10%] sm:right-[-10%] w-[100%] h-[100%] sm:w-[40%] sm:h-[40%] bg-indigo-500/10 blur-[120px] rounded-full" />
          
          <motion.div 
            initial={{ opacity: 0, scale: 0.9 }}
            animate={{ opacity: 1, scale: 1 }}
            transition={{ duration: 0.8, ease: "easeOut" }}
            className="relative z-10 text-center max-w-2xl"
          >
            <div className="mb-12 flex flex-col items-center">
              <motion.div 
                initial={{ y: 20, opacity: 0 }}
                animate={{ y: 0, opacity: 1 }}
                transition={{ delay: 0.2 }}
                className="bg-indigo-600 p-6 rounded-[2.5rem] shadow-2xl shadow-indigo-500/40 mb-8"
              >
                <LayoutDashboard className="text-white" size={64} />
              </motion.div>
              <motion.h1 
                initial={{ y: 20, opacity: 0 }}
                animate={{ y: 0, opacity: 1 }}
                transition={{ delay: 0.3 }}
                className="text-4xl sm:text-5xl md:text-6xl lg:text-7xl font-bold text-white tracking-tighter mb-6"
              >
                LiquidityGuard
              </motion.h1>
              <motion.p 
                initial={{ y: 20, opacity: 0 }}
                animate={{ y: 0, opacity: 1 }}
                transition={{ delay: 0.4 }}
                className="text-lg sm:text-xl md:text-2xl text-indigo-100/60 font-medium max-w-lg leading-relaxed"
              >
                The enterprise-grade simulation engine for e-commerce cash flow stress testing.
              </motion.p>
            </div>

            <motion.div
              initial={{ y: 20, opacity: 0 }}
              animate={{ y: 0, opacity: 1 }}
              transition={{ delay: 0.6 }}
            >
              <button 
                onClick={() => setView('auth')}
                className="group relative px-8 sm:px-12 py-4 sm:py-5 bg-white text-[#0f172a] rounded-2xl font-bold text-base sm:text-lg hover:bg-indigo-50 transition-all shadow-2xl shadow-white/10 flex items-center gap-3 mx-auto"
              >
                Get Started
                <ChevronRight className="group-hover:translate-x-1 transition-transform" />
              </button>
              
            <div className="mt-8 sm:mt-12 flex flex-wrap items-center justify-center gap-4 sm:gap-8 text-indigo-100/40">
              <div className="flex flex-col items-center min-w-[80px]">
                <span className="text-xl sm:text-2xl font-bold text-white">5k+</span>
                <span className="text-[8px] sm:text-[10px] uppercase tracking-widest font-bold">Simulations</span>
              </div>
              <div className="hidden sm:block w-px h-8 bg-white/10" />
              <div className="flex flex-col items-center min-w-[80px]">
                <span className="text-xl sm:text-2xl font-bold text-white">99.9%</span>
                <span className="text-[8px] sm:text-[10px] uppercase tracking-widest font-bold">Accuracy</span>
              </div>
              <div className="hidden sm:block w-px h-8 bg-white/10" />
              <div className="flex flex-col items-center min-w-[80px]">
                <span className="text-xl sm:text-2xl font-bold text-white">24/7</span>
                <span className="text-[8px] sm:text-[10px] uppercase tracking-widest font-bold">AI Advisory</span>
              </div>
            </div>
            </motion.div>
          </motion.div>
          
          <div className="absolute bottom-8 left-1/2 -translate-x-1/2 w-full px-4 text-center">
            <p className="text-indigo-100/20 text-[10px] sm:text-xs font-bold uppercase tracking-[0.3em]">
              Trusted by Global E-commerce Brands
            </p>
          </div>
        </div>
      );
    }

    return (
      <div className="min-h-screen bg-[#0f172a] flex flex-col items-center justify-center p-4 relative overflow-hidden">
        <button 
          onClick={() => setView('landing')}
          className="absolute top-4 left-4 sm:top-8 sm:left-8 text-indigo-100/40 hover:text-white transition-colors flex items-center gap-2 font-bold text-xs sm:text-sm uppercase tracking-widest z-20"
        >
          <X size={18} />
          Back
        </button>

        <motion.div 
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          className="w-full max-w-md text-center relative z-10"
        >
          <div className="mb-8 flex flex-col items-center">
            <div className="bg-indigo-600 p-3 sm:p-4 rounded-3xl shadow-2xl shadow-indigo-500/20 mb-4">
              <LayoutDashboard className="text-white w-8 h-8 sm:w-10 sm:h-10" />
            </div>
            <h1 className="text-2xl sm:text-3xl font-bold text-white tracking-tight mb-1">LiquidityGuard</h1>
            <p className="text-indigo-100/40 text-xs sm:text-sm font-medium">Secure Access Portal</p>
          </div>

          <div className="bg-white rounded-[2.5rem] p-6 sm:p-10 shadow-2xl">
            <h2 className="text-xl sm:text-2xl font-bold text-slate-800 mb-2">
              {authMode === 'login' ? 'Welcome Back' : 'Create Account'}
            </h2>
            <p className="text-slate-400 text-xs sm:text-sm mb-8">
              {authMode === 'login' ? 'Enter your credentials to access your dashboard' : 'Join 5,000+ entrepreneurs today'}
            </p>
            
            <form onSubmit={handleLogin} className="space-y-4 text-left">
              {authMode === 'signup' && (
                <div>
                  <label className="block text-[10px] font-bold text-slate-400 uppercase tracking-widest mb-2 ml-1">Username</label>
                  <input 
                    type="text" 
                    required
                    className={cn(
                      "w-full px-5 py-4 bg-slate-50 border rounded-2xl focus:ring-2 focus:ring-indigo-500 focus:border-transparent outline-none transition-all text-slate-800 placeholder:text-slate-300",
                      authErrors.username ? "border-rose-500 bg-rose-50" : "border-slate-200"
                    )}
                    placeholder="johndoe"
                    value={authForm.username}
                    onChange={e => {
                      setAuthForm({...authForm, username: e.target.value});
                      setAuthErrors({...authErrors, username: undefined});
                    }}
                  />
                  {authErrors.username && <p className="text-[10px] text-rose-500 font-bold mt-1 ml-1">{authErrors.username}</p>}
                </div>
              )}
              <div>
                <label className="block text-[10px] font-bold text-slate-400 uppercase tracking-widest mb-2 ml-1">Email Address</label>
                <input 
                  type="email" 
                  required
                  className={cn(
                    "w-full px-5 py-4 bg-slate-50 border rounded-2xl focus:ring-2 focus:ring-indigo-500 focus:border-transparent outline-none transition-all text-slate-800 placeholder:text-slate-300",
                    authErrors.email ? "border-rose-500 bg-rose-50" : "border-slate-200"
                  )}
                  placeholder="name@company.com"
                  value={authForm.email}
                  onChange={e => {
                    setAuthForm({...authForm, email: e.target.value});
                    setAuthErrors({...authErrors, email: undefined});
                  }}
                />
                {authErrors.email && <p className="text-[10px] text-rose-500 font-bold mt-1 ml-1">{authErrors.email}</p>}
              </div>
              <div>
                <label className="block text-[10px] font-bold text-slate-400 uppercase tracking-widest mb-2 ml-1">Password</label>
                <input 
                  type="password" 
                  required
                  className={cn(
                    "w-full px-5 py-4 bg-slate-50 border rounded-2xl focus:ring-2 focus:ring-indigo-500 focus:border-transparent outline-none transition-all text-slate-800 placeholder:text-slate-300",
                    authErrors.password ? "border-rose-500 bg-rose-50" : "border-slate-200"
                  )}
                  placeholder="••••••••"
                  value={authForm.password}
                  onChange={e => {
                    setAuthForm({...authForm, password: e.target.value});
                    setAuthErrors({...authErrors, password: undefined});
                  }}
                />
                {authErrors.password && <p className="text-[10px] text-rose-500 font-bold mt-1 ml-1">{authErrors.password}</p>}
              </div>

              <div className="flex items-center gap-2 ml-1">
                <input 
                  type="checkbox" 
                  id="rememberMe"
                  checked={rememberMe}
                  onChange={(e) => setRememberMe(e.target.checked)}
                  className="w-4 h-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                />
                <label htmlFor="rememberMe" className="text-xs text-slate-500 font-medium cursor-pointer">Remember my email</label>
              </div>
              
              <button 
                type="submit"
                className="w-full bg-indigo-600 hover:bg-indigo-700 text-white py-4 rounded-2xl font-bold transition-all shadow-xl shadow-indigo-100 mt-6"
              >
                {authMode === 'login' ? 'Sign In' : 'Create Account'}
              </button>
            </form>

            <div className="mt-8 pt-6 border-t border-slate-100">
              <p className="text-slate-500 text-sm">
                {authMode === 'login' ? "Don't have an account?" : "Already have an account?"}{' '}
                <button 
                  onClick={() => setAuthMode(authMode === 'login' ? 'signup' : 'login')}
                  className="text-indigo-600 font-bold hover:underline"
                >
                  {authMode === 'login' ? 'Sign up' : 'Log in'}
                </button>
              </p>
            </div>
          </div>
          
          <p className="mt-12 text-indigo-100/20 text-[10px] font-bold uppercase tracking-[0.3em]">
            Accessible insights for every e-commerce entrepreneur
          </p>
        </motion.div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-white font-sans text-slate-900 selection:bg-indigo-100 selection:text-indigo-900">
      {/* Header */}
      <header className="bg-white border-b border-slate-200 sticky top-0 z-50">
        <div className="max-w-7xl mx-auto px-4 h-16 flex items-center justify-between gap-4">
          <div className="flex items-center gap-2">
            {/* Hamburger for Mobile/Tablet */}
            <button 
              onClick={() => setIsMenuOpen(!isMenuOpen)}
              className="lg:hidden p-2 hover:bg-slate-100 rounded-lg text-slate-600 transition-colors"
            >
              <Menu size={24} />
            </button>
            
            <button 
              onClick={() => {
                setUser(null);
                setView('landing');
              }}
              className="flex items-center gap-2 hover:opacity-80 transition-opacity"
            >
              <div className="bg-indigo-600 p-1.5 rounded-lg">
                <LayoutDashboard className="text-white" size={20} />
              </div>
              <h1 className="text-lg font-bold tracking-tight">LiquidityGuard <span className="text-slate-400 font-normal hidden sm:inline">Sim</span></h1>
            </button>
          </div>

          {/* Desktop Actions */}
          <div className="hidden lg:flex items-center gap-3">
            <div className="flex items-center gap-2 bg-slate-50 border border-slate-200 rounded-xl px-2 py-1.5">
              <DollarSign size={14} className="text-slate-400" />
              <select 
                value={selectedCurrency}
                onChange={(e) => setSelectedCurrency(e.target.value)}
                className="bg-transparent text-xs font-bold text-slate-600 outline-none cursor-pointer"
              >
                {CURRENCIES.map(c => (
                  <option key={c.code} value={c.code}>{c.code} ({c.symbol})</option>
                ))}
              </select>
            </div>
            
            {results && (
              <button 
                onClick={handleExportPDF}
                className="bg-white hover:bg-slate-50 text-slate-700 border border-slate-200 px-3 py-2 rounded-xl text-xs font-semibold transition-all flex items-center gap-2 shadow-sm shrink-0"
              >
                <Download size={14} />
                <span>{exportsUsed >= 1 ? "Upgrade" : "Export PDF"}</span>
              </button>
            )}
            
            <button 
              onClick={handleRunSimulation}
              disabled={isSimulating}
              className="bg-indigo-600 hover:bg-indigo-700 disabled:bg-indigo-400 text-white px-4 py-2 rounded-xl text-xs font-semibold transition-all flex items-center gap-2 shadow-lg shadow-indigo-200 shrink-0"
            >
              {isSimulating ? <RefreshCw className="animate-spin" size={14} /> : <ShieldAlert size={14} />}
              {isSimulating ? "Simulating..." : "Run Stress Test"}
            </button>
          </div>

          {/* Mobile/Tablet Actions (Simplified) */}
          <div className="lg:hidden flex items-center gap-2">
            <button 
              onClick={handleRunSimulation}
              disabled={isSimulating}
              className="bg-indigo-600 text-white p-2 rounded-xl shadow-lg"
            >
              {isSimulating ? <RefreshCw className="animate-spin" size={18} /> : <ShieldAlert size={18} />}
            </button>
          </div>
        </div>

        {/* Mobile Sidebar/Menu overlay */}
        <AnimatePresence>
          {isMenuOpen && (
            <>
              <motion.div 
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                onClick={() => setIsMenuOpen(false)}
                className="fixed inset-0 bg-slate-900/40 backdrop-blur-sm z-40 lg:hidden"
              />
              <motion.div 
                initial={{ x: '-100%' }}
                animate={{ x: 0 }}
                exit={{ x: '-100%' }}
                className="fixed top-0 left-0 bottom-0 w-72 bg-white z-50 lg:hidden shadow-2xl p-6 flex flex-col"
              >
                <div className="flex items-center justify-between mb-8">
                  <div className="flex items-center gap-2">
                    <div className="bg-indigo-600 p-1.5 rounded-lg">
                      <LayoutDashboard className="text-white" size={20} />
                    </div>
                    <div className="flex flex-col">
                      <span className="font-bold text-sm">LiquidityGuard</span>
                      <span className="text-[8px] font-bold text-indigo-600 uppercase tracking-widest">{currentPlan} Plan</span>
                    </div>
                  </div>
                  <button onClick={() => setIsMenuOpen(false)} className="p-2 hover:bg-slate-100 rounded-lg">
                    <X size={20} />
                  </button>
                </div>

                <div className="space-y-6 flex-1">
                  <div>
                    <p className="text-[10px] font-bold text-slate-400 uppercase tracking-widest mb-3">Settings</p>
                    <div className="flex items-center gap-3 bg-slate-50 p-3 rounded-xl border border-slate-200">
                      <DollarSign size={16} className="text-slate-400" />
                      <select 
                        value={selectedCurrency}
                        onChange={(e) => setSelectedCurrency(e.target.value)}
                        className="bg-transparent text-sm font-bold text-slate-600 outline-none w-full"
                      >
                        {CURRENCIES.map(c => (
                          <option key={c.code} value={c.code}>{c.code} ({c.symbol})</option>
                        ))}
                      </select>
                    </div>
                  </div>

                  {results && (
                    <button 
                      onClick={() => {
                        handleExportPDF();
                        setIsMenuOpen(false);
                      }}
                      className="w-full flex items-center gap-3 p-3 hover:bg-slate-50 rounded-xl text-slate-700 font-semibold transition-colors"
                    >
                      <Download size={18} />
                      Export Risk Report
                    </button>
                  )}
                </div>

                <button 
                  onClick={handleLogout}
                  className="mt-auto flex items-center gap-3 p-3 text-rose-600 font-bold hover:bg-rose-50 rounded-xl transition-colors"
                >
                  <X size={18} />
                  Logout Session
                </button>
              </motion.div>
            </>
          )}
        </AnimatePresence>
      </header>

      <main className="max-w-7xl mx-auto px-4 py-8 grid grid-cols-1 lg:grid-cols-12 gap-8">
        {/* Sidebar Inputs */}
        <aside className="lg:col-span-4 space-y-6">
          <div className="bg-white p-4 sm:p-6 rounded-2xl border border-slate-200 shadow-sm">
            <div className="flex items-center justify-between mb-6">
              <div className="flex items-center gap-2">
                <TrendingDown className="text-indigo-600 w-4 h-4 sm:w-5 sm:h-5" />
                <h2 className="font-bold text-slate-800 text-sm sm:text-base">Simulation Parameters</h2>
              </div>
              <button 
                onClick={() => setIsSidebarCollapsed(!isSidebarCollapsed)}
                className="lg:hidden p-2 hover:bg-slate-100 rounded-lg transition-colors text-slate-400"
              >
                {isSidebarCollapsed ? <TrendingUp size={18} /> : <TrendingDown size={18} />}
              </button>
            </div>

            <div className={cn("space-y-6 transition-all duration-300", isSidebarCollapsed ? "hidden lg:block" : "block")}>
              <div className="bg-slate-50 p-4 rounded-2xl border border-slate-200 mb-6 flex items-center justify-between gap-3">
                <div className="flex items-center gap-3 overflow-hidden">
                  <div className="w-10 h-10 rounded-full bg-indigo-600 flex items-center justify-center text-white font-bold shrink-0">
                    {user.username.charAt(0).toUpperCase()}
                  </div>
                  <div className="overflow-hidden">
                    <p className="text-[10px] text-slate-400 font-bold uppercase tracking-widest">Active Profile</p>
                    <p className="font-bold text-slate-800 truncate text-sm sm:text-base">{user.username}</p>
                  </div>
                </div>
                <div className="px-2 py-1 bg-indigo-100 rounded-lg shrink-0">
                  <span className="text-[8px] font-bold text-indigo-600 uppercase tracking-widest">{currentPlan}</span>
                </div>
              </div>
              
              <div className="space-y-6">
                <SliderInput 
                  label="Initial Cash Balance" 
                  value={inputs.initialCash} 
                  onChange={(v) => setInputs(i => ({...i, initialCash: v}))}
                  min={5000} max={500000} step={5000} suffix="$"
                  currencyCode={selectedCurrency}
                  tooltip="The amount of liquid capital your business starts with on Day 1."
                />
                <SliderInput 
                  label="Monthly Sales Revenue" 
                  value={inputs.monthlySales} 
                  onChange={(v) => setInputs(i => ({...i, monthlySales: v}))}
                  min={10000} max={1000000} step={10000} suffix="$"
                  currencyCode={selectedCurrency}
                  tooltip="Your average monthly gross sales. The simulation adds random fluctuations to model market volatility."
                />
                <SliderInput 
                  label="Days Sales Outstanding (DSO)" 
                  value={inputs.dso} 
                  onChange={(v) => setInputs(i => ({...i, dso: v}))}
                  min={0} max={90} suffix=" days"
                  tooltip="The average number of days it takes to collect payment after a sale. High DSO traps cash in receivables."
                />
                <SliderInput 
                  label="Demand Uncertainty" 
                  value={inputs.demandUncertainty} 
                  onChange={(v) => setInputs(i => ({...i, demandUncertainty: v}))}
                  min={0} max={100} suffix="%"
                  tooltip="The degree of randomness in daily sales. 20% means sales can swing +/- 20% from the baseline."
                />
                <SliderInput 
                  label="Supply Chain Inflation" 
                  value={inputs.inflation} 
                  onChange={(v) => setInputs(i => ({...i, inflation: v}))}
                  min={0} max={50} suffix="%"
                  tooltip="The expected increase in the cost of replacing sold inventory. High inflation erodes cash during restocking."
                />
                <SliderInput 
                  label="Fixed Monthly Costs" 
                  value={inputs.fixedCosts} 
                  onChange={(v) => setInputs(i => ({...i, fixedCosts: v}))}
                  min={1000} max={200000} step={1000} suffix="$"
                  currencyCode={selectedCurrency}
                  tooltip="Rent, salaries, and other overheads that must be paid regardless of sales volume."
                />
                <SliderInput 
                  label="Gross Margin" 
                  value={inputs.grossMargin} 
                  onChange={(v) => setInputs(i => ({...i, grossMargin: v}))}
                  min={5} max={80} suffix="%"
                  tooltip="The percentage of revenue remaining after direct costs (COGS). Higher margins provide a better safety net."
                />
              </div>

              <div className="mt-8 space-y-4">
                <button 
                  onClick={handleSaveScenario}
                  disabled={!results}
                  className="w-full py-3 px-4 bg-slate-100 hover:bg-slate-200 disabled:opacity-50 text-slate-700 rounded-xl text-sm font-bold transition-all flex items-center justify-center gap-2"
                >
                  <Package size={16} />
                  Save Current Scenario
                </button>

                {savedScenario && (
                <div className="p-4 bg-indigo-50 rounded-2xl border border-indigo-100">
                  <h4 className="text-xs font-bold text-indigo-600 uppercase tracking-widest mb-3">Scenario Comparison</h4>
                  <div className="space-y-2">
                    <div className="flex justify-between text-[10px] font-bold text-slate-400 uppercase">
                      <span>Metric</span>
                      <span>Saved</span>
                      <span>Current</span>
                    </div>
                    <div className="h-px bg-indigo-100" />
                    <div className="flex justify-between text-xs">
                      <span className="text-slate-500">Risk</span>
                      <span className="font-bold text-slate-700">{savedScenario.results.probabilityOfCrisis.toFixed(1)}%</span>
                      <span className={cn("font-bold", results && results.probabilityOfCrisis < savedScenario.results.probabilityOfCrisis ? "text-emerald-600" : "text-rose-600")}>
                        {results?.probabilityOfCrisis.toFixed(1)}%
                      </span>
                    </div>
                    <div className="flex justify-between text-xs">
                      <span className="text-slate-500">Cash</span>
                      <span className="font-bold text-slate-700">{formatCurrency(savedScenario.results.medianFinalBalance, selectedCurrency)}</span>
                      <span className="font-bold text-slate-700">{results ? formatCurrency(results.medianFinalBalance, selectedCurrency) : '-'}</span>
                    </div>
                    <div className="flex justify-between text-xs">
                      <span className="text-slate-500">Min Bal</span>
                      <span className="font-bold text-slate-700">{formatCurrency(savedScenario.results.minFinalBalance, selectedCurrency)}</span>
                      <span className="font-bold text-slate-700">{results ? formatCurrency(results.minFinalBalance, selectedCurrency) : '-'}</span>
                    </div>
                    <div className="flex justify-between text-xs">
                      <span className="text-slate-500">Buffer</span>
                      <span className="font-bold text-slate-700">{formatCurrency(savedScenario.results.requiredBuffer, selectedCurrency)}</span>
                      <span className={cn("font-bold", results && results.requiredBuffer < savedScenario.results.requiredBuffer ? "text-emerald-600" : "text-rose-600")}>
                        {results ? formatCurrency(results.requiredBuffer, selectedCurrency) : '-'}
                      </span>
                    </div>
                  </div>
                </div>
              )}
            </div>

            <div className="mt-8 p-4 bg-slate-50 rounded-2xl border border-slate-200">
              <div className="flex items-center justify-between mb-4">
                <div className="flex items-center gap-2">
                  <History className="text-slate-400" size={16} />
                  <h3 className="text-xs font-bold text-slate-500 uppercase tracking-widest">Saved Scenarios</h3>
                </div>
                <span className="text-[10px] bg-slate-200 text-slate-600 px-1.5 py-0.5 rounded-md font-bold">{savedScenarios.length}</span>
              </div>
              
              <div className="space-y-2 max-h-[300px] overflow-y-auto pr-1">
                {savedScenarios.length === 0 ? (
                  <div className="text-center py-6 border-2 border-dashed border-slate-200 rounded-xl">
                    <FolderOpen className="mx-auto text-slate-300 mb-2" size={24} />
                    <p className="text-[10px] text-slate-400 font-medium">No saved scenarios yet</p>
                  </div>
                ) : (
                  savedScenarios.map((s, i) => (
                    <div key={i} className="group bg-white p-3 rounded-xl border border-slate-200 hover:border-indigo-200 hover:shadow-sm transition-all">
                      <div className="flex items-center justify-between mb-1">
                        <p className="text-xs font-bold text-slate-700 truncate max-w-[140px]">{s.name}</p>
                        <div className="flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
                          <button 
                            onClick={() => handleLoadScenario(s)}
                            className="p-1 hover:bg-indigo-50 text-indigo-600 rounded-md transition-colors"
                            title="Load Scenario"
                          >
                            <RefreshCw size={12} />
                          </button>
                          <button 
                            onClick={() => handleDeleteScenario(i)}
                            className="p-1 hover:bg-rose-50 text-rose-600 rounded-md transition-colors"
                            title="Delete Scenario"
                          >
                            <Trash2 size={12} />
                          </button>
                        </div>
                      </div>
                      <div className="flex items-center justify-between text-[10px] text-slate-400">
                        <span>{s.results.probabilityOfCrisis.toFixed(1)}% Risk</span>
                        <span>{formatCurrency(s.inputs.initialCash, selectedCurrency)}</span>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>

            <div className="mt-8 p-4 bg-indigo-600 rounded-2xl border border-indigo-500 shadow-lg shadow-indigo-200">
              <div className="flex items-center gap-3 mb-3">
                <div className="bg-white/20 p-2 rounded-lg">
                  <Sparkles size={18} className="text-white" />
                </div>
                <h3 className="font-bold text-white text-sm">Upgrade to Pro</h3>
              </div>
              <p className="text-indigo-100 text-[10px] leading-relaxed mb-4">
                Unlock unlimited PDF exports, sensitivity heatmaps, and advanced AI advisory.
              </p>
              <button 
                onClick={() => setShowProModal(true)}
                className="w-full py-2.5 bg-white text-indigo-600 rounded-xl text-xs font-bold hover:bg-indigo-50 transition-all shadow-sm"
              >
                View Plans
              </button>
            </div>

            <div className="mt-8 p-4 bg-slate-50 rounded-xl border border-slate-100">
              <div className="flex gap-3">
                <Info size={18} className="text-slate-400 shrink-0 mt-0.5" />
                <p className="text-xs text-slate-500 leading-relaxed">
                  The <strong>Three-Way Squeeze</strong> occurs when high DSO delays inflows, inflation raises inventory costs, and demand volatility creates stock imbalances.
                </p>
              </div>
              <button 
                onClick={handleLogout}
                className="w-full mt-8 flex items-center justify-center gap-2 py-3 px-4 bg-slate-100 hover:bg-rose-50 hover:text-rose-600 text-slate-600 rounded-xl text-sm font-bold transition-all border border-slate-200 hover:border-rose-100"
              >
                <X size={16} />
                Logout Session
              </button>
            </div>
            </div>
          </div>
        </aside>

        {/* Main Dashboard Area */}
        <section className="lg:col-span-8 space-y-6">
          {!results ? (
            <div className="h-[600px] flex flex-col items-center justify-center bg-white rounded-3xl border-2 border-dashed border-slate-200 p-12 text-center">
              <div className="bg-indigo-50 p-6 rounded-full mb-6">
                <RefreshCw size={48} className="text-indigo-600 opacity-20" />
              </div>
              <h3 className="text-xl font-bold text-slate-800 mb-2">Ready for Stress Test</h3>
              <p className="text-slate-500 max-w-md mx-auto mb-8">
                Adjust the parameters on the left to model your business environment, then run the simulation to see your liquidity risk profile.
              </p>
              <button 
                onClick={handleRunSimulation}
                className="bg-indigo-600 hover:bg-indigo-700 text-white px-8 py-3 rounded-2xl font-bold transition-all shadow-xl shadow-indigo-100"
              >
                Initialize 5,000 Iterations
              </button>
            </div>
          ) : (
            <AnimatePresence mode="wait">
              <motion.div 
                key="results"
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                className="space-y-6"
              >
                {/* Top Metrics */}
                <div className="flex items-center justify-between mb-4">
                  <h2 className="text-xl font-bold text-slate-800">Simulation Results</h2>
                  <button 
                    onClick={() => setShowSaveModal(true)}
                    className="flex items-center gap-2 px-4 py-2 bg-indigo-600 text-white rounded-xl text-xs font-bold hover:bg-indigo-700 transition-all shadow-lg shadow-indigo-100"
                  >
                    <Save size={14} />
                    Save Scenario
                  </button>
                </div>

                <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                  <MetricCard 
                    title="Insolvency Risk" 
                    value={`${results.probabilityOfCrisis.toFixed(1)}%`}
                    icon={AlertTriangle}
                    color={results.probabilityOfCrisis > 20 ? "bg-rose-500" : results.probabilityOfCrisis > 5 ? "bg-amber-500" : "bg-emerald-500"}
                    subtitle="Prob. of Cash < 0"
                    tooltip="The percentage of 5,000 simulations where your cash balance dropped below zero at any point."
                  />
                  <MetricCard 
                    title="Strategic Target" 
                    value={formatCurrency(results.requiredBuffer, selectedCurrency)}
                    icon={ShieldAlert}
                    color="bg-emerald-600"
                    subtitle="Buffer for 95% Survival"
                    tooltip="The minimum extra cash you should hold today to ensure a 95% chance of staying solvent over the next 90 days."
                  />
                  <MetricCard 
                    title="Median Final Cash" 
                    value={formatCurrency(results.medianFinalBalance, selectedCurrency)}
                    icon={DollarSign}
                    color="bg-indigo-500"
                    subtitle="90-Day Projection"
                    tooltip="The middle outcome of all simulations. Half of the results were better than this, half were worse."
                  />
                  <MetricCard 
                    title="Avg. Daily Burn" 
                    value={formatCurrency((inputs.fixedCosts + (inputs.monthlySales * (1 - inputs.grossMargin/100) * (1 + inputs.inflation/100))) / 30, selectedCurrency)}
                    icon={TrendingDown}
                    color="bg-slate-700"
                    subtitle="Est. Outflows"
                    tooltip="The estimated daily cash outflow for fixed costs and inventory replacement."
                  />
                </div>

                {/* Main Content Grid */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                  {/* Chart Section */}
                  <div className="bg-white p-6 rounded-3xl border border-slate-200 shadow-sm">
                    <div className="flex items-center justify-between mb-8">
                      <div>
                        <div className="flex items-center">
                          <h3 className="text-lg font-bold text-slate-800">Outcome Distribution</h3>
                          <HelpTooltip text="Shows how often different final cash balances occurred. Red bars indicate scenarios where the business ended with negative cash." />
                        </div>
                        <p className="text-sm text-slate-500">Frequency of final cash balances</p>
                      </div>
                      <button 
                        onClick={handleExportPDF}
                        className="flex items-center gap-2 px-4 py-2 bg-indigo-50 text-indigo-600 rounded-xl text-xs font-bold hover:bg-indigo-100 transition-all border border-indigo-100"
                      >
                        <Download size={14} />
                        {exportsUsed >= 1 ? "Upgrade to Export" : "Generate Risk Report (PDF)"}
                      </button>
                    </div>

                    <div className="h-[250px] w-full">
                      <ResponsiveContainer width="100%" height="100%">
                        <BarChart data={results.histogramData}>
                          <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f1f5f9" />
                          <XAxis 
                            dataKey="bin" 
                            axisLine={false} 
                            tickLine={false} 
                            tick={{ fontSize: 10, fill: '#94a3b8' }}
                          />
                          <YAxis 
                            axisLine={false} 
                            tickLine={false} 
                            tick={{ fontSize: 10, fill: '#94a3b8' }}
                          />
                          <Tooltip cursor={{ fill: '#f8fafc' }} content={<CustomTooltip currencyCode={selectedCurrency} />} />
                          <Bar 
                            dataKey="count" 
                            radius={[4, 4, 0, 0]}
                            activeBar={{ fillOpacity: 0.8, stroke: '#4f46e5', strokeWidth: 1 }}
                          >
                            {results.histogramData.map((entry, index) => (
                              <Cell 
                                key={`cell-${index}`} 
                                fill={entry.isNegative ? '#fb7185' : '#6366f1'} 
                                className="transition-all duration-300 cursor-pointer"
                              />
                            ))}
                          </Bar>
                        </BarChart>
                      </ResponsiveContainer>
                    </div>
                  </div>

                  {/* Heatmap Section */}
                  <SensitivityHeatmap inputs={inputs} />
                </div>

                {/* Strategic Insights */}
                <div className="bg-slate-900 text-white p-8 rounded-3xl shadow-xl relative overflow-hidden">
                  <div className="absolute top-0 right-0 p-8 opacity-10">
                    <TrendingUp size={120} />
                  </div>
                  
                  <div className="relative z-10">
                    <h3 className="text-xl font-bold mb-6 flex items-center gap-2">
                      <ChevronRight className="text-indigo-400" />
                      Risk Exposure Summary
                      <HelpTooltip text="A data-driven breakdown of your primary risk factors based on the simulation results." />
                    </h3>
                    
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
                      <div className="space-y-4">
                        <div className="bg-white/5 p-5 rounded-2xl border border-white/10">
                          <h4 className="text-indigo-300 text-xs font-bold uppercase tracking-widest mb-3">The Squeeze Impact</h4>
                          <p className="text-sm text-slate-300 leading-relaxed">
                            {inputs.dso > 45 ? (
                              <>
                                <span className="text-rose-400 font-bold">Critical collection delay:</span> Your DSO of {inputs.dso} days means you are effectively providing interest-free loans to customers for over 6 weeks. 
                              </>
                            ) : (
                              <>
                                <span className="text-emerald-400 font-bold">Manageable receivables:</span> Your DSO of {inputs.dso} days is within healthy limits, but still requires monitoring.
                              </>
                            )}
                            {" "}
                            {inputs.inflation > 15 ? (
                              <>
                                With <span className="text-rose-400 font-bold">{inputs.inflation}% inflation</span>, your replacement inventory is becoming a "wealth destroyer"—you are selling old stock at prices that can't buy back the same volume of new stock.
                              </>
                            ) : (
                              <>
                                Combined with <span className="text-white font-bold">{inputs.inflation}% inflation</span>, your cost structure remains relatively stable for now.
                              </>
                            )}
                          </p>
                        </div>
                        <div className="bg-white/5 p-5 rounded-2xl border border-white/10">
                          <h4 className="text-indigo-300 text-xs font-bold uppercase tracking-widest mb-3">Strategic Target</h4>
                          <p className="text-sm text-slate-300 leading-relaxed">
                            Based on your current DSO and inflation, your business requires an additional <span className="text-emerald-400 font-bold">{formatCurrency(results.requiredBuffer, selectedCurrency)}</span> in cash reserves to maintain a 95% survival probability.
                          </p>
                        </div>
                      </div>

                      <div className="bg-indigo-600/20 p-6 rounded-2xl border border-indigo-500/30">
                        <h4 className="text-white font-bold mb-4 flex items-center gap-2">
                          <Package size={18} />
                          Actionable Mitigation Plan
                          <HelpTooltip text="Concrete steps you can take today to reduce your insolvency risk and improve cash flow." />
                        </h4>
                        <ul className="space-y-4">
                          {[
                            inputs.dso > 30 
                              ? `Implement invoice factoring or 2/10 net 30 discounts to pull forward ${formatCurrency(inputs.monthlySales * (inputs.dso/30) * 0.5, selectedCurrency)} in trapped cash.` 
                              : "Maintain current collection discipline; consider automated reminders to keep DSO below 30.",
                            inputs.inflation > 10 
                              ? `Execute a ${ (inputs.inflation / 2).toFixed(1) }% immediate price increase to protect gross margins against supply chain spikes.` 
                              : "Monitor supplier pricing monthly; current inflation doesn't require aggressive repricing.",
                            results.probabilityOfCrisis > 10 
                              ? `Convert ${formatCurrency(inputs.fixedCosts * 0.2, selectedCurrency)} of fixed costs into variable costs (e.g., 3PL instead of warehouse lease) to lower your break-even point.` 
                              : "Fixed cost structure is optimized for your current revenue scale.",
                            results.minFinalBalance < 0 
                              ? `Secure a ${formatCurrency(Math.abs(results.minFinalBalance * 0.5), selectedCurrency)} revolving line of credit now, while solvent, to bridge the identified 90-day liquidity gaps.` 
                              : "Liquidity buffer is sufficient; focus on reinvesting surplus cash into high-margin inventory."
                          ].map((rec, i) => (
                            <li key={i} className="flex items-start gap-3 text-sm text-slate-200">
                              <div className="w-5 h-5 rounded-full bg-indigo-500/40 flex items-center justify-center text-[10px] font-bold shrink-0 mt-0.5 border border-indigo-400/30">
                                {i + 1}
                              </div>
                              <span className="leading-snug">{rec}</span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    </div>
                  </div>
                </div>
              </motion.div>
            </AnimatePresence>
          )}
        </section>
      </main>

      <ChatBot inputs={inputs} results={results} selectedCurrency={selectedCurrency} />

      {/* Save Scenario Modal */}
      <AnimatePresence>
        {showSaveModal && (
          <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm">
            <motion.div
              initial={{ opacity: 0, scale: 0.9, y: 20 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.9, y: 20 }}
              className="bg-white rounded-[2rem] shadow-2xl max-w-md w-full p-8"
            >
              <div className="flex justify-between items-center mb-6">
                <h2 className="text-2xl font-bold text-slate-800">Save Scenario</h2>
                <button onClick={() => setShowSaveModal(false)} className="text-slate-400 hover:text-slate-600">
                  <X size={24} />
                </button>
              </div>
              
              <p className="text-slate-500 text-sm mb-6">
                Give this simulation scenario a name so you can easily identify and load it later.
              </p>
              
              <div className="space-y-4 mb-8">
                <div>
                  <label className="block text-[10px] font-bold text-slate-400 uppercase tracking-widest mb-2 ml-1">Scenario Name</label>
                  <input 
                    type="text" 
                    autoFocus
                    className="w-full px-5 py-4 bg-slate-50 border border-slate-200 rounded-2xl focus:ring-2 focus:ring-indigo-500 focus:border-transparent outline-none transition-all text-slate-800 placeholder:text-slate-300"
                    placeholder="e.g., Q3 Aggressive Growth"
                    value={scenarioName}
                    onChange={e => setScenarioName(e.target.value)}
                    onKeyDown={e => e.key === 'Enter' && handleSaveScenario()}
                  />
                </div>
              </div>
              
              <div className="flex gap-3">
                <button 
                  onClick={() => setShowSaveModal(false)}
                  className="flex-1 py-4 bg-slate-100 text-slate-600 rounded-2xl font-bold hover:bg-slate-200 transition-all"
                >
                  Cancel
                </button>
                <button 
                  onClick={handleSaveScenario}
                  disabled={!scenarioName.trim()}
                  className="flex-1 py-4 bg-indigo-600 text-white rounded-2xl font-bold hover:bg-indigo-700 disabled:bg-indigo-400 transition-all shadow-xl shadow-indigo-100"
                >
                  Save Scenario
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Pricing Modal */}
      <AnimatePresence>
        {showProModal && (
          <div className="fixed inset-0 z-[100] flex sm:items-center items-start justify-center sm:p-4 p-0 bg-slate-900/60 backdrop-blur-sm overflow-y-auto">
            <motion.div
              initial={{ opacity: 0, scale: 0.9, y: 20 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.9, y: 20 }}
              className="bg-white sm:rounded-[2rem] rounded-none shadow-2xl max-w-5xl w-full sm:my-8 my-0 min-h-screen sm:min-h-0 flex flex-col relative"
            >
              {/* Modal Header */}
              <div className="p-6 sm:p-8 pb-0 flex flex-col sm:flex-row justify-between items-start gap-4 sticky top-0 bg-white z-20 sm:relative sm:z-auto border-b border-slate-50 sm:border-none">
                <div className="max-w-md pr-12 sm:pr-0">
                  <h2 className="text-xl sm:text-3xl font-bold text-slate-800 mb-1 sm:mb-2">Choose Your Plan</h2>
                  <p className="text-slate-500 text-xs sm:text-sm">
                    Accessible insights for every e-commerce entrepreneur. Upgrade to unlock deeper analysis and unlimited reports.
                  </p>
                </div>
                <button 
                  onClick={() => setShowProModal(false)}
                  className="absolute top-6 right-6 p-2 hover:bg-slate-100 rounded-full transition-colors text-slate-400 z-30"
                >
                  <X size={24} />
                </button>
              </div>

              {/* Pricing Grid */}
              <div className="p-6 sm:p-8 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
                {/* Starter Tier */}
                <div className={cn(
                  "p-6 sm:p-8 rounded-3xl border flex flex-col relative transition-all",
                  currentPlan === 'Starter' ? "bg-indigo-50/50 border-indigo-200 shadow-sm" : "bg-slate-50 border-slate-200"
                )}>
                  {currentPlan === 'Starter' && (
                    <div className="absolute -top-3 left-6 bg-indigo-600 text-white text-[8px] font-bold uppercase tracking-widest px-3 py-1 rounded-full shadow-lg">
                      Your Current Plan
                    </div>
                  )}
                  <div className="mb-6">
                    <h3 className="text-lg font-bold text-slate-800 mb-1">Starter</h3>
                    <div className="flex items-baseline gap-1">
                      <span className="text-3xl font-bold text-slate-900">{formatCurrency(0, selectedCurrency)}</span>
                      <span className="text-slate-500 text-sm">/mo</span>
                    </div>
                  </div>
                  <ul className="space-y-3 sm:space-y-4 mb-8 flex-1">
                    {[
                      "1 PDF Export / month",
                      "Basic Simulation Engine",
                      "Community Support",
                      "Standard Dashboards"
                    ].map((f, i) => (
                      <li key={i} className="flex items-center gap-3 text-xs sm:text-sm text-slate-600">
                        <ChevronRight size={14} className="text-slate-400" />
                        {f}
                      </li>
                    ))}
                  </ul>
                  <button 
                    disabled={currentPlan === 'Starter'}
                    onClick={() => setShowProModal(false)}
                    className={cn(
                      "w-full py-3 px-6 rounded-2xl font-bold transition-all",
                      currentPlan === 'Starter' 
                        ? "bg-white border border-slate-200 text-slate-400 cursor-default" 
                        : "bg-white border border-slate-200 text-slate-600 hover:bg-slate-100"
                    )}
                  >
                    {currentPlan === 'Starter' ? 'Active' : 'Downgrade'}
                  </button>
                </div>

                {/* Growth Tier (Most Popular) */}
                <div className={cn(
                  "p-6 sm:p-8 rounded-3xl border-2 flex flex-col relative transition-all",
                  currentPlan === 'Growth' ? "bg-indigo-50/50 border-indigo-600 shadow-xl shadow-indigo-100" : "bg-white border-indigo-600 shadow-xl shadow-indigo-100"
                )}>
                  <div className="absolute -top-4 left-1/2 -translate-x-1/2 bg-indigo-600 text-white text-[10px] font-bold uppercase tracking-widest px-4 py-1.5 rounded-full shadow-lg">
                    {currentPlan === 'Growth' ? 'Your Current Plan' : 'Most Popular'}
                  </div>
                  <div className="mb-6">
                    <h3 className="text-lg font-bold text-slate-800 mb-1">Growth</h3>
                    <div className="flex items-baseline gap-1">
                      <span className="text-3xl font-bold text-slate-900">{formatCurrency(9.99, selectedCurrency)}</span>
                      <span className="text-slate-500 text-sm">/mo</span>
                    </div>
                  </div>
                  <ul className="space-y-3 sm:space-y-4 mb-8 flex-1">
                    {[
                      "Unlimited PDF Exports",
                      "Sensitivity Heatmaps",
                      "Advanced Scenario Saving",
                      "AI Advisor Access",
                      "Email Support"
                    ].map((f, i) => (
                      <li key={i} className="flex items-center gap-3 text-xs sm:text-sm text-slate-700">
                        <ChevronRight size={14} className="text-indigo-600" />
                        {f}
                      </li>
                    ))}
                  </ul>
                  <button 
                    disabled={currentPlan === 'Growth'}
                    onClick={() => setShowProModal(false)}
                    className={cn(
                      "w-full py-4 px-6 rounded-2xl font-bold transition-all shadow-lg",
                      currentPlan === 'Growth'
                        ? "bg-indigo-100 text-indigo-400 cursor-default shadow-none"
                        : "bg-indigo-600 text-white hover:bg-indigo-700 shadow-indigo-200"
                    )}
                  >
                    {currentPlan === 'Growth' ? 'Active' : (exportsUsed >= 1 ? "Start 7-Day Free Trial" : "Upgrade to Growth")}
                  </button>
                </div>

                {/* Agency Tier */}
                <div className={cn(
                  "p-6 sm:p-8 rounded-3xl flex flex-col relative transition-all",
                  currentPlan === 'Agency' ? "bg-slate-800 border-2 border-indigo-400 text-white" : "bg-slate-900 text-white"
                )}>
                  {currentPlan === 'Agency' && (
                    <div className="absolute -top-3 left-6 bg-indigo-500 text-white text-[8px] font-bold uppercase tracking-widest px-3 py-1 rounded-full shadow-lg">
                      Your Current Plan
                    </div>
                  )}
                  <div className="mb-6">
                    <h3 className="text-lg font-bold text-white mb-1">Agency</h3>
                    <div className="flex items-baseline gap-1">
                      <span className="text-3xl font-bold text-white">{formatCurrency(29.99, selectedCurrency)}</span>
                      <span className="text-slate-400 text-sm">/mo</span>
                    </div>
                  </div>
                  <ul className="space-y-3 sm:space-y-4 mb-8 flex-1">
                    {[
                      "Everything in Growth",
                      "Client-side White-labeling",
                      "Custom Branding",
                      "Priority AI Support",
                      "API Access (Beta)"
                    ].map((f, i) => (
                      <li key={i} className="flex items-center gap-3 text-xs sm:text-sm text-slate-300">
                        <ChevronRight size={14} className="text-indigo-400" />
                        {f}
                      </li>
                    ))}
                  </ul>
                  <button 
                    disabled={currentPlan === 'Agency'}
                    onClick={() => setShowProModal(false)}
                    className={cn(
                      "w-full py-3 px-6 rounded-2xl font-bold transition-all",
                      currentPlan === 'Agency'
                        ? "bg-white/5 text-slate-500 cursor-default"
                        : "bg-white/10 border border-white/20 text-white hover:bg-white/20"
                    )}
                  >
                    {currentPlan === 'Agency' ? 'Active' : 'Contact Sales'}
                  </button>
                </div>
              </div>

              <div className="p-8 bg-slate-50 border-t border-slate-100 text-center">
                <p className="text-[10px] text-slate-400 uppercase tracking-[0.2em] font-bold">
                  Accessible insights for every e-commerce entrepreneur
                </p>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Footer */}
      <footer className="max-w-7xl mx-auto px-4 py-12 border-t border-slate-200 mt-12">
        <div className="flex flex-col md:flex-row justify-between items-center gap-6">
          <div className="flex items-center gap-2 opacity-50">
            <LayoutDashboard size={16} />
            <span className="text-xs font-bold uppercase tracking-widest">LiquidityGuard Simulation Engine</span>
          </div>
          <div className="flex gap-8 text-xs text-slate-400 font-medium">
            <a href="#" className="hover:text-indigo-600 transition-colors">Documentation</a>
            <a href="#" className="hover:text-indigo-600 transition-colors">Methodology</a>
            <a href="#" className="hover:text-indigo-600 transition-colors">Privacy Policy</a>
          </div>
          <p className="text-[10px] text-slate-400 uppercase tracking-tighter">
            &copy; 2026 Financial Risk Modeling Systems. All rights reserved.
          </p>
        </div>
      </footer>
    </div>
  );
}
