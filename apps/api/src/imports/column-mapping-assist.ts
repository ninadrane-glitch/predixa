import { DATASET_SPECS, type DatasetType } from "@aii/shared";

/**
 * Asking a language model what an unrecognised spreadsheet column means.
 *
 * The deterministic matcher in `import-specs.ts` handles every header we have
 * seen before. What it cannot do is read a column nobody anticipated — a
 * one-off export header, a vendor's own wording, another language. That is a
 * language problem, not an arithmetic one, so it is the one place a model
 * earns its keep here.
 *
 * Two rules hold absolutely:
 *  - The model never touches a number. It only proposes which field a column
 *    belongs to; every value is still parsed by the deterministic code.
 *  - Its answer is checked against the real field list before being shown, and
 *    the person still confirms the mapping. A wrong guess is a dropdown to
 *    change, never a silent import.
 */

export interface UnknownColumn {
  header: string;
  /** A few values from the column, to show what it actually holds. */
  sampleValues: string[];
}

export interface AssistedMapping {
  header: string;
  /** A field key from the dataset spec, or null for "leave it unmapped". */
  suggestedField: string | null;
  /** Why the model thinks so, shown to the person next to the dropdown. */
  reason: string;
}

/** The model's raw reply shape, before validation. */
interface RawSuggestion {
  header?: unknown;
  field?: unknown;
  reason?: unknown;
}

function parseJsonLoosely(text: string): unknown {
  const fenced = /```(?:json)?\s*([\s\S]*?)```/.exec(text);
  const body = (fenced?.[1] ?? text).trim();
  const start = body.indexOf("[");
  const end = body.lastIndexOf("]");
  if (start === -1 || end === -1 || end <= start) return null;
  try {
    return JSON.parse(body.slice(start, end + 1));
  } catch {
    return null;
  }
}

/**
 * Suggests a target field for each unrecognised column.
 *
 * Returns an empty list when no model is configured, when the call fails, or
 * when the reply cannot be trusted — the import screen then behaves exactly as
 * it did before, with the columns simply left unmapped.
 */
