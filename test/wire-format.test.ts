/**
 * Wire-format tests.
 *
 * These drive pi's real `openai-completions` adapter — the same
 * `openAICompletionsApi()` `index.ts` registers — and capture the request body
 * through `onPayload`. Nothing touches the network: `fetch` is replaced with a
 * stub that records the URL and throws.
 *
 * This is the test that matters most, because every compat flag in `models.ts`
 * exists to change these bytes and a wrong guess fails only at runtime against
 * a paid API. The catalog × thinking-level matrix has caught more real bugs in
 * this repo than any other test.
 */

import assert from "node:assert/strict";
import test, { describe, afterEach } from "node:test";
import { openAICompletionsApi } from "@earendil-works/pi-ai/api/openai-completions.lazy";
import type {
  Context,
  Model,
  ThinkingLevel,
  Tool,
  TranscriptContext,
  Usage,
} from "@earendil-works/pi-ai";
import { normalizeContext } from "@earendil-works/pi-ai";
// pi 1.5.0+ no longer re-exports TypeBox; the builder comes from the host's
// bundled package directly (see scripts/link-pi.mjs).
import { Type } from "typebox";
import { CATALOG } from "../catalog.ts";
import { DEFAULT_BASE_URLS, buildModels } from "../models.ts";

const api = openAICompletionsApi();

const weatherTool: Tool = {
  name: "get_weather",
  description: "Look up the weather for a city.",
  parameters: Type.Object({ city: Type.String({ description: "City name" }) }),
};

const LEVELS = ["off", "minimal", "low", "medium", "high", "xhigh", "max"] as const;

let requestedUrl: string | undefined;

afterEach(() => {
  requestedUrl = undefined;
});

const ZERO_USAGE: Usage = {
  input: 0,
  output: 0,
  cacheRead: 0,
  cacheWrite: 0,
  totalTokens: 0,
  cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
};

function context(overrides: Partial<Context> = {}): TranscriptContext {
  return normalizeContext({
    systemPrompt: "You are pi, a coding agent.",
    messages: [{ role: "user", content: "Say hi.", timestamp: Date.now() }],
    ...overrides,
  });
}

async function capture(
  target: Model<"openai-completions">,
  options: {
    reasoning?: ThinkingLevel | "off";
    maxTokens?: number;
    tools?: Tool[];
    messages?: TranscriptContext["messages"];
  } = {},
): Promise<Record<string, any>> {
  let payload: Record<string, any> | undefined;
  const blocked = new Error("network blocked by test");
  const transcript = options.messages
    ? normalizeContext({ systemPrompt: "You are pi, a coding agent.", messages: options.messages })
    : context({ tools: options.tools });

  const stream = api.streamSimple(target, transcript, {
    apiKey: "sk_test",
    reasoning: options.reasoning as ThinkingLevel | undefined,
    maxTokens: options.maxTokens ?? 2048,
    onPayload: (body) => {
      payload = body as Record<string, any>;
    },
    fetch: ((url: any) => {
      requestedUrl = String(url);
      throw blocked;
    }) as unknown as typeof fetch,
  });

  for await (const event of stream) {
    if (event.type === "error" || event.type === "done") break;
  }

  assert.ok(payload, "adapter never built a request payload");
  // pi assigns several fields the literal value `undefined`; JSON round-trip so
  // `key in body` cannot lie about the wire bytes.
  return JSON.parse(JSON.stringify(payload));
}

