import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Activity,
  BarChart3,
  BookOpen,
  CalendarClock,
  ClipboardList,
  Download,
  FileText,
  FlaskConical,
  LayoutDashboard,
  Menu,
  Radio,
  ShieldAlert,
  Workflow,
  X,
} from 'lucide-react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import { auth } from './firebase';
import type {
  BatchDetailPayload,
  GoldenEnvelopePayload,
  LiveBatchContext,
  LivePlantPayload,
  LiveReactor,
  OverviewPayload,
} from './types';
import { LivePlantFloorView } from './components/LivePlantFloorView';
import { ManufacturingScheduleView } from './components/ManufacturingScheduleView';
import { CampaignOverviewView } from './components/CampaignOverviewView';
import { ProcessDigitalTwinView } from './components/ProcessDigitalTwinView';
import { GoldenBatchView } from './components/GoldenBatchView';
import { MultivariateSpcView } from './components/MultivariateSpcView';
import { CpvCapabilityView } from './components/CpvCapabilityView';
import { BatchRegistryView } from './components/BatchRegistryView';
import { MethodologyModal } from './components/MethodologyModal';
import { BatchPicker } from './components/BatchPicker';
import { exportBatchCsv, printDeviationReport } from './utils/export';

type TabId = 'live' | 'schedule' | 'overview' | 'twin' | 'golden' | 'mspc' | 'cpv' | 'registry';

const NAV_ITEMS: {
  id: TabId;
  label: string;
  subtitle: string;
  icon: React.ComponentType<{ className?: string }>;
  liveDot?: boolean;
}[] = [
  {
    id: 'live',
    label: 'Live Plant Floor',
    subtitle: '24/7 Real-Time 4-Vessel Suite',
    icon: Radio,
    liveDot: true,
  },
  {
    id: 'schedule',
    label: 'Manufacturing Schedule',
    subtitle: '4-Vessel Back-to-Back Plan',
    icon: CalendarClock,
  },
  {
    id: 'overview',
    label: 'Campaign Overview',
    subtitle: 'Morning Huddle & Triage',
    icon: LayoutDashboard,
  },
  {
    id: 'twin',
    label: 'Process Digital Twin',
    subtitle: 'Interactive P&ID & Sensors',
    icon: Workflow,
  },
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
    subtitle: 'Campaign Audit & Exports',
    icon: ClipboardList,
  },
];

