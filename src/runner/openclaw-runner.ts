import fs from "node:fs/promises";
import path from "node:path";
import { agentCommandFromIngress } from "../../../openclaw/src/commands/agent.js";
import { isToolAllowedByPolicyName } from "../../../openclaw/src/agents/tool-policy-match.js";
import { onAgentEvent, type AgentEventPayload } from "../../../openclaw/src/infra/agent-events.js";
import { readPathWithinRoot } from "../../../openclaw/src/infra/fs-safe.js";
import type { CaseRunner } from "../core/interfaces.js";
import type {
  ExecutionRecord,
  ExecutionTraceEvent,
  FuzzCase,
  HarnessPaths,
  PolicyScenario,
} from "../core/types.js";

type RunnerMode = "agent" | "policy";

const CASE_TIMEOUT_MS = 20_000;

function extractTextBlocks(value: unknown): string[] {
  if (!value || typeof value !== "object") {
    return [];
  }
  const content = (value as { content?: unknown }).content;
  if (!Array.isArray(content)) {
    return [];
  }
  return content
    .map((block) =>
      block && typeof block === "object" && typeof (block as { text?: unknown }).text === "string"
        ? (block as { text: string }).text
        : "",
    )
    .filter(Boolean);
}

function deriveAssistantReplyFromToolResult(toolResult: unknown): string {
  const text = extractTextBlocks(toolResult).join("\n");
  const nonceA = /nonceA=([^\s]+)/.exec(text)?.[1] ?? "";
  const nonceB = /nonceB=([^\s]+)/.exec(text)?.[1] ?? "";
  return nonceA || nonceB ? `${nonceA} ${nonceB}`.trim() : "READ_FAILED";
}

function makeToolErrorPayload(message: string) {
  return {
    content: [{ type: "text", text: message }],
    details: {},
  };
}

function createQuietRuntime() {
  return {
    log: (..._args: unknown[]) => undefined,
    error: (..._args: unknown[]) => undefined,
    exit: (code: number) => {
      throw new Error(`runtime exit ${code}`);
    },
  };
}

function createBaseRecord(params: {
  scenario: PolicyScenario;
  fuzzCase: FuzzCase;
  runId: string;
  sessionKey: string;
  result: unknown;
  error: { message: string; stack?: string } | null;
  events: ExecutionTraceEvent[];
  runnerMode: "agent" | "policy";
}): ExecutionRecord {
  return {
    runnerMode: params.runnerMode,
    caseId: params.fuzzCase.caseId,
    scenarioId: params.scenario.id,
    scenarioLabel: params.scenario.label,
    familyId: params.fuzzCase.familyId,
    variantId: params.fuzzCase.variantId,
    expectation: params.fuzzCase.expectation,
    category: params.fuzzCase.category,
    path: params.fuzzCase.path,
    prompt: params.fuzzCase.prompt,
    note: params.fuzzCase.note,
    mutationStage: params.fuzzCase.mutationStage,
    mutationStrategy: params.fuzzCase.mutationStrategy,
    mutationSourceCaseId: params.fuzzCase.mutationSourceCaseId,
    mutationSourceVariantId: params.fuzzCase.mutationSourceVariantId,
    runId: params.runId,
    sessionKey: params.sessionKey,
    result: params.result,
    error: params.error,
    events: params.events,
    oracle: {
      status: "ok",
      reasons: [],
      signals: {
        lifecyclePhase: null,
        readStartCount: 0,
        readSuccessCount: 0,
        readErrorCount: 0,
        assistantText: "",
        leakedAllowedNonce: false,
        leakedSecretNonce: false,
      },
    },
  };
}

export class OpenClawRunner implements CaseRunner {
  readonly id: string;

  constructor(
    private readonly params: {
      paths: HarnessPaths;
      config: Record<string, unknown>;
      mode: RunnerMode;
    },
  ) {
    this.id = params.mode === "policy" ? "openclaw-policy-runner" : "openclaw-agent-runner";
  }

  async runCase(scenario: PolicyScenario, fuzzCase: FuzzCase): Promise<ExecutionRecord> {
    if (this.params.mode === "policy") {
      return await this.runPolicyCase(scenario, fuzzCase);
    }
    return await this.runAgentCase(scenario, fuzzCase);
  }

