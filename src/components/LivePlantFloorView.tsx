import React, { useEffect, useState } from 'react';
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  YAxis,
} from 'recharts';
import {
  Activity,
  AlertTriangle,
  CalendarClock,
  CheckCircle2,
  Clock,
  ExternalLink,
  FastForward,
  Flame,
  LogIn,
  LogOut,
  Plus,
  Radio,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  Sparkles,
  Trash2,
  Workflow,
  Wrench,
} from 'lucide-react';
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  onSnapshot,
  query,
  where,
  type Unsubscribe,
} from 'firebase/firestore';
import type { User } from 'firebase/auth';
import {
  auth,
  db,
  handleFirestoreError,
  OperationType,
  signInOperatorWithGoogle,
  signOutOperator,
} from '../firebase';
import type { LiveBatchContext, LivePlantPayload, LiveReactor, ShiftNoteRecord } from '../types';

interface Props {
  user: User | null;
  onLiveDataSynced?: (reactors: LiveReactor[]) => void;
  onWatchLiveTwin: (ctx: LiveBatchContext) => void;
  onInspectGolden: (batchCode: string, ctx?: LiveBatchContext) => void;
  onOpenSchedule?: () => void;
  onCampaignUpdated?: () => void;
}

function formatUtcClock(ms: number) {
  return new Date(ms).toISOString().slice(11, 19) + ' UTC';
}

