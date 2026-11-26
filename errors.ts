/**
 * Error-message clarification for the Agnes gateways.
 *
 * Three jobs, each grounded in a recorded body from the 2026-11-26 live rerun
 * (research/providers/agnes/raw/*.body, byte-identical fixtures in
 * test/fixtures.ts):
 *
 *  1. Overflow — MEASURED, and pi already classifies it. An oversized prompt on
 *     intl 2.5-flash answered
 *       400 {"error":{"message":"***.ContextWindowExceededError: … The input
 *       (700312 tokens) is longer than the model's context length (524288
 *       tokens). …"}}
 *     whose sentence matches pi-ai's Together/LiteLLM overflow pattern, so
 *     `isContextOverflow` fires and auto-compaction runs with no rewrite.
 *     `normalizeOverflowError` therefore returns null for that body; it only
 *     adds the `context_length_exceeded:` marker if a future dialect escapes
 *     pi's patterns. "No rewrite needed" is asserted against the real
 *     classifier in test/errors.test.ts.
 *
 *  2. Auth — Agnes answers 401 with `Invalid token` / `无效的令牌` /
 *     `Token not provided` / `未提供令牌` and an empty `code`. pi flattens that
 *     to an opaque blob; the rewrite names the console, the `/login` command,
 *     the env var and the exact header the FAQ says to check.
 *
 *  3. Quota — a near-zero balance is a **403** (not the documented 402) with
 *     `code:"insufficient_user_quota"` and a pre-charge message that discloses
 *     both numbers (`预扣费失败，用户剩余额度: ￥0.000100，需要预扣: ￥0.001000`
 *     intl: `Failed to pre-consume quota, remaining: ＄0.000010, required:
 *     ＄0.000100`). It is a billing state, not a credential problem, so it gets
 *     its own sentence and the persistent help entry says rotating the key will
 *     not help.
 *
 * Every rewrite keeps the original text and avoids substrings that would make a
 * permanent failure retryable or trigger compaction; the negative-safety matrix
 * runs against pi-ai's real classifiers.
 */

import { getOverflowPatterns } from "@earendil-works/pi-ai";
import type { Region } from "./catalog.ts";
import {
  API_KEY_ENV_VARS,
  CONSOLE_URLS,
  PROVIDER_IDS,
} from "./models.ts";

export const OVERFLOW_MARKER = "context_length_exceeded";

/** Never treat a throttle as an overflow. */
const RATE_LIMIT_RE =
  /rate.?limit|too many requests|\b429\b|\bRPM\b|\bTPM\b|\bRPD\b|\bTPD\b/i;

/**
 * The measured Agnes wording (both hosts, 2026-11-26). Deliberately specific:
 * the sibling max_tokens rejection ("max_tokens exceeds the limit of N") is a
 * config error, not an overflow, and must never trigger compaction.
 */
const AGNES_CONTEXT_OVERFLOW_RE =
  /input \(\d[\d,]* tokens\) is longer than the model'?s context length \(\d[\d,]* tokens\)/i;

/** Recorded 401 phrasings, intl and CN. */
const AUTH_FAILURE_RE =
  /invalid token|无效的令牌|未提供令牌|token not provided|invalid[ _-]?api[ _-]?key/i;

/** Recorded quota phrasings: the vendor code plus both pre-charge sentences. */
const QUOTA_FAILURE_RE =
  /insufficient_user_quota|预扣费失败|failed to pre-consume quota|余额不足|额度不足|insufficient (?:balance|quota|credits)|no credits available/i;

export function regionForProvider(provider: string | undefined): Region | undefined {
  if (provider === PROVIDER_IDS.intl) return "intl";
  if (provider === PROVIDER_IDS.cn) return "cn";
  return undefined;
}

/** Map an Agnes overflow onto pi's marker only when pi would miss it. Idempotent. */
export function normalizeOverflowError(errorMessage: string): string | null {
  if (!errorMessage) return null;
  if (errorMessage.startsWith(OVERFLOW_MARKER)) return null;
  if (RATE_LIMIT_RE.test(errorMessage)) return null;
  if (!AGNES_CONTEXT_OVERFLOW_RE.test(errorMessage)) return null;
  if (getOverflowPatterns().some((pattern) => pattern.test(errorMessage))) return null;
  return `${OVERFLOW_MARKER}: ${errorMessage}`;
}

/** True when the error is one of Agnes' recorded 401 credential rejections. */
export function isAuthFailure(errorMessage: string): boolean {
  return AUTH_FAILURE_RE.test(errorMessage);
}

/** True when the error is Agnes' near-zero-balance pre-charge rejection. */
export function isQuotaFailure(errorMessage: string): boolean {
  return QUOTA_FAILURE_RE.test(errorMessage);
}

/**
 * Readable auth rewrite, or undefined when the message should be left exactly
 * as pi produced it. Names the regional console and env var and preserves the
 * original body for debugging.
 */
