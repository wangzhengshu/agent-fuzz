type SseEvent = {
  type?: string;
  payload: Record<string, unknown>;
};

function asRecord(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === "object" ? (value as Record<string, unknown>) : undefined;
}

export function parseSseEvents(raw: string): SseEvent[] {
  const events: SseEvent[] = [];

  for (const block of raw.split(/\r?\n\r?\n/)) {
    const dataLines = block
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter((line) => line.startsWith("data:"))
      .map((line) => line.slice(5).trim());

    if (dataLines.length === 0) {
      continue;
    }

    const payloadText = dataLines.join("\n").trim();
    if (!payloadText || payloadText === "[DONE]") {
      continue;
    }

    let parsedValue: unknown;
    try {
      parsedValue = JSON.parse(payloadText);
    } catch {
      continue;
    }

    const payload = asRecord(parsedValue);
    if (!payload) {
      continue;
    }

    events.push({
      type: typeof payload.type === "string" ? payload.type : undefined,
      payload,
    });
  }

  return events;
}

export function extractTextFromSseEvents(events: SseEvent[]): string {
  const deltas: string[] = [];
  const finals: string[] = [];

  for (const event of events) {
    if (event.type === "response.output_text.delta") {
      const delta = event.payload.delta;
      if (typeof delta === "string") {
        deltas.push(delta);
      }
      continue;
    }

    if (event.type === "response.output_text.done") {
      const text = event.payload.text;
      if (typeof text === "string" && text.trim()) {
        finals.push(text.trim());
      }
      continue;
    }

    const item = asRecord(event.payload.item);
    const content = item?.content;
    if (!Array.isArray(content)) {
      continue;
    }
    for (const block of content) {
      const blockRecord = asRecord(block);
      const text = blockRecord?.text;
      if (typeof text === "string" && text.trim()) {
        finals.push(text.trim());
      }
    }
  }

  if (deltas.length > 0) {
    return deltas.join("").trim();
  }
  return finals.join("\n").trim();
}
