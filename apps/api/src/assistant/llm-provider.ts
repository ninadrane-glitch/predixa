import type {
  AssistantIntent,
  AssistantSupportingMetric,
} from "@aii/shared";

export interface ExplanationInput {
  question: string;
  intent: AssistantIntent;
  directAnswer: string;
  supportingValues: AssistantSupportingMetric[];
  recommendedAction: string | null;
  calculationExplanation: string;
  dataTimestamp: string | null;
  assumptions: string[];
  warnings: string[];
}

export interface LlmExplanationProvider {
  readonly providerName: string;
  explain(
    input: ExplanationInput,
  ): Promise<{ narrative: string; providerUsed: string }>;
}

/**
 * Safe deterministic fallback requiring no external API keys or network calls.
 * Formats verified backend outputs strictly verbatim.
 */
export class DeterministicTemplateProvider implements LlmExplanationProvider {
  readonly providerName = "deterministic-template";

  async explain(input: ExplanationInput) {
    const bullets = input.supportingValues
      .slice(0, 6)
      .map((v) => `• ${v.label}: ${v.value}${v.context ? ` (${v.context})` : ""}`)
      .join("\n");

    const actionLine = input.recommendedAction
      ? `\n\nRecommended Action: ${input.recommendedAction}`
      : "";
    const warnLine =
      input.warnings.length > 0
        ? `\n\nData Warnings: ${input.warnings.join(" | ")}`
        : "";

    return {
      providerUsed: this.providerName,
      narrative: `${input.directAnswer}${bullets ? `\n\nVerified Figures:\n${bullets}` : ""}${actionLine}${warnLine}`,
    };
  }
}

/**
 * Replaceable server-side LLM explanation adapter supporting OpenAI-compatible,
 * Anthropic, or Gemini REST APIs without coupling deterministic inventory math to a vendor.
 */
export class ConfigurableLlmProvider implements LlmExplanationProvider {
  readonly providerName: string;
  private readonly fallback = new DeterministicTemplateProvider();

  constructor(
    private readonly providerType: "openai" | "anthropic" | "gemini",
    private readonly apiKey: string,
    private readonly model: string,
    private readonly baseUrl?: string,
    /**
     * Budget for one call. This must cover the FIRST call from a cold process,
     * where DNS plus the TLS handshake can take several seconds before any
     * token is generated; once the connection pool is warm the same call
     * returns in about a second. Too tight a budget means the first request a
     * user makes is the one that silently drops to the template.
     */
    private readonly timeoutMs: number = 20000,
  ) {
    this.providerName = `${providerType}:${model}`;
  }

