import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Activity,
  BarChart3,
  BookOpen,
  ClipboardList,
  FlaskConical,
  Menu,
  ShieldAlert,
  X,
} from 'lucide-react';
import type { BatchDetailPayload, GoldenEnvelopePayload, OverviewPayload } from './types';
import { GoldenBatchView } from './components/GoldenBatchView';
import { MultivariateSpcView } from './components/MultivariateSpcView';
import { CpvCapabilityView } from './components/CpvCapabilityView';
import { BatchRegistryView } from './components/BatchRegistryView';
import { MethodologyModal } from './components/MethodologyModal';

type TabId = 'golden' | 'mspc' | 'cpv' | 'registry';

const NAV_ITEMS: { id: TabId; label: string; subtitle: string; icon: React.ComponentType<{ className?: string }> }[] = [
  {
    id: 'golden',
    label: 'Golden Batch Monitor',
    subtitle: 'Live Replay & ±3σ Envelopes',
    icon: Activity,
  },
  {
    id: 'mspc',
    label: 'Multivariate SPC',
    subtitle: 'PCA T², SPE & Root Cause',
    icon: ShieldAlert,
  },
  {
    id: 'cpv',
    label: 'Stage 3 CPV & APQR',
    subtitle: 'Cp/Cpk & Campaign I-Charts',
    icon: BarChart3,
  },
  {
    id: 'registry',
    label: 'Batch Registry',
    subtitle: '100-Batch Audit & Exports',
    icon: ClipboardList,
  },
];

