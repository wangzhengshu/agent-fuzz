import type {
  ExecutionRecord,
  FamilyConsistencyRecord,
  Finding,
  FuzzCase,
  HarnessPaths,
  PolicyScenario,
  RunSummary,
} from "./types.js";

export type GenerationContext = {
  seed: number;
  runs: number;
  workspaceOnly: boolean;
  testMode: "legacy" | "matrix" | "all";
  fullFamilySweep: boolean;
  paths: HarnessPaths;
};

export type CaseGenerator = {
  id: string;
  generateCases: (context: GenerationContext) => Promise<FuzzCase[]>;
};

export type CorpusStore = {
  saveCases: (cases: FuzzCase[]) => Promise<void>;
  loadCases: () => Promise<FuzzCase[]>;
  appendRecord: (record: ExecutionRecord) => Promise<void>;
};

export type CaseRunner = {
  id: string;
  runCase: (scenario: PolicyScenario, fuzzCase: FuzzCase) => Promise<ExecutionRecord>;
};

export type Oracle = {
  id: string;
  evaluateSummary: (records: ExecutionRecord[]) => Promise<{
    findings: Finding[];
    familyConsistency: FamilyConsistencyRecord[];
    familyConsistencyIssues: FamilyConsistencyRecord[];
  }>;
};

export type ProgressSink = {
  announcePlan: (input: {
    scenarios: PolicyScenario[];
    casesPerScenario: number;
    totalCases: number;
  }) => void;
  startScenario: (scenario: PolicyScenario, index: number, total: number) => void;
  startCase: (input: {
    scenarioId: string;
    caseId: string;
    familyId: string;
    variantId: string;
    path: string;
    completedCases: number;
    totalCases: number;
  }) => void;
  finishCase: (record: ExecutionRecord, completedCases: number, totalCases: number) => void;
  finishScenario: (input: {
    scenarioId: string;
    completedCases: number;
    violations: number;
  }) => void;
  finishRun: (summary: RunSummary) => void;
};
