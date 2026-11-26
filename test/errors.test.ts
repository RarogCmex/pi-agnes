/**
 * Error layer against pi-ai's real classifiers.
 *
 * Every body is a byte-identical recording from the 2026-11-26 live rerun
 * (test/fixtures.ts). The tests assert both directions of every rewrite: what
 * pi already does right (the overflow body needs no rewrite — its sentence is
 * one of pi's own patterns) and what our rewrites must never become (retryable,
 * or an overflow trigger).
 */

import assert from "node:assert/strict";
import test, { describe } from "node:test";
import {
  getOverflowPatterns,
  isContextOverflow,
  isRetryableAssistantError,
} from "@earendil-works/pi-ai";
import {
  clarifyAuthError,
  clarifyQuotaError,
  classifyHelp,
  isAuthFailure,
  isQuotaFailure,
  normalizeOverflowError,
  regionForProvider,
  shouldClarify,
  shouldClarifyQuota,
} from "../errors.ts";
import { RECORDED_BODIES } from "./fixtures.ts";
import { PROVIDER_IDS } from "../models.ts";

const ZERO_USAGE = {
  input: 0,
  output: 0,
  cacheRead: 0,
  cacheWrite: 0,
  totalTokens: 0,
  cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
};

function assistant(
  errorMessage: string,
  provider: string = PROVIDER_IDS.intl,
): Parameters<typeof isContextOverflow>[0] {
  return {
    role: "assistant",
    content: [],
    api: "openai-completions",
    provider,
    model: "agnes-2.5-flash",
    usage: ZERO_USAGE,
    stopReason: "error",
    timestamp: 0,
    errorMessage,
  } as unknown as Parameters<typeof isContextOverflow>[0];
}

/** pi-ai composes `STATUS: <body>` from a gateway error (measured). */
function composed(status: number, body: string): string {
  return `${status}: ${body}`;
}

describe("recorded fixtures", () => {
  test("statuses match their .code files", () => {
    assert.equal(RECORDED_BODIES.OVERFLOW_INTL_2_5_FLASH_STATUS, 400);
    assert.equal(RECORDED_BODIES.AUTH_INTL_INVALID_TOKEN_STATUS, 401);
    assert.equal(RECORDED_BODIES.QUOTA_CN_PRO_STATUS, 403);
    assert.equal(RECORDED_BODIES.MODEL_NOT_FOUND_CN_STATUS, 404);
  });
});

describe("overflow: no rewrite needed", () => {
  const raw = composed(400, RECORDED_BODIES.OVERFLOW_INTL_2_5_FLASH);

  test("pi's own catalog classifies the measured wording", () => {
    const matching = getOverflowPatterns().filter((pattern) => pattern.test(raw));
    assert.ok(matching.length > 0, "expected at least one pi overflow pattern to match");
    assert.equal(isContextOverflow(assistant(raw), 524_288), true);
  });

  test("normalizeOverflowError leaves it alone (idempotent no-op)", () => {
    assert.equal(normalizeOverflowError(raw), null);
    assert.equal(normalizeOverflowError(`context_length_exceeded: ${raw}`), null);
  });

  test("an overflow is never retried", () => {
    assert.equal(isRetryableAssistantError(assistant(raw)), false);
  });

  test("the comma-grouped dialect pi misses is still caught by the safety net", () => {
    // Same measured sentence, thousands separators added — pi's `\d+` pattern
    // requires " tokens" immediately after the digits, ours accepts commas.
    const grouped = raw
      .replace("(700312 tokens)", "(700,312 tokens)")
      .replace("(524288 tokens)", "(524,288 tokens)");
    assert.equal(getOverflowPatterns().some((p) => p.test(grouped)), false);
    const marked = normalizeOverflowError(grouped);
    assert.match(marked ?? "", /^context_length_exceeded: /);
    assert.equal(isContextOverflow(assistant(marked!), 524_288), true);
  });

  test("a rate limit is never laundered into compaction", () => {
    const busy =
      '429: {"error":{"message":"RPM limit reached, please slow down","type":"AgnesAI_error"}}';
    assert.equal(normalizeOverflowError(busy), null);
  });
});

describe("auth clarification", () => {
  const bodies = [
    ["intl", RECORDED_BODIES.AUTH_INTL_INVALID_TOKEN],
    ["intl", RECORDED_BODIES.AUTH_INTL_NO_TOKEN],
    ["cn", RECORDED_BODIES.AUTH_CN_INVALID_TOKEN],
    ["cn", RECORDED_BODIES.AUTH_CN_NO_TOKEN],
  ] as const;

  for (const [region, body] of bodies) {
    test(`rewrites the recorded ${region} 401`, () => {
      const raw = composed(401, body);
      assert.equal(isAuthFailure(raw), true);
      const out = clarifyAuthError(raw, region);
      assert.ok(out, "rewrite missing");
      assert.match(out!, /HTTP 401/);
      assert.match(out!, /Authorization: Bearer/);
      assert.match(out!, /Original message:/);
      assert.ok(out!.includes(body.slice(0, 40)), "original body preserved");
      assert.equal(isRetryableAssistantError(assistant(out!)), false);
      assert.equal(isContextOverflow(assistant(out!), 524_288), false);
    });
  }

  test("leaves a non-auth 4xx untouched", () => {
    const modelMissing = composed(404, RECORDED_BODIES.MODEL_NOT_FOUND_CN);
    assert.equal(isAuthFailure(modelMissing), false);
    assert.equal(clarifyAuthError(modelMissing, "cn"), undefined);
  });
});