export default function App() {
  const [activeTab, setActiveTab] = useState<TabId>('golden');
  const [overview, setOverview] = useState<OverviewPayload | null>(null);
  const [envelope, setEnvelope] = useState<GoldenEnvelopePayload | null>(null);
  const [selectedCode, setSelectedCode] = useState<string>('B092');
  const [compareCode, setCompareCode] = useState<string>('B075');
  const [activeBatch, setActiveBatch] = useState<BatchDetailPayload | null>(null);
  const [compareBatch, setCompareBatch] = useState<BatchDetailPayload | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [methodologyOpen, setMethodologyOpen] = useState(false);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  const cacheRef = useRef<Map<string, BatchDetailPayload>>(new Map());

  const fetchBatch = useCallback(async (code: string): Promise<BatchDetailPayload | null> => {
    if (!code) return null;
    const cached = cacheRef.current.get(code);
    if (cached) return cached;
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const res = await fetch(`/api/batches/${encodeURIComponent(code)}`);
        if (!res.ok) continue;
        const data: BatchDetailPayload = await res.json();
        cacheRef.current.set(code, data);
        return data;
      } catch {
        // retry once on transient network hiccup
      }
    }
    return null;
  }, []);

  // Load overview & Golden envelopes on startup
  useEffect(() => {
    let cancelled = false;
    async function init() {
      try {
        const [ovRes, envRes] = await Promise.all([fetch('/api/overview'), fetch('/api/envelope')]);
        if (!ovRes.ok || !envRes.ok) {
          throw new Error('Failed to load campaign dataset');
        }
        const [ovJson, envJson]: [OverviewPayload, GoldenEnvelopePayload] = await Promise.all([
          ovRes.json(),
          envRes.json(),
        ]);
        if (!cancelled) {
          setOverview(ovJson);
          setEnvelope(envJson);
        }
      } catch (e) {
        if (!cancelled) {
          setError(e instanceof Error ? e.message : 'Unable to load bioprocess telemetry');
        }
      }
    }
    init();
    return () => {
      cancelled = true;
    };
  }, []);

  // Load selected batch
  useEffect(() => {
    let cancelled = false;
    fetchBatch(selectedCode).then((data) => {
      if (!cancelled && data) setActiveBatch(data);
    });
    return () => {
      cancelled = true;
    };
  }, [selectedCode, fetchBatch]);

  // Load optional comparison batch
  useEffect(() => {
    let cancelled = false;
    if (!compareCode) {
      setCompareBatch(null);
      return;
    }
    fetchBatch(compareCode).then((data) => {
      if (!cancelled) setCompareBatch(data);
    });
    return () => {
      cancelled = true;
    };
  }, [compareCode, fetchBatch]);

  const handleInspectBatch = (code: string) => {
    setSelectedCode(code);
    setActiveTab('golden');
    setMobileNavOpen(false);
  };

  if (error) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 p-6">
        <div className="max-w-md rounded-2xl border border-rose-200 bg-white p-6 text-center shadow-sm">
          <p className="text-sm font-bold text-rose-700">Campaign Telemetry Unavailable</p>
          <p className="mt-1 text-xs text-slate-600">{error}</p>
        </div>
      </div>
    );
  }

  if (!overview || !envelope) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-3 bg-slate-50">
        <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-teal-600 text-white shadow-md">
          <FlaskConical className="h-6 w-6 animate-pulse" />
        </div>
        <div className="text-sm font-semibold text-slate-800">Initializing Batch Health…</div>
        <div className="text-xs text-slate-500">Loading 100-batch industrial fermentation telemetry</div>
      </div>
    );
  }

  const devCount = overview.batches.filter((b) => b.status === 'Deviation').length;
  const ramanInSpec = overview.cpvByRegime['Raman PAT / APC (B061-B090)']?.titer.inSpecPct ?? 100;

  return (
    <div className="flex min-h-screen bg-slate-50 text-slate-900">
      {/* Desktop Left Sidebar */}
      <aside className="hidden w-64 shrink-0 flex-col border-r border-slate-200 bg-white lg:flex">
        <div className="flex items-center gap-3 border-b border-slate-200 px-5 py-4">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-teal-600 to-indigo-700 text-white shadow-sm">
            <FlaskConical className="h-5 w-5" />
          </div>
          <div>
            <div className="text-sm font-bold tracking-tight text-slate-900">Batch Health</div>
            <div className="text-[11px] font-medium text-slate-500">Bioprocess Verification</div>
          </div>
        </div>

        <nav className="flex-1 space-y-1 p-3">
          <div className="px-2.5 pb-1 pt-2 text-[10px] font-bold uppercase tracking-wider text-slate-400">
            MSAT &amp; Quality Workbench
          </div>
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                onClick={() => setActiveTab(item.id)}
                className={`flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left transition ${
                  active
                    ? 'bg-teal-50 text-teal-900 ring-1 ring-teal-200'
                    : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
                }`}
              >
                <Icon className={`h-4 w-4 shrink-0 ${active ? 'text-teal-700' : 'text-slate-400'}`} />
                <div className="min-w-0">
                  <div className="truncate text-xs font-semibold">{item.label}</div>
                  <div className="truncate text-[10px] text-slate-500">{item.subtitle}</div>
                </div>
              </button>
            );
          })}
        </nav>

        {/* Plant Campaign Summary Card in Sidebar */}
        <div className="m-3 rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-xs">
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
              Upstream Suite · 100 m³
            </span>
            <span className="inline-flex h-2 w-2 rounded-full bg-emerald-500" />
          </div>
          <div className="mt-1.5 font-semibold text-slate-900">P. chrysogenum Fed-Batch</div>
          <div className="mt-2 space-y-1 text-[11px] text-slate-600 tabular-nums">
            <div className="flex justify-between">
              <span>Campaign Batches</span>
              <strong className="font-mono text-slate-900">{overview.dataset.totalBatches}</strong>
            </div>
            <div className="flex justify-between">
              <span>Raman PAT In-Spec</span>
              <strong className="font-mono text-emerald-700">{ramanInSpec.toFixed(0)}%</strong>
            </div>
            <div className="flex justify-between">
              <span>Active Deviations</span>
              <strong className="font-mono text-rose-600">{devCount}</strong>
            </div>
          </div>
          <button
            onClick={() => setMethodologyOpen(true)}
            className="mt-3 flex w-full items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 transition hover:border-teal-300 hover:text-teal-800"
          >
            <BookOpen className="h-3.5 w-3.5" /> Data Lineage &amp; DOI
          </button>
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileNavOpen && (
        <div
          className="fixed inset-0 z-50 flex bg-slate-900/50 lg:hidden"
          onClick={() => setMobileNavOpen(false)}
        >
          <div className="w-72 bg-white p-4 shadow-xl" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <span className="font-bold text-slate-900">Batch Health</span>
              <button onClick={() => setMobileNavOpen(false)} className="p-1 text-slate-500">
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="mt-3 space-y-1">
              {NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                const active = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    onClick={() => {
                      setActiveTab(item.id);
                      setMobileNavOpen(false);
                    }}
                    className={`flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left ${
                      active ? 'bg-teal-50 text-teal-900 font-semibold' : 'text-slate-600'
                    }`}
                  >
                    <Icon className="h-4 w-4" />
                    <span className="text-xs">{item.label}</span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Top Command Header */}
        <header className="sticky top-0 z-30 flex items-center justify-between border-b border-slate-200 bg-white/90 px-4 py-3 backdrop-blur-md sm:px-6">
          <div className="flex items-center gap-3">
            <button
              onClick={() => setMobileNavOpen(true)}
              className="rounded-lg border border-slate-200 p-1.5 text-slate-600 lg:hidden"
              aria-label="Open navigation"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div>
              <h1 className="text-sm font-bold text-slate-900 sm:text-base">
                {NAV_ITEMS.find((n) => n.id === activeTab)?.label}
              </h1>
              <p className="hidden text-xs text-slate-500 sm:block">
                IndPenSim V3.1 · 100,000 L Industrial Bioreactor Campaign ·{' '}
                {overview.dataset.totalRawSamples.toLocaleString()} Sensor Records
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2.5">
            <span className="hidden rounded-full bg-slate-100 px-3 py-1 font-mono text-[11px] font-medium text-slate-600 md:inline-block">
              DOI: {overview.dataset.doi}
            </span>
            <button
              onClick={() => setMethodologyOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-50"
            >
              <BookOpen className="h-3.5 w-3.5 text-teal-600" />
              <span className="hidden sm:inline">Methodology</span>
            </button>
          </div>
        </header>

        <main className="mx-auto w-full max-w-[1440px] flex-1 p-4 sm:p-6">
          {activeTab === 'golden' && (
            <GoldenBatchView
              overview={overview}
              envelope={envelope}
              activeBatch={activeBatch}
              compareBatch={compareBatch}
              selectedCode={selectedCode}
              compareCode={compareCode}
              onSelectBatch={setSelectedCode}
              onSelectCompare={setCompareCode}
              onJumpToMspc={() => setActiveTab('mspc')}
            />
          )}

          {activeTab === 'mspc' && (
            <MultivariateSpcView
              overview={overview}
              activeBatch={activeBatch}
              selectedCode={selectedCode}
              onSelectBatch={setSelectedCode}
              onOpenMonitor={() => setActiveTab('golden')}
            />
          )}

          {activeTab === 'cpv' && (
            <CpvCapabilityView overview={overview} onInspectBatch={handleInspectBatch} />
          )}

          {activeTab === 'registry' && (
            <BatchRegistryView
              overview={overview}
              onInspectBatch={handleInspectBatch}
              onFetchBatch={fetchBatch}
            />
          )}
        </main>
      </div>

      <MethodologyModal
        open={methodologyOpen}
        onClose={() => setMethodologyOpen(false)}
        overview={overview}
      />
    </div>
  );
}
