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
  liveBatchId?: string;
  reactorId?: string;
  sourceType?: 'historical' | 'live_plant';
  isLiveRunning?: boolean;
  startedAtMs?: number;
  completedAtMs?: number;
  templateBatchCode?: string;
  processInputs?: SimulatedProcessInputs;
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

export interface ProcessStepPlan {
  stepNumber: number;
  stepCode: 'CIP_SIP' | 'INOCULATION' | 'GROWTH' | 'PRODUCTION' | 'HARVEST';
  name: string;
  shortName: string;
  startH: number;
  endH: number;
  durationH: number;
  equipment: string;
  keyCpps?: string[];
  activeOperation?: string;
}

export interface SimulatedProcessInputs {
  controlStrategy: ControlStrategy;
  templateBatchCode: string;
  plannedDurationH: number;
  tempSetpointC: number;
  phSetpoint: number;
  doTargetMgL: number;
  sugarFeedBaseLH: number;
  paaFeedBaseLH: number;
  aerationRateLMin: number;
  inoculumLot: string;
  expectedTiterGL: number;
  stepPlan: ProcessStepPlan[];
}

export interface ProcessStepAnalysis {
  stepNumber: number;
  stepCode: 'CIP_SIP' | 'INOCULATION' | 'GROWTH' | 'PRODUCTION' | 'HARVEST';
  name: string;
  shortName: string;
  equipment: string;
  keyCpps: string[];
  activeOperation: string;
  meanH: number;
  minH: number;
  p50H: number;
  p90H: number;
  startH: number;
  endH: number;
  shareOfCyclePct: number;
}

export interface RegimeDurationStat {
  regime: string;
  count: number;
  minH: number;
  meanH: number;
  p50H: number;
  maxH: number;
  meanTiterGL: number;
  inSpecPct: number;
}

export interface ProcessAnalysisPayload {
  totalAnalyzedBatches: number;
  historicalBatchCount: number;
  newPlantBatchCount: number;
  fermentationStats: {
    minH: number;
    p10H: number;
    p50H: number;
    meanH: number;
    p90H: number;
    maxH: number;
  };
  cipTurnaroundH: number;
  fullCycleMeanH: number;
  bioreactorCount: number;
  optimalStaggerH: number;
  monthlyThroughputBatches: number;
  annualThroughputBatches: number;
  suiteUtilizationPct: number;
  steps: ProcessStepAnalysis[];
  byRegime: RegimeDurationStat[];
}

export interface ReactorCurrentStep {
  stepNumber: number;
  stepCode: 'CIP_SIP' | 'INOCULATION' | 'GROWTH' | 'PRODUCTION' | 'HARVEST';
  name: string;
  shortName: string;
  elapsedInStepH: number;
  stepDurationH: number;
  stepProgressPct: number;
  equipment: string;
  activeOperation: string;
}

export interface ReactorStepNode {
  stepNumber: number;
  stepCode: 'CIP_SIP' | 'INOCULATION' | 'GROWTH' | 'PRODUCTION' | 'HARVEST';
  name: string;
  shortName: string;
  startH: number;
  endH: number;
  durationH: number;
  equipment: string;
  status: 'completed' | 'active' | 'upcoming';
}

export interface NextScheduledSummary {
  slotId: string;
  batchId: number;
  batchCode: string;
  liveBatchId: string;
  plannedStartMs: number;
  plannedEndMs: number;
  plannedDurationH: number;
  controlStrategy: ControlStrategy;
  expectedTiterGL: number;
}

export interface ScheduledBatchSlot {
  slotId: string;
  reactorId: string;
  lineName: string;
  batchId: number;
  batchCode: string;
  liveBatchId: string;
  sequenceOrder: number;
  cipStartMs: number;
  cipEndMs: number;
  plannedStartMs: number;
  plannedEndMs: number;
  processInputs: SimulatedProcessInputs;
  status: 'SCHEDULED' | 'INITIATED';
  autoGenerated: boolean;
  updatedBy?: string;
  updatedAtMs?: number;
}

export interface DatasetInfo {
  name: string;
  doi: string;
  citation: string;
  license: string;
  bioreactorScaleL: number;
  organism: string;
  totalBatches: number;
  historicalBatches?: number;
  newPlantBatches?: number;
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
  processAnalysis?: ProcessAnalysisPayload;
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
  batchId?: number;
  runId: string;
  liveBatchId: string;
  nextBatchId?: string;
  batchCode: string;
  templateBatchCode?: string;
  processInputs?: SimulatedProcessInputs;
  lifecycleState: 'RUNNING' | 'CIP_SIP' | 'ALARM' | 'QA_HOLD';
  phase: string;
  currentStep?: ReactorCurrentStep;
  stepTimeline?: ReactorStepNode[];
  nextScheduled?: NextScheduledSummary | null;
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
  batchId?: number;
  liveBatchId: string;
  reactorId: string;
  batchCode: string;
  templateBatchCode?: string;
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
    totalCampaignBatches?: number;
    newPlantBatchesCount?: number;
    scheduledUpcomingCount?: number;
    rollingRftPct: number;
    cumulativeYieldKg: number;
  };
  reactors: LiveReactor[];
  completedBatches: CompletedBatchRecord[];
  alarms: PlantAlarmRecord[];
  schedule?: ScheduledBatchSlot[];
  processAnalysis?: ProcessAnalysisPayload;
  faultScenarios: FaultScenarioOption[];
}

export interface SchedulePayload {
  serverTimeMs: number;
  cadenceLabel: string;
  storageMode: string;
  summary: LivePlantPayload['summary'];
  processAnalysis: ProcessAnalysisPayload;
  reactors: LiveReactor[];
  schedule: ScheduledBatchSlot[];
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

