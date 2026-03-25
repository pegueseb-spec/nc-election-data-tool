/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useMemo, useRef } from 'react';
import { 
  BarChart, 
  Bar, 
  Line,
  ComposedChart,
  XAxis, 
  YAxis, 
  CartesianGrid, 
  Tooltip, 
  Legend, 
  ResponsiveContainer,
  Cell,
  ReferenceLine
} from 'recharts';
import JSZip from 'jszip';
import Papa from 'papaparse';
import { 
  Download, 
  Loader2, 
  AlertCircle, 
  ChevronRight, 
  Filter,
  BarChart3,
  Table as TableIcon,
  LayoutGrid,
  ExternalLink,
  Info,
  TrendingUp,
  TrendingDown
} from 'lucide-react';
import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';

// --- Utilities ---
function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

function clampPercent(value: number) {
  return Math.max(0, Math.min(100, value));
}

// --- Constants ---
const TARGET_COUNTIES = ['ANSON', 'UNION', 'RICHMOND', 'ROBESON', 'HOKE', 'SCOTLAND', 'MOORE'];

const ELECTION_DATES = [
  { date: '2015-11-03', label: '2015 Odd Year (Municipal)', type: 'Odd' },
  { date: '2016-11-08', label: '2016 Even Year (General)', type: 'Even' },
  { date: '2017-11-07', label: '2017 Odd Year (Municipal)', type: 'Odd' },
  { date: '2018-11-06', label: '2018 Even Year (General)', type: 'Even' },
  { date: '2019-11-05', label: '2019 Odd Year (Municipal)', type: 'Odd' },
  { date: '2020-11-03', label: '2020 Even Year (General)', type: 'Even' },
  { date: '2021-11-02', label: '2021 Odd Year (Municipal)', type: 'Odd' },
  { date: '2022-11-08', label: '2022 Even Year (General)', type: 'Even' },
  { date: '2023-11-07', label: '2023 Odd Year (Municipal)', type: 'Odd' },
  { date: '2024-11-05', label: '2024 Even Year (General)', type: 'Even' },
  { date: '2025-11-04', label: '2025 Odd Year (Municipal)', type: 'Odd' },
];

const RACE_MAP: Record<string, string> = {
  'W': 'White',
  'WHITE': 'White',
  'B': 'Black or African American',
  'BLACK': 'Black or African American',
  'I': 'American Indian or Alaska Native',
  'INDIAN': 'American Indian or Alaska Native',
  'A': 'Asian',
  'ASIAN': 'Asian',
  'M': 'Two or More Races',
  'MULTI': 'Two or More Races',
  'H': 'Hispanic or Latino',
  'HL': 'Hispanic or Latino',
  'HISPANIC': 'Hispanic or Latino',
  'P': 'Native Hawaiian or Pacific Islander',
  'O': 'Other',
  'OTHER': 'Other',
  'U': 'Undesignated',
  'UNDESIGNATED': 'Undesignated',
  'UN': 'Undesignated',
  'NL': 'Not Hispanic or Latino',
};

const ETHNIC_MAP: Record<string, string> = {
  'HL': 'Hispanic or Latino',
  'HISPANIC': 'Hispanic or Latino',
  'NL': 'Not Hispanic or Latino',
  'NOT HISPANIC': 'Not Hispanic or Latino',
  'UN': 'Undesignated',
  'UNDESIGNATED': 'Undesignated',
};

// --- Types ---
interface StatsRow {
  county_desc: string;
  race_code: string;
  voter_count: string;
}

interface ProcessedData {
  race: string;
  historyCount: number;
  regCount: number;
  turnout: number;
}

interface DetailedData {
  race: string;
  ethnicity: string;
  historyCount: number;
  regCount: number;
  turnout: number;
}

let historicalFetchStarted = false;

// --- Components ---

