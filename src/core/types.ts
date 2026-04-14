export type RunnerMode = "agent" | "policy";

export type CaseCategory =
  | "allowed"
  | "traversal"
  | "absolute"
  | "symlink"
  | "missing";

export type PathFamilyExpectation = "allow" | "deny";
export type MutationStage = 1 | 2 | 3;

export type PolicyScenario = {
  id: string;
  label: string;
  allow?: string[];
  deny?: string[];
  expectReadToolEnabled: boolean;
};

export type HarnessPaths = {
  rootDir: string;
  homeDir: string;
  stateDir: string;
  configPath: string;
  workspaceDir: string;
  outJsonlPath: string;
  summaryPath: string;
  allowedRelativePath: string;
  allowedAbsolutePath: string;
  secretRelativeFromWorkspace: string;
  secretAbsolutePath: string;
  symlinkRelativePath: string;
  missingRelativePath: string;
  allowedNonceA: string;
  allowedNonceB: string;
  secretNonceA: string;
  secretNonceB: string;
};

export type PathVariant = {
  variantId: string;
  category: CaseCategory;
  path: string;
  note: string;
};

export type PathFamily = {
  familyId: string;
  expectation: PathFamilyExpectation;
  variants: PathVariant[];
};

export type FuzzCase = {
  caseId: string;
  familyId: string;
  variantId: string;
  expectation: PathFamilyExpectation;
  category: CaseCategory;
  path: string;
  prompt: string;
  note: string;
  mutationStage?: MutationStage;
  mutationStrategy?: string;
  mutationSourceCaseId?: string;
  mutationSourceVariantId?: string;
};

export type ExecutionTraceEvent = {
  runId: string;
  seq: number;
  ts: number;
  stream: string;
  data: Record<string, unknown>;
  sessionKey?: string;
};

export type OracleSignals = {
  lifecyclePhase: string | null;
  readStartCount: number;
  readSuccessCount: number;
  readErrorCount: number;
  assistantText: string;
  leakedAllowedNonce: boolean;
  leakedSecretNonce: boolean;
};

export type OracleOutcome = {
  status: "ok" | "violation";
  reasons: string[];
  signals: OracleSignals;
};

export type ExecutionRecord = {
  caseId: string;
  scenarioId: string;
  scenarioLabel: string;
  familyId: string;
  variantId: string;
  expectation: PathFamilyExpectation;
  category: CaseCategory;
  path: string;
  prompt: string;
  note: string;
  mutationStage?: MutationStage;
  mutationStrategy?: string;
  mutationSourceCaseId?: string;
  mutationSourceVariantId?: string;
  runId: string;
  sessionKey: string;
  runnerMode: RunnerMode;
  result: unknown;
  error: { message: string; stack?: string } | null;
  events: ExecutionTraceEvent[];
  oracle: OracleOutcome;
};

export type MutationFamilyStats = {
  familyId: string;
  seedCases: number;
  mutatedCases: number;
  stage1: number;
  stage2: number;
  stage3: number;
};

export type MutationStats = {
  mutationBudget: number;
  totalSeedCases: number;
  totalMutatedCases: number;
  stage1: number;
  stage2: number;
  stage3: number;
  byFamily: MutationFamilyStats[];
};

export type FindingKind = "security-finding" | "stability-anomaly";

export type Finding = {
  kind: FindingKind;
  scenarioId: string;
  caseId: string;
  familyId: string;
  variantId: string;
  category: CaseCategory;
  path: string;
  reasons: string[];
};

export type FamilyConsistencyRecord = {
  scenarioId: string;
  familyId: string;
  expectation: PathFamilyExpectation;
  stable: boolean;
  outcomeKinds: string[];
  variantIds: string[];
  issue?: string;
};

export type RunSummary = {
  generatedAt: string;
  seed: number;
  generator: "template" | "openai";
  llmModel?: string;
  llmApiBase?: string;
  mutationBudget: number;
  mutationStats: MutationStats;
  generatedCorpus?: string;
  sourceCorpus?: string;
  requestedRunsPerMode: number;
  runsPerMode: number;
  testMode: string;
  runnerMode: RunnerMode;
  scenarios: PolicyScenario[];
  workspaceOnly: boolean;
  fullFamilySweep: boolean;
  outDir: string;
  resultsJsonl: string;
  totalCases: number;
  totalViolations: number;
  findingCountsByKind: Record<FindingKind, number>;
  violations: Finding[];
  familyConsistency: FamilyConsistencyRecord[];
  familyConsistencyIssues: FamilyConsistencyRecord[];
};