describe("request shape common to every Agnes model", () => {
  for (const region of ["intl", "cn"] as const) {
    const baseUrl = DEFAULT_BASE_URLS[region];
    const model = buildModels(region, baseUrl)[0];

    test(`${region}: posts to the regional /v1 chat completions endpoint`, async () => {
      await capture(model);
      assert.equal(requestedUrl, `${baseUrl}/chat/completions`);
    });

    test(`${region}: uses max_tokens, not max_completion_tokens`, async () => {
      const body = await capture(model, { maxTokens: 4096 });
      assert.equal(body.max_tokens, 4096);
      assert.equal("max_completion_tokens" in body, false);
    });

    test(`${region}: never sends fields Agnes does not document`, async () => {
      const body = await capture(model, { tools: [weatherTool] });
      for (const field of [
        "store",
        "prompt_cache_retention",
        "prompt_cache_key",
        "priority",
        "reasoning_effort",
      ]) {
        assert.equal(field in body, false, `${field} should not be sent`);
      }
    });

    test(`${region}: asks for streaming usage so token accounting works`, async () => {
      const body = await capture(model);
      assert.equal(body.stream, true);
      assert.deepEqual(body.stream_options, { include_usage: true });
    });

    test(`${region}: uses the system role, not developer`, async () => {
      const body = await capture(model);
      assert.equal(body.messages[0].role, "system");
      assert.equal(body.messages[0].content, "You are pi, a coding agent.");
      assert.equal(body.messages.some((m: any) => m.role === "developer"), false);
    });

    test(`${region}: sends plain function tools without the strict flag`, async () => {
      const body = await capture(model, { tools: [weatherTool] });
      assert.equal(body.tools.length, 1);
      const fn = body.tools[0].function;
      assert.equal(fn.name, "get_weather");
      assert.deepEqual(fn.parameters.properties.city, { type: "string", description: "City name" });
      assert.equal("strict" in fn, false);
    });
  }
});

describe("the documented thinking toggle", () => {
  test("off sends enable_thinking:false (pi's 'off' becomes undefined internally)", async () => {
    const body = await capture(buildModels("intl", DEFAULT_BASE_URLS.intl)[0], {
      reasoning: "off",
    });
    assert.deepEqual(body.chat_template_kwargs, { enable_thinking: false });
    assert.equal("enable_thinking" in body, false, "the toggle is nested, not top-level");
  });

  test("every non-off level sends enable_thinking:true", async () => {
    for (const level of LEVELS.slice(1)) {
      const body = await capture(buildModels("intl", DEFAULT_BASE_URLS.intl)[0], {
        reasoning: level,
      });
      assert.deepEqual(
        body.chat_template_kwargs,
        { enable_thinking: true },
        `${level} should turn thinking on`,
      );
    }
  });

  test("no pi-internal level name ever leaks to the wire", async () => {
    for (const level of LEVELS) {
      const body = await capture(buildModels("cn", DEFAULT_BASE_URLS.cn)[0], {
        reasoning: level,
      });
      for (const leaked of ["minimal", "xhigh", "reasoningEffort", "thinkingLevelMap"]) {
        assert.equal(body[leaked], undefined, `${level} leaked ${leaked}`);
      }
    }
  });

  test("catalog-wide matrix: all six models × both regions × all levels stay valid", async () => {
    for (const region of ["intl", "cn"] as const) {
      for (const model of buildModels(region, DEFAULT_BASE_URLS[region])) {
        for (const level of LEVELS) {
          const body = await capture(model, { reasoning: level });
          assert.deepEqual(
            body.chat_template_kwargs,
            { enable_thinking: level !== "off" },
            `${region}/${model.id} at ${level}`,
          );
          assert.equal(body.stream, true);
          assert.equal("reasoning_effort" in body, false);
        }
      }
    }
    assert.equal(CATALOG.length, 6);
  });
});

describe("message shapes pi produces", () => {
  test("a text-only parts array is passed through (Agnes documents string-or-array content)", async () => {
    const body = await capture(buildModels("intl", DEFAULT_BASE_URLS.intl)[0], {
      messages: [
        {
          role: "user",
          content: [
            { type: "text", text: "Hello " },
            { type: "text", text: "world" },
          ],
          timestamp: Date.now(),
        } as any,
      ],
    });
    const user = body.messages.find((m: any) => m.role === "user");
    assert.ok(user, "no user message on the wire");
    assert.equal(typeof user.content, "object", "array content is accepted by Agnes");
  });
});
