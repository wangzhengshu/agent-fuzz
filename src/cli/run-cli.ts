import fs from "node:fs/promises";
import path from "node:path";
import process from "node:process";
import { parseArgs } from "./options.js";
import { runHarness } from "../app/run-harness.js";
import type { CliOptions } from "./options.js";
import type { RunSummary } from "../core/types.js";

function buildPresetJobs(options: CliOptions): CliOptions[] {
  const presetWorkspaceOnly = options.workspaceOnlyExplicit ? options.workspaceOnly : true;
  const stable: CliOptions[] = [{
    ...options,
    preset: undefined,
    generator: "template",
    workspaceOnly: presetWorkspaceOnly,
  }];

  if (options.preset === "stable") {
    return stable;
  }

  return [
    ...stable,
    {
      ...options,
      preset: undefined,
      generator: "openai",
      workspaceOnly: presetWorkspaceOnly,
    },
  ];
}

function buildPresetRootDir(options: CliOptions): string {
  const timestamp = new Date().toISOString().replace(/[:.]/g, "-");
  return path.join(
    options.outDir,
    `preset-${options.preset ?? "custom"}-${timestamp}-seed-${options.seed}`,
  );
}

function buildPresetJobLabel(job: CliOptions, index: number): string {
  return `${String(index + 1).padStart(2, "0")}-${job.generator}-${job.testMode}`;
}

export async function runCli(argv: string[]) {
  const options = parseArgs(argv);
  if (!options.preset) {
    await runHarness(options);
    return;
  }

  const jobs = buildPresetJobs(options);
  const presetRootDir = buildPresetRootDir(options);
  await fs.mkdir(presetRootDir, { recursive: true });
  console.log(`[preset] ${options.preset} -> ${jobs.length} jobs`);
  console.log(`[preset-dir] ${presetRootDir}`);
  const summaries: Array<{
    jobIndex: number;
    label: string;
    summary: RunSummary;
  }> = [];

  for (const [index, job] of jobs.entries()) {
    const jobLabel = buildPresetJobLabel(job, index);
    const jobOutDir = path.join(presetRootDir, jobLabel);
    console.log(
      `[preset-job ${index + 1}/${jobs.length}] generator=${job.generator} testMode=${job.testMode} workspace_only=${job.workspaceOnly} out=${jobOutDir}`,
    );
    const summary = await runHarness({
      ...job,
      outDir: jobOutDir,
    });
    summaries.push({
      jobIndex: index + 1,
      label: jobLabel,
      summary,
    });
  }

  const presetSummaryPath = path.join(presetRootDir, "preset-summary.json");
  await fs.writeFile(
    presetSummaryPath,
    `${JSON.stringify(
      {
        generatedAt: new Date().toISOString(),
        preset: options.preset,
        seed: options.seed,
        requestedRunsPerJob: options.runs,
        testMode: options.testMode,
        workspaceOnly: options.workspaceOnly,
        presetRootDir,
        jobs: summaries,
      },
      null,
      2,
    )}\n`,
    "utf8",
  );
  console.log(`[preset-summary] ${presetSummaryPath}`);
}

export async function runCliFromProcessArgv() {
  try {
    await runCli(process.argv.slice(2));
  } catch (error) {
    console.error(error instanceof Error ? error.stack ?? error.message : String(error));
    process.exit(1);
  }
}