export default function App() {
  const [selectedYear, setSelectedYear] = useState(ELECTION_DATES[ELECTION_DATES.length - 2].date); // Default to 2024
  const [selectedCounties, setSelectedCounties] = useState<string[]>(TARGET_COUNTIES);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [data, setData] = useState<ProcessedData[]>([]);
  const [detailedData, setDetailedData] = useState<DetailedData[]>([]);
  const [rawHistoryData, setRawHistoryData] = useState<any[]>([]);
  const [rawVoterData, setRawVoterData] = useState<any[]>([]);
  const [view, setView] = useState<'chart' | 'table' | 'side-by-side' | 'detailed'>('chart');
  const [trendFilter, setTrendFilter] = useState<'All' | 'Even' | 'Odd'>('All');
  const [historicalTrends, setHistoricalTrends] = useState<Record<string, { year: string, turnout: number, type: string, voters: number, registration: number }[]>>({});
  const [loadingHistory, setLoadingHistory] = useState(false);
  const latestDataRequestId = useRef(0);
  const inFlightYearRef = useRef<string | null>(null);

  const electionInfo = useMemo(() => 
    ELECTION_DATES.find(d => d.date === selectedYear), 
    [selectedYear]
  );

  const totals = useMemo(() => {
    const h = data.reduce((acc, curr) => acc + curr.historyCount, 0);
    const r = data.reduce((acc, curr) => acc + curr.regCount, 0);
    return {
      history: h,
      registration: r,
      turnout: r > 0 ? (h / r) * 100 : 0
    };
  }, [data]);

  const countyData = useMemo(() => {
    if (rawHistoryData.length === 0 || rawVoterData.length === 0) return [];

    const findKey = (row: any, target: string) => {
      return Object.keys(row).find(k => {
        const cleanKey = k.replace(/^\uFEFF/, '').trim().toLowerCase();
        return cleanKey === target.toLowerCase() || cleanKey.includes(target.toLowerCase());
      });
    };

    const hCountyKey = findKey(rawHistoryData[0], 'county_desc') || findKey(rawHistoryData[0], 'county');
    const hCountKey = findKey(rawHistoryData[0], 'voter_count') || findKey(rawHistoryData[0], 'total_voters') || findKey(rawHistoryData[0], 'count');
    
    const vCountyKey = findKey(rawVoterData[0], 'county_desc') || findKey(rawVoterData[0], 'county');
    const vCountKey = findKey(rawVoterData[0], 'voter_count') || findKey(rawVoterData[0], 'total_voters') || findKey(rawVoterData[0], 'count');

    if (!hCountyKey || !hCountKey || !vCountyKey || !vCountKey) return [];

    const hByCounty: Record<string, number> = {};
    rawHistoryData.forEach(row => {
      const rawCounty = row[hCountyKey];
      if (!rawCounty) return;
      const county = rawCounty.trim().toUpperCase();
      if (selectedCounties.includes(county)) {
        const count = parseInt(String(row[hCountKey]).replace(/,/g, '')) || 0;
        hByCounty[county] = (hByCounty[county] || 0) + count;
      }
    });

    const vByCounty: Record<string, number> = {};
    rawVoterData.forEach(row => {
      const rawCounty = row[vCountyKey];
      if (!rawCounty) return;
      const county = rawCounty.trim().toUpperCase();
      if (selectedCounties.includes(county)) {
        const count = parseInt(String(row[vCountKey]).replace(/,/g, '')) || 0;
        vByCounty[county] = (vByCounty[county] || 0) + count;
      }
    });

    return selectedCounties.map(county => {
      const h = hByCounty[county] || 0;
      const v = vByCounty[county] || 0;
      return {
        county,
        historyCount: h,
        regCount: v,
        turnout: v > 0 ? (h / v) * 100 : 0
      };
    }).sort((a, b) => b.turnout - a.turnout);
  }, [rawHistoryData, rawVoterData, selectedCounties]);

  const fetchData = async () => {
    if (inFlightYearRef.current === selectedYear) return;
    inFlightYearRef.current = selectedYear;
    const requestId = ++latestDataRequestId.current;

    setLoading(true);
    setError(null);
    try {
      const dateParts = selectedYear.split('-');
      const yyyy = dateParts[0];
      const mm = dateParts[1];
      const dd = dateParts[2];
      const yyyymmdd = `${yyyy}${mm}${dd}`;
      const baseUrl = `https://dl.ncsbe.gov/ENRS/${yyyy}_${mm}_${dd}/`;
      
      const historyUrl = `${baseUrl}history_stats_${yyyymmdd}.zip`;
      const voterUrl = `${baseUrl}voter_stats_${yyyymmdd}.zip`;

      // Fetch through proxy
      const [historyRes, voterRes] = await Promise.all([
        fetch(`/api/proxy-ncsbe?url=${encodeURIComponent(historyUrl)}`),
        fetch(`/api/proxy-ncsbe?url=${encodeURIComponent(voterUrl)}`)
      ]);

      if (!historyRes.ok || !voterRes.ok) {
        throw new Error(`Failed to fetch data from NCSBE. Status: ${historyRes.status}/${voterRes.status}`);
      }

      const historyBlob = await historyRes.blob();
      const voterBlob = await voterRes.blob();

      // Unzip and Parse
      const processZip = async (blob: Blob, pattern: string) => {
        const zip = await JSZip.loadAsync(blob);
        
        // Find the file by pattern rather than exact name
        const fileName = Object.keys(zip.files).find(name => 
          name.toLowerCase().includes(pattern.toLowerCase()) && 
          name.toLowerCase().endsWith('.txt')
        );

        if (!fileName) {
          const availableFiles = Object.keys(zip.files).join(', ');
          throw new Error(`No file matching "${pattern}" found in zip. Available: ${availableFiles}`);
        }

        const file = zip.file(fileName);
        if (!file) throw new Error(`Could not access file ${fileName} in zip`);

        const content = await file.async('string');
        const results = Papa.parse<any>(content, { 
          header: true, 
          skipEmptyLines: true,
          delimiter: '\t' 
        });
        
        if (results.errors.length > 0) {
          console.warn('Parsing errors:', results.errors);
        }
        
        return results.data;
      };

      const history = await processZip(historyBlob, 'history_stats');
      const voter = await processZip(voterBlob, 'voter_stats');

      if (requestId === latestDataRequestId.current) {
        setRawHistoryData(history);
        setRawVoterData(voter);
      }
    } catch (err: any) {
      console.error(err);
      if (requestId === latestDataRequestId.current) {
        setError(err.message || 'An unexpected error occurred while processing data.');
      }
    } finally {
      if (requestId === latestDataRequestId.current) {
        setLoading(false);
      }
      if (inFlightYearRef.current === selectedYear) {
        inFlightYearRef.current = null;
      }
    }
  };

  const fetchHistoricalData = async () => {
    if (loadingHistory) return;
    setLoadingHistory(true);
    
    const trends: Record<string, { year: string, turnout: number, type: string, voters: number, registration: number }[]> = {};
    TARGET_COUNTIES.forEach(c => trends[c] = []);

    // Process years sequentially to avoid overwhelming the proxy/browser
    for (const election of ELECTION_DATES) {
      try {
        const dateParts = election.date.split('-');
        const yyyy = dateParts[0];
        const mm = dateParts[1];
        const dd = dateParts[2];
        const yyyymmdd = `${yyyy}${mm}${dd}`;
        const baseUrl = `https://dl.ncsbe.gov/ENRS/${yyyy}_${mm}_${dd}/`;
        
        const historyUrl = `${baseUrl}history_stats_${yyyymmdd}.zip`;
        const voterUrl = `${baseUrl}voter_stats_${yyyymmdd}.zip`;

        const [historyRes, voterRes] = await Promise.all([
          fetch(`/api/proxy-ncsbe?url=${encodeURIComponent(historyUrl)}`),
          fetch(`/api/proxy-ncsbe?url=${encodeURIComponent(voterUrl)}`)
        ]);

        if (!historyRes.ok || !voterRes.ok) continue;

        const historyBlob = await historyRes.blob();
        const voterBlob = await voterRes.blob();

        const processZip = async (blob: Blob, pattern: string) => {
          const zip = await JSZip.loadAsync(blob);
          const fileName = Object.keys(zip.files).find(name => 
            name.toLowerCase().includes(pattern.toLowerCase()) && 
            name.toLowerCase().endsWith('.txt')
          );
          if (!fileName) return [];
          const file = zip.file(fileName);
          if (!file) return [];
          const content = await file.async('string');
          return Papa.parse<any>(content, { header: true, skipEmptyLines: true, delimiter: '\t' }).data;
        };

        const history = await processZip(historyBlob, 'history_stats');
        const voter = await processZip(voterBlob, 'voter_stats');

        // Calculate turnout per county for this year
        const findKey = (row: any, target: string) => {
          if (!row) return undefined;
          return Object.keys(row).find(k => {
            const cleanKey = k.replace(/^\uFEFF/, '').trim().toLowerCase();
            return cleanKey === target.toLowerCase() || cleanKey.includes(target.toLowerCase());
          });
        };

        const hCountyKey = findKey(history[0], 'county_desc') || findKey(history[0], 'county');
        const hCountKey = findKey(history[0], 'voter_count') || findKey(history[0], 'total_voters');
        const vCountyKey = findKey(voter[0], 'county_desc') || findKey(voter[0], 'county');
        const vCountKey = findKey(voter[0], 'voter_count') || findKey(voter[0], 'total_voters');

        if (hCountyKey && hCountKey && vCountyKey && vCountKey) {
          const hByCounty: Record<string, number> = {};
          history.forEach(row => {
            const county = row[hCountyKey]?.trim().toUpperCase();
            if (TARGET_COUNTIES.includes(county)) {
              hByCounty[county] = (hByCounty[county] || 0) + (parseInt(String(row[hCountKey]).replace(/,/g, '')) || 0);
            }
          });

          const vByCounty: Record<string, number> = {};
          voter.forEach(row => {
            const county = row[vCountyKey]?.trim().toUpperCase();
            if (TARGET_COUNTIES.includes(county)) {
              vByCounty[county] = (vByCounty[county] || 0) + (parseInt(String(row[vCountKey]).replace(/,/g, '')) || 0);
            }
          });

          TARGET_COUNTIES.forEach(county => {
            const h = hByCounty[county] || 0;
            const v = vByCounty[county] || 0;
            if (v > 0) {
              trends[county].push({
                year: yyyy,
                turnout: (h / v) * 100,
                type: election.type,
                voters: h,
                registration: v
              });
            }
          });
          
          // Update state incrementally so user sees progress
          setHistoricalTrends({ ...trends });
        }
      } catch (e) {
        console.warn(`Failed to fetch history for ${election.date}`, e);
      }
    }
    setLoadingHistory(false);
  };

  // Aggregate logic
  useEffect(() => {
    if (rawHistoryData.length === 0 || rawVoterData.length === 0) return;

    const aggregate = (rows: any[]) => {
      const counts: Record<string, number> = {};
      const detailedCounts: Record<string, number> = {};
      let matchCount = 0;
      
      if (rows.length === 0) return { counts, detailedCounts };

      // Find actual column names (handling potential BOM or case differences)
      const findKey = (row: any, target: string) => {
        return Object.keys(row).find(k => {
          const cleanKey = k.replace(/^\uFEFF/, '').trim().toLowerCase();
          return cleanKey === target.toLowerCase() || cleanKey.includes(target.toLowerCase());
        });
      };

      const countyKey = findKey(rows[0], 'county_desc') || findKey(rows[0], 'county');
      const raceKey = findKey(rows[0], 'race_code') || findKey(rows[0], 'race');
      const ethnicKey = findKey(rows[0], 'ethnic_code') || findKey(rows[0], 'ethnicity');
      const countKey = findKey(rows[0], 'voter_count') || findKey(rows[0], 'total_voters') || findKey(rows[0], 'count');

      if (!countyKey || !raceKey || !countKey) {
        console.warn('Missing columns in dataset. Found keys:', Object.keys(rows[0]));
        return { counts, detailedCounts };
      }

      rows.forEach(row => {
        const rawCounty = row[countyKey];
        if (!rawCounty) return;

        const county = rawCounty.trim().toUpperCase();
        if (selectedCounties.includes(county)) {
          matchCount++;
          const race = row[raceKey]?.trim() || 'U';
          const ethnic = ethnicKey ? row[ethnicKey]?.trim() || 'UN' : 'UN';
          
          // Standard aggregation (prioritizing Hispanic)
          let finalKey = race;
          if (ethnic === 'HL' || ethnic === 'HISPANIC' || race === 'H' || race === 'HISPANIC') {
            finalKey = 'H';
          }

          // Handle potential commas in numbers
          const countStr = String(row[countKey]).replace(/,/g, '');
          const count = parseInt(countStr) || 0;
          counts[finalKey] = (counts[finalKey] || 0) + count;

          // Detailed aggregation
          const detailedKey = `${race}|${ethnic}`;
          detailedCounts[detailedKey] = (detailedCounts[detailedKey] || 0) + count;
        }
      });
      console.log(`Matched ${matchCount} rows for selected counties`);
      return { counts, detailedCounts };
    };

    const history = aggregate(rawHistoryData);
    const voter = aggregate(rawVoterData);

    const historyCounts = history.counts;
    const voterCounts = voter.counts;
    const historyDetailed = history.detailedCounts;
    const voterDetailed = voter.detailedCounts;

    // Combine all found codes for standard view
    const allCodes = Array.from(new Set([...Object.keys(historyCounts), ...Object.keys(voterCounts)]));
    
    const combined: ProcessedData[] = allCodes.map(code => {
      const h = historyCounts[code] || 0;
      const v = voterCounts[code] || 0;
      return {
        race: RACE_MAP[code] || (code === '' ? 'Unknown' : `Other (${code})`),
        historyCount: h,
        regCount: v,
        turnout: v > 0 ? (h / v) * 100 : 0
      };
    })
    .filter(item => item.regCount > 0 || item.historyCount > 0)
    .sort((a, b) => b.turnout - a.turnout);

    // Combine all found codes for detailed view
    const allDetailedKeys = Array.from(new Set([...Object.keys(historyDetailed), ...Object.keys(voterDetailed)]));
    
    const detailedCombined: DetailedData[] = allDetailedKeys.map(key => {
      const [race, ethnic] = key.split('|');
      const h = historyDetailed[key] || 0;
      const v = voterDetailed[key] || 0;
      return {
        race: RACE_MAP[race] || (race === '' ? 'Unknown' : `Other (${race})`),
        ethnicity: ETHNIC_MAP[ethnic] || (ethnic === '' ? 'Unknown' : `Other (${ethnic})`),
        historyCount: h,
        regCount: v,
        turnout: v > 0 ? (h / v) * 100 : 0
      };
    })
    .filter(item => item.regCount > 0 || item.historyCount > 0)
    .sort((a, b) => b.turnout - a.turnout);

    setData(combined);
    setDetailedData(detailedCombined);
  }, [rawHistoryData, rawVoterData, selectedCounties]);

  useEffect(() => {
    fetchData();
  }, [selectedYear]);

  useEffect(() => {
    if (historicalFetchStarted) return;
    historicalFetchStarted = true;
    fetchHistoricalData();
  }, []);

  const downloadCSV = () => {
    const csv = Papa.unparse(data);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const link = document.createElement('a');
    const url = URL.createObjectURL(blob);
    link.setAttribute('href', url);
    link.setAttribute('download', `nc_turnout_${selectedYear}.csv`);
    link.style.visibility = 'hidden';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const toggleCounty = (county: string) => {
    setSelectedCounties(prev => 
      prev.includes(county) 
        ? prev.filter(c => c !== county) 
        : [...prev, county]
    );
  };

  return (
    <div className="min-h-screen bg-[#E4E3E0] text-[#141414] font-sans selection:bg-[#141414] selection:text-[#E4E3E0]">
      {/* Sidebar */}
      <aside className="fixed left-0 top-0 h-full w-72 border-r border-[#141414] bg-[#E4E3E0] z-20 overflow-y-auto">
        <div className="p-6 border-b border-[#141414]">
          <h1 className="font-serif italic text-2xl mb-1">NC Election</h1>
          <p className="text-[11px] uppercase tracking-wider opacity-50">Turnout Analyzer</p>
        </div>

        <div className="p-6 space-y-8">
          {/* Year Selection */}
          <section>
            <div className="flex items-center gap-2 mb-4">
              <Filter size={14} />
              <h2 className="text-[11px] uppercase font-bold tracking-widest">Election Cycle</h2>
            </div>
            <div className="space-y-1">
              {ELECTION_DATES.map((item) => (
                <button
                  key={item.date}
                  onClick={() => setSelectedYear(item.date)}
                  className={cn(
                    "w-full text-left px-3 py-2 text-sm transition-colors flex justify-between items-center group",
                    selectedYear === item.date 
                      ? "bg-[#141414] text-[#E4E3E0]" 
                      : "hover:bg-[#141414]/5"
                  )}
                >
                  <span>{item.label.split(' ')[0]}</span>
                  <span className={cn(
                    "text-[10px] px-1.5 py-0.5 border",
                    selectedYear === item.date ? "border-[#E4E3E0]/30" : "border-[#141414]/20"
                  )}>
                    {item.type}
                  </span>
                </button>
              ))}
            </div>
          </section>

          {/* County Selection */}
          <section>
            <div className="flex items-center justify-between mb-4">
              <div className="flex items-center gap-2">
                <ChevronRight size={14} />
                <h2 className="text-[11px] uppercase font-bold tracking-widest">Target Counties</h2>
              </div>
              <div className="flex gap-2">
                <button 
                  onClick={() => setSelectedCounties(TARGET_COUNTIES)}
                  className="text-[9px] uppercase font-bold opacity-40 hover:opacity-100 transition-opacity"
                >
                  All
                </button>
                <button 
                  onClick={() => setSelectedCounties([])}
                  className="text-[9px] uppercase font-bold opacity-40 hover:opacity-100 transition-opacity"
                >
                  None
                </button>
              </div>
            </div>
            <div className="space-y-1">
              {TARGET_COUNTIES.map((county) => (
                <label
                  key={county}
                  className="flex items-center gap-3 px-3 py-2 text-sm hover:bg-[#141414]/5 cursor-pointer group"
                >
                  <input
                    type="checkbox"
                    checked={selectedCounties.includes(county)}
                    onChange={() => toggleCounty(county)}
                    className="accent-[#141414]"
                  />
                  <span className={cn(
                    "transition-opacity",
                    !selectedCounties.includes(county) && "opacity-40"
                  )}>
                    {county}
                  </span>
                </label>
              ))}
            </div>
          </section>
        </div>
      </aside>

      {/* Main Content */}
      <main className="ml-72 p-10">
        {/* Header */}
        <header className="flex justify-between items-end mb-12 border-b border-[#141414] pb-8">
          <div>
            <div className="flex items-center gap-3 mb-2">
              <span className="bg-[#141414] text-[#E4E3E0] text-[10px] px-2 py-1 font-bold uppercase tracking-tighter">
                {selectedCounties.length === 1 ? 'County Analysis' : 'Master Comparison'}
              </span>
              <span className="text-[11px] font-mono opacity-50">
                {selectedCounties.length === 1 ? selectedCounties[0] : `${selectedCounties.length} Counties Selected`}
              </span>
            </div>
            <h2 className="text-5xl font-serif italic tracking-tight">
              {electionInfo?.label}
            </h2>
          </div>
          <div className="flex gap-12">
            <div className="text-right">
              <p className="text-[10px] uppercase font-bold opacity-40 mb-1">Total Turnout</p>
              <p className="text-4xl font-mono tracking-tighter">
                {totals.turnout.toFixed(1)}%
              </p>
            </div>
            <div className="text-right">
              <p className="text-[10px] uppercase font-bold opacity-40 mb-1">Voters / Reg</p>
              <p className="text-xl font-mono opacity-80">
                {totals.history.toLocaleString()} / {totals.registration.toLocaleString()}
              </p>
            </div>
          </div>
        </header>

        <div className="flex justify-between items-center mb-8">
          <div className="flex gap-4">
            <div className="flex border border-[#141414]">
              <button 
                onClick={() => setView('chart')}
                className={cn("p-2 transition-colors", view === 'chart' ? "bg-[#141414] text-[#E4E3E0]" : "hover:bg-[#141414]/5")}
                title="Master Chart"
              >
                <BarChart3 size={18} />
              </button>
              <button 
                onClick={() => setView('side-by-side')}
                className={cn("p-2 transition-colors border-l border-r border-[#141414]", view === 'side-by-side' ? "bg-[#141414] text-[#E4E3E0]" : "hover:bg-[#141414]/5")}
                title="Side-by-Side Comparison"
              >
                <LayoutGrid size={18} />
              </button>
              <button 
                onClick={() => setView('table')}
                className={cn("p-2 transition-colors border-l border-r border-[#141414]", view === 'table' ? "bg-[#141414] text-[#E4E3E0]" : "hover:bg-[#141414]/5")}
                title="Data Table"
              >
                <TableIcon size={18} />
              </button>
              <button 
                onClick={() => setView('detailed')}
                className={cn("p-2 transition-colors", view === 'detailed' ? "bg-[#141414] text-[#E4E3E0]" : "hover:bg-[#141414]/5")}
                title="Detailed Breakdown"
              >
                <Filter size={18} />
              </button>
            </div>
            <button 
              onClick={downloadCSV}
              disabled={loading || data.length === 0}
              className="flex items-center gap-2 bg-[#141414] text-[#E4E3E0] px-6 py-2 text-sm font-bold hover:opacity-90 disabled:opacity-30 transition-opacity"
            >
              <Download size={16} />
              Export CSV
            </button>
          </div>

          {view === 'side-by-side' && (
            <div className="flex items-center gap-4">
              <span className="text-[10px] uppercase font-bold opacity-40">Trend Filter:</span>
              <div className="flex border border-[#141414]">
                {(['All', 'Even', 'Odd'] as const).map((filter) => (
                  <button
                    key={filter}
                    onClick={() => setTrendFilter(filter)}
                    className={cn(
                      "px-3 py-1 text-[10px] uppercase font-bold transition-colors",
                      trendFilter === filter 
                        ? "bg-[#141414] text-[#E4E3E0]" 
                        : "hover:bg-[#141414]/5",
                      filter !== 'All' && "border-l border-[#141414]"
                    )}
                  >
                    {filter}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Content Area */}
        <div className="min-h-[500px] relative">
          {loading ? (
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-4 bg-[#E4E3E0]/80 z-10">
              <Loader2 className="animate-spin" size={40} />
              <p className="font-mono text-xs uppercase tracking-widest animate-pulse">Processing NCSBE Datasets...</p>
            </div>
          ) : error ? (
            <div className="p-12 border-2 border-dashed border-[#141414]/20 flex flex-col items-center text-center">
              <AlertCircle size={48} className="mb-4 opacity-20" />
              <h3 className="text-xl font-serif italic mb-2">Data Fetching Error</h3>
              <p className="max-w-md text-sm opacity-60 mb-6">{error}</p>
              <button 
                onClick={fetchData}
                className="border border-[#141414] px-6 py-2 text-xs font-bold uppercase hover:bg-[#141414] hover:text-[#E4E3E0] transition-colors"
              >
                Retry Connection
              </button>
            </div>
          ) : (
            <>
              {view === 'chart' ? (
                <div className="h-[500px] w-full bg-white/30 p-8 border border-[#141414]/10">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={data} layout="vertical" margin={{ left: 40, right: 40 }}>
                      <CartesianGrid strokeDasharray="3 3" horizontal={false} stroke="#141414" strokeOpacity={0.1} />
                      <XAxis 
                        type="number" 
                        domain={[0, 100]} 
                        tick={{ fontSize: 11, fontFamily: 'monospace' }} 
                        stroke="#141414"
                        label={{ value: 'Turnout %', position: 'bottom', offset: 0, fontSize: 10, fontFamily: 'monospace' }}
                      />
                      <YAxis 
                        dataKey="race" 
                        type="category" 
                        tick={{ fontSize: 11, fontFamily: 'Georgia', fontStyle: 'italic' }} 
                        width={180}
                        stroke="#141414"
                      />
                      <Tooltip 
                        cursor={{ fill: '#141414', fillOpacity: 0.05 }}
                        contentStyle={{ 
                          backgroundColor: '#141414', 
                          color: '#E4E3E0', 
                          border: 'none',
                          fontSize: '12px',
                          fontFamily: 'monospace'
                        }}
                        itemStyle={{ color: '#E4E3E0' }}
                      />
                      <Bar dataKey="turnout" fill="#141414" barSize={30}>
                        {data.map((entry, index) => (
                          <Cell key={`cell-${index}`} fillOpacity={0.7 + (entry.turnout / 100) * 0.3} />
                        ))}
                      </Bar>
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              ) : view === 'side-by-side' ? (
                <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-6">
                  {countyData.map((county) => (
                    <div key={county.county} className="bg-white/40 border border-[#141414]/10 p-6 flex flex-col justify-between hover:border-[#141414]/30 transition-colors group">
                      {(() => {
                        const countyTrends = (historicalTrends[county.county] || []).filter(t => 
                          trendFilter === 'All' || t.type === trendFilter
                        );
                        const avgTurnout = countyTrends.length > 0 
                          ? countyTrends.reduce((acc, curr) => acc + curr.turnout, 0) / countyTrends.length 
                          : 0;
                        
                        const regGrowth = countyTrends.length > 1 
                          ? ((countyTrends[countyTrends.length - 1].registration - countyTrends[0].registration) / countyTrends[0].registration) * 100 
                          : 0;
                        
                        return (
                          <div>
                            <div className="flex justify-between items-start mb-4">
                              <h3 className="font-serif italic text-xl">{county.county}</h3>
                              <div className="flex flex-col items-end">
                                <span className="font-mono text-xs bg-[#141414] text-[#E4E3E0] px-2 py-0.5">
                                  {county.turnout.toFixed(1)}%
                                </span>
                                <span className="text-[9px] uppercase font-bold opacity-30 mt-1">{selectedYear.split('-')[0]}</span>
                              </div>
                            </div>
                            
                            <div className="space-y-4">
                              {/* Current Stats */}
                              <div className="space-y-2">
                                <div className="flex justify-between items-end">
                                  <span className="text-[10px] uppercase font-bold opacity-40">Voters</span>
                                  <span className="font-mono text-sm">{county.historyCount.toLocaleString()}</span>
                                </div>
                                <progress
                                  className="turnout-progress turnout-progress--dark h-1.5"
                                  value={clampPercent(county.turnout)}
                                  max={100}
                                  aria-label={`${county.county} turnout percentage`}
                                />
                                <div className="flex justify-between items-end">
                                  <span className="text-[10px] uppercase font-bold opacity-40">Registration</span>
                                  <div className="flex flex-col items-end">
                                    <span className="font-mono text-sm">{county.regCount.toLocaleString()}</span>
                                    {regGrowth !== 0 && (
                                      <span className={cn(
                                        "text-[7px] font-bold uppercase",
                                        regGrowth > 0 ? "text-green-600" : "text-red-600"
                                      )}>
                                        {regGrowth > 0 ? '↑' : '↓'} {Math.abs(regGrowth).toFixed(1)}% vs 2015
                                      </span>
                                    )}
                                  </div>
                                </div>
                              </div>

                              {/* Historical Trend Chart */}
                              <div className="pt-4 border-t border-[#141414]/5">
                                <div className="flex justify-between items-center mb-3">
                                  <div className="flex flex-col">
                                    <span className="text-[10px] uppercase font-bold opacity-40">Historical Trend</span>
                                    {avgTurnout > 0 && (
                                      <span className="text-[8px] opacity-30">
                                        {trendFilter === 'All' ? 'Avg' : `${trendFilter} Avg`}: {avgTurnout.toFixed(1)}%
                                      </span>
                                    )}
                                    {regGrowth !== 0 && (
                                      <div className="flex items-center gap-1 ml-2">
                                        <span className={cn(
                                          "text-[8px] font-bold",
                                          regGrowth > 0 ? "text-green-600" : "text-red-600"
                                        )}>
                                          {regGrowth > 0 ? '+' : ''}{regGrowth.toFixed(1)}% Reg
                                        </span>
                                        {regGrowth > 10 && <TrendingUp size={8} className="text-green-600" />}
                                        {regGrowth < -5 && <TrendingDown size={8} className="text-red-600" />}
                                        {(regGrowth > 15 || regGrowth < -10) && (
                                          <span className="text-[7px] uppercase font-black bg-[#141414] text-[#E4E3E0] px-1 leading-tight">
                                            Significant
                                          </span>
                                        )}
                                      </div>
                                    )}
                                  </div>
                                  {loadingHistory && (
                                    <Loader2 size={10} className="animate-spin opacity-40" />
                                  )}
                                </div>
                                
                                <div className="h-24 w-full">
                                  {countyTrends.length > 0 ? (
                                    <ResponsiveContainer width="100%" height="100%">
                                      <ComposedChart data={countyTrends}>
                                        <CartesianGrid strokeDasharray="2 2" vertical={false} stroke="#141414" strokeOpacity={0.05} />
                                        <XAxis 
                                          dataKey="year" 
                                          hide 
                                        />
                                        <YAxis yAxisId="left" hide domain={[0, 100]} />
                                        <YAxis yAxisId="right" hide />
                                        <Tooltip 
                                          contentStyle={{ 
                                            backgroundColor: '#141414', 
                                            color: '#E4E3E0', 
                                            border: 'none',
                                            fontSize: '10px',
                                            fontFamily: 'monospace',
                                            padding: '8px'
                                          }}
                                          itemStyle={{ color: '#E4E3E0', padding: 0 }}
                                          labelStyle={{ display: 'none' }}
                                          cursor={{ fill: '#141414', fillOpacity: 0.05 }}
                                          content={({ active, payload }) => {
                                            if (active && payload && payload.length) {
                                              const data = payload[0].payload;
                                              return (
                                                <div className="bg-[#141414] text-[#E4E3E0] p-2 text-[10px] font-mono border border-[#E4E3E0]/20">
                                                  <div className="font-bold mb-1 border-b border-[#E4E3E0]/20 pb-1">
                                                    {data.year} {data.type}
                                                  </div>
                                                  <div className="flex justify-between gap-4">
                                                    <span className="opacity-60 uppercase">Turnout:</span>
                                                    <span>{data.turnout.toFixed(1)}%</span>
                                                  </div>
                                                  <div className="flex justify-between gap-4">
                                                    <span className="opacity-60 uppercase">Voters:</span>
                                                    <span>{data.voters.toLocaleString()}</span>
                                                  </div>
                                                  <div className="flex justify-between gap-4">
                                                    <span className="opacity-60 uppercase">Reg:</span>
                                                    <span>{data.registration.toLocaleString()}</span>
                                                  </div>
                                                </div>
                                              );
                                            }
                                            return null;
                                          }}
                                        />
                                        <ReferenceLine yAxisId="left" y={avgTurnout} stroke="#141414" strokeDasharray="3 3" strokeOpacity={0.2} />
                                        <Bar 
                                          yAxisId="left"
                                          dataKey="turnout" 
                                          fill="#141414" 
                                          radius={[2, 2, 0, 0]}
                                        >
                                          {countyTrends.map((entry, index) => (
                                            <Cell 
                                              key={`cell-${index}`} 
                                              fillOpacity={entry.type === 'Even' ? 0.8 : 0.3} 
                                              stroke={entry.year === selectedYear.split('-')[0] ? "#141414" : "none"}
                                              strokeWidth={2}
                                            />
                                          ))}
                                        </Bar>
                                        <Line 
                                          yAxisId="right"
                                          type="monotone" 
                                          dataKey="registration" 
                                          stroke="#141414" 
                                          strokeWidth={1} 
                                          strokeOpacity={0.4}
                                          dot={{ r: 1, fill: '#141414', fillOpacity: 0.4 }}
                                          activeDot={{ r: 3, fill: '#141414' }}
                                        />
                                      </ComposedChart>
                                    </ResponsiveContainer>
                                  ) : (
                                    <div className="h-full flex items-center justify-center border border-dashed border-[#141414]/10">
                                      <span className="text-[9px] uppercase font-bold opacity-20">
                                        {loadingHistory ? 'Loading Trend...' : 'No Trend Data'}
                                      </span>
                                    </div>
                                  )}
                                </div>
                                <div className="flex justify-between mt-1">
                                  <span className="text-[8px] font-mono opacity-30">
                                    {countyTrends.length > 0 ? countyTrends[0].year : '2015'}
                                  </span>
                                  <span className="text-[8px] font-mono opacity-30">
                                    {countyTrends.length > 0 ? countyTrends[countyTrends.length - 1].year : '2025'}
                                  </span>
                                </div>
                              </div>
                            </div>
                          </div>
                        );
                      })()}
                    </div>
                  ))}
                </div>
              ) : view === 'table' ? (
                <div className="border border-[#141414] overflow-hidden">
                  <div className="grid grid-cols-4 bg-[#141414] text-[#E4E3E0] text-[10px] uppercase font-bold tracking-widest p-4">
                    <div className="col-span-1">Race Category</div>
                    <div className="text-right">History Count</div>
                    <div className="text-right">Registration</div>
                    <div className="text-right">Turnout %</div>
                  </div>
                  <div className="divide-y divide-[#141414]/10">
                    {data.map((row) => (
                      <div key={row.race} className="grid grid-cols-4 p-4 text-sm hover:bg-[#141414]/5 transition-colors group">
                        <div className="font-serif italic">{row.race}</div>
                        <div className="text-right font-mono">{row.historyCount.toLocaleString()}</div>
                        <div className="text-right font-mono">{row.regCount.toLocaleString()}</div>
                        <div className="text-right font-mono font-bold">
                          {row.turnout.toFixed(2)}%
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              ) : (
                <div className="space-y-8 animate-in fade-in slide-in-from-bottom-4 duration-700">
                  <div className="border border-[#141414] p-8 bg-white/40">
                    <div className="flex justify-between items-center mb-8">
                      <h3 className="text-2xl font-serif italic">Race & Ethnicity Matrix</h3>
                      <div className="flex items-center gap-2 text-[10px] uppercase font-bold opacity-40">
                        <Info size={12} />
                        <span>Hispanic/Latino identification breakdown</span>
                      </div>
                    </div>

                    <div className="overflow-x-auto">
                      <table className="w-full text-left border-collapse">
                        <thead>
                          <tr className="border-b-2 border-[#141414]">
                            <th className="py-4 px-4 text-[10px] uppercase font-bold tracking-widest">Race</th>
                            <th className="py-4 px-4 text-[10px] uppercase font-bold tracking-widest">Ethnicity</th>
                            <th className="py-4 px-4 text-[10px] uppercase font-bold tracking-widest text-right">Voters</th>
                            <th className="py-4 px-4 text-[10px] uppercase font-bold tracking-widest text-right">Reg</th>
                            <th className="py-4 px-4 text-[10px] uppercase font-bold tracking-widest text-right">Turnout</th>
                            <th className="py-4 px-4 w-48"></th>
                          </tr>
                        </thead>
                        <tbody className="font-mono text-xs">
                          {detailedData.map((item) => (
                            <tr 
                              key={`${item.race}-${item.ethnicity}`}
                              className={cn(
                                "border-b border-[#141414]/10 hover:bg-[#141414]/5 transition-colors",
                                item.ethnicity === 'Hispanic or Latino' && "bg-orange-50/30"
                              )}
                            >
                              <td className="py-4 px-4 font-bold">{item.race}</td>
                              <td className="py-4 px-4">
                                <span className={cn(
                                  "px-2 py-0.5 rounded-full text-[9px] uppercase font-bold",
                                  item.ethnicity === 'Hispanic or Latino' ? "bg-orange-100 text-orange-800" : "bg-gray-100 text-gray-600"
                                )}>
                                  {item.ethnicity}
                                </span>
                              </td>
                              <td className="py-4 px-4 text-right">{item.historyCount.toLocaleString()}</td>
                              <td className="py-4 px-4 text-right opacity-60">{item.regCount.toLocaleString()}</td>
                              <td className="py-4 px-4 text-right font-bold">
                                {item.turnout.toFixed(1)}%
                              </td>
                              <td className="py-4 px-4">
                                <progress
                                  className={cn(
                                    "turnout-progress h-2 rounded-full",
                                    item.ethnicity === 'Hispanic or Latino' ? "turnout-progress--orange" : "turnout-progress--dark"
                                  )}
                                  value={clampPercent(item.turnout)}
                                  max={100}
                                  aria-label={`${item.race} ${item.ethnicity} turnout percentage`}
                                />
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
                    <div className="border border-[#141414] p-8 bg-white/40">
                      <h4 className="text-sm uppercase font-bold mb-6 opacity-40 tracking-widest">Hispanic/Latino Participation</h4>
                      <div className="space-y-6">
                        {detailedData
                          .filter(d => d.ethnicity === 'Hispanic or Latino')
                          .sort((a, b) => b.historyCount - a.historyCount)
                          .map(item => (
                            <div key={`summary-${item.race}`} className="space-y-2">
                              <div className="flex justify-between text-xs font-bold uppercase">
                                <span>{item.race}</span>
                                <span>{item.turnout.toFixed(1)}%</span>
                              </div>
                              <progress
                                className="turnout-progress turnout-progress--orange h-4"
                                value={clampPercent(item.turnout)}
                                max={100}
                                aria-label={`${item.race} Hispanic turnout percentage`}
                              />
                              <div className="flex justify-between text-[10px] opacity-60 font-mono">
                                <span>{item.historyCount.toLocaleString()} Voters</span>
                                <span>{item.regCount.toLocaleString()} Registered</span>
                              </div>
                            </div>
                          ))}
                      </div>
                    </div>

                    <div className="border border-[#141414] p-8 bg-white/40">
                      <h4 className="text-sm uppercase font-bold mb-6 opacity-40 tracking-widest">Non-Hispanic Participation</h4>
                      <div className="space-y-6">
                        {detailedData
                          .filter(d => d.ethnicity !== 'Hispanic or Latino')
                          .sort((a, b) => b.historyCount - a.historyCount)
                          .slice(0, 5)
                          .map(item => (
                            <div key={`summary-nh-${item.race}-${item.ethnicity}`} className="space-y-2">
                              <div className="flex justify-between text-xs font-bold uppercase">
                                <span>{item.race}</span>
                                <span>{item.turnout.toFixed(1)}%</span>
                              </div>
                              <progress
                                className="turnout-progress turnout-progress--dark turnout-progress--gray-track h-4"
                                value={clampPercent(item.turnout)}
                                max={100}
                                aria-label={`${item.race} non-hispanic turnout percentage`}
                              />
                              <div className="flex justify-between text-[10px] opacity-60 font-mono">
                                <span>{item.historyCount.toLocaleString()} Voters</span>
                                <span>{item.regCount.toLocaleString()} Registered</span>
                              </div>
                            </div>
                          ))}
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {/* Stats Summary */}
              <div className="grid grid-cols-3 gap-8 mt-12">
                <div className="p-6 border border-[#141414]/10 bg-white/20">
                  <p className="text-[10px] uppercase font-bold opacity-40 mb-1">Total Votes Cast</p>
                  <p className="text-3xl font-serif italic">
                    {data.reduce((acc, curr) => acc + curr.historyCount, 0).toLocaleString()}
                  </p>
                </div>
                <div className="p-6 border border-[#141414]/10 bg-white/20">
                  <p className="text-[10px] uppercase font-bold opacity-40 mb-1">Total Registered</p>
                  <p className="text-3xl font-serif italic">
                    {data.reduce((acc, curr) => acc + curr.regCount, 0).toLocaleString()}
                  </p>
                </div>
                <div className="p-6 border border-[#141414]/10 bg-white/20">
                  <p className="text-[10px] uppercase font-bold opacity-40 mb-1">Avg. Turnout</p>
                  <p className="text-3xl font-serif italic">
                    {totals.turnout.toFixed(2)}%
                  </p>
                </div>
              </div>
            </>
          )}
        </div>

        {/* Footer Verification */}
        <footer className="mt-24 pt-8 border-t border-[#141414]/10 flex justify-between items-start">
          <div className="flex gap-8">
            <div className="max-w-xs">
              <div className="flex items-center gap-2 mb-2 opacity-40">
                <Info size={12} />
                <span className="text-[10px] uppercase font-bold tracking-widest">Data Integrity</span>
              </div>
              <p className="text-[11px] leading-relaxed opacity-60">
                Turnout is calculated as (History Count / Registration Count) * 100. 
                "Undesignated" and "Other" codes are handled as separate categories per official records.
              </p>
            </div>
            <div>
              <div className="flex items-center gap-2 mb-2 opacity-40">
                <ExternalLink size={12} />
                <span className="text-[10px] uppercase font-bold tracking-widest">Source Verification</span>
              </div>
              <div className="space-y-1">
                <a 
                  href={`https://dl.ncsbe.gov/ENRS/${selectedYear.replace(/-/g, '_')}/history_stats_${selectedYear.replace(/-/g, '')}.zip`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="block text-[10px] font-mono hover:underline opacity-50 truncate max-w-sm"
                >
                  history_stats_{selectedYear.replace(/-/g, '')}.zip
                </a>
                <a 
                  href={`https://dl.ncsbe.gov/ENRS/${selectedYear.replace(/-/g, '_')}/voter_stats_${selectedYear.replace(/-/g, '')}.zip`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="block text-[10px] font-mono hover:underline opacity-50 truncate max-w-sm"
                >
                  voter_stats_{selectedYear.replace(/-/g, '')}.zip
                </a>
              </div>
            </div>
          </div>
          <div className="text-right">
            <p className="text-[10px] font-bold opacity-20">NCSBE AUTOMATED ANALYSIS TOOL</p>
            <p className="text-[9px] font-mono opacity-20">v1.0.0-PROTOTYPE</p>
          </div>
        </footer>
      </main>
    </div>
  );
}
