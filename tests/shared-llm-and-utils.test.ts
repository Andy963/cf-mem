import type { D1Database } from "@cloudflare/workers-types";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  callConfiguredLlm,
  extractChatCompletionText,
  resolveExtractorLlmConfig,
  tryResolveExtractorLlmConfig,
} from "../src/ai/llm";
import type { Env } from "../src/env";
import { parseSegmentVectorMetadataJson, projectSegmentVectorMetadata } from "../src/memory/schema";
import { readPositiveIntEnv } from "../src/utils";

function createBreakerDb() {
  let failures = 0;
  let lastError: string | null = null;
  const db = {
    prepare(sql: string) {
      return {
        async first() {
          return { consecutive_failures: failures, open_until_at: null, last_error: lastError, updated_at: 1 };
        },
        bind(...values: unknown[]) {
          return {
            async run() {
              if (sql.includes("consecutive_failures = consecutive_failures + 1")) {
                failures += 1;
                lastError = String(values[3]);
              }
              return { meta: { changes: 1 } };
            },
          };
        },
      };
    },
  } as unknown as D1Database;
  return { db, getFailures: () => failures, getLastError: () => lastError };
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("shared LLM client", () => {
  it("resolves chat_completions and responses endpoints and rejects invalid configs", () => {
    expect(resolveExtractorLlmConfig({
      EXTRACTOR_LLM_API_BASE: "https://llm.example.com/v1/",
      EXTRACTOR_LLM_API_KEY: "secret",
      EXTRACTOR_LLM_MODEL: "gpt-6-luna",
    } as Env)).toEqual({
      endpoint: "https://llm.example.com/v1/chat/completions",
      apiKey: "secret",
      model: "gpt-6-luna",
      protocol: "chat_completions",
    });

    expect(resolveExtractorLlmConfig({
      PROFILE_EXTRACTOR_PROTOCOL: "responses",
      EXTRACTOR_LLM_API_BASE: "https://llm.example.com/v1/responses",
      EXTRACTOR_LLM_API_KEY: "secret",
      EXTRACTOR_LLM_MODEL: "gpt-6-luna",
    } as Env)).toEqual({
      endpoint: "https://llm.example.com/v1/responses",
      apiKey: "secret",
      model: "gpt-6-luna",
      protocol: "responses",
    });

    expect(tryResolveExtractorLlmConfig({
      PROFILE_EXTRACTOR_PROTOCOL: "invalid",
      EXTRACTOR_LLM_API_BASE: "https://llm.example.com/v1",
      EXTRACTOR_LLM_API_KEY: "secret",
      EXTRACTOR_LLM_MODEL: "gpt-6-luna",
    } as Env)).toBeNull();
  });

  it("extracts text from string and content-part arrays", () => {
    expect(extractChatCompletionText("hello")).toBe("hello");
    expect(extractChatCompletionText([{ type: "text", text: "{\"verdict\":" }, { type: "text", text: "\"same\"}" }])).toBe(
      '{"verdict":"same"}',
    );
    expect(extractChatCompletionText([{ type: "image" }])).toBeUndefined();
    expect(extractChatCompletionText(null)).toBeUndefined();
  });

  it("calls responses protocol and runs parseContent inside the breaker", async () => {
    const { db, getFailures, getLastError } = createBreakerDb();
    vi.stubGlobal("fetch", vi.fn(async () => new Response(
      JSON.stringify({
        output: [{ content: [{ type: "output_text", text: "not json" }] }],
      }),
      { status: 200, headers: { "content-type": "application/json" } },
    )));

    const env = {
      DB: db,
      PROFILE_EXTRACTOR_PROTOCOL: "responses",
      EXTRACTOR_LLM_API_BASE: "https://llm.example.com/v1",
      EXTRACTOR_LLM_API_KEY: "secret",
      EXTRACTOR_LLM_MODEL: "gpt-6-luna",
    } as Env;

    await expect(callConfiguredLlm(env, {
      systemPrompt: "sys",
      userPrompt: "user",
      maxTokens: 100,
      timeoutMs: 5_000,
      errorPrefix: "claim_dedup_llm",
    }, () => {
      throw new Error("claim_dedup_llm_invalid_json:not json");
    })).rejects.toThrow("claim_dedup_llm_invalid_json");

    expect(getFailures()).toBe(1);
    expect(getLastError()).toContain("quality:claim_dedup_llm_invalid_json");
  });
});

describe("shared utilities", () => {
  it("readPositiveIntEnv parses positive integers and falls back otherwise", () => {
    expect(readPositiveIntEnv("42", 10)).toBe(42);
    expect(readPositiveIntEnv(undefined, 10)).toBe(10);
    expect(readPositiveIntEnv("", 10)).toBe(10);
    expect(readPositiveIntEnv("0", 10)).toBe(10);
    expect(readPositiveIntEnv("-5", 10)).toBe(10);
    expect(readPositiveIntEnv("3.14", 10)).toBe(10);
    expect(readPositiveIntEnv("abc", 10)).toBe(10);
  });

  it("projects only allowed primitive segment vector metadata keys", () => {
    expect(projectSegmentVectorMetadata({
      project_id: "cf-mem",
      session_id: "s1",
      kind: "user",
      category: "domain_fact",
      user_id: 123,
      workspace_id: "",
      ignored: "secret",
      nested: { a: 1 },
    })).toEqual({
      project_id: "cf-mem",
      session_id: "s1",
      kind: "user",
      category: "domain_fact",
      user_id: 123,
    });

    expect(parseSegmentVectorMetadataJson('{"kind":"user","tape":"old"}', {
      project_id: "cf-mem",
      tape: "new",
    })).toEqual({
      project_id: "cf-mem",
      kind: "user",
      tape: "new",
    });

    expect(parseSegmentVectorMetadataJson("{bad-json", { project_id: "cf-mem" })).toEqual({
      project_id: "cf-mem",
    });
  });
});