export function clarifyAuthError(
  errorMessage: string,
  region: Region = "intl",
): string | undefined {
  if (!isAuthFailure(errorMessage)) return undefined;
  return (
    `${PROVIDER_IDS[region]}: authentication failed (HTTP 401). Agnes rejected the key ` +
    "(invalid, revoked or expired), or the request carried no `Authorization: Bearer …` header. " +
    `(A balance problem is a different error: HTTP 403 \`insufficient_user_quota\`.) ` +
    `Create or verify a key at ${CONSOLE_URLS[region]}, then run ` +
    `\`/login ${PROVIDER_IDS[region]}\` or set ${API_KEY_ENV_VARS[region]}. ` +
    `Original message: ${errorMessage}`
  );
}

/**
 * Readable quota rewrite, or undefined when the message is not that case. Says
 * plainly that the key was accepted, so the user does not rotate a good
 * credential, and points at the regional console where usage and balance live
 * (Agnes exposes no public usage/balance API — measured 2026-11-26).
 */
export function clarifyQuotaError(
  errorMessage: string,
  region: Region = "intl",
): string | undefined {
  if (!isQuotaFailure(errorMessage)) return undefined;
  return (
    `${PROVIDER_IDS[region]}: the account has insufficient balance/quota (HTTP 403, ` +
    "`insufficient_user_quota`). The key itself was accepted — Agnes answers an exhausted " +
    "balance with 403 and an invalid key with 401 — so rotating the key will not help. " +
    `Top up or check usage in the ${CONSOLE_URLS[region]} console (Agnes has no public ` +
    `usage/balance endpoint). Original message: ${errorMessage}`
  );
}

interface ErrorMessageCarrier {
  role: string;
  stopReason?: string;
  provider?: string;
  errorMessage?: string;
}

/** True when an assistant message is an Agnes auth failure worth clarifying. */
export function shouldClarify(message: ErrorMessageCarrier): boolean {
  return (
    message.role === "assistant" &&
    message.stopReason === "error" &&
    regionForProvider(message.provider) !== undefined &&
    typeof message.errorMessage === "string" &&
    isAuthFailure(message.errorMessage)
  );
}

/** True when an assistant message is Agnes' near-zero-balance 403. */
export function shouldClarifyQuota(message: ErrorMessageCarrier): boolean {
  return (
    message.role === "assistant" &&
    message.stopReason === "error" &&
    regionForProvider(message.provider) !== undefined &&
    typeof message.errorMessage === "string" &&
    isQuotaFailure(message.errorMessage)
  );
}

/** The region of a carrier message, defaulting to intl for text-only callers. */
export function regionOf(message: {
  provider?: string;
}): Region {
  return regionForProvider(message.provider) ?? "intl";
}

export type HelpKind = "auth" | "quota";

/**
 * Build the persistent help entry content for an auth failure.
 * Extracted from index.ts turn_end handler to avoid duplication with clarifyAuthError.
 */
export function buildAuthHelpContent(region: Region): string {
  const providerId = PROVIDER_IDS[region];
  return (
    `${providerId}: authentication failed (HTTP 401). Agnes rejected the key, or the ` +
    "request carried no `Authorization: Bearer …` header. " +
    `Create or verify a key at ${CONSOLE_URLS[region]}, then run ` +
    `\`/login ${providerId}\` or set ${API_KEY_ENV_VARS[region]}.`
  );
}

/**
 * Build the persistent help entry content for a quota failure.
 * Extracted from index.ts turn_end handler to avoid duplication with clarifyQuotaError.
 */
export function buildQuotaHelpContent(region: Region): string {
  const providerId = PROVIDER_IDS[region];
  return (
    `${providerId}: the account has insufficient balance/quota (HTTP 403, ` +
    "`insufficient_user_quota`). The key was accepted, so rotating it will not help. " +
    `Top up or check usage at ${CONSOLE_URLS[region]} ` +
    `(no public usage/balance API).`
  );
}

/**
 * Which persistent help entry a finalized error needs.
 *
 * `turn_end` runs after `message_end`, which rewrites the stored message in
 * place — so this function must classify BOTH the raw vendor text and our own
 * rewrites. The rewrite prefixes are checked first: the auth rewrite quotes
 * `insufficient_user_quota` to explain the difference, and without the prefix
 * guard that quote would re-classify an auth failure as quota (pitfalls P51).
 */
export function classifyHelp(message: {
  provider?: string;
  errorMessage?: string;
}): HelpKind | undefined {
  if (regionForProvider(message.provider) === undefined) return undefined;
  const text = message.errorMessage ?? "";
  if (!text) return undefined;
  const id = PROVIDER_IDS[regionOf(message)];
  if (text.startsWith(`${id}: the account has insufficient balance/quota`)) return "quota";
  if (text.startsWith(`${id}: authentication failed`)) return "auth";
  if (isQuotaFailure(text)) return "quota";
  if (isAuthFailure(text)) return "auth";
  return undefined;
}
