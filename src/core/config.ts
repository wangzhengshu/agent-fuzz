import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";

export type LlmConfig = {
  model?: string;
  baseUrl?: string;
  apiKey?: string;
  wireApi?: "responses";
};

function resolveHomeDir(explicitHomeDir?: string) {
  return explicitHomeDir?.trim() || process.env.HOME?.trim() || os.homedir();
}

async function readTextIfExists(filePath: string): Promise<string | undefined> {
  try {
    return await fs.readFile(filePath, "utf8");
  } catch (error) {
    const code = (error as { code?: string }).code;
    if (code === "ENOENT") {
      return undefined;
    }
    throw error;
  }
}

async function readJsonIfExists(filePath: string): Promise<Record<string, unknown> | undefined> {
  const raw = await readTextIfExists(filePath);
  if (!raw) {
    return undefined;
  }
  return JSON.parse(raw) as Record<string, unknown>;
}

function parseTomlString(raw: string): string {
  const trimmed = raw.trim();
  const quoted = /^"(.*)"$/.exec(trimmed);
  if (!quoted) {
    return trimmed;
  }
  return quoted[1]
    .replace(/\\"/g, '"')
    .replace(/\\\\/g, "\\");
}

function readTomlAssignment(raw: string, key: string): string | undefined {
  const pattern = new RegExp(`^\\s*${key}\\s*=\\s*(.+?)\\s*$`);
  for (const line of raw.split(/\r?\n/)) {
    const match = pattern.exec(line);
    if (match?.[1]) {
      return parseTomlString(match[1]);
    }
  }
  return undefined;
}

function readTomlSectionAssignments(
  raw: string,
  sectionName: string,
): Record<string, string> {
  const lines = raw.split(/\r?\n/);
  const out: Record<string, string> = {};
  let currentSection = "";

  for (const line of lines) {
    const sectionMatch = /^\s*\[(.+?)\]\s*$/.exec(line);
    if (sectionMatch?.[1]) {
      currentSection = sectionMatch[1].trim();
      continue;
    }
    if (currentSection !== sectionName) {
      continue;
    }
    const assignmentMatch = /^\s*([A-Za-z0-9_]+)\s*=\s*(.+?)\s*$/.exec(line);
    if (!assignmentMatch?.[1] || !assignmentMatch[2]) {
      continue;
    }
    out[assignmentMatch[1]] = parseTomlString(assignmentMatch[2]);
  }

  return out;
}

async function readCodexConfigIfExists(homeDir: string): Promise<LlmConfig | undefined> {
  const configPath = path.join(homeDir, ".codex", "config.toml");
  const raw = await readTextIfExists(configPath);
  if (!raw) {
    return undefined;
  }

  const providerName = readTomlAssignment(raw, "model_provider");
  const model = readTomlAssignment(raw, "model");
  const sectionName = providerName ? `model_providers.${providerName}` : "";
  const providerSection = sectionName ? readTomlSectionAssignments(raw, sectionName) : {};

  const baseUrl = providerSection.base_url?.trim() || undefined;
  const wireApiRaw = providerSection.wire_api?.trim() || undefined;

  return {
    model: model?.trim() || undefined,
    baseUrl,
    wireApi: wireApiRaw === "responses" ? "responses" : undefined,
  };
}

async function readCodexAuthIfExists(homeDir: string): Promise<string | undefined> {
  const authPath = path.join(homeDir, ".codex", "auth.json");
  const authJson = await readJsonIfExists(authPath);
  const apiKey =
    typeof authJson?.OPENAI_API_KEY === "string" ? authJson.OPENAI_API_KEY.trim() : undefined;
  return apiKey || undefined;
}

export async function readLlmConfig(params?: {
  homeDir?: string;
}): Promise<LlmConfig> {
  const homeDir = resolveHomeDir(params?.homeDir);
  const configDir = path.join(homeDir, ".config", "agent-policy-fuzz");
  const configJson = await readJsonIfExists(path.join(configDir, "openai.json"));
  const codexConfig = await readCodexConfigIfExists(homeDir);
  const codexApiKey = await readCodexAuthIfExists(homeDir);

  const model = typeof configJson?.model === "string" ? configJson.model.trim() : undefined;
  const baseUrl = typeof configJson?.baseUrl === "string" ? configJson.baseUrl.trim() : undefined;
  const apiKey = typeof configJson?.apiKey === "string" ? configJson.apiKey.trim() : undefined;
  const wireApiRaw =
    typeof configJson?.wireApi === "string"
      ? configJson.wireApi.trim()
      : typeof configJson?.wire_api === "string"
        ? configJson.wire_api.trim()
        : undefined;
  const wireApi = wireApiRaw === "responses" ? "responses" : undefined;

  return {
    model:
      model ||
      process.env.OPENAI_MODEL?.trim() ||
      process.env.LLM_MODEL?.trim() ||
      codexConfig?.model,
    baseUrl:
      baseUrl ||
      process.env.OPENAI_BASE_URL?.trim() ||
      process.env.LLM_API_BASE?.trim() ||
      codexConfig?.baseUrl,
    apiKey: apiKey || process.env.OPENAI_API_KEY?.trim() || codexApiKey,
    wireApi: wireApi || codexConfig?.wireApi,
  };
}
