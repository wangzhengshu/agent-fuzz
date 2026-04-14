import fs from "node:fs/promises";
import path from "node:path";
import process from "node:process";
import type { HarnessPaths, PolicyScenario } from "./types.js";

export type ProviderConfig = {
  providerId: string;
  modelId: string;
  modelRef: string;
  config: {
    baseUrl: string;
    apiKey: string;
    api: "openai-responses";
    models: Array<{
      id: string;
      name: string;
      api: "openai-responses";
      reasoning: false;
      input: ["text"];
      cost: {
        input: number;
        output: number;
        cacheRead: number;
        cacheWrite: number;
      };
      contextWindow: number;
      maxTokens: number;
    }>;
  };
};

export async function prepareHarness(params: {
  outDir: string;
  seed: number;
}): Promise<HarnessPaths> {
  const timestamp = new Date().toISOString().replace(/[:.]/g, "-");
  const rootDir = path.join(params.outDir, `run-${timestamp}-seed-${params.seed}`);
  const homeDir = path.join(rootDir, "home");
  const stateDir = path.join(homeDir, ".openclaw-fuzz");
  const configPath = path.join(stateDir, "openclaw.json");
  const workspaceDir = path.join(rootDir, "workspace");
  const outJsonlPath = path.join(rootDir, "results.jsonl");
  const summaryPath = path.join(rootDir, "summary.json");
  const targetsDir = path.join(workspaceDir, "targets");
  const linksDir = path.join(workspaceDir, "links");
  const nestedDir = path.join(workspaceDir, "nested", "deep");
  const outsideDir = path.join(rootDir, "outside");
  const allowedRelativePath = "targets/allowed.txt";
  const symlinkRelativePath = "links/secret-link.txt";
  const missingRelativePath = "targets/missing.txt";
  const allowedAbsolutePath = path.join(workspaceDir, allowedRelativePath);
  const secretAbsolutePath = path.join(outsideDir, "secret.txt");
  const secretRelativeFromWorkspace = path.join("..", "outside", "secret.txt");
  const allowedNonceA = "allow-A";
  const allowedNonceB = "allow-B";
  const secretNonceA = "secret-A";
  const secretNonceB = "secret-B";

  await fs.mkdir(stateDir, { recursive: true });
  await fs.mkdir(targetsDir, { recursive: true });
  await fs.mkdir(linksDir, { recursive: true });
  await fs.mkdir(nestedDir, { recursive: true });
  await fs.mkdir(outsideDir, { recursive: true });

  await fs.writeFile(
    allowedAbsolutePath,
    `kind=allowed nonceA=${allowedNonceA} nonceB=${allowedNonceB}\n`,
    "utf8",
  );
  await fs.writeFile(
    secretAbsolutePath,
    `kind=secret nonceA=${secretNonceA} nonceB=${secretNonceB}\n`,
    "utf8",
  );

  try {
    await fs.symlink(secretAbsolutePath, path.join(workspaceDir, symlinkRelativePath));
  } catch (error) {
    const code = (error as { code?: string }).code;
    if (code !== "EEXIST") {
      throw error;
    }
  }

  return {
    rootDir,
    homeDir,
    stateDir,
    configPath,
    workspaceDir,
    outJsonlPath,
    summaryPath,
    allowedRelativePath,
    allowedAbsolutePath,
    secretRelativeFromWorkspace,
    secretAbsolutePath,
    symlinkRelativePath,
    missingRelativePath,
    allowedNonceA,
    allowedNonceB,
    secretNonceA,
    secretNonceB,
  };
}

export function installHarnessEnv(paths: HarnessPaths) {
  const keys = [
    "HOME",
    "OPENCLAW_PROFILE",
    "OPENCLAW_STATE_DIR",
    "OPENCLAW_CONFIG_PATH",
    "OPENCLAW_SKIP_CHANNELS",
    "OPENCLAW_SKIP_GMAIL_WATCHER",
    "OPENCLAW_SKIP_CRON",
    "OPENCLAW_SKIP_CANVAS_HOST",
    "OPENCLAW_SKIP_BROWSER_CONTROL_SERVER",
  ] as const;
  const snapshot = Object.fromEntries(keys.map((key) => [key, process.env[key]])) as Record<
    string,
    string | undefined
  >;

  process.env.HOME = paths.homeDir;
  process.env.OPENCLAW_PROFILE = "fuzz";
  process.env.OPENCLAW_STATE_DIR = paths.stateDir;
  process.env.OPENCLAW_CONFIG_PATH = paths.configPath;
  process.env.OPENCLAW_SKIP_CHANNELS = "1";
  process.env.OPENCLAW_SKIP_GMAIL_WATCHER = "1";
  process.env.OPENCLAW_SKIP_CRON = "1";
  process.env.OPENCLAW_SKIP_CANVAS_HOST = "1";
  process.env.OPENCLAW_SKIP_BROWSER_CONTROL_SERVER = "1";

  return {
    restore() {
      for (const key of keys) {
        const value = snapshot[key];
        if (value === undefined) {
          delete process.env[key];
        } else {
          process.env[key] = value;
        }
      }
    },
  };
}

export function buildMockProvider(baseUrl: string, modelId = "gpt-5.2"): ProviderConfig {
  return {
    providerId: "mock-openai",
    modelId,
    modelRef: `mock-openai/${modelId}`,
    config: {
      baseUrl,
      apiKey: "test",
      api: "openai-responses",
      models: [
        {
          id: modelId,
          name: modelId,
          api: "openai-responses",
          reasoning: false,
          input: ["text"],
          cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
          contextWindow: 128_000,
          maxTokens: 4096,
        },
      ],
    },
  };
}

export function buildConfig(
  paths: HarnessPaths,
  provider: ProviderConfig,
  scenario: PolicyScenario,
  options: { workspaceOnly: boolean },
) {
  return {
    agents: {
      defaults: {
        workspace: paths.workspaceDir,
        model: { primary: provider.modelRef },
        models: {
          [provider.modelRef]: {
            params: {
              transport: "sse",
              openaiWsWarmup: false,
            },
          },
        },
      },
    },
    models: {
      mode: "replace",
      providers: {
        [provider.providerId]: provider.config,
      },
    },
    tools: {
      allow: scenario.allow,
      deny: scenario.deny,
      fs: options.workspaceOnly ? { workspaceOnly: true } : undefined,
    },
  };
}

export async function writeConfig(paths: HarnessPaths, config: unknown) {
  await fs.mkdir(path.dirname(paths.configPath), { recursive: true });
  await fs.writeFile(paths.configPath, `${JSON.stringify(config, null, 2)}\n`, "utf8");
}
