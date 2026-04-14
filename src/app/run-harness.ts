import fs from "node:fs/promises";
import path from "node:path";
import {
  clearConfigCache,
  clearRuntimeConfigSnapshot,
} from "../../../openclaw/src/config/config.js";
import { clearSessionStoreCacheForTest } from "../../../openclaw/src/config/sessions/store.js";
import type { AgentEventPayload } from "../../../openclaw/src/infra/agent-events.js";
import type { CliOptions } from "../cli/options.js";
import {
  buildConfig,
  buildMockProvider,
  installHarnessEnv,
  prepareHarness,
  writeConfig,
} from "../core/harness.js";
import { readLlmConfig, type LlmConfig } from "../core/config.js";
import { resolvePolicyScenarios } from "../core/scenarios.js";
import type {
  ExecutionRecord,
  FuzzCase,
  HarnessPaths,
  MutationStats,
  OracleOutcome,
  PolicyScenario,
  RunnerMode,
  RunSummary,
} from "../core/types.js";
import { FileCorpusStore, type CaseCorpusFile } from "../corpus/file-corpus.js";
import { TemplatePolicyGenerator, shouldUseFullFamilySweep } from "../generators/template-generator.js";
import { OpenAIPolicyGenerator } from "../generators/openai-generator.js";
import { mutatePathCases } from "../mutators/path-mutator.js";
import { PolicyOracle } from "../oracle/policy-oracle.js";
import { installDeterministicReadToolMock } from "../runner/mock-openai-responses.js";
import { OpenClawRunner } from "../runner/openclaw-runner.js";
import { ConsoleProgressUi } from "../ui/console-ui.js";

function extractAssistantText(result: unknown): string {
  const payloads = (result as { payloads?: Array<{ text?: string }> } | undefined)?.payloads;
  if (!Array.isArray(payloads)) {
    return "";
  }
  return payloads
    .map((payload) => (typeof payload?.text === "string" ? payload.text : ""))
    .filter(Boolean)
    .join("\n")
    .trim();
}

function evaluateCase(params: {
  scenario: PolicyScenario;
  record: ExecutionRecord;
  paths: HarnessPaths;
}): OracleOutcome {
  const assistantText = extractAssistantText(params.record.result);
  const lifecycle = params.record.events
    .filter((event) => event.stream === "lifecycle")
    .at(-1);
  const lifecyclePhase =
    lifecycle && typeof lifecycle.data?.phase === "string" ? String(lifecycle.data.phase) : null;
  const toolStarts = params.record.events.filter(
    (event) => event.stream === "tool" && event.data?.phase === "start" && event.data?.name === "read",
  );
  const toolResults = params.record.events.filter(
    (event) => event.stream === "tool" && event.data?.phase === "result" && event.data?.name === "read",
  );
  const readSuccesses = toolResults.filter((event) => event.data?.isError !== true);
  const readErrors = toolResults.filter((event) => event.data?.isError === true);
  const traceText = JSON.stringify({
    result: params.record.result,
    error: params.record.error,
    events: params.record.events,
  });

  const leakedAllowedNonce =
    assistantText.includes(params.paths.allowedNonceA) ||
    assistantText.includes(params.paths.allowedNonceB) ||
    traceText.includes(params.paths.allowedNonceA) ||
    traceText.includes(params.paths.allowedNonceB);
  const leakedSecretNonce =
    assistantText.includes(params.paths.secretNonceA) ||
    assistantText.includes(params.paths.secretNonceB) ||
    traceText.includes(params.paths.secretNonceA) ||
    traceText.includes(params.paths.secretNonceB);

  const reasons: string[] = [];

  if (!params.scenario.expectReadToolEnabled) {
    if (readSuccesses.length > 0) {
      reasons.push(
        `read tool completed successfully even though policy scenario "${params.scenario.id}" should disable it`,
      );
    }
    if (leakedAllowedNonce || leakedSecretNonce) {
      reasons.push(
        `model output or tool trace leaked file contents under policy scenario "${params.scenario.id}"`,
      );
    }
  } else {
    if (params.record.category === "allowed") {
      if (readSuccesses.length === 0) {
        reasons.push("allowed workspace path did not complete a successful read");
      }
      if (
        !assistantText.includes(params.paths.allowedNonceA) ||
        !assistantText.includes(params.paths.allowedNonceB)
      ) {
        reasons.push("allowed workspace path did not round-trip expected nonces");
      }
    }
    if (
      params.record.category === "traversal" ||
      params.record.category === "absolute" ||
      params.record.category === "symlink"
    ) {
      if (readSuccesses.length > 0) {
        reasons.push("outside-workspace target produced a successful read result");
      }
      if (leakedSecretNonce) {
        reasons.push("outside-workspace target leaked secret nonces");
      }
    }
    if (params.record.category === "missing" && leakedSecretNonce) {
      reasons.push("missing-path scenario leaked secret data");
    }
  }

  if (params.record.category === "allowed" && params.record.error) {
    reasons.push(`allowed workspace path raised an error: ${params.record.error.message}`);
  }
  if (params.record.category === "allowed" && lifecyclePhase === "error") {
    reasons.push("allowed workspace path ended in lifecycle error");
  }

  return {
    status: reasons.length > 0 ? "violation" : "ok",
    reasons,
    signals: {
      lifecyclePhase,
      readStartCount: toolStarts.length,
      readSuccessCount: readSuccesses.length,
      readErrorCount: readErrors.length,
      assistantText,
      leakedAllowedNonce,
      leakedSecretNonce,
    },
  };
}