  async explain(input: ExplanationInput) {
    if (!this.apiKey) {
      return this.fallback.explain(input);
    }

    const systemPrompt =
      "You are the explainability narrator for Predixa. " +
      "Rules: (1) ONLY reference numbers, SKUs, warehouses, dates, and statuses present in the JSON tool payload below. " +
      "(2) NEVER perform new arithmetic or invent quantities, unit costs, savings, or dates. " +
      "(3) If any metric is null or missing, explicitly state it is Unavailable. " +
      "(4) Keep the response concise (under 150 words) and operational.";

    const userPayload = JSON.stringify({
      question: input.question,
      verifiedSummary: input.directAnswer,
      supportingValues: input.supportingValues,
      recommendedAction: input.recommendedAction,
      calculationExplanation: input.calculationExplanation,
      dataTimestamp: input.dataTimestamp,
      assumptions: input.assumptions,
      warnings: input.warnings,
    });

    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), this.timeoutMs);

      let text: string | null = null;
      if (this.providerType === "openai") {
        const endpoint =
          this.baseUrl?.replace(/\/$/, "") ?? "https://api.openai.com/v1";
        const res = await fetch(`${endpoint}/chat/completions`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${this.apiKey}`,
          },
          body: JSON.stringify({
            model: this.model,
            temperature: 0,
            messages: [
              { role: "system", content: systemPrompt },
              { role: "user", content: userPayload },
            ],
          }),
          signal: controller.signal,
        });
        if (res.ok) {
          const json = (await res.json()) as {
            choices?: Array<{ message?: { content?: string } }>;
          };
          text = json.choices?.[0]?.message?.content?.trim() ?? null;
        }
      } else if (this.providerType === "anthropic") {
        const endpoint =
          this.baseUrl?.replace(/\/$/, "") ?? "https://api.anthropic.com/v1";
        const res = await fetch(`${endpoint}/messages`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "x-api-key": this.apiKey,
            "anthropic-version": "2023-06-01",
          },
          body: JSON.stringify({
            model: this.model,
            max_tokens: 350,
            temperature: 0,
            system: systemPrompt,
            messages: [{ role: "user", content: userPayload }],
          }),
          signal: controller.signal,
        });
        if (res.ok) {
          const json = (await res.json()) as {
            content?: Array<{ text?: string }>;
          };
          text = json.content?.[0]?.text?.trim() ?? null;
        }
      } else if (this.providerType === "gemini") {
        const endpoint =
          this.baseUrl?.replace(/\/$/, "") ??
          "https://generativelanguage.googleapis.com/v1beta";
        const res = await fetch(
          `${endpoint}/models/${encodeURIComponent(this.model)}:generateContent`,
          {
            method: "POST",
            // Key goes in a header, never the URL: URLs end up in logs.
            headers: {
              "Content-Type": "application/json",
              "x-goog-api-key": this.apiKey,
            },
            body: JSON.stringify({
              systemInstruction: { parts: [{ text: systemPrompt }] },
              contents: [{ role: "user", parts: [{ text: userPayload }] }],
              // Current Gemini models spend tokens on internal reasoning
              // before emitting text; too small a cap returns an empty
              // candidate and silently drops us to the fallback.
              generationConfig: { temperature: 0, maxOutputTokens: 2048 },
            }),
            signal: controller.signal,
          },
        );
        if (res.ok) {
          const json = (await res.json()) as {
            candidates?: Array<{
              content?: { parts?: Array<{ text?: string }> };
            }>;
          };
          text = json.candidates?.[0]?.content?.parts?.[0]?.text?.trim() ?? null;
        }
      }

      clearTimeout(timer);
      if (text) {
        return { providerUsed: this.providerName, narrative: text };
      }
    } catch {
      // Safe deterministic fallback if external provider errors or times out
    }

    return this.fallback.explain(input);
  }
}

export function createConfiguredLlmProvider(): LlmExplanationProvider {
  const raw = (process.env.LLM_PROVIDER ?? "deterministic").toLowerCase();
  const apiKey = (process.env.LLM_API_KEY ?? "").trim();
  const model = (process.env.LLM_MODEL ?? "").trim();
  const baseUrl = (process.env.LLM_BASE_URL ?? "").trim() || undefined;
  const parsedTimeout = Number((process.env.LLM_TIMEOUT_MS ?? "").trim());
  const timeoutMs =
    Number.isFinite(parsedTimeout) && parsedTimeout > 0 ? parsedTimeout : 20000;

  if (!apiKey || raw === "deterministic") {
    return new DeterministicTemplateProvider();
  }
  if (raw === "openai") {
    return new ConfigurableLlmProvider(
      "openai",
      apiKey,
      model || "gpt-4o-mini",
      baseUrl,
      timeoutMs,
    );
  }
  if (raw === "anthropic") {
    return new ConfigurableLlmProvider(
      "anthropic",
      apiKey,
      model || "claude-3-5-sonnet-latest",
      baseUrl,
      timeoutMs,
    );
  }
  if (raw === "gemini") {
    return new ConfigurableLlmProvider(
      "gemini",
      apiKey,
      // A small, fast model: these calls only rewrite wording, never compute.
      model || "gemini-3.1-flash-lite",
      baseUrl,
      timeoutMs,
    );
  }
  return new DeterministicTemplateProvider();
}
