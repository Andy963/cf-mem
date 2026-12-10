import type { Env } from "../env";
import { withBreaker } from "../memory/llm-breaker";

export type ExtractorProtocol = "chat_completions" | "responses";

export interface ExtractorConfig {
  endpoint: string;
  apiKey: string;
  model: string;
  protocol: ExtractorProtocol;
}

export interface LlmCallOptions {
  systemPrompt: string;
  userPrompt: string;
  maxTokens: number;
  timeoutMs: number;
  errorPrefix: string;
}

function buildEndpoint(rawEndpoint: string, protocol: ExtractorProtocol): string {
  const suffix = protocol === "responses" ? "/responses" : "/chat/completions";
  return rawEndpoint.endsWith(suffix) ? rawEndpoint : `${rawEndpoint}${suffix}`;
}

export function resolveExtractorLlmConfig(env: Env): ExtractorConfig {
  const protocol = env.PROFILE_EXTRACTOR_PROTOCOL?.trim() || "chat_completions";
  const rawEndpoint = (env.EXTRACTOR_LLM_API_BASE?.trim() || "").replace(/\/+$/, "");
  const apiKey = env.EXTRACTOR_LLM_API_KEY?.trim();
  const model = env.EXTRACTOR_LLM_MODEL?.trim();
  if (!rawEndpoint || !apiKey || !model) {
    throw new Error("Profile extractor is not configured");
  }
  if (protocol !== "chat_completions" && protocol !== "responses") {
    throw new Error("PROFILE_EXTRACTOR_PROTOCOL must be chat_completions or responses");
  }
  return {
    endpoint: buildEndpoint(rawEndpoint, protocol),
    apiKey,
    model,
    protocol,
  };
}

export function tryResolveExtractorLlmConfig(env: Env): ExtractorConfig | null {
  try {
    return resolveExtractorLlmConfig(env);
  } catch {
    return null;
  }
}

export function extractChatCompletionText(content: unknown): string | undefined {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return undefined;
  const text = content.flatMap((part) => {
    if (!part || typeof part !== "object" || Array.isArray(part)) return [];
    const value = (part as { text?: unknown }).text;
    return typeof value === "string" ? [value] : [];
  }).join("");
  return text || undefined;
}

async function callConfiguredLlmInner(env: Env, options: LlmCallOptions): Promise<string> {
  const config = resolveExtractorLlmConfig(env);
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), options.timeoutMs);
  try {
    const requestBody = config.protocol === "responses"
      ? {
        model: config.model,
        instructions: options.systemPrompt,
        input: `${options.userPrompt}\n\nReturn JSON only.`,
        text: { format: { type: "json_object" } },
        max_output_tokens: options.maxTokens,
      }
      : {
        model: config.model,
        temperature: 0,
        max_tokens: options.maxTokens,
        messages: [
          { role: "system", content: options.systemPrompt },
          { role: "user", content: options.userPrompt },
        ],
      };

    const response = await fetch(config.endpoint, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${config.apiKey}`,
      },
      body: JSON.stringify(requestBody),
      signal: controller.signal,
    });
    if (!response.ok) {
      const errText = await response.text().catch(() => "");
      throw new Error(`${options.errorPrefix}_http_${response.status}:${errText.slice(0, 300)}`);
    }

    const payload = await response.json() as {
      choices?: Array<{ finish_reason?: unknown; message?: { content?: unknown; reasoning?: unknown; reasoning_details?: unknown } }>;
      output?: Array<{ content?: Array<{ type?: unknown; text?: unknown }> }>;
    };
    const firstChoice = payload.choices?.[0];
    const content = config.protocol === "responses"
      ? payload.output?.flatMap((item) => item.content ?? [])
        .find((item) => item.type === "output_text")?.text
      : extractChatCompletionText(firstChoice?.message?.content);
    if (typeof content !== "string") {
      throw new Error(`${options.errorPrefix}_response_missing_content:${JSON.stringify({
        choice_count: payload.choices?.length ?? 0,
        finish_reason: firstChoice?.finish_reason ?? null,
        content_type: Array.isArray(firstChoice?.message?.content) ? "array" : typeof firstChoice?.message?.content,
        reasoning_type: Array.isArray(firstChoice?.message?.reasoning) ? "array" : typeof firstChoice?.message?.reasoning,
        reasoning_details_count: Array.isArray(firstChoice?.message?.reasoning_details) ? firstChoice.message.reasoning_details.length : 0,
      })}`);
    }
    return content;
  } finally {
    clearTimeout(timeout);
  }
}

export async function callConfiguredLlm(env: Env, options: LlmCallOptions): Promise<string>;
export async function callConfiguredLlm<T>(
  env: Env,
  options: LlmCallOptions,
  parseContent: (content: string) => T,
): Promise<T>;
export async function callConfiguredLlm<T = string>(
  env: Env,
  options: LlmCallOptions,
  parseContent?: (content: string) => T,
): Promise<T> {
  // The breaker wraps the whole request (and optional response parser) so
  // provider outages and malformed JSON responses count toward breaker trips.
  return withBreaker(env, async () => {
    const content = await callConfiguredLlmInner(env, options);
    return parseContent ? parseContent(content) : (content as unknown as T);
  });
}
