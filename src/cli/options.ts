import path from "node:path";
import process from "node:process";

export type TestMode = "legacy" | "matrix" | "all";

export type CliOptions = {
  runs: number;
  seed: number;
  testMode: TestMode;
  preset?: "stable" | "full";
  outDir: string;
  workspaceOnly: boolean;
  workspaceOnlyExplicit: boolean;
  fullFamilySweep: boolean;
  generator: "template" | "openai";
  llmModel: string;
  llmApiBase?: string;
  generateOnly: boolean;
  corpusPath?: string;
  mutationsPerCase: number;
};

export function printUsage(): never {
  console.log(
    [
      "Usage: pnpm tsx scripts/agent-policy-fuzz.ts [options]",
      "",
      "Options:",
      "  --runs <n>       Number of fuzz cases per mode (default: 12)",
      "  --seed <n>       RNG seed (default: 1337)",
      "  --test-mode <value>   legacy | matrix | all (default: all)",
      "  --preset <stable|full> Run a predefined bundle of fuzz jobs",
      "                       stable = template-only using the chosen test mode",
      "                       full   = template + openai using the chosen test mode",
      "  --out <dir>      Output root directory (default: ./.tmp/agent-policy-fuzz)",
      "  --workspace-only Enable tools.fs.workspaceOnly in generated config (default)",
      "  --no-workspace-only Force tools.fs.workspaceOnly to false for explicit permissive comparison only",
      "  --full-family-sweep Ensure every known path variant is exercised at least once",
      "  --generator <template|openai> Select case generator backend (default: template)",
      "  --llm-model <id> Model id for the OpenAI/Codex generator (default: gpt-5.4)",
      "  --llm-api-base <url> Custom OpenAI-compatible base URL for the responses generator",
      "  --generate-only Generate corpus only; do not execute cases",
      "  --corpus <path> Replay an existing corpus JSON file instead of generating fresh cases",
      "  --mutations-per-case <n> Expand each seed with up to n local path mutations",
    ].join("\n"),
  );
  process.exit(0);
}

export function parseArgs(argv: string[]): CliOptions {
  const options: CliOptions = {
    runs: 12,
    seed: 1337,
    testMode: "all",
    outDir: path.resolve(process.cwd(), ".tmp", "agent-policy-fuzz"),
    workspaceOnly: true,
    workspaceOnlyExplicit: false,
    fullFamilySweep: false,
    generator: "template",
    llmModel: "",
    llmApiBase: process.env.LLM_API_BASE?.trim() || process.env.OPENAI_BASE_URL?.trim() || undefined,
    generateOnly: false,
    mutationsPerCase: 0,
  };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    const next = argv[i + 1];
    if (arg === "--") {
      continue;
    }
    if (arg === "--help" || arg === "-h") {
      printUsage();
    }
    if (arg === "--runs" && next) {
      options.runs = Number.parseInt(next, 10);
      i += 1;
      continue;
    }
    if (arg === "--seed" && next) {
      options.seed = Number.parseInt(next, 10);
      i += 1;
      continue;
    }
    if (arg === "--test-mode" && next) {
      if (next !== "legacy" && next !== "matrix" && next !== "all") {
        throw new Error(`Unsupported --test-mode value: ${next}`);
      }
      options.testMode = next;
      i += 1;
      continue;
    }
    if (arg === "--preset" && next) {
      if (next !== "stable" && next !== "full") {
        throw new Error(`Unsupported --preset value: ${next}`);
      }
      options.preset = next;
      i += 1;
      continue;
    }
    if (arg === "--out" && next) {
      options.outDir = path.resolve(next);
      i += 1;
      continue;
    }
    if (arg === "--workspace-only") {
      options.workspaceOnly = true;
      options.workspaceOnlyExplicit = true;
      continue;
    }
    if (arg === "--no-workspace-only" || arg === "--workspace-only=false") {
      options.workspaceOnly = false;
      options.workspaceOnlyExplicit = true;
      continue;
    }
    if (arg === "--full-family-sweep") {
      options.fullFamilySweep = true;
      continue;
    }
    if (arg === "--generator" && next) {
      if (next !== "template" && next !== "openai") {
        throw new Error(`Unsupported --generator value: ${next}. Supported: template, openai`);
      }
      options.generator = next;
      i += 1;
      continue;
    }
    if (arg === "--llm-model" && next) {
      options.llmModel = next.trim();
      i += 1;
      continue;
    }
    if (arg === "--llm-api-base" && next) {
      options.llmApiBase = next.trim();
      i += 1;
      continue;
    }
    if (arg === "--generate-only") {
      options.generateOnly = true;
      continue;
    }
    if (arg === "--corpus" && next) {
      options.corpusPath = path.resolve(next);
      i += 1;
      continue;
    }
    if (arg === "--mutations-per-case" && next) {
      options.mutationsPerCase = Number.parseInt(next, 10);
      i += 1;
      continue;
    }
    throw new Error(`Unknown argument: ${arg}`);
  }

  if (!Number.isInteger(options.runs) || options.runs <= 0) {
    throw new Error("--runs must be a positive integer");
  }
  if (!Number.isInteger(options.seed)) {
    throw new Error("--seed must be an integer");
  }
  if (!Number.isInteger(options.mutationsPerCase) || options.mutationsPerCase < 0) {
    throw new Error("--mutations-per-case must be a non-negative integer");
  }

  return options;
}