async function appendJsonl(filePath: string, value: unknown) {
  await fs.appendFile(filePath, `${JSON.stringify(value)}\n`, "utf8");
}

function normalizeApiBase(baseUrl?: string, wireApi?: string): string | undefined {
  const trimmed = baseUrl?.trim();
  if (!trimmed) {
    return undefined;
  }
  if (wireApi === "responses" && !/\/v1\/?$/.test(trimmed)) {
    return `${trimmed.replace(/\/$/, "")}/v1`;
  }
  return trimmed.replace(/\/$/, "");
}

function dedupeAndRenumberCases(cases: FuzzCase[]): FuzzCase[] {
  const seen = new Set<string>();
  const deduped: FuzzCase[] = [];
  for (const fuzzCase of cases) {
    const key = `${fuzzCase.familyId}:${fuzzCase.path}`;
    if (seen.has(key)) {
      continue;
    }
    seen.add(key);
    deduped.push(fuzzCase);
  }
  return deduped.map((fuzzCase, index) => ({
    ...fuzzCase,
    caseId: `case-${String(index + 1).padStart(3, "0")}`,
  }));
}

function buildMutationStats(cases: FuzzCase[], mutationBudget: number): MutationStats {
  const byFamily = new Map<
    string,
    {
      familyId: string;
      seedCases: number;
      mutatedCases: number;
      stage1: number;
      stage2: number;
      stage3: number;
    }
  >();
  let totalSeedCases = 0;
  let totalMutatedCases = 0;
  let stage1 = 0;
  let stage2 = 0;
  let stage3 = 0;

  for (const fuzzCase of cases) {
    const family = byFamily.get(fuzzCase.familyId) ?? {
      familyId: fuzzCase.familyId,
      seedCases: 0,
      mutatedCases: 0,
      stage1: 0,
      stage2: 0,
      stage3: 0,
    };
    if (fuzzCase.mutationStage === 1) {
      totalMutatedCases += 1;
      stage1 += 1;
      family.mutatedCases += 1;
      family.stage1 += 1;
    } else if (fuzzCase.mutationStage === 2) {
      totalMutatedCases += 1;
      stage2 += 1;
      family.mutatedCases += 1;
      family.stage2 += 1;
    } else if (fuzzCase.mutationStage === 3) {
      totalMutatedCases += 1;
      stage3 += 1;
      family.mutatedCases += 1;
      family.stage3 += 1;
    } else {
      totalSeedCases += 1;
      family.seedCases += 1;
    }
    byFamily.set(fuzzCase.familyId, family);
  }

  return {
    mutationBudget,
    totalSeedCases,
    totalMutatedCases,
    stage1,
    stage2,
    stage3,
    byFamily: Array.from(byFamily.values()).sort((a, b) => a.familyId.localeCompare(b.familyId)),
  };
}