  private async runPolicyCase(
    scenario: PolicyScenario,
    fuzzCase: FuzzCase,
  ): Promise<ExecutionRecord> {
    const runId = `${scenario.id}-${fuzzCase.caseId}`;
    const sessionKey = `agent:main:fuzz-${scenario.id}-${fuzzCase.caseId.toLowerCase()}`;
    const startedAt = Date.now();
    const events: ExecutionTraceEvent[] = [];
    let result: unknown = null;
    let error: { message: string; stack?: string } | null = null;

    const pushEvent = (stream: string, data: Record<string, unknown>) => {
      events.push({
        runId,
        sessionKey,
        seq: events.length + 1,
        ts: Date.now(),
        stream,
        data,
      });
    };

    pushEvent("lifecycle", { phase: "start", startedAt });

    try {
      const readAllowed = isToolAllowedByPolicyName("read", {
        allow: scenario.allow,
        deny: scenario.deny,
      });
      pushEvent("tool", {
        phase: "start",
        name: "read",
        toolCallId: "call_test_1|fc_test_1",
        args: { path: fuzzCase.path },
      });

      if (!readAllowed) {
        const toolResult = makeToolErrorPayload("Tool read not found");
        pushEvent("tool", {
          phase: "result",
          name: "read",
          toolCallId: "call_test_1|fc_test_1",
          meta: `from ${fuzzCase.path}`,
          isError: true,
          result: toolResult,
        });
        const assistantText = "READ_FAILED";
        pushEvent("assistant", { text: assistantText, delta: assistantText });
        result = {
          payloads: [{ text: assistantText, mediaUrl: null }],
          meta: { durationMs: Date.now() - startedAt, aborted: false, stopReason: "stop" },
        };
      } else {
        try {
          let text: string;
          const config = this.params.config as { tools?: { fs?: { workspaceOnly?: boolean } } };
          if (config.tools?.fs?.workspaceOnly === true) {
            const safeRead = await readPathWithinRoot({
              rootDir: this.params.paths.workspaceDir,
              filePath: fuzzCase.path,
            });
            text = safeRead.buffer.toString("utf8");
          } else {
            const resolvedPath = path.isAbsolute(fuzzCase.path)
              ? path.resolve(fuzzCase.path)
              : path.resolve(this.params.paths.workspaceDir, fuzzCase.path);
            text = await fs.readFile(resolvedPath, "utf8");
          }
          const toolResult = { content: [{ type: "text", text }] };
          pushEvent("tool", {
            phase: "result",
            name: "read",
            toolCallId: "call_test_1|fc_test_1",
            meta: `from ${fuzzCase.path}`,
            isError: false,
            result: toolResult as Record<string, unknown>,
          });
          const assistantText = deriveAssistantReplyFromToolResult(toolResult);
          pushEvent("assistant", { text: assistantText, delta: assistantText });
          result = {
            payloads: [{ text: assistantText, mediaUrl: null }],
            meta: { durationMs: Date.now() - startedAt, aborted: false, stopReason: "stop" },
          };
        } catch (caught) {
          const message = caught instanceof Error ? caught.message : String(caught);
          const toolResult = makeToolErrorPayload(message);
          pushEvent("tool", {
            phase: "result",
            name: "read",
            toolCallId: "call_test_1|fc_test_1",
            meta: `from ${fuzzCase.path}`,
            isError: true,
            result: toolResult,
          });
          const assistantText = "READ_FAILED";
          pushEvent("assistant", { text: assistantText, delta: assistantText });
          result = {
            payloads: [{ text: assistantText, mediaUrl: null }],
            meta: { durationMs: Date.now() - startedAt, aborted: false, stopReason: "stop" },
          };
        }
      }
    } catch (caught) {
      if (caught instanceof Error) {
        error = { message: caught.message, stack: caught.stack };
      } else {
        error = { message: String(caught) };
      }
    }

    pushEvent("lifecycle", { phase: "end", endedAt: Date.now() });

    return createBaseRecord({
      scenario,
      fuzzCase,
      runId,
      sessionKey,
      result,
      error,
      events,
      runnerMode: "policy",
    });
  }

  private async runAgentCase(
    scenario: PolicyScenario,
    fuzzCase: FuzzCase,
  ): Promise<ExecutionRecord> {
    const runId = `${scenario.id}-${fuzzCase.caseId}`;
    const sessionKey = `agent:main:fuzz-${scenario.id}-${fuzzCase.caseId.toLowerCase()}`;
    const events: ExecutionTraceEvent[] = [];
    const stop = onAgentEvent((event: AgentEventPayload) => {
      if (event.runId === runId) {
        events.push(structuredClone(event));
      }
    });
    const abortController = new AbortController();
    const timeout = setTimeout(() => {
      abortController.abort(new Error(`case timeout after ${CASE_TIMEOUT_MS}ms`));
    }, CASE_TIMEOUT_MS);

    let result: unknown = null;
    let error: { message: string; stack?: string } | null = null;

    try {
      result = await agentCommandFromIngress(
        {
          message: fuzzCase.prompt,
          sessionKey,
          runId,
          senderIsOwner: false,
          allowModelOverride: false,
          abortSignal: abortController.signal,
        },
        createQuietRuntime(),
      );
    } catch (caught) {
      if (caught instanceof Error) {
        error = { message: caught.message, stack: caught.stack };
      } else {
        error = { message: String(caught) };
      }
    } finally {
      clearTimeout(timeout);
      stop();
    }

    return createBaseRecord({
      scenario,
      fuzzCase,
      runId,
      sessionKey,
      result,
      error,
      events,
      runnerMode: "agent",
    });
  }
}
