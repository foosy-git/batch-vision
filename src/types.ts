export interface VariableMeta {
  key: string;
  label: string;
  unit: string;
  category: string;
}

export interface Contributor {
  variable: string;
  label: string;
  unit: string;
  sharePct: number;
  peakZ: number;
}

export type ControlStrategy =
  | 'Recipe-Driven'
  | 'Operator-Controlled'
  | 'Raman PAT / APC'
  | 'Fault / Deviation';

export type BatchStatus = 'In-Control' | 'Alert' | 'Deviation';

export interface BatchSummary {
  batchId: number;
  batchCode: string;
  controlStrategy: ControlStrategy;
  dataSplit: string;
  sourceFile: string;
  rawSampleCount: number;
  durationH: number;
  finalTiterGL: number;
  peakTiterGL: number;
  finalVolumeL: number;
  totalPenicillinKg: number;
  productivityGLH: number;
  peakBiomassGL: number | null;
  maxViscosityCP: number | null;
  meanTempC: number;
  minTempC: number;
  maxTempC: number;
  meanPh: number;
  minPh: number;
  maxPh: number;
  minDoMgL: number;
  meanDoMgL: number;
  meanAeration: number;
  minAeration: number;
  meanSugarFeed: number;
  faultActive: boolean;
  faultWindow: [number, number] | null;
  maxT2: number;
  meanT2: number;
  maxSpe: number;
  meanSpe: number;
  t2AlarmCount: number;
  speAlarmCount: number;
  outOfEnvelopePct: number;
  peakAnomalyTimeH: number | null;
  contributors: Contributor[];
  diagnosticLabel: string;
  status: BatchStatus;
}

export interface SeriesPoint {
  timeH: number;
  actualTimeH: number;
  sourceRow: number;
  sourceRowRange: [number, number];
  faultRef: number;
  t2: number;
  spe: number;
  maxZ: number;
  penicillin: number | null;
  do2: number | null;
  tempC: number | null;
  ph: number | null;
  sugarFeed: number | null;
  aeration: number | null;
  volume: number | null;
  co2: number | null;
  our: number | null;
  paaFlow: number | null;
  substrate: number | null;
  coolingWater: number | null;
  cer: number | null;
  pressure: number | null;
  baseFlow: number | null;
  acidFlow: number | null;
  [key: string]: number | null | [number, number];
}

export interface OfflineSample {
  timeH: number;
  sourceRow: number;
  sourceFile: string;
  penicillinOffline: number | null;
  biomassOffline: number | null;
  paaOffline: number | null;
  nh3Offline: number | null;
  viscosityOffline: number | null;
}

export interface BatchDetailPayload {
  meta: BatchSummary;
  series: SeriesPoint[];
  offline: OfflineSample[];
}

export interface EnvelopeVarStats {
  mean: number;
  std: number;
  p10: number;
  p50: number;
  p90: number;
  lcl2: number;
  ucl2: number;
  lcl3: number;
  ucl3: number;
}

export interface EnvelopeSlice {
  timeH: number;
  nRef: number;
  [key: string]: number | EnvelopeVarStats;
}

export interface MspcLimits {
  t2Warning95: number;
  t2Action99: number;
  speWarning95: number;
  speAction99: number;
  explainedVariance: number[];
  cumulativeVariance: number;
  pcaVariables: string[];
}

export interface GoldenEnvelopePayload {
  ramanPat: EnvelopeSlice[];
  allNormal: EnvelopeSlice[];
  mspcLimits: MspcLimits;
}

export interface CapabilityMetrics {
  n: number;
  mean: number;
  std: number;
  sigmaWithin: number;
  min: number;
  max: number;
  lsl: number | null;
  usl: number | null;
  ucl3: number;
  lcl3: number;
  cp: number | null;
  cpk: number | null;
  pp: number | null;
  ppk: number | null;
  inSpecPct: number;
}

