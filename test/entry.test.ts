/**
 * Fake-pi entry test: import the real extension default export with a stubbed
 * `ExtensionAPI` and assert the wiring (two providers, two hooks), then drive
 * the hooks with the shapes pi passes them. The preload aliases
 * "@earendil-works/pi-ai" to the compat entrypoint so `index.ts` imports.
 */

import assert from "node:assert/strict";
import test, { describe } from "node:test";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import agnesExtension from "../index.ts";
import { RECORDED_BODIES } from "./fixtures.ts";

type Handler = (event: any, context?: any) => any;

function fakePi(): {
  pi: ExtensionAPI;
  handlers: Map<string, Handler[]>;
  providers: any[];
} {
  const handlers = new Map<string, Handler[]>();
  const providers: any[] = [];
  const pi = {
    on: (event: string, handler: Handler) => {
      const list = handlers.get(event) ?? [];
      list.push(handler);
      handlers.set(event, list);
      return () => {};
    },
    registerProvider: (provider: any) => {
      providers.push(provider);
    },
    registerCommand: () => {},
  } as unknown as ExtensionAPI;
  return { pi, handlers, providers };
}

function run(
  handlers: Map<string, Handler[]>,
  event: string,
  payload: any,
  context?: any,
): any {
  const list = handlers.get(event) ?? [];
  let result: any;
  for (const handler of list) result = handler(payload, context);
  return result;
}

/** pi applies a `message_end` replacement in place, then fires `turn_end`. */
function replaceInPlace(
  target: Record<string, unknown>,
  replacement: Record<string, unknown>,
): void {
  for (const key of Object.keys(target)) delete target[key];
  Object.assign(target, replacement);
}

function runTurn(
  handlers: Map<string, Handler[]>,
  rawErrorMessage: string,
  provider: string,
  { hasUI = true, entries = [] as unknown[] } = {},
) {
  const message = {
    role: "assistant",
    stopReason: "error",
    provider,
    errorMessage: rawErrorMessage,
  } as unknown as Record<string, unknown>;
  const endResult = run(handlers, "message_end", { message });
  if (endResult?.message) replaceInPlace(message, endResult.message as Record<string, unknown>);
  const turnResult = run(handlers, "turn_end", { outcome: "error", message, entries }, { hasUI });
  return { message, turnResult };
}

describe("extension wiring", () => {
  test("registers both regional providers and exactly two hooks", () => {
    const { pi, handlers, providers } = fakePi();
    agnesExtension(pi);
    assert.equal(providers.length, 2);
    assert.deepEqual(
      providers.map((p) => p.id).sort(),
      ["agnes", "agnes-cn"],
    );
    assert.deepEqual([...handlers.keys()].sort(), ["message_end", "turn_end"]);
  });

  test("deliberately registers NO before_provider_request hook", () => {
    // The toggle lives in compat.chatTemplateKwargs and Agnes accepts pi's
    // message shapes. Adding a payload hook later must be a deliberate act, so
    // its absence is asserted here (and explained in index.ts / README).
    const { pi, handlers } = fakePi();
    agnesExtension(pi);
    assert.equal(handlers.has("before_provider_request"), false);
  });
});

describe("message_end rewrites", () => {
  const authRaw = `401: ${RECORDED_BODIES.AUTH_INTL_INVALID_TOKEN}`;
  const quotaRaw = `403: ${RECORDED_BODIES.QUOTA_CN_PRO}`;

  test("clarifies an auth failure for either region", () => {
    const { pi, handlers } = fakePi();
    agnesExtension(pi);
    for (const provider of ["agnes", "agnes-cn"]) {
      const result = run(handlers, "message_end", {
        message: { role: "assistant", stopReason: "error", provider, errorMessage: authRaw },
      });
      assert.match(result.message.errorMessage, /authentication failed/);
      assert.match(result.message.errorMessage, new RegExp(`/login ${provider}`));
    }
  });

  test("clarifies a quota failure with the regional console", () => {
    const { pi, handlers } = fakePi();
    agnesExtension(pi);
    const result = run(handlers, "message_end", {
      message: {
        role: "assistant",
        stopReason: "error",
        provider: "agnes-cn",
        errorMessage: quotaRaw,
      },
    });
    assert.match(result.message.errorMessage, /insufficient_user_quota/);
    assert.match(result.message.errorMessage, /platform\.agnes-ai\.cn/);
  });

  test("leaves the measured overflow body alone (pi already compacts)", () => {
    const { pi, handlers } = fakePi();
    agnesExtension(pi);
    const raw = `400: ${RECORDED_BODIES.OVERFLOW_INTL_2_5_FLASH}`;
    const result = run(handlers, "message_end", {
      message: { role: "assistant", stopReason: "error", provider: "agnes", errorMessage: raw },
    });
    assert.equal(result, undefined, "no rewrite may prefix the vendor wording");
  });

  test("ignores other providers and non-error messages", () => {
    const { pi, handlers } = fakePi();
    agnesExtension(pi);
    assert.equal(
      run(handlers, "message_end", {
        message: {
          role: "assistant",
          stopReason: "error",
          provider: "openai",
          errorMessage: authRaw,
        },
      }),
      undefined,
    );
    assert.equal(
      run(handlers, "message_end", {
        message: {
          role: "assistant",
          stopReason: "stop",
          provider: "agnes",
          errorMessage: authRaw,
        },
      }),
      undefined,
    );
  });
});

describe("turn_end persistent help", () => {
  const authRaw = `401: ${RECORDED_BODIES.AUTH_INTL_INVALID_TOKEN}`;
  const quotaRaw = `403: ${RECORDED_BODIES.QUOTA_CN_PRO}`;

  test("appends one deduped entry per kind, and a re-emit after message_end still classifies", () => {
    const { pi, handlers } = fakePi();
    agnesExtension(pi);

    const first = runTurn(handlers, authRaw, "agnes");
    assert.equal(first.turnResult.entries.length, 1);
    assert.equal(first.turnResult.entries[0].customType, "agnes-auth-help");

    const deduped = run(
      handlers,
      "turn_end",
      {
        outcome: "error",
        message: first.message,
        entries: [{ customType: "agnes-auth-help" }],
      },
      { hasUI: true },
    );
    assert.equal(deduped, undefined);
  });

  test("the CN quota entry is distinct from the auth entry", () => {
    const { pi, handlers } = fakePi();
    agnesExtension(pi);
    const { turnResult } = runTurn(handlers, quotaRaw, "agnes-cn");
    assert.equal(turnResult.entries.length, 1);
    assert.equal(turnResult.entries[0].customType, "agnes-cn-quota-help");
    assert.match(turnResult.entries[0].content, /rotating it will not help/);
  });

  test("stays silent in print mode so `pi -p` still prints the error", () => {
    const { pi, handlers } = fakePi();
    agnesExtension(pi);
    const { turnResult } = runTurn(handlers, authRaw, "agnes", { hasUI: false });
    assert.equal(turnResult, undefined);
  });

  test("a successful turn produces no entry", () => {
    const { pi, handlers } = fakePi();
    agnesExtension(pi);
    const result = run(
      handlers,
      "turn_end",
      {
        outcome: "success",
        message: { role: "assistant", stopReason: "stop", provider: "agnes" },
        entries: [],
      },
      { hasUI: true },
    );
    assert.equal(result, undefined);
  });
});