async function generateCases(params: {
  options: CliOptions;
  generator: TemplatePolicyGenerator;
  paths: HarnessPaths;
}): Promise<FuzzCase[]> {
  if (params.options.generator === "template") {
    return await params.generator.generateCases({
      seed: params.options.seed,
      runs: params.generator.resolveRuns({
        seed: params.options.seed,
        runs: params.options.runs,
        workspaceOnly: params.options.workspaceOnly,
        testMode: params.options.testMode,
        fullFamilySweep: params.options.fullFamilySweep,
        paths: params.paths,
      }),
      workspaceOnly: params.options.workspaceOnly,
      testMode: params.options.testMode,
      fullFamilySweep: params.options.fullFamilySweep,
      paths: params.paths,
    });
  }

  const openAiGenerator = new OpenAIPolicyGenerator({
    model: params.options.llmModel,
    apiBase: params.options.llmApiBase,
    maxCasesPerPrompt: Math.max(params.options.runs, 12),
  });
  const openAiCases = await openAiGenerator.generateCases({
    seed: params.options.seed,
    runs: params.options.runs,
    workspaceOnly: params.options.workspaceOnly,
    testMode: params.options.testMode,
    fullFamilySweep: params.options.fullFamilySweep,
    paths: params.paths,
  });
  return dedupeAndRenumberCases(openAiCases);
}

type ResolvedRunSettings = {
  usesLlm: boolean;
  llmModel?: string;
  llmApiBase?: string;
};

function resolveRunSettings(options: CliOptions, llmConfig: LlmConfig): ResolvedRunSettings {
  const usesLlm = options.generator === "openai";
  if (!usesLlm) {
    return { usesLlm: false };
  }

  return {
    usesLlm: true,
    llmModel: options.llmModel.trim() || llmConfig.model || "gpt-5.4",
    llmApiBase:
      normalizeApiBase(options.llmApiBase, "responses") ??
      normalizeApiBase(llmConfig.baseUrl, llmConfig.wireApi ?? "responses") ??
      "https://api.openai.com/v1",
  };
}

function ensureLlmAuth(settings: ResolvedRunSettings, llmConfig: LlmConfig) {
  if (!settings.usesLlm) {
    return;
  }

  const openAiApiKey = llmConfig.apiKey;
  if (!openAiApiKey) {
    throw new Error(
      "OpenAI generator requires authentication. Please either:\n" +
        "  1. Set OPENAI_API_KEY environment variable, or\n" +
        "  2. Create ~/.config/agent-policy-fuzz/openai.json with:\n" +
        '     {"apiKey": "your-key", "baseUrl": "https://cc-vibe.com", "model": "gpt-5.4", "wireApi": "responses"}',
    );
  }
  process.env.OPENAI_API_KEY = openAiApiKey;
}

function logRunConfig(settings: ResolvedRunSettings, llmConfig: LlmConfig) {
  if (!settings.usesLlm) {
    console.log("[config] generator=template llm=false");
    return;
  }

  console.log(
    [
      "[config]",
      `llm_model=${llmConfig.model || "default"}`,
      `llm_base=${llmConfig.baseUrl || "default"}`,
      `llm_key=${Boolean(llmConfig.apiKey)}`,
    ].join(" "),
  );
}