export default function App() {
  const [activeTab, setActiveTab] = useState<TabId>('live');
  const [user, setUser] = useState<User | null>(null);
  const [overview, setOverview] = useState<OverviewPayload | null>(null);
  const [envelope, setEnvelope] = useState<GoldenEnvelopePayload | null>(null);
  const [liveReactors, setLiveReactors] = useState<LiveReactor[]>([]);
  const [liveContext, setLiveContext] = useState<LiveBatchContext | null>(null);
  const [selectedCode, setSelectedCode] = useState<string>('B092');
  const [compareCode, setCompareCode] = useState<string>('B075');
  const [selectedVar, setSelectedVar] = useState<string>('penicillin');
  const [jumpToOnsetToken, setJumpToOnsetToken] = useState<number>(0);
  const [liveHourTarget, setLiveHourTarget] = useState<number | null>(null);
  const [activeBatch, setActiveBatch] = useState<BatchDetailPayload | null>(null);
  const [compareBatch, setCompareBatch] = useState<BatchDetailPayload | null>(null);
  const [isLoadingBatch, setIsLoadingBatch] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [methodologyOpen, setMethodologyOpen] = useState(false);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  const cacheRef = useRef<Map<string, BatchDetailPayload>>(new Map());

  // Track signed-in operator state via Firebase Auth (never blocks public viewing)
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (u) => {
      setUser(u);
    });
    return () => unsub();
  }, []);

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

  const refreshOverview = useCallback(async () => {
    try {
      const res = await fetch('/api/overview');
      if (!res.ok) return;
      const ovJson: OverviewPayload = await res.json();
      setOverview(ovJson);
      cacheRef.current.clear();
    } catch {
      // keep existing overview on transient error
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    async function init() {
      try {
        const [ovRes, envRes, liveRes] = await Promise.all([
          fetch('/api/overview'),
          fetch('/api/envelope'),
          fetch('/api/plant/live'),
        ]);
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
          if (liveRes.ok) {
            const liveJson: LivePlantPayload = await liveRes.json();
            setLiveReactors(liveJson.reactors);
            const defaultLive =
              liveJson.reactors.find((r) => r.lifecycleState === 'ALARM') ??
              liveJson.reactors.find((r) => r.lifecycleState === 'RUNNING');
            if (defaultLive) {
              setSelectedCode(defaultLive.batchCode);
              setLiveHourTarget(defaultLive.simHour);
              setLiveContext({
                reactorId: defaultLive.reactorId,
                lineName: defaultLive.lineName,
                liveBatchId: defaultLive.liveBatchId,
                batchCode: defaultLive.batchCode,
                simHour: defaultLive.simHour,
                lifecycleState: defaultLive.lifecycleState,
                controlMode: defaultLive.controlMode,
              });
            }
          }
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

  useEffect(() => {
    let cancelled = false;
    setIsLoadingBatch(true);
    fetchBatch(selectedCode).then((data) => {
      if (!cancelled) {
        if (data) setActiveBatch(data);
        setIsLoadingBatch(false);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [selectedCode, fetchBatch]);

  useEffect(() => {
    let cancelled = false;
    if (!compareCode || compareCode === selectedCode) {
      setCompareBatch(null);
      return;
    }
    fetchBatch(compareCode).then((data) => {
      if (!cancelled) setCompareBatch(data);
    });
    return () => {
      cancelled = true;
    };
  }, [compareCode, selectedCode, fetchBatch]);

  // Keep live bioreactor SCADA readings fresh every 10s while viewing the Process Digital Twin
  useEffect(() => {
    if (activeTab !== 'twin') return;
    let cancelled = false;
    const syncTwinLive = async () => {
      try {
        const res = await fetch('/api/plant/live');
        if (!res.ok || cancelled) return;
        const json: LivePlantPayload = await res.json();
        if (cancelled) return;
        setLiveReactors(json.reactors);
        setLiveContext((prev) => {
          if (!prev) return prev;
          const match = json.reactors.find((r) => r.reactorId === prev.reactorId);
          if (!match) return prev;
          return {
            reactorId: match.reactorId,
            lineName: match.lineName,
            liveBatchId: match.liveBatchId,
            batchCode: match.batchCode,
            simHour: match.simHour,
            lifecycleState: match.lifecycleState,
            controlMode: match.controlMode,
          };
        });
      } catch {
        // ignore transient network blip
      }
    };
    const timer = window.setInterval(syncTwinLive, 10_000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [activeTab]);

  const handleSelectBatch = (code: string) => {
    setSelectedCode(code);
    setLiveHourTarget(null);
    setLiveContext(null);
    if (code === compareCode) {
      setCompareCode('');
    }
  };

  const handleInvestigateBatch = (
    code: string,
    opts?: { variable?: string; jumpToOnset?: boolean; liveCtx?: LiveBatchContext }
  ) => {
    setSelectedCode(code);
    setLiveHourTarget(opts?.liveCtx ? opts.liveCtx.simHour : null);
    setLiveContext(opts?.liveCtx ?? null);
    if (code === compareCode) {
      setCompareCode('');
    }
    if (opts?.variable) {
      setSelectedVar(opts.variable);
    }
    if (opts?.jumpToOnset) {
      setJumpToOnsetToken((t) => t + 1);
    }
    setActiveTab('golden');
    setMobileNavOpen(false);
  };

  const handleWatchLiveTwin = (ctx: LiveBatchContext) => {
    setSelectedCode(ctx.batchCode);
    setLiveHourTarget(ctx.simHour);
    setLiveContext(ctx);
    setActiveTab('twin');
    setMobileNavOpen(false);
  };

  const handleSelectLiveReactorInTwin = (lr: LiveReactor) => {
    handleWatchLiveTwin({
      reactorId: lr.reactorId,
      lineName: lr.lineName,
      liveBatchId: lr.liveBatchId,
      batchCode: lr.batchCode,
      simHour: lr.simHour,
      lifecycleState: lr.lifecycleState,
      controlMode: lr.controlMode,
    });
  };

  const handleInvestigateVariable = (variableKey: string) => {
    setSelectedVar(variableKey);
    setJumpToOnsetToken((t) => t + 1);
    setActiveTab('golden');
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
        <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-teal-700 text-white shadow-md">
          <FlaskConical className="h-6 w-6 animate-pulse" />
        </div>
        <div className="text-sm font-semibold text-slate-800">Initializing Batch Vision…</div>
        <div className="text-xs text-slate-500">Connecting to 24/7 plant telemetry &amp; historian</div>
      </div>
    );
  }

  const devCount = overview.batches.filter((b) => b.status === 'Deviation').length;
  const ramanInSpec = overview.cpvByRegime['Raman PAT / APC (B061-B090)']?.titer.inSpecPct ?? 100;
  const isBatchContextTab = activeTab === 'twin' || activeTab === 'golden' || activeTab === 'mspc';

  return (
    <div className="flex min-h-screen bg-slate-50 text-slate-900">
      {/* Desktop Left Sidebar */}
      <aside className="hidden w-60 shrink-0 flex-col border-r border-slate-200 bg-white lg:flex">
        <div className="flex items-center gap-2.5 border-b border-slate-200 px-4 py-3.5">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-slate-900 text-teal-400 shadow-sm">
            <FlaskConical className="h-4 w-4" />
          </div>
          <div>
            <div className="text-sm font-bold tracking-tight text-slate-900">Batch Vision</div>
            <div className="text-[10px] font-medium text-slate-500">Bioprocess CPV Workbench</div>
          </div>
        </div>

        <nav className="flex-1 space-y-1 p-2.5">
          <div className="px-2.5 pb-1 pt-1.5 text-[10px] font-bold uppercase tracking-wider text-slate-400">
            Operations &amp; MSAT
          </div>
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                onClick={() => setActiveTab(item.id)}
                className={`flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left transition ${
                  active
                    ? 'bg-slate-900 text-white shadow-sm'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                }`}
              >
                <Icon className={`h-4 w-4 shrink-0 ${active ? 'text-teal-400' : 'text-slate-400'}`} />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5 truncate text-xs font-semibold">
                    <span>{item.label}</span>
                    {item.liveDot && (
                      <span className="h-1.5 w-1.5 shrink-0 animate-pulse rounded-full bg-teal-500" />
                    )}
                  </div>
                  <div className={`truncate text-[10px] ${active ? 'text-slate-300' : 'text-slate-400'}`}>
                    {item.subtitle}
                  </div>
                </div>
              </button>
            );
          })}
        </nav>

        {/* Plant Campaign Summary & Single Data Lineage Control */}
        <div className="m-2.5 rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs">
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
              Upstream · 4 × 100 m³
            </span>
            <span className="inline-flex h-2 w-2 animate-pulse rounded-full bg-teal-600" />
          </div>
          <div className="mt-1 font-semibold text-slate-900">P. chrysogenum Fed-Batch</div>
          <div className="mt-2 space-y-1 text-[11px] text-slate-600 tabular-nums">
            <div className="flex justify-between">
              <span>Campaign Library</span>
              <strong className="font-mono text-slate-900">
                {overview.dataset.totalBatches} lots
              </strong>
            </div>
            {(overview.dataset.newPlantBatches ?? 0) > 0 && (
              <div className="flex justify-between">
                <span>New Plant Lots</span>
                <strong className="font-mono text-indigo-700">
                  +{overview.dataset.newPlantBatches} (B101+)
                </strong>
              </div>
            )}
            <div className="flex justify-between">
              <span>Raman PAT RFT</span>
              <strong className="font-mono text-teal-700">{ramanInSpec.toFixed(0)}%</strong>
            </div>
            <div className="flex justify-between">
              <span>Historical Faults</span>
              <strong className="font-mono text-rose-600">{devCount}</strong>
            </div>
          </div>
          <button
            onClick={() => setMethodologyOpen(true)}
            className="mt-3 flex w-full items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 transition hover:border-slate-300 hover:text-slate-900"
          >
            <BookOpen className="h-3.5 w-3.5 text-teal-700" /> Data Lineage &amp; DOI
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
              <span className="font-bold text-slate-900">Batch Vision</span>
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
                    className={`flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left ${
                      active ? 'bg-slate-900 text-white font-semibold' : 'text-slate-600'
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
        <header className="sticky top-0 z-30 flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-white/95 px-4 py-2.5 backdrop-blur-md sm:px-6">
          <div className="flex items-center gap-3">
            <button
              onClick={() => setMobileNavOpen(true)}
              className="rounded-lg border border-slate-200 p-1.5 text-slate-600 lg:hidden"
              aria-label="Open navigation"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-sm font-bold text-slate-900 sm:text-base">
                  {NAV_ITEMS.find((n) => n.id === activeTab)?.label}
                </h1>
                {isBatchContextTab && liveContext && (
                  <span className="inline-flex items-center gap-1.5 rounded-md bg-teal-50 px-2 py-0.5 font-mono text-[11px] font-bold text-teal-900 ring-1 ring-teal-200">
                    <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-teal-600" />
                    {liveContext.batchCode} · {liveContext.liveBatchId} · {liveContext.reactorId}
                  </span>
                )}
              </div>
              <p className="hidden text-[11px] text-slate-500 sm:block">
                IndPenSim V3.1 + Live 4-Vessel Suite · {overview.dataset.totalBatches} Total Lots ·{' '}
                {overview.dataset.totalRawSamples.toLocaleString()} Sensor Records
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {isBatchContextTab ? (
              <>
                <BatchPicker
                  batches={overview.batches}
                  selectedCode={selectedCode}
                  onSelect={handleSelectBatch}
                  label={liveContext ? 'Active Lot' : 'Batch'}
                />
                {activeBatch && (
                  <>
                    <button
                      onClick={() => exportBatchCsv(activeBatch, overview.dataset.doi)}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-50"
                    >
                      <Download className="h-3.5 w-3.5" />
                      <span className="hidden sm:inline">CSV</span>
                    </button>
                    <button
                      onClick={() => printDeviationReport(activeBatch, overview)}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-teal-700"
                    >
                      <FileText className="h-3.5 w-3.5" />
                      <span className="hidden sm:inline">Deviation Brief</span>
                    </button>
                  </>
                )}
              </>
            ) : (
              <BatchPicker
                batches={overview.batches}
                selectedCode={selectedCode}
                onSelect={(code) => handleInvestigateBatch(code)}
                label="Quick Inspect"
              />
            )}
          </div>
        </header>

        <main className="mx-auto w-full max-w-[1440px] flex-1 p-4 sm:p-5">
          {activeTab === 'live' && (
            <LivePlantFloorView
              user={user}
              onLiveDataSynced={(reactors) => {
                setLiveReactors(reactors);
                setLiveContext((prev) => {
                  if (!prev) return prev;
                  const match = reactors.find((r) => r.reactorId === prev.reactorId);
                  if (!match) return prev;
                  return {
                    reactorId: match.reactorId,
                    lineName: match.lineName,
                    liveBatchId: match.liveBatchId,
                    batchCode: match.batchCode,
                    simHour: match.simHour,
                    lifecycleState: match.lifecycleState,
                    controlMode: match.controlMode,
                  };
                });
              }}
              onWatchLiveTwin={handleWatchLiveTwin}
              onInspectGolden={(code, ctx) => handleInvestigateBatch(code, { liveCtx: ctx })}
              onOpenSchedule={() => setActiveTab('schedule')}
              onCampaignUpdated={refreshOverview}
            />
          )}

          {activeTab === 'schedule' && (
            <ManufacturingScheduleView
              user={user}
              onWatchLiveTwin={handleWatchLiveTwin}
              onCampaignUpdated={refreshOverview}
            />
          )}

          {activeTab === 'overview' && (
            <CampaignOverviewView
              overview={overview}
              onInvestigateBatch={handleInvestigateBatch}
              onOpenCpv={() => setActiveTab('cpv')}
              onOpenRegistry={() => setActiveTab('registry')}
              onOpenTwin={(code) => {
                handleSelectBatch(code);
                setActiveTab('twin');
              }}
            />
          )}

          {activeTab === 'twin' && (
            <ProcessDigitalTwinView
              overview={overview}
              envelope={envelope}
              activeBatch={activeBatch}
              selectedCode={selectedCode}
              isLoadingBatch={isLoadingBatch}
              liveHourTarget={liveHourTarget}
              liveContext={liveContext}
              liveReactors={liveReactors}
              onSelectLiveReactor={handleSelectLiveReactorInTwin}
              onOpenVariableInMonitor={(varKey, jump) =>
                handleInvestigateBatch(selectedCode, {
                  variable: varKey,
                  jumpToOnset: jump,
                  liveCtx: liveContext ?? undefined,
                })
              }
              onJumpToMspc={() => setActiveTab('mspc')}
            />
          )}

          {activeTab === 'golden' && (
            <GoldenBatchView
              overview={overview}
              envelope={envelope}
              activeBatch={activeBatch}
              compareBatch={compareBatch}
              selectedCode={selectedCode}
              compareCode={compareCode}
              selectedVar={selectedVar}
              isLoadingBatch={isLoadingBatch}
              jumpToOnsetToken={jumpToOnsetToken}
              onSelectVar={setSelectedVar}
              onSelectCompare={setCompareCode}
              onJumpToMspc={() => setActiveTab('mspc')}
            />
          )}

          {activeTab === 'mspc' && (
            <MultivariateSpcView
              overview={overview}
              activeBatch={activeBatch}
              selectedCode={selectedCode}
              onSelectBatch={handleSelectBatch}
              onInvestigateVariable={handleInvestigateVariable}
            />
          )}

          {activeTab === 'cpv' && (
            <CpvCapabilityView
              overview={overview}
              onInspectBatch={(code) => handleInvestigateBatch(code)}
            />
          )}

          {activeTab === 'registry' && (
            <BatchRegistryView
              overview={overview}
              onInspectBatch={(code) => handleInvestigateBatch(code)}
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
