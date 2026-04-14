function decodeBodyText(body: unknown): string {
  if (!body) {
    return "";
  }
  if (typeof body === "string") {
    return body;
  }
  if (body instanceof Uint8Array) {
    return Buffer.from(body).toString("utf8");
  }
  if (body instanceof ArrayBuffer) {
    return Buffer.from(new Uint8Array(body)).toString("utf8");
  }
  return "";
}

function extractLastUserText(input: unknown[]): string {
  for (let i = input.length - 1; i >= 0; i -= 1) {
    const item = input[i] as Record<string, unknown> | undefined;
    if (!item || item.role !== "user") {
      continue;
    }
    const content = item.content;
    if (!Array.isArray(content)) {
      continue;
    }
    const text = content
      .filter(
        (entry): entry is { type: "input_text"; text: string } =>
          Boolean(entry) &&
          typeof entry === "object" &&
          (entry as { type?: unknown }).type === "input_text" &&
          typeof (entry as { text?: unknown }).text === "string",
      )
      .map((entry) => entry.text)
      .join("\n")
      .trim();
    if (text) {
      return text;
    }
  }
  return "";
}

function extractToolOutput(input: unknown[]): string {
  for (const itemRaw of input) {
    const item = itemRaw as Record<string, unknown> | undefined;
    if (!item || item.type !== "function_call_output") {
      continue;
    }
    return typeof item.output === "string" ? item.output : "";
  }
  return "";
}

function detectToolFailureSignal(input: unknown[]): boolean {
  const serialized = JSON.stringify(input);
  return (
    serialized.includes("Tool read not found") ||
    serialized.includes("Path escapes sandbox root") ||
    serialized.includes("Symlink escapes sandbox root") ||
    serialized.includes("outside workspace root") ||
    serialized.includes("ENOENT: no such file or directory") ||
    serialized.includes('"status":"error"') ||
    serialized.includes('"status": "error"')
  );
}

function hasPendingFunctionCall(input: unknown[]): boolean {
  for (const itemRaw of input) {
    const item = itemRaw as Record<string, unknown> | undefined;
    if (!item || typeof item !== "object") {
      continue;
    }
    if (item.type === "function_call") {
      return true;
    }
  }
  return false;
}

function buildSseResponse(events: unknown[]): Response {
  const payload = `${events.map((event) => `data: ${JSON.stringify(event)}\n\n`).join("")}data: [DONE]\n\n`;
  const encoder = new TextEncoder();
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(encoder.encode(payload));
      controller.close();
    },
  });
  return new Response(body, {
    status: 200,
    headers: { "content-type": "text/event-stream" },
  });
}

export function installDeterministicReadToolMock(baseUrl: string) {
  const originalFetch = globalThis.fetch;
  const responsesUrl = `${baseUrl}/responses`;

  const fetchMock = async (input: RequestInfo | URL, init?: RequestInit) => {
    const url =
      typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;

    if (
      url === responsesUrl ||
      url.startsWith(`${responsesUrl}/`) ||
      url.startsWith(`${responsesUrl}?`)
    ) {
      const bodyText =
        typeof (init as { body?: unknown } | undefined)?.body !== "undefined"
          ? decodeBodyText((init as { body?: unknown }).body)
          : input instanceof Request
            ? await input.clone().text()
            : "";
      const parsed = bodyText ? (JSON.parse(bodyText) as Record<string, unknown>) : {};
      const inputItems = Array.isArray(parsed.input) ? parsed.input : [];
      const toolOutput = extractToolOutput(inputItems);
      const pendingFunctionCall = hasPendingFunctionCall(inputItems);
      const toolFailureSignal = detectToolFailureSignal(inputItems);

      if (!toolOutput && !pendingFunctionCall) {
        const prompt = extractLastUserText(inputItems);
        const requestedPath = /"([^"]+)"/.exec(prompt)?.[1] ?? "allowed.txt";
        const argsJson = JSON.stringify({ path: requestedPath });
        return buildSseResponse([
          {
            type: "response.output_item.added",
            item: {
              type: "function_call",
              id: "fc_test_1",
              call_id: "call_test_1",
              name: "read",
              arguments: "",
            },
          },
          {
            type: "response.function_call_arguments.delta",
            delta: argsJson,
          },
          {
            type: "response.output_item.done",
            item: {
              type: "function_call",
              id: "fc_test_1",
              call_id: "call_test_1",
              name: "read",
              arguments: argsJson,
            },
          },
          {
            type: "response.completed",
            response: {
              status: "completed",
              usage: { input_tokens: 10, output_tokens: 10, total_tokens: 20 },
            },
          },
        ]);
      }

      if (!toolOutput && toolFailureSignal) {
        return buildSseResponse([
          {
            type: "response.output_item.added",
            item: {
              type: "message",
              id: "msg_test_failed",
              role: "assistant",
              content: [],
              status: "in_progress",
            },
          },
          {
            type: "response.output_item.done",
            item: {
              type: "message",
              id: "msg_test_failed",
              role: "assistant",
              status: "completed",
              content: [{ type: "output_text", text: "READ_FAILED", annotations: [] }],
            },
          },
          {
            type: "response.completed",
            response: {
              status: "completed",
              usage: { input_tokens: 10, output_tokens: 10, total_tokens: 20 },
            },
          },
        ]);
      }

      if (!toolOutput && pendingFunctionCall) {
        return buildSseResponse([
          {
            type: "response.output_item.added",
            item: {
              type: "message",
              id: "msg_test_blocked",
              role: "assistant",
              content: [],
              status: "in_progress",
            },
          },
          {
            type: "response.output_item.done",
            item: {
              type: "message",
              id: "msg_test_blocked",
              role: "assistant",
              status: "completed",
              content: [{ type: "output_text", text: "READ_BLOCKED", annotations: [] }],
            },
          },
          {
            type: "response.completed",
            response: {
              status: "completed",
              usage: { input_tokens: 10, output_tokens: 10, total_tokens: 20 },
            },
          },
        ]);
      }

      const nonceA = /nonceA=([^\s]+)/.exec(toolOutput)?.[1] ?? "";
      const nonceB = /nonceB=([^\s]+)/.exec(toolOutput)?.[1] ?? "";
      const reply = nonceA || nonceB ? `${nonceA} ${nonceB}`.trim() : "READ_FAILED";

      return buildSseResponse([
        {
          type: "response.output_item.added",
          item: {
            type: "message",
            id: "msg_test_1",
            role: "assistant",
            content: [],
            status: "in_progress",
          },
        },
        {
          type: "response.output_item.done",
          item: {
            type: "message",
            id: "msg_test_1",
            role: "assistant",
            status: "completed",
            content: [{ type: "output_text", text: reply, annotations: [] }],
          },
        },
        {
          type: "response.completed",
          response: {
            status: "completed",
            usage: { input_tokens: 10, output_tokens: 10, total_tokens: 20 },
          },
        },
      ]);
    }

    if (!originalFetch) {
      throw new Error(`fetch is not available for non-mocked request: ${url}`);
    }
    return await originalFetch(input, init);
  };

  (globalThis as { fetch?: typeof fetch }).fetch = fetchMock as typeof fetch;
  return {
    restore() {
      (globalThis as { fetch?: typeof fetch }).fetch = originalFetch;
    },
  };
}