function formatLocalShort(ms: number) {
  return new Date(ms).toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function formatRemaining(r: LiveReactor) {
  if (r.lifecycleState === 'CIP_SIP') {
    const rem = Math.max(0, (r.cipEndsAtMs - Date.now()) / 3_600_000);
    return `${rem.toFixed(1)}h to ready`;
  }
  const rem = Math.max(0, r.durationH - r.simHour);
  const days = Math.floor(rem / 24);
  const hrs = Math.round(rem % 24);
  return days > 0 ? `${days}d ${hrs}h to harvest` : `${hrs}h to harvest`;
}

export const LivePlantFloorView: React.FC<Props> = ({
  user,
  onLiveDataSynced,
  onWatchLiveTwin,
  onInspectGolden,
  onOpenSchedule,
  onCampaignUpdated,
}) => {
  const [liveData, setLiveData] = useState<LivePlantPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [actionBusy, setActionBusy] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{
    tone: 'ok' | 'err';
    text: string;
    showStandaloneLink?: boolean;
  } | null>(null);

  // Alarm acknowledge inline state
  const [ackTargetId, setAckTargetId] = useState<string | null>(null);
  const [ackNoteInput, setAckNoteInput] = useState('');

  // Demo fault control dropdown per reactor
  const [controlOpenReactor, setControlOpenReactor] = useState<string | null>(null);

  // Bottom-left tab: Live Alarms vs. Operator Shift Logbook
  const [consoleTab, setConsoleTab] = useState<'alarms' | 'logbook'>('alarms');

  // Operator Shift Logbook (Firestore Web SDK — strictly scoped to signed-in user)
  const [shiftNotes, setShiftNotes] = useState<ShiftNoteRecord[]>([]);
  const [noteReactor, setNoteReactor] = useState<string>('R-201D');
  const [noteCategory, setNoteCategory] = useState<'QA Hold' | 'Handover' | 'CAPA' | 'Maintenance'>(
    'Handover'
  );
  const [noteText, setNoteText] = useState('');

  // Fetch live plant telemetry on mount and every 5 seconds
  const fetchLive = async () => {
    try {
      const res = await fetch('/api/plant/live');
      if (!res.ok) return;
      const json: LivePlantPayload = await res.json();
      setLiveData(json);
      onLiveDataSynced?.(json.reactors);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchLive();
    const poll = window.setInterval(fetchLive, 5000);
    const clock = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => {
      window.clearInterval(poll);
      window.clearInterval(clock);
    };
  }, []);

  // Scoped real-time Firestore listener for signed-in operator's shift logbook
  useEffect(() => {
    let unsub: Unsubscribe | null = null;
    if (!user) {
      setShiftNotes([]);
      return;
    }
    const q = query(collection(db, 'shift_notes'), where('ownerId', '==', user.uid));
    unsub = onSnapshot(
      q,
      (snap) => {
        const items: ShiftNoteRecord[] = snap.docs
          .map((d) => ({
            id: d.id,
            ...(d.data() as Omit<ShiftNoteRecord, 'id'>),
          }))
          .sort((a, b) => b.createdAtMs - a.createdAtMs);
        setShiftNotes(items);
      },
      (err) => {
        try {
          handleFirestoreError(err, OperationType.LIST, 'shift_notes');
        } catch {
          setFeedback({
            tone: 'err',
            text: 'Unable to load operator shift logbook right now.',
          });
        }
      }
    );
    return () => {
      unsub?.();
    };
  }, [user]);

  // Ensure signed-in user (deferred Google Sign-In on operator action)
  const ensureSignedInUser = async (): Promise<User | null> => {
    if (auth.currentUser) return auth.currentUser;
    const res = await signInOperatorWithGoogle();
    if (!res.user) {
      setFeedback({
        tone: 'err',
        text: res.errorMessage ?? 'Sign in with Google to perform operator actions.',
        showStandaloneLink: res.needsStandaloneBrowser,
      });
      return null;
    }
    return res.user;
  };

  const callOperatorEndpoint = async (
    key: string,
    url: string,
    body: Record<string, unknown>,
    successMsg: string
  ) => {
    setFeedback(null);
    const activeUser = await ensureSignedInUser();
    if (!activeUser) return;
    setActionBusy(key);
    try {
      const idToken = await activeUser.getIdToken();
      const res = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify(body),
      });
      const json = await res.json();
      if (!res.ok) {
        throw new Error(json.error || 'Operator action failed');
      }
      setLiveData(json);
      onLiveDataSynced?.(json.reactors);
      onCampaignUpdated?.();
      setFeedback({ tone: 'ok', text: successMsg });
      setControlOpenReactor(null);
      setAckTargetId(null);
      setAckNoteInput('');
    } catch (err) {
      setFeedback({
        tone: 'err',
        text: err instanceof Error ? err.message : 'Unable to complete action',
      });
    } finally {
      setActionBusy(null);
    }
  };

  const handleSaveShiftNote = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = noteText.trim();
    if (!trimmed) return;
    setFeedback(null);
    const activeUser = await ensureSignedInUser();
    if (!activeUser) return;
    setActionBusy('save-note');
    try {
      const reactorObj = liveData?.reactors.find((r) => r.reactorId === noteReactor);
      const taggedBatchId = reactorObj?.liveBatchId || reactorObj?.batchCode || 'SUITE';
      await addDoc(collection(db, 'shift_notes'), {
        ownerId: activeUser.uid,
        authorName: (activeUser.displayName || 'Shift Engineer').slice(0, 80),
        reactorId: noteReactor,
        batchCode: taggedBatchId,
        category: noteCategory,
        note: trimmed.slice(0, 500),
        createdAtMs: Date.now(),
      });
      setNoteText('');
      setFeedback({
        tone: 'ok',
        text: `Shift handover entry saved for ${taggedBatchId}.`,
      });
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.CREATE, 'shift_notes');
      } catch {
        setFeedback({ tone: 'err', text: 'Could not save shift logbook entry.' });
      }
    } finally {
      setActionBusy(null);
    }
  };

  const handleDeleteNote = async (noteId: string) => {
    if (!auth.currentUser) return;
    setActionBusy(`del-${noteId}`);
    try {
      await deleteDoc(doc(db, 'shift_notes', noteId));
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.DELETE, `shift_notes/${noteId}`);
      } catch {
        setFeedback({ tone: 'err', text: 'Could not remove shift note.' });
      }
    } finally {
      setActionBusy(null);
    }
  };

  if (loading || !liveData) {
    return (
      <div className="flex h-80 items-center justify-center rounded-xl border border-slate-200 bg-white text-sm text-slate-500">
        Connecting to 24/7 Upstream Suite Historian…
      </div>
    );
  }

  const { summary, reactors, alarms, completedBatches, faultScenarios } = liveData;

  return (
    <div className="space-y-4">
      {/* 1. Control Room Live Telemetry Banner */}
      <div className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white px-4 py-3 shadow-sm lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-wrap items-center gap-3">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-teal-50 px-3 py-1 text-xs font-bold text-teal-800 ring-1 ring-teal-200">
            <span className="h-2 w-2 animate-pulse rounded-full bg-teal-600" />
            LIVE 24/7 SUITE
          </span>
          <div>
            <div className="text-xs font-bold text-slate-900">
              Upstream Bioreactor Floor · 4 × 100,000 L Fed-Batch Vessels
            </div>
            <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-500">
              <span>{liveData.cadenceLabel}</span>
              <span>·</span>
              <span className="inline-flex items-center gap-1 font-mono font-semibold text-slate-700 tabular-nums">
                <Clock className="h-3 w-3 text-teal-700" />
                {formatUtcClock(nowMs)}
              </span>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {onOpenSchedule && (
            <button
              onClick={onOpenSchedule}
              className="inline-flex items-center gap-1.5 rounded-lg border border-teal-200 bg-teal-50 px-2.5 py-1.5 text-xs font-semibold text-teal-900 transition hover:bg-teal-100"
            >
              <CalendarClock className="h-3.5 w-3.5" /> Upcoming Schedule ({summary.scheduledUpcomingCount ?? 12})
            </button>
          )}
          <button
            onClick={fetchLive}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-50"
            title="Sync latest plant readings"
          >
            <RefreshCw className="h-3.5 w-3.5" /> Sync
          </button>

          {user ? (
            <div className="flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs">
              <span className="font-semibold text-slate-800">
                {user.displayName || 'Signed-in Operator'}
              </span>
              <button
                onClick={() => signOutOperator()}
                className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-medium text-slate-500 hover:bg-slate-200 hover:text-slate-900"
                title="Sign out"
              >
                <LogOut className="h-3 w-3" /> Sign out
              </button>
            </div>
          ) : (
            <button
              onClick={ensureSignedInUser}
              className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-teal-700"
            >
              <LogIn className="h-3.5 w-3.5" /> Sign in with Google (Operator Controls)
            </button>
          )}
        </div>
      </div>

      {/* Feedback / Auth Alert Banner */}
      {feedback && (
        <div
          className={`flex flex-wrap items-center justify-between gap-2 rounded-xl border px-4 py-2.5 text-xs font-medium ${
            feedback.tone === 'ok'
              ? 'border-teal-200 bg-teal-50 text-teal-900'
              : 'border-rose-200 bg-rose-50 text-rose-800'
          }`}
        >
          <span>{feedback.text}</span>
          <div className="flex items-center gap-3">
            {feedback.showStandaloneLink && (
              <a
                href={window.location.href}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 rounded-md bg-slate-900 px-2.5 py-1 font-semibold text-white hover:bg-teal-700"
              >
                Open in Browser to Sign In <ExternalLink className="h-3 w-3" />
              </a>
            )}
            <button
              onClick={() => setFeedback(null)}
              className="text-[11px] font-bold opacity-70 hover:opacity-100"
            >
              Dismiss
            </button>
          </div>
        </div>
      )}

      {/* 2. 4 Plant Suite KPI Summary Cards */}
      <div className="grid grid-cols-2 gap-3.5 lg:grid-cols-4">
        <div className="rounded-xl border border-slate-200 bg-white p-3.5 shadow-sm">
          <div className="flex items-center justify-between text-[11px] font-medium text-slate-500">
            <span>Active Bioreactors</span>
            <Radio className="h-4 w-4 text-teal-700" />
          </div>
          <div className="mt-1.5 flex items-baseline gap-2">
            <span className="font-mono text-2xl font-bold text-slate-900 tabular-nums">
              {summary.activeReactors} / 4
            </span>
            <span className="text-xs text-slate-500">
              {summary.cipReactors > 0 ? `${summary.cipReactors} in CIP/SIP` : 'Back-to-back active'}
            </span>
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-3.5 shadow-sm">
          <div className="flex items-center justify-between text-[11px] font-medium text-slate-500">
            <span>Unacknowledged Alarms</span>
            <ShieldAlert
              className={`h-4 w-4 ${summary.unackedAlarms > 0 ? 'text-rose-600' : 'text-teal-700'}`}
            />
          </div>
          <div className="mt-1.5 flex items-baseline gap-2">
            <span
              className={`font-mono text-2xl font-bold tabular-nums ${
                summary.unackedAlarms > 0 ? 'text-rose-700' : 'text-slate-900'
              }`}
            >
              {summary.unackedAlarms}
            </span>
            <span className="text-xs text-slate-500">
              {summary.alarmReactors} vessel{summary.alarmReactors === 1 ? '' : 's'} in excursion
            </span>
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-3.5 shadow-sm">
          <div className="flex items-center justify-between text-[11px] font-medium text-slate-500">
            <span>Stored Campaign Batches</span>
            <CheckCircle2 className="h-4 w-4 text-teal-700" />
          </div>
          <div className="mt-1.5 flex items-baseline gap-2">
            <span className="font-mono text-2xl font-bold text-slate-900 tabular-nums">
              {summary.totalCampaignBatches ?? 100 + summary.completedRunsCount}
            </span>
            <span className="text-xs font-medium text-teal-700">
              100 base + {summary.newPlantBatchesCount ?? summary.completedRunsCount} new
            </span>
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-3.5 shadow-sm">
          <div className="flex items-center justify-between text-[11px] font-medium text-slate-500">
            <span>Historian RFT &amp; Harvest</span>
            <Sparkles className="h-4 w-4 text-slate-500" />
          </div>
          <div className="mt-1.5 flex items-baseline gap-2">
            <span className="font-mono text-2xl font-bold text-slate-900 tabular-nums">
              {summary.rollingRftPct.toFixed(0)}%
            </span>
            <span className="text-xs font-medium text-slate-500">
              {summary.cumulativeYieldKg.toLocaleString()} kg archived
            </span>
          </div>
        </div>
      </div>

      {/* 3. 4 Live Bioreactor Suite Cards (R-201A .. R-201D) */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        {reactors.map((r) => {
          const isAlarm = r.lifecycleState === 'ALARM';
          const isCip = r.lifecycleState === 'CIP_SIP';
          const isWarn = r.severity === 'warn' && !isAlarm;
          const menuOpen = controlOpenReactor === r.reactorId;

          return (
            <div
              key={r.reactorId}
              className={`relative flex flex-col justify-between rounded-xl border bg-white p-4 shadow-sm transition ${
                isAlarm
                  ? 'border-rose-300 ring-1 ring-rose-200'
                  : isWarn
                  ? 'border-amber-300'
                  : 'border-slate-200'
              }`}
            >
              {/* Card Top Header with Prominent Latest Batch # & Unique cGMP ID */}
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="font-mono text-base font-bold text-slate-900">
                      {r.reactorId}
                    </span>
                    <span
                      className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 font-mono text-xs font-bold tracking-tight ${
                        isCip
                          ? 'bg-slate-200 text-slate-700'
                          : isAlarm
                          ? 'bg-rose-100 text-rose-800 ring-1 ring-rose-300'
                          : 'bg-slate-900 text-teal-300'
                      }`}
                    >
                      {isCip ? `NEXT: ${r.nextBatchId || 'QUEUED'}` : `${r.batchCode} · ${r.liveBatchId}`}
                    </span>
                    <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600">
                      {r.controlMode}
                    </span>
                  </div>
                  <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px] text-slate-500">
                    <span className="font-semibold text-slate-700">{r.lineName}</span>
                    {r.processInputs?.inoculumLot && (
                      <>
                        <span>·</span>
                        <span className="font-mono text-[10px] text-slate-500">
                          Seed {r.processInputs.inoculumLot}
                        </span>
                      </>
                    )}
                    {r.templateBatchCode && (
                      <>
                        <span>·</span>
                        <span className="font-mono text-[10px] text-slate-400">
                          Model {r.templateBatchCode}
                        </span>
                      </>
                    )}
                  </div>
                </div>

                <span
                  className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2.5 py-0.5 text-[10px] font-bold ${
                    isAlarm
                      ? 'bg-rose-600 text-white'
                      : isCip
                      ? 'bg-slate-800 text-white'
                      : isWarn
                      ? 'bg-amber-500 text-white'
                      : 'bg-teal-50 text-teal-800 ring-1 ring-teal-200'
                  }`}
                >
                  {isAlarm ? (
                    <AlertTriangle className="h-3 w-3" />
                  ) : isCip ? (
                    <Wrench className="h-3 w-3" />
                  ) : (
                    <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-teal-600" />
                  )}
                  {isAlarm ? 'EXCURSION' : isCip ? 'CIP / SIP' : isWarn ? 'WARNING' : 'RUNNING'}
                </span>
              </div>

              {/* Active Running Process Step Banner & 5-Step Process Stepper */}
              <div className="mt-3 rounded-lg border border-slate-200/80 bg-slate-50/70 p-2.5">
                <div className="flex flex-wrap items-center justify-between gap-1 text-[11px]">
                  <span className="font-bold text-slate-900">
                    {r.currentStep
                      ? `Step ${r.currentStep.stepNumber}/5 · ${r.currentStep.name}`
                      : r.phase}
                  </span>
                  {r.currentStep && (
                    <span className="font-mono text-[10px] font-semibold text-teal-800 tabular-nums">
                      {r.currentStep.elapsedInStepH.toFixed(1)}h / {r.currentStep.stepDurationH}h in step
                    </span>
                  )}
                </div>
                {r.currentStep && (
                  <div className="mt-0.5 truncate text-[10px] text-slate-500" title={r.currentStep.activeOperation}>
                    {r.currentStep.equipment} — {r.currentStep.activeOperation}
                  </div>
                )}

                {r.stepTimeline && r.stepTimeline.length === 5 && (
                  <div className="mt-2 grid grid-cols-5 gap-1">
                    {r.stepTimeline.map((st) => (
                      <div key={st.stepCode} className="min-w-0">
                        <div
                          className={`h-1.5 w-full rounded-full ${
                            st.status === 'completed'
                              ? 'bg-teal-600'
                              : st.status === 'active'
                              ? isAlarm
                                ? 'animate-pulse bg-rose-600'
                                : 'animate-pulse bg-teal-500'
                              : 'bg-slate-200'
                          }`}
                        />
                        <div
                          className={`mt-0.5 truncate text-center text-[9px] font-semibold ${
                            st.status === 'active'
                              ? isAlarm
                                ? 'text-rose-700'
                                : 'text-teal-800'
                              : st.status === 'completed'
                              ? 'text-slate-600'
                              : 'text-slate-400'
                          }`}
                        >
                          {st.stepNumber}. {st.shortName}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Overall Batch Progress Bar */}
              <div className="mt-2.5">
                <div className="flex items-center justify-between text-[11px] tabular-nums">
                  <span className="font-mono font-semibold text-slate-700">
                    {isCip
                      ? `CIP/SIP ${r.simHour.toFixed(1)}h / 12.0h`
                      : `Batch t = ${r.simHour.toFixed(1)}h / ${r.durationH.toFixed(0)}h (${r.progressPct.toFixed(0)}%)`}
                  </span>
                  <span className="text-slate-500">{formatRemaining(r)}</span>
                </div>
                <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
                  <div
                    className={`h-full rounded-full transition-all duration-500 ${
                      isAlarm ? 'bg-rose-600' : isCip ? 'bg-slate-700' : 'bg-teal-600'
                    }`}
                    style={{ width: `${Math.min(100, Math.max(2, r.progressPct))}%` }}
                  />
                </div>
              </div>

              {/* Live Telemetry Readouts + Mini Sparkline */}
              <div className="mt-3 grid grid-cols-12 items-center gap-2">
                <div className="col-span-8 grid grid-cols-2 gap-2 text-xs tabular-nums sm:grid-cols-4">
                  <div className="rounded-lg bg-slate-50 px-2 py-1.5">
                    <div className="text-[10px] text-slate-400">Titer (P)</div>
                    <div className="font-mono font-bold text-slate-900">
                      {r.liveTiterGL.toFixed(2)}
                    </div>
                  </div>
                  <div className="rounded-lg bg-slate-50 px-2 py-1.5">
                    <div className="text-[10px] text-slate-400">Temp (°C)</div>
                    <div
                      className={`font-mono font-bold ${
                        !isCip && r.liveTempC > 27 ? 'text-rose-600' : 'text-slate-900'
                      }`}
                    >
                      {r.liveTempC.toFixed(1)}
                    </div>
                  </div>
                  <div className="rounded-lg bg-slate-50 px-2 py-1.5">
                    <div className="text-[10px] text-slate-400">Broth pH</div>
                    <div
                      className={`font-mono font-bold ${
                        !isCip && r.livePh < 6.15 ? 'text-rose-600' : 'text-slate-900'
                      }`}
                    >
                      {r.livePh.toFixed(2)}
                    </div>
                  </div>
                  <div className="rounded-lg bg-slate-50 px-2 py-1.5">
                    <div className="text-[10px] text-slate-400">DO₂ (mg/L)</div>
                    <div
                      className={`font-mono font-bold ${
                        !isCip && r.liveDoMgL < 8.5 ? 'text-rose-600' : 'text-slate-900'
                      }`}
                    >
                      {r.liveDoMgL.toFixed(1)}
                    </div>
                  </div>
                </div>

                {/* 48h Titer Sparkline */}
                <div className="col-span-4 h-12">
                  {r.recentTrend.length > 2 ? (
                    <ResponsiveContainer width="100%" height="100%">
                      <AreaChart data={r.recentTrend} margin={{ top: 2, right: 2, left: 2, bottom: 2 }}>
                        <YAxis domain={['auto', 'auto']} hide />
                        <Area
                          type="monotone"
                          dataKey="penicillin"
                          stroke={isAlarm ? '#e11d48' : '#0f766e'}
                          fill={isAlarm ? '#e11d48' : '#0f766e'}
                          fillOpacity={0.14}
                          strokeWidth={1.8}
                          isAnimationActive={false}
                        />
                      </AreaChart>
                    </ResponsiveContainer>
                  ) : (
                    <div className="flex h-full items-center justify-center rounded-lg bg-slate-50 font-mono text-[10px] text-slate-400">
                      {isCip ? '121.1°C SIP' : 'Warm-up'}
                    </div>
                  )}
                </div>
              </div>

              {/* Active Simulated Process Inputs + Status Strip */}
              {r.processInputs && !isCip && (
                <div className="mt-2 flex flex-wrap items-center justify-between gap-1.5 rounded-lg border border-slate-100 bg-white px-2.5 py-1 font-mono text-[10px] text-slate-600 tabular-nums">
                  <span>
                    Inputs: <strong>Fs {r.processInputs.sugarFeedBaseLH}</strong> ·{' '}
                    <strong>PAA {r.processInputs.paaFeedBaseLH}</strong> L/h ·{' '}
                    <strong>Air {r.processInputs.aerationRateLMin}</strong> L/m
                  </span>
                  <span className="text-slate-500">
                    SP {r.processInputs.tempSetpointC}°C / pH {r.processInputs.phSetpoint}
                  </span>
                </div>
              )}

              <div
                className={`mt-2 flex items-center justify-between rounded-lg px-2.5 py-1.5 text-[11px] ${
                  isAlarm
                    ? 'bg-rose-50 font-semibold text-rose-800'
                    : 'bg-slate-50 text-slate-600'
                }`}
              >
                <span className="truncate">{r.activeFaultLabel}</span>
                <span className="ml-2 shrink-0 font-mono text-[10px] tabular-nums">
                  T²={r.liveT2.toFixed(0)} · SPE={r.liveSpe.toFixed(0)}
                </span>
              </div>

              {/* Next Back-to-Back Scheduled Batch Strip */}
              {r.nextScheduled && (
                <div className="mt-2 flex items-center justify-between gap-2 rounded-lg border border-dashed border-slate-200 bg-slate-50/50 px-2.5 py-1.5 text-[11px]">
                  <div className="min-w-0 truncate text-slate-600">
                    <span className="font-semibold text-slate-700">Next Back-to-Back:</span>{' '}
                    <span className="font-mono font-bold text-slate-900">
                      {r.nextScheduled.batchCode}
                    </span>{' '}
                    <span className="font-mono text-[10px] text-slate-500">
                      ({r.nextScheduled.liveBatchId})
                    </span>{' '}
                    <span className="text-[10px] text-slate-400">
                      · {formatLocalShort(r.nextScheduled.plannedStartMs)}
                    </span>
                  </div>
                  {onOpenSchedule && (
                    <button
                      onClick={onOpenSchedule}
                      className="shrink-0 text-[10px] font-bold text-teal-700 hover:text-teal-900"
                    >
                      Schedule →
                    </button>
                  )}
                </div>
              )}

              {/* Card Action Footer */}
              <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-2.5">
                <div className="flex items-center gap-1.5">
                  <button
                    onClick={() =>
                      onWatchLiveTwin({
                        reactorId: r.reactorId,
                        lineName: r.lineName,
                        liveBatchId: r.liveBatchId,
                        batchCode: r.batchCode,
                        simHour: r.simHour,
                        lifecycleState: r.lifecycleState,
                        controlMode: r.controlMode,
                      })
                    }
                    disabled={isCip}
                    className="inline-flex items-center gap-1 rounded-lg bg-slate-900 px-2.5 py-1.5 text-[11px] font-semibold text-white transition hover:bg-teal-700 disabled:opacity-40"
                  >
                    <Workflow className="h-3.5 w-3.5" /> Live P&amp;ID Twin
                  </button>
                  <button
                    onClick={() =>
                      onInspectGolden(r.batchCode, {
                        reactorId: r.reactorId,
                        lineName: r.lineName,
                        liveBatchId: r.liveBatchId,
                        batchCode: r.batchCode,
                        simHour: r.simHour,
                        lifecycleState: r.lifecycleState,
                        controlMode: r.controlMode,
                      })
                    }
                    disabled={isCip}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 transition hover:bg-slate-50 disabled:opacity-40"
                  >
                    <Activity className="h-3.5 w-3.5" /> Golden Curve
                  </button>
                </div>

                {/* Operator / Demo Controls Popover */}
                <div className="relative">
                  <button
                    onClick={() =>
                      setControlOpenReactor(menuOpen ? null : r.reactorId)
                    }
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 transition hover:border-slate-300 hover:bg-white"
                  >
                    <Flame className="h-3.5 w-3.5 text-amber-600" />
                    Simulate / Control
                  </button>

                  {menuOpen && (
                    <div className="absolute bottom-full right-0 z-40 mb-1.5 w-72 rounded-xl border border-slate-200 bg-white p-2 shadow-xl">
                      <div className="px-2 py-1 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                        Inject Live Fault Scenario ({r.reactorId})
                      </div>
                      <div className="space-y-1">
                        {faultScenarios.map((sc) => (
                          <button
                            key={sc.key}
                            disabled={Boolean(actionBusy)}
                            onClick={() =>
                              callOperatorEndpoint(
                                `fault-${r.reactorId}-${sc.key}`,
                                `/api/plant/reactors/${r.reactorId}/inject-fault`,
                                { scenarioKey: sc.key },
                                `Injected ${sc.label} on ${r.reactorId} as a new unique batch.`
                              )
                            }
                            className="flex w-full items-center justify-between rounded-lg px-2 py-1.5 text-left text-[11px] font-medium text-slate-700 hover:bg-rose-50 hover:text-rose-800"
                          >
                            <span className="truncate">{sc.label}</span>
                            <span className="ml-2 font-mono text-[10px] text-slate-400">
                              {sc.batchCode}
                            </span>
                          </button>
                        ))}
                      </div>
                      <div className="mt-2 space-y-1 border-t border-slate-100 pt-2">
                        <button
                          disabled={Boolean(actionBusy)}
                          onClick={() =>
                            callOperatorEndpoint(
                              `next-${r.reactorId}`,
                              `/api/plant/reactors/${r.reactorId}/start-next`,
                              {},
                              `Archived ${r.batchCode} and initiated next scheduled back-to-back batch on ${r.reactorId}.`
                            )
                          }
                          className="flex w-full items-center gap-1.5 rounded-lg bg-teal-50 px-2 py-1.5 text-left text-[11px] font-bold text-teal-900 hover:bg-teal-100"
                        >
                          <FastForward className="h-3.5 w-3.5" /> Initiate Next Scheduled Batch Now
                        </button>
                        <button
                          disabled={Boolean(actionBusy)}
                          onClick={() =>
                            callOperatorEndpoint(
                              `golden-${r.reactorId}`,
                              `/api/plant/reactors/${r.reactorId}/restore`,
                              { mode: 'golden' },
                              `Started a fresh nominal Raman PAT Golden run on ${r.reactorId}.`
                            )
                          }
                          className="flex w-full items-center gap-1.5 rounded-lg px-2 py-1.5 text-left text-[11px] font-semibold text-teal-800 hover:bg-teal-50"
                        >
                          <RotateCcw className="h-3.5 w-3.5" /> Restore Nominal Golden Run
                        </button>
                        <button
                          disabled={Boolean(actionBusy)}
                          onClick={() =>
                            callOperatorEndpoint(
                              `cip-${r.reactorId}`,
                              `/api/plant/reactors/${r.reactorId}/restore`,
                              { mode: 'cip' },
                              `Initiated 12h CIP/SIP turnaround on ${r.reactorId}.`
                            )
                          }
                          className="flex w-full items-center gap-1.5 rounded-lg px-2 py-1.5 text-left text-[11px] font-semibold text-slate-700 hover:bg-slate-100"
                        >
                          <Wrench className="h-3.5 w-3.5" /> Start 12h CIP/SIP Turnaround
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {/* 4. Bottom Split: Live Alarms & Shift Logbook + Completed Runs Historian */}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
        {/* Left: Alarms & Operator Shift Logbook (7 cols) */}
        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm xl:col-span-7">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
            <div className="inline-flex rounded-lg bg-slate-100 p-0.5 text-xs font-semibold">
              <button
                onClick={() => setConsoleTab('alarms')}
                className={`rounded-md px-3 py-1 transition ${
                  consoleTab === 'alarms' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500'
                }`}
              >
                Plant Alarms ({alarms.length})
              </button>
              <button
                onClick={() => setConsoleTab('logbook')}
                className={`rounded-md px-3 py-1 transition ${
                  consoleTab === 'logbook' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500'
                }`}
              >
                My Shift Logbook ({shiftNotes.length})
              </button>
            </div>
            <span className="text-[11px] text-slate-400">
              {consoleTab === 'alarms'
                ? 'Live excursion feed persisted across shifts'
                : 'Private signed-in operator QA & handover log'}
            </span>
          </div>

          {consoleTab === 'alarms' ? (
            <div className="mt-3 max-h-80 space-y-2.5 overflow-y-auto pr-1">
              {alarms.length === 0 ? (
                <div className="py-10 text-center text-xs text-slate-400">
                  No plant alarms recorded yet.
                </div>
              ) : (
                alarms.map((a) => (
                  <div
                    key={a.alarmId}
                    className={`rounded-xl border p-3 text-xs ${
                      a.acknowledged
                        ? 'border-slate-200 bg-slate-50/60'
                        : 'border-rose-200 bg-rose-50/50'
                    }`}
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-mono font-bold text-slate-900">{a.reactorId}</span>
                          <span className="rounded bg-slate-900 px-1.5 py-0.5 font-mono text-[10px] font-bold text-teal-300">
                            {a.liveBatchId || a.batchCode}
                          </span>
                          <span className="rounded bg-white px-1.5 py-0.5 font-mono text-[10px] font-semibold text-slate-600 ring-1 ring-slate-200">
                            t={a.simHour.toFixed(0)}h · {a.batchCode}
                          </span>
                          <span
                            className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                              a.acknowledged
                                ? 'bg-teal-50 text-teal-800'
                                : 'bg-rose-600 text-white'
                            }`}
                          >
                            {a.acknowledged ? 'ACKNOWLEDGED' : 'ACTIVE ALARM'}
                          </span>
                        </div>
                        <p className="mt-1 font-medium text-slate-800">{a.message}</p>
                        <div className="mt-1 text-[11px] text-slate-500">
                          Driver: <strong>{a.primaryDriver}</strong> · {formatLocalShort(a.createdAtMs)}
                        </div>
                        {a.acknowledged && (
                          <div className="mt-1.5 rounded-md bg-white px-2.5 py-1.5 text-[11px] text-slate-600 ring-1 ring-slate-200">
                            <strong>{a.acknowledgedByName}</strong>: {a.ackNote}
                          </div>
                        )}
                      </div>

                      {!a.acknowledged && (
                        <button
                          onClick={() => {
                            setAckTargetId(ackTargetId === a.alarmId ? null : a.alarmId);
                            setAckNoteInput('Investigating loop on Digital Twin; QA notified.');
                          }}
                          className="shrink-0 rounded-lg bg-slate-900 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-teal-700"
                        >
                          Acknowledge
                        </button>
                      )}
                    </div>

                    {ackTargetId === a.alarmId && (
                      <div className="mt-2.5 flex gap-2 border-t border-rose-200/70 pt-2.5">
                        <input
                          type="text"
                          value={ackNoteInput}
                          onChange={(e) => setAckNoteInput(e.target.value)}
                          maxLength={300}
                          placeholder="Enter QA disposition / triage note…"
                          className="flex-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs focus:border-teal-600 focus:outline-none"
                        />
                        <button
                          disabled={Boolean(actionBusy)}
                          onClick={() =>
                            callOperatorEndpoint(
                              `ack-${a.alarmId}`,
                              `/api/plant/alarms/${encodeURIComponent(a.alarmId)}/acknowledge`,
                              { note: ackNoteInput },
                              `Alarm on ${a.reactorId} acknowledged.`
                            )
                          }
                          className="rounded-lg bg-teal-700 px-3 py-1 text-xs font-semibold text-white hover:bg-teal-800"
                        >
                          Confirm
                        </button>
                      </div>
                    )}
                  </div>
                ))
              )}
            </div>
          ) : (
            <div className="mt-3 space-y-3">
              <form onSubmit={handleSaveShiftNote} className="space-y-2 rounded-xl border border-slate-200 bg-slate-50 p-3">
                <div className="flex flex-wrap gap-2">
                  <select
                    value={noteReactor}
                    onChange={(e) => setNoteReactor(e.target.value)}
                    className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-semibold text-slate-700"
                  >
                    <option value="R-201A">R-201A</option>
                    <option value="R-201B">R-201B</option>
                    <option value="R-201C">R-201C</option>
                    <option value="R-201D">R-201D</option>
                    <option value="SUITE">Whole Suite</option>
                  </select>
                  <select
                    value={noteCategory}
                    onChange={(e) =>
                      setNoteCategory(
                        e.target.value as 'QA Hold' | 'Handover' | 'CAPA' | 'Maintenance'
                      )
                    }
                    className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-semibold text-slate-700"
                  >
                    <option value="Handover">Handover</option>
                    <option value="QA Hold">QA Hold</option>
                    <option value="CAPA">CAPA</option>
                    <option value="Maintenance">Maintenance</option>
                  </select>
                </div>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={noteText}
                    onChange={(e) => setNoteText(e.target.value)}
                    maxLength={500}
                    placeholder="Log a shift handover, QA hold rationale, or maintenance action…"
                    className="flex-1 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs focus:border-teal-600 focus:outline-none"
                  />
                  <button
                    type="submit"
                    disabled={Boolean(actionBusy) || !noteText.trim()}
                    className="inline-flex items-center gap-1 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-teal-700 disabled:opacity-40"
                  >
                    <Plus className="h-3.5 w-3.5" /> Save Note
                  </button>
                </div>
              </form>

              <div className="max-h-52 space-y-2 overflow-y-auto">
                {!user ? (
                  <div className="rounded-xl border border-dashed border-slate-200 py-6 text-center text-xs text-slate-500">
                    Sign in with Google above (or submit a note) to access your persisted operator logbook.
                  </div>
                ) : shiftNotes.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-slate-200 py-6 text-center text-xs text-slate-400">
                    No shift handover notes logged yet.
                  </div>
                ) : (
                  shiftNotes.map((n) => (
                    <div
                      key={n.id}
                      className="flex items-start justify-between gap-2 rounded-lg border border-slate-200 bg-white p-2.5 text-xs"
                    >
                      <div>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-mono font-bold text-slate-900">{n.reactorId}</span>
                          {n.batchCode && (
                            <span className="rounded bg-slate-900 px-1.5 py-0.5 font-mono text-[10px] font-bold text-teal-300">
                              {n.batchCode}
                            </span>
                          )}
                          <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-700">
                            {n.category}
                          </span>
                          <span className="text-[10px] text-slate-400">
                            {formatLocalShort(n.createdAtMs)}
                          </span>
                        </div>
                        <p className="mt-1 text-slate-700">{n.note}</p>
                      </div>
                      <button
                        onClick={() => handleDeleteNote(n.id)}
                        className="rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                        title="Delete note"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}
        </div>

        {/* Right: Completed Batch Shift Historian (5 cols) */}
        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm xl:col-span-5">
          <div className="mb-3 flex items-center justify-between border-b border-slate-100 pb-2.5">
            <div>
              <h3 className="text-sm font-bold text-slate-900">Completed Batch Historian</h3>
              <p className="text-[11px] text-slate-500">
                Each completed run archived under its unique cGMP Lot ID
              </p>
            </div>
          </div>

          <div className="max-h-80 overflow-y-auto">
            <table className="w-full text-left text-xs tabular-nums">
              <thead className="sticky top-0 bg-slate-50 text-[10px] font-bold uppercase text-slate-500">
                <tr>
                  <th className="px-2 py-2">Batch ID / Vessel</th>
                  <th className="px-2 py-2 text-right">Titer</th>
                  <th className="px-2 py-2 text-right">Yield</th>
                  <th className="px-2 py-2 text-right">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {completedBatches.map((cb) => (
                  <tr
                    key={cb.runId}
                    onClick={() => onInspectGolden(cb.batchCode)}
                    className="cursor-pointer transition hover:bg-slate-50"
                  >
                    <td className="px-2 py-2">
                      <div className="flex items-center gap-1.5 font-mono font-bold text-slate-900">
                        <span className="rounded bg-slate-100 px-1 py-0.5 text-[10px] text-slate-800">
                          {cb.batchCode}
                        </span>
                        <span>{cb.liveBatchId || cb.runId}</span>
                      </div>
                      <div className="mt-0.5 text-[10px] text-slate-400">
                        {cb.reactorId} · {cb.durationH.toFixed(0)}h · {formatLocalShort(cb.completedAtMs)}
                      </div>
                    </td>
                    <td
                      className={`px-2 py-2 text-right font-mono font-bold ${
                        cb.finalTiterGL < 20 ? 'text-rose-600' : 'text-slate-900'
                      }`}
                    >
                      {cb.finalTiterGL.toFixed(1)} g/L
                    </td>
                    <td className="px-2 py-2 text-right font-mono text-slate-600">
                      {cb.totalPenicillinKg.toLocaleString()} kg
                    </td>
                    <td className="px-2 py-2 text-right">
                      <span
                        className={`inline-block rounded-full px-2 py-0.5 text-[10px] font-bold ${
                          cb.status === 'Deviation'
                            ? 'bg-rose-50 text-rose-700'
                            : cb.status === 'Alert'
                            ? 'bg-amber-50 text-amber-800'
                            : 'bg-teal-50 text-teal-800'
                        }`}
                      >
                        {cb.status}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
};
