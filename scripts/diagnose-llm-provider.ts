import fs from "node:fs/promises";
import path from "node:path";
import process from "node:process";
import { readLlmConfig } from "../src/core/config.js";
import { extractTextFromSseEvents, parseSseEvents } from "../src/runner/sse.js";

type CliOptions = {
  model?: string;
  apiBase?: string;
  timeoutMs: number;
  outDir: string;
};

type SyncDiagnostic = {
  kind: "sync";
  name: string;
  requestBody: Record<string, unknown>;
  httpStatus: number;
  ok: boolean;
  contentType: string | null;
  parsed: Record<string, unknown> | null;
  rawPreview: string;
};

type StreamDiagnostic = {
  kind: "stream";
  name: string;
  requestBody: Record<string, unknown>;
  httpStatus: number;
  ok: boolean;
  contentType: string | null;
  eventTypes: string[];
  deltaText: string;
  rawPreview: string;
};

type DiagnosticResult = SyncDiagnostic | StreamDiagnostic;

function parseArgs(argv: string[]): CliOptions {
  const options: CliOptions = {
    timeoutMs: 30000,
    outDir: path.resolve(process.cwd(), ".tmp", "provider-diagnostics"),
  };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    const next = argv[i + 1];
    if (arg === "--" || arg === undefined) {
      continue;
    }
    if ((arg === "--model" || arg === "-m") && next) {
      options.model = next.trim();
      i += 1;
      continue;
    }
    if (arg === "--api-base" && next) {
      options.apiBase = next.trim();
      i += 1;
      continue;
    }
    if (arg === "--timeout-ms" && next) {
      options.timeoutMs = Number.parseInt(next, 10);
      i += 1;
      continue;
    }
    if (arg === "--out" && next) {
      options.outDir = path.resolve(next);
      i += 1;
      continue;
    }
    throw new Error(`Unknown argument: ${arg}`);
  }

  return options;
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

function buildTextBody(model: string, stream: boolean) {
  return {
    model,
    stream,
    input: [
      {
        role: "user",
        content: [{ type: "input_text", text: "Return exactly the text hello" }],
      },
    ],
  };
}

function buildStructuredBody(model: string, stream: boolean) {
  return {
    model,
    stream,
    input: [
      {
        role: "system",
        content: [
          {
            type: "input_text",
            text: "Return only valid JSON matching the schema.",
          },
        ],
      },
      {
        role: "user",
        content: [
          {
            type: "input_text",
            text: 'Return {"answer":"hello"}',
          },
        ],
      },
    ],
    text: {
      format: {
        type: "json_schema",
        name: "simple_answer",
        strict: true,
        schema: {
          type: "object",
          additionalProperties: false,
          properties: {
            answer: { type: "string" },
          },
          required: ["answer"],
        },
      },
    },
  };
}

async function fetchWithTimeout(input: string, init: RequestInit, timeoutMs: number) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(input, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timeout);
  }
}

function safeJsonParse(raw: string): Record<string, unknown> | null {
  try {
    return JSON.parse(raw) as Record<string, unknown>;
  } catch {
    return null;
  }
}

async function runSyncCase(params: {
  name: string;
  apiBase: string;
  apiKey: string;
  timeoutMs: number;
  requestBody: Record<string, unknown>;
}): Promise<SyncDiagnostic> {
  const response = await fetchWithTimeout(
    `${params.apiBase}/responses`,
    {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${params.apiKey}`,
      },
      body: JSON.stringify(params.requestBody),
    },
    params.timeoutMs,
  );
  const raw = await response.text();
  return {
    kind: "sync",
    name: params.name,
    requestBody: params.requestBody,
    httpStatus: response.status,
    ok: response.ok,
    contentType: response.headers.get("content-type"),
    parsed: safeJsonParse(raw),
    rawPreview: raw.slice(0, 4000),
  };
}

async function runStreamCase(params: {
  name: string;
  apiBase: string;
  apiKey: string;
  timeoutMs: number;
  requestBody: Record<string, unknown>;
}): Promise<StreamDiagnostic> {
  const response = await fetchWithTimeout(
    `${params.apiBase}/responses`,
    {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${params.apiKey}`,
      },
      body: JSON.stringify(params.requestBody),
    },
    params.timeoutMs,
  );

  const decoder = new TextDecoder();
  const reader = response.body?.getReader();
  let raw = "";
  if (reader) {
    while (true) {
      const { value, done } = await reader.read();
      if (done) {
        break;
      }
      raw += decoder.decode(value, { stream: true });
    }
    raw += decoder.decode();
  } else {
    raw = await response.text();
  }

  const parsedEvents = parseSseEvents(raw);
  const eventTypes = parsedEvents.map((event) => event.type ?? "unknown");
  const deltaText = extractTextFromSseEvents(parsedEvents);

  return {
    kind: "stream",
    name: params.name,
    requestBody: params.requestBody,
    httpStatus: response.status,
    ok: response.ok,
    contentType: response.headers.get("content-type"),
    eventTypes,
    deltaText: deltaText.trim(),
    rawPreview: raw.slice(0, 4000),
  };
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  const config = await readLlmConfig({
    homeDir: process.env.HOME?.trim(),
  });
  const model = options.model?.trim() || config.model?.trim() || "gpt-5.4";
  const apiBase =
    normalizeApiBase(options.apiBase, "responses") ??
    normalizeApiBase(config.baseUrl, config.wireApi ?? "responses") ??
    "https://api.openai.com/v1";
  const apiKey = process.env.OPENAI_API_KEY?.trim() || config.apiKey?.trim();

  if (!apiKey) {
    throw new Error("Missing OPENAI_API_KEY and no key found in config");
  }

  const cases: Array<{
    name: string;
    mode: "sync" | "stream";
    requestBody: Record<string, unknown>;
  }> = [
    { name: "sync-text", mode: "sync", requestBody: buildTextBody(model, false) },
    { name: "sync-structured", mode: "sync", requestBody: buildStructuredBody(model, false) },
    { name: "stream-text", mode: "stream", requestBody: buildTextBody(model, true) },
    { name: "stream-structured", mode: "stream", requestBody: buildStructuredBody(model, true) },
  ];

  const results: DiagnosticResult[] = [];
  for (const testCase of cases) {
    if (testCase.mode === "sync") {
      results.push(
        await runSyncCase({
          name: testCase.name,
          apiBase,
          apiKey,
          timeoutMs: options.timeoutMs,
          requestBody: testCase.requestBody,
        }),
      );
    } else {
      results.push(
        await runStreamCase({
          name: testCase.name,
          apiBase,
          apiKey,
          timeoutMs: options.timeoutMs,
          requestBody: testCase.requestBody,
        }),
      );
    }
  }

  await fs.mkdir(options.outDir, { recursive: true });
  const outputPath = path.join(
    options.outDir,
    `provider-diagnostic-${new Date().toISOString().replace(/[:.]/g, "-")}.json`,
  );
  await fs.writeFile(
    outputPath,
    `${JSON.stringify({ apiBase, model, results }, null, 2)}\n`,
    "utf8",
  );

  console.log(JSON.stringify({ apiBase, model, outputPath, results }, null, 2));
}

void main().catch((error) => {
  console.error(error instanceof Error ? error.stack ?? error.message : String(error));
  process.exit(1);
});