describe("quota clarification", () => {
  const cases = [
    ["cn", RECORDED_BODIES.QUOTA_CN_PRO],
    ["intl", RECORDED_BODIES.QUOTA_INTL_PRO],
  ] as const;

  for (const [region, body] of cases) {
    test(`rewrites the recorded ${region} pre-charge 403`, () => {
      const raw = composed(403, body);
      assert.equal(isQuotaFailure(raw), true);
      const out = clarifyQuotaError(raw, region);
      assert.ok(out);
      assert.match(out!, /insufficient_user_quota/);
      assert.match(out!, /rotating the key will not help/);
      assert.match(out!, /Original message:/);
      assert.equal(isRetryableAssistantError(assistant(out!)), false);
      assert.equal(isContextOverflow(assistant(out!), 524_288), false);
    });
  }

  test("does not misclassify an auth failure as quota (and vice versa)", () => {
    assert.equal(isQuotaFailure(composed(401, RECORDED_BODIES.AUTH_INTL_INVALID_TOKEN)), false);
    assert.equal(isAuthFailure(composed(403, RECORDED_BODIES.QUOTA_CN_PRO)), false);
  });
});

describe("negative controls", () => {
  test("model-not-found, route-miss and cap rejections are left exactly as pi composed them", () => {
    const cases = [
      composed(404, RECORDED_BODIES.MODEL_NOT_FOUND_CN),
      composed(404, RECORDED_BODIES.BAD_ROUTE_CN),
      composed(400, RECORDED_BODIES.CAP_REJECTION_THETA_CN),
    ];
    for (const raw of cases) {
      assert.equal(isAuthFailure(raw), false);
      assert.equal(isQuotaFailure(raw), false);
      assert.equal(normalizeOverflowError(raw), null);
      assert.equal(clarifyAuthError(raw, "cn"), undefined);
      assert.equal(clarifyQuotaError(raw, "cn"), undefined);
      assert.equal(isRetryableAssistantError(assistant(raw)), false);
    }
  });
});

describe("provider guards", () => {
  test("maps only the two Agnes provider ids", () => {
    assert.equal(regionForProvider(PROVIDER_IDS.intl), "intl");
    assert.equal(regionForProvider(PROVIDER_IDS.cn), "cn");
    assert.equal(regionForProvider("openai"), undefined);
  });

  test("shouldClarify requires assistant + error + Agnes provider", () => {
    const raw = composed(401, RECORDED_BODIES.AUTH_INTL_INVALID_TOKEN);
    assert.equal(shouldClarify(assistant(raw)), true);
    assert.equal(shouldClarify(assistant(raw, "openai")), false);
    const notError = { ...assistant(raw), stopReason: "stop" };
    assert.equal(shouldClarify(notError), false);
    const notAssistant = { ...assistant(raw), role: "user" };
    assert.equal(shouldClarify(notAssistant), false);
    assert.equal(shouldClarify({ ...assistant(raw), errorMessage: "fine" }), false);
  });

  test("classifyHelp distinguishes raw vendor text and our own rewrites", () => {
    const authRaw = composed(401, RECORDED_BODIES.AUTH_INTL_INVALID_TOKEN);
    const quotaRaw = composed(403, RECORDED_BODIES.QUOTA_CN_PRO);
    assert.equal(classifyHelp({ provider: PROVIDER_IDS.intl, errorMessage: authRaw }), "auth");
    assert.equal(classifyHelp({ provider: PROVIDER_IDS.cn, errorMessage: quotaRaw }), "quota");

    // The auth rewrite quotes `insufficient_user_quota` to explain the
    // difference; turn_end must not re-classify it as quota (pitfalls P51).
    const authRewritten = clarifyAuthError(authRaw, "intl")!;
    assert.equal(classifyHelp({ provider: PROVIDER_IDS.intl, errorMessage: authRewritten }), "auth");
    const quotaRewritten = clarifyQuotaError(quotaRaw, "cn")!;
    assert.equal(classifyHelp({ provider: PROVIDER_IDS.cn, errorMessage: quotaRewritten }), "quota");

    assert.equal(classifyHelp({ provider: "openai", errorMessage: authRaw }), undefined);
    assert.equal(
      classifyHelp({ provider: PROVIDER_IDS.intl, errorMessage: "fine" }),
      undefined,
    );
  });

  test("shouldClarifyQuota is quota-only", () => {
    const quota = composed(403, RECORDED_BODIES.QUOTA_CN_PRO);
    assert.equal(shouldClarifyQuota(assistant(quota, PROVIDER_IDS.cn)), true);
    assert.equal(
      shouldClarifyQuota(assistant(composed(401, RECORDED_BODIES.AUTH_CN_INVALID_TOKEN), PROVIDER_IDS.cn)),
      false,
    );
  });
});