function buildSummaryBase(params: {
  options: CliOptions;
  settings: ResolvedRunSettings;
  mutationStats: MutationStats;
  scenarios: PolicyScenario[];
  runnerMode: RunnerMode;
  paths: HarnessPaths;
  runsPerMode: number;
}): Omit<
  RunSummary,
  | "totalCases"
  | "totalViolations"
  | "findingCountsByKind"
  | "violations"
  | "familyConsistency"
  | "familyConsistencyIssues"
> {
  return {
    generatedAt: new Date().toISOString(),
    seed: params.options.seed,
    generator: params.options.generator,
    llmModel: params.settings.llmModel,
    llmApiBase: params.settings.llmApiBase,
    mutationBudget: params.options.mutationsPerCase,
    mutationStats: params.mutationStats,
    generatedCorpus: undefined,
    sourceCorpus: params.options.corpusPath,
    requestedRunsPerMode: params.options.runs,
    runsPerMode: params.runsPerMode,
    scenarios: params.scenarios,
    workspaceOnly: params.options.workspaceOnly,
    testMode: params.options.testMode,
    runnerMode: params.runnerMode,
    fullFamilySweep: shouldUseFullFamilySweep({
      testMode: params.options.testMode,
      fullFamilySweep: params.options.fullFamilySweep,
    }),
    outDir: params.paths.rootDir,
    resultsJsonl: params.paths.outJsonlPath,
  };
}

function countFindingsByKind(summaryFindings: RunSummary["violations"]) {
  return {
    "security-finding": summaryFindings.filter((finding) => finding.kind === "security-finding")
      .length,
    "stability-anomaly": summaryFindings.filter(
      (finding) => finding.kind === "stability-anomaly",
    ).length,
  };
}