export async function suggestUnknownColumnMappings(params: {
  datasetType: DatasetType;
  unknownColumns: UnknownColumn[];
  timeoutMs?: number;
  /**
   * Called with the reason whenever no suggestion comes back. Without it an
   * empty list is indistinguishable from "the model is switched off", which
   * makes a misconfigured key impossible to diagnose from the outside.
   */
  log?: (message: string) => void;
}): Promise<AssistedMapping[]> {
  const {
    datasetType,
    unknownColumns,
    // Long enough for a slow first token, short enough that a hung call does
    // not keep the person staring at a spinner. A thinking model took over two
    // minutes on a six-column prompt, which is why the default model below is
    // a small one with reasoning switched off.
    timeoutMs = 20_000,
    log,
  } = params;
  const note = (message: string): void => {
    log?.(`Column mapping assist: ${message}`);
  };
  if (unknownColumns.length === 0) return [];

  const provider = (process.env.LLM_PROVIDER ?? "deterministic").toLowerCase();
  const apiKey = (process.env.LLM_API_KEY ?? "").trim();
  const model = (process.env.LLM_MODEL ?? "").trim() || "gemini-3.1-flash-lite";
  if (provider !== "gemini" || !apiKey) {
    note(
      `no model configured (LLM_PROVIDER=${provider}, key ${apiKey ? "set" : "missing"}).`,
    );
    return [];
  }

  const spec = DATASET_SPECS[datasetType];
  const allowedFields = spec.fields.map((f) => ({
    key: f.key,
    label: f.label,
    required: f.required,
  }));
  const allowedKeys = new Set(allowedFields.map((f) => f.key));

  const systemPrompt = [
    "You map spreadsheet column headers onto a fixed set of inventory fields.",
    "Rules:",
    "1. Choose `field` ONLY from the provided allowedFields keys, or null if no field fits.",
    "2. Never invent a field key. Never transform, compute or comment on the values.",
    "3. Prefer null over a weak guess. A wrong mapping corrupts the customer's data.",
    "4. `reason` is one short sentence a warehouse manager would understand.",
    'Reply with JSON only: [{"header":"...","field":"...|null","reason":"..."}]',
  ].join(" ");

  const userPayload = JSON.stringify({
    datasetType,
    allowedFields,
    columns: unknownColumns.map((c) => ({
      header: c.header,
      sampleValues: c.sampleValues.slice(0, 3),
    })),
  });

  try {
    const base =
      (process.env.LLM_BASE_URL ?? "").trim().replace(/\/$/, "") ||
      "https://generativelanguage.googleapis.com/v1beta";
    const url = `${base}/models/${encodeURIComponent(model)}:generateContent`;

    /**
     * `thinkingBudget: 0` keeps a flash model from spending its whole output
     * cap on internal reasoning — this is a naming task, not a puzzle. Not
     * every model accepts the field, so a 400 is retried without it rather
     * than treated as a failure.
     */
    const send = async (withThinkingOff: boolean): Promise<Response> => {
      const controller = new AbortController();
      const timer = setTimeout(() => {
        controller.abort();
      }, timeoutMs);
      try {
        return await fetch(url, {
          method: "POST",
          // Key goes in a header, never the URL: URLs end up in logs.
          headers: {
            "Content-Type": "application/json",
            "x-goog-api-key": apiKey,
          },
          body: JSON.stringify({
            systemInstruction: { parts: [{ text: systemPrompt }] },
            contents: [{ role: "user", parts: [{ text: userPayload }] }],
            generationConfig: {
              temperature: 0,
              maxOutputTokens: 2048,
              ...(withThinkingOff
                ? { thinkingConfig: { thinkingBudget: 0 } }
                : {}),
            },
          }),
          signal: controller.signal,
        });
      } finally {
        clearTimeout(timer);
      }
    };

    let res = await send(true);
    if (res.status === 400) {
      note(`${model} rejected thinkingConfig; retrying without it.`);
      res = await send(false);
    } else if (res.status === 503 || res.status === 429) {
      // "High demand" is routinely transient and clears within a second.
      note(`${model} returned HTTP ${String(res.status)}; retrying once.`);
      await new Promise((resolve) => setTimeout(resolve, 1200));
      res = await send(true);
    }
    if (!res.ok) {
      note(`model returned HTTP ${String(res.status)} for ${model}.`);
      return [];
    }

    const json = (await res.json()) as {
      candidates?: Array<{
        finishReason?: string;
        content?: { parts?: Array<{ text?: string }> };
      }>;
    };
    // A thinking model can return a candidate with no text at all when it hits
    // its output cap while still reasoning, so the reason is worth logging.
    const candidate = json.candidates?.[0];
    const text = candidate?.content?.parts?.find((p) => p.text)?.text;
    if (!text) {
      note(
        `model returned no text (finishReason=${candidate?.finishReason ?? "none"}).`,
      );
      return [];
    }

    const parsed = parseJsonLoosely(text);
    if (!Array.isArray(parsed)) {
      note(`model reply was not a JSON array: ${text.slice(0, 200)}`);
      return [];
    }

    const knownHeaders = new Set(unknownColumns.map((c) => c.header));
    const out: AssistedMapping[] = [];
    const claimed = new Set<string>();

    for (const item of parsed as RawSuggestion[]) {
      const header = typeof item.header === "string" ? item.header : null;
      if (!header || !knownHeaders.has(header)) continue;

      const field = typeof item.field === "string" ? item.field : null;
      // Anything outside the real field list is discarded, not shown.
      const valid = field && allowedKeys.has(field) ? field : null;
      // Two columns must never be proposed for the same field.
      if (valid && claimed.has(valid)) continue;
      if (valid) claimed.add(valid);

      out.push({
        header,
        suggestedField: valid,
        reason:
          typeof item.reason === "string" && item.reason.trim()
            ? item.reason.trim().slice(0, 200)
            : "Suggested from the column name and its sample values.",
      });
    }
    const usable = out.filter((m) => m.suggestedField !== null);
    if (usable.length === 0) {
      note(
        `model proposed nothing usable from ${String(parsed.length)} item(s).`,
      );
    }
    return usable;
  } catch (error) {
    // No suggestion is always better than a bad one.
    note(
      `call failed: ${error instanceof Error ? error.message : String(error)}`,
    );
    return [];
  }
}