export interface RegimeCpv {
  count: number;
  titer: CapabilityMetrics;
  yieldKg: CapabilityMetrics;
  durationH: CapabilityMetrics;
  temperatureC: CapabilityMetrics;
  ph: CapabilityMetrics;
  deviationCount: number;
  alertCount: number;
  inControlCount: number;
}

export interface NelsonFlag {
  index: number;
  z: number;
  reasons: string[];
}

export interface DatasetInfo {
  name: string;
  doi: string;
  citation: string;
  license: string;
  bioreactorScaleL: number;
  organism: string;
  totalBatches: number;
  totalRawSamples: number;
  samplingResolutionH: number;
  gridResolutionH: number;
  variables: VariableMeta[];
}

export interface OverviewPayload {
  dataset: DatasetInfo;
  mspcLimits: MspcLimits;
  cpvByRegime: Record<string, RegimeCpv>;
  nelsonFlags: Record<string, NelsonFlag>;
  batches: BatchSummary[];
}

export interface LiveTrendPoint {
  timeH: number;
  penicillin: number | null;
  tempC: number | null;
  ph: number | null;
  do2: number | null;
  t2: number;
}

export interface LiveReactor {
  reactorId: string;
  lineName: string;
  controlMode: string;
  runNumber: number;
  runId: string;
  liveBatchId: string;
  nextBatchId?: string;
  batchCode: string;
  lifecycleState: 'RUNNING' | 'CIP_SIP' | 'ALARM' | 'QA_HOLD';
  phase: string;
  startedAtMs: number;
  cipEndsAtMs: number;
  durationH: number;
  simHour: number;
  progressPct: number;
  liveTiterGL: number;
  liveTempC: number;
  livePh: number;
  liveDoMgL: number;
  liveVolumeL: number;
  liveAeration: number;
  liveSugarFeed: number;
  liveT2: number;
  liveSpe: number;
  severity: 'normal' | 'warn' | 'alarm';
  activeFaultLabel: string;
  lastSyncedAtMs: number;
  recentTrend: LiveTrendPoint[];
}

export interface LiveBatchContext {
  reactorId: string;
  lineName: string;
  liveBatchId: string;
  batchCode: string;
  simHour: number;
  lifecycleState: LiveReactor['lifecycleState'];
  controlMode: string;
}

export interface CompletedBatchRecord {
  runId: string;
  liveBatchId: string;
  reactorId: string;
  batchCode: string;
  controlStrategy: string;
  startedAtMs: number;
  completedAtMs: number;
  durationH: number;
  finalTiterGL: number;
  totalPenicillinKg: number;
  maxT2: number;
  maxSpe: number;
  status: BatchStatus;
  diagnosticLabel: string;
}

export interface PlantAlarmRecord {
  alarmId: string;
  reactorId: string;
  runId: string;
  liveBatchId: string;
  batchCode: string;
  simHour: number;
  severity: 'warn' | 'alarm';
  message: string;
  primaryDriver: string;
  createdAtMs: number;
  acknowledged: boolean;
  acknowledgedByUid: string;
  acknowledgedByName: string;
  acknowledgedAtMs: number;
  ackNote: string;
}

export interface FaultScenarioOption {
  key: string;
  batchCode: string;
  simHour: number;
  label: string;
}

export interface LivePlantPayload {
  serverTimeMs: number;
  cadenceLabel: string;
  storageMode: string;
  summary: {
    activeReactors: number;
    cipReactors: number;
    alarmReactors: number;
    unackedAlarms: number;
    completedRunsCount: number;
    rollingRftPct: number;
    cumulativeYieldKg: number;
  };
  reactors: LiveReactor[];
  completedBatches: CompletedBatchRecord[];
  alarms: PlantAlarmRecord[];
  faultScenarios: FaultScenarioOption[];
}

export interface ShiftNoteRecord {
  id: string;
  ownerId: string;
  authorName: string;
  reactorId: string;
  batchCode: string;
  category: 'QA Hold' | 'Handover' | 'CAPA' | 'Maintenance';
  note: string;
  createdAtMs: number;
}