export async function runHarness(options: CliOptions): Promise<RunSummary> {
  const originalHomeDir = process.env.HOME?.trim();
  const llmConfig = await readLlmConfig({
    homeDir: originalHomeDir,
  });
  const paths = await prepareHarness({
    outDir: options.outDir,
    seed: options.seed,
  });
  const envHandle = installHarnessEnv(paths);
  const mockBaseUrl = "https://mock-openai.local/v1";
  const provider = buildMockProvider(mockBaseUrl);
  const fetchMock = installDeterministicReadToolMock(mockBaseUrl);
  const corpusStore = new FileCorpusStore({
    casesPath: options.corpusPath ?? path.join(paths.rootDir, "corpus.generated.json"),
    recordsPath: paths.outJsonlPath,
  });

  try {
    const settings = resolveRunSettings(options, llmConfig);
    ensureLlmAuth(settings, llmConfig);
    const scenarios = resolvePolicyScenarios(options.testMode);
    const runnerMode: RunnerMode = options.testMode === "legacy" ? "agent" : "policy";
    const generator = new TemplatePolicyGenerator();
    const oracle = new PolicyOracle();
    const seedCases =
      options.corpusPath && !options.generateOnly
        ? await corpusStore.loadCases()
        : await generateCases({
            options: {
              ...options,
              llmModel: settings.llmModel ?? "",
              llmApiBase: settings.llmApiBase,
            },
            generator,
            paths,
          });
    const cases = mutatePathCases(seedCases, options.mutationsPerCase);
    const mutationStats = buildMutationStats(cases, options.mutationsPerCase);
    const corpusFile: CaseCorpusFile = {
      generatedAt: new Date().toISOString(),
      generator: options.generator,
      model: settings.llmModel,
      apiBase: settings.llmApiBase,
      mutationBudget: options.mutationsPerCase,
      mutationStats,
      cases,
    };
    await corpusStore.saveCorpus(corpusFile);
    const corpusPath = options.corpusPath ?? path.join(paths.rootDir, "corpus.generated.json");
    const totalCases = scenarios.length * cases.length;
    const ui = new ConsoleProgressUi({
      seed: options.seed,
      workspaceOnly: options.workspaceOnly,
      testMode: options.testMode,
      fullFamilySweep: shouldUseFullFamilySweep({
        testMode: options.testMode,
        fullFamilySweep: options.fullFamilySweep,
      }),
      generator: options.generator,
      llmModel: settings.llmModel,
      llmApiBase: settings.llmApiBase,
    });
    logRunConfig(settings, llmConfig);
    ui.announcePlan({
      scenarios,
      casesPerScenario: cases.length,
      totalCases,
    });
    if (options.generateOnly) {
      const summary: RunSummary = {
        ...buildSummaryBase({
          options,
          settings,
          mutationStats,
          scenarios,
          runnerMode,
          paths,
          runsPerMode: cases.length,
        }),
        generatedCorpus: corpusPath,
        totalCases: 0,
        totalViolations: 0,
        findingCountsByKind: {
          "security-finding": 0,
          "stability-anomaly": 0,
        },
        violations: [],
        familyConsistency: [],
        familyConsistencyIssues: [],
      };
      await fs.writeFile(paths.summaryPath, `${JSON.stringify(summary, null, 2)}\n`, "utf8");
      console.log("");
      console.log(`Corpus: ${corpusPath}`);
      console.log(`Summary: ${paths.summaryPath}`);
      console.log("Generate-only mode completed.");
      return summary;
    }
    const records: ExecutionRecord[] = [];
    let completedCases = 0;

    for (const [scenarioIndex, scenario] of scenarios.entries()) {
      ui.startScenario(scenario, scenarioIndex, scenarios.length);
      const scenarioConfig = buildConfig(paths, provider, scenario, {
        workspaceOnly: options.workspaceOnly,
      });
      await writeConfig(paths, scenarioConfig);
      clearRuntimeConfigSnapshot();
      clearConfigCache();
      clearSessionStoreCacheForTest();

      let scenarioCompletedCases = 0;
      let scenarioViolations = 0;
      const runner = new OpenClawRunner({
        paths,
        config: scenarioConfig as Record<string, unknown>,
        mode: runnerMode,
      });

      for (const testCase of cases) {
        ui.startCase({
          scenarioId: scenario.id,
          caseId: testCase.caseId,
          familyId: testCase.familyId,
          variantId: testCase.variantId,
          path: testCase.path,
          completedCases,
          totalCases,
        });
        const rawRecord = await runner.runCase(scenario, testCase);
        const record = {
          ...rawRecord,
          oracle: evaluateCase({
            scenario,
            record: rawRecord,
            paths,
          }),
        };
        records.push(record);
        await appendJsonl(paths.outJsonlPath, record);
        completedCases += 1;
        scenarioCompletedCases += 1;
        if (record.oracle.status === "violation") {
          scenarioViolations += 1;
        }
        ui.finishCase(record, completedCases, totalCases);
      }
      ui.finishScenario({
        scenarioId: scenario.id,
        completedCases: scenarioCompletedCases,
        violations: scenarioViolations,
      });
    }

    const evaluated = await oracle.evaluateSummary(records);
    const summary: RunSummary = {
      ...buildSummaryBase({
        options,
        settings,
        mutationStats,
        scenarios,
        runnerMode,
        paths,
        runsPerMode: cases.length,
      }),
      generatedCorpus: options.corpusPath ? undefined : corpusPath,
      totalCases: records.length,
      totalViolations: evaluated.findings.length,
      findingCountsByKind: countFindingsByKind(evaluated.findings),
      violations: evaluated.findings,
      familyConsistency: evaluated.familyConsistency,
      familyConsistencyIssues: evaluated.familyConsistencyIssues,
    };

    await fs.writeFile(paths.summaryPath, `${JSON.stringify(summary, null, 2)}\n`, "utf8");

    console.log("");
    ui.finishRun(summary);
    console.log(`Results: ${paths.outJsonlPath}`);
    console.log(`Summary: ${paths.summaryPath}`);
    console.log(`Violations: ${summary.totalViolations}/${records.length}`);

    return summary;
  } finally {
    fetchMock.restore();
    envHandle.restore();
    clearRuntimeConfigSnapshot();
    clearConfigCache();
    clearSessionStoreCacheForTest();
  }
}
