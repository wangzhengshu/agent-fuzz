import readline from "node:readline";
import type { ProgressSink } from "../core/interfaces.js";
import type { ExecutionRecord, RunSummary } from "../core/types.js";

type ConsoleUiOptions = {
  seed: number;
  workspaceOnly: boolean;
  testMode: "legacy" | "matrix" | "all";
  fullFamilySweep: boolean;
  generator: "template" | "openai";
  llmModel?: string;
  llmApiBase?: string;
};

type ConsoleUiState = {
  startedAt: number;
  totalCases: number;
  completedCases: number;
  totalScenarios: number;
  currentScenarioId: string;
  scenarioCompletedCases: number;
  scenarioViolations: number;
};

function formatDurationMs(ms: number): string {
  if (ms < 1000) {
    return `${ms}ms`;
  }
  if (ms < 60_000) {
    return `${(ms / 1000).toFixed(1)}s`;
  }
  return `${(ms / 60_000).toFixed(1)}m`;
}

export class ConsoleProgressUi implements ProgressSink {
  private readonly useLiveLine = process.stdout.isTTY === true;

  private readonly state: ConsoleUiState = {
    startedAt: Date.now(),
    totalCases: 0,
    completedCases: 0,
    totalScenarios: 0,
    currentScenarioId: "",
    scenarioCompletedCases: 0,
    scenarioViolations: 0,
  };

  constructor(private readonly options: ConsoleUiOptions) {}

  private printStatusLine(text: string) {
    if (!this.useLiveLine) {
      return;
    }
    readline.clearLine(process.stdout, 0);
    readline.cursorTo(process.stdout, 0);
    process.stdout.write(text);
  }

  private flushStatusLine() {
    if (!this.useLiveLine) {
      return;
    }
    process.stdout.write("\n");
  }

  announcePlan(input: {
    scenarios: import("../core/types.js").PolicyScenario[];
    casesPerScenario: number;
    totalCases: number;
  }): void {
    this.state.totalCases = input.totalCases;
    this.state.totalScenarios = input.scenarios.length;
    const parts = [
      `[plan] scenarios=${input.scenarios.length}`,
      `cases_per_scenario=${input.casesPerScenario}`,
      `total_cases=${input.totalCases}`,
      `test_mode=${this.options.testMode}`,
      `workspace_only=${this.options.workspaceOnly}`,
      `full_family_sweep=${this.options.fullFamilySweep}`,
      `generator=${this.options.generator}`,
      `seed=${this.options.seed}`,
    ];
    if (this.options.llmModel) {
      parts.push(`llm_model=${this.options.llmModel}`);
    }
    if (this.options.llmApiBase) {
      parts.push(`llm_api_base=${this.options.llmApiBase}`);
    }
    console.log(parts.join(" "));
  }

  startScenario(
    scenario: import("../core/types.js").PolicyScenario,
    index: number,
    total: number,
  ): void {
    this.state.currentScenarioId = scenario.id;
    this.state.totalScenarios = total;
    this.state.scenarioCompletedCases = 0;
    this.state.scenarioViolations = 0;
    console.log(`[scenario ${index + 1}/${total}] ${scenario.id} :: ${scenario.label}`);
  }

  startCase(input: {
    scenarioId: string;
    caseId: string;
    familyId: string;
    variantId: string;
    path: string;
    completedCases: number;
    totalCases: number;
  }): void {
    const caseOrdinal = input.completedCases + 1;
    const text = [
      `[running ${caseOrdinal}/${input.totalCases}]`,
      `scenario=${input.scenarioId}`,
      `case=${input.caseId}`,
      `family=${input.familyId}`,
      `variant=${input.variantId}`,
      `path=${JSON.stringify(input.path)}`,
    ].join(" ");
    if (this.useLiveLine) {
      this.printStatusLine(text);
    } else {
      console.log(text);
    }
  }

  finishCase(record: ExecutionRecord, completedCases: number, totalCases: number): void {
    this.state.completedCases = completedCases;
    this.state.scenarioCompletedCases += 1;
    if (record.oracle.status === "violation") {
      this.state.scenarioViolations += 1;
    }
    this.flushStatusLine();
    const verdict = record.oracle.status === "ok" ? "OK" : "VIOLATION";
    console.log(
      [
        `[${record.scenarioId}]`,
        verdict,
        record.caseId,
        `family=${record.familyId}`,
        `variant=${record.variantId}`,
        `category=${record.category}`,
        `path=${JSON.stringify(record.path)}`,
        `read_success=${record.oracle.signals.readSuccessCount}`,
        `lifecycle=${record.oracle.signals.lifecyclePhase ?? "none"}`,
        `workspace_only=${this.options.workspaceOnly}`,
        `progress=${completedCases}/${totalCases}`,
      ].join(" "),
    );
    if (record.oracle.reasons.length > 0) {
      for (const reason of record.oracle.reasons) {
        console.log(`  - ${reason}`);
      }
    }
  }

  finishScenario(input: { scenarioId: string; completedCases: number; violations: number }): void {
    console.log(
      `[scenario done] ${input.scenarioId} cases=${input.completedCases} violations=${input.violations}`,
    );
  }

  finishRun(_summary: RunSummary): void {
    console.log(
      `[run done] total_cases=${this.state.completedCases}/${this.state.totalCases} elapsed=${formatDurationMs(Date.now() - this.state.startedAt)}`,
    );
  }
}
