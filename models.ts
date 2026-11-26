/**
 * Catalog → pi `Model` conversion, shared by both regional providers.
 *
 * Two things pi cannot infer for Agnes:
 *
 *  1. Currency. The CN platform bills in CNY; pi's `ModelCost` is USD per
 *     million tokens. We convert at the house-shared dated rate
 *     (`DEFAULT_CNY_PER_USD`, 2026-09-15) overridable via `AGNES_CNY_PER_USD`,
 *     because a stale hard-coded rate is a silently wrong cost report. The
 *     international platform is already USD and is passed through unchanged.
 *
 *  2. Request shape. Agnes matches no pi auto-detect rule, so every compat flag
 *     below is pinned deliberately and each is backed by a live probe or an
 *     official doc page (see CHAT_COMPAT).
 */

import type {
  Model,
  ModelCost,
  OpenAICompletionsCompat,
  ThinkingLevelMap,
} from "@earendil-works/pi-ai";
import {
  CATALOG,
  type CatalogEntry,
  type Region,
  type TokenPrice,
} from "./catalog.ts";

export type { GatewayApi } from "./catalog.ts";

export const PROVIDER_IDS: Record<Region, string> = {
  intl: "agnes",
  cn: "agnes-cn",
};

export const PROVIDER_NAMES: Record<Region, string> = {
  intl: "Agnes AI",
  cn: "Agnes AI CN",
};

export const DEFAULT_BASE_URLS: Record<Region, string> = {
  intl: "https://apihub.agnes-ai.com/v1",
  cn: "https://api.agnes-ai.cn/v1",
};

export const API_KEY_ENV_VARS: Record<Region, string> = {
  intl: "AGNES_API_KEY",
  cn: "AGNES_CN_API_KEY",
};

/** Optional mirror/proxy override, trimmed of trailing slashes by provider.ts. */
export const BASE_URL_ENV_VARS: Record<Region, string> = {
  intl: "AGNES_BASE_URL",
  cn: "AGNES_CN_BASE_URL",
};

export const AUTH_NAMES: Record<Region, string> = {
  intl: "Agnes AI API key",
  cn: "Agnes AI China API key",
};

/** Where a key is created and where balance/usage are visible (docs FAQs, 2026-11-26). */
export const CONSOLE_URLS: Record<Region, string> = {
  intl: "https://platform.agnes-ai.com",
  cn: "https://platform.agnes-ai.cn",
};

/**
 * CNY per 1 USD — the one rate every CNY-billed sibling shares
 * (pi-bigmodel, pi-longcat), dated 2026-09-15. Override per session with
 * `AGNES_CNY_PER_USD`; never per plugin.
 */
export const DEFAULT_CNY_PER_USD = 6.7252;

const USD_DECIMALS = 1e6;

export type AgnesModel = Model<"openai-completions">;

export function cnyPerUsd(
  env: (name: string) => string | undefined = (n) => process.env[n],
): number {
  const raw = env("AGNES_CNY_PER_USD");
  const parsed = raw === undefined ? Number.NaN : Number.parseFloat(raw);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : DEFAULT_CNY_PER_USD;
}

export function cnyToUsd(cny: number, rate: number): number {
  return Math.round((cny / rate) * USD_DECIMALS) / USD_DECIMALS;
}

function toCost(entry: CatalogEntry, region: Region, rate: number): ModelCost {
  const price: TokenPrice = region === "cn" ? entry.cny : entry.usd;
  if (region === "cn") {
    return {
      input: cnyToUsd(price.input, rate),
      output: cnyToUsd(price.output, rate),
      cacheRead: cnyToUsd(price.cacheRead, rate),
      // Agnes publishes no separate cache-write price; cached input is billed
      // at the documented cacheRead rate.
      cacheWrite: 0,
    };
  }
  return { ...price, cacheWrite: 0 };
}

/**
 * Agnes' measured effort vocabulary, kept as the catalog's level map even though
 * the canonical wiring sends the documented boolean toggle. Two reasons: pi's
 * picker/clamping reads this map, and if a future increment flips the surface
 * to OpenAI-style `reasoning_effort` these are the exact strings the gateway
 * validates (400 enumerates none|minimal|low|medium|high|xhigh|max on both the
 * 2.x and 3.x flash models, 2026-11-26). `off` maps to `"none"` so the off
 * switch stays selectable — mapping it to `null` would make pi clamp `off`
 * upward to a thinking level and bill reasoning the user turned off.
 */
export const AGNES_THINKING_LEVELS: ThinkingLevelMap = {
  off: "none",
  minimal: "minimal",
  low: "low",
  medium: "medium",
  high: "high",
  xhigh: "xhigh",
  max: "max",
};

/**
 * Compatibility flags pinned for the Agnes chat-completions gateway.
 *
 * Every line is measured or documented, not auto-detected:
 *
 * - maxTokensField        the cap oracle proves the gateway enforces and names
 *                         `max_tokens`; `max_completion_tokens` is untested.
 * - thinkingFormat        "chat-template" routes pi's `$var` template values
 *                         into a nested `chat_template_kwargs` object — exactly
 *                         the documented Agnes shape (`enable_thinking`).
 * - chatTemplateKwargs    `{$var:"thinking.enabled"}` emits
 *                         `{"enable_thinking": false}` for off and `true` for
 *                         every other level. Measured: `enable_thinking:false`
 *                         suppresses reasoning_content on intl 2.5-flash
 *                         (2026-11-26); the model otherwise defaults to ON.
 * - supportsReasoningEffort
 *                         false — the enum is undocumented and unprobed on pro
 *                         models; sending it would be a silent claim.
 * - supportsDeveloperRole false — Agnes documents `system`, and an unknown host
 *                         must not gamble on `developer`.
 * - supportsStore / supportsLongCacheRetention / supportsStrictMode
 *                         all false — none is documented; sending them risks a
 *                         400 or a silently ignored field.
 * - supportsUsageInStreaming / supportsFinishReason
 *                         true — `usage.prompt_tokens_details.cached_tokens`
 *                         and `finish_reason` were observed on both hosts
 *                         (2026-11-26); disabling either breaks accounting.
 */
export const CHAT_COMPAT: OpenAICompletionsCompat = {
  maxTokensField: "max_tokens",
  thinkingFormat: "chat-template",
  chatTemplateKwargs: {
    enable_thinking: { $var: "thinking.enabled" },
  },
  supportsReasoningEffort: false,
  supportsDeveloperRole: false,
  supportsStore: false,
  supportsStrictMode: false,
  supportsLongCacheRetention: false,
  supportsUsageInStreaming: true,
  supportsFinishReason: true,
};

const ZERO_COST: ModelCost = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 };

export function entryToModel(
  entry: CatalogEntry,
  region: Region,
  baseUrl: string,
  rate: number = cnyPerUsd(),
): AgnesModel {
  const model: Model<"openai-completions"> = {
    id: entry.id,
    name: entry.name,
    api: "openai-completions",
    provider: PROVIDER_IDS[region],
    baseUrl,
    reasoning: true,
    thinkingLevelMap: { ...AGNES_THINKING_LEVELS },
    input: [...entry.input],
    cost: toCost(entry, region, rate),
    contextWindow: entry.contextWindow,
    maxTokens: entry.maxTokens,
    compat: { ...CHAT_COMPAT },
  };
  return model;
}

export function buildModels(
  region: Region,
  baseUrl: string,
  rate: number = cnyPerUsd(),
): AgnesModel[] {
  return CATALOG.map((entry) => entryToModel(entry, region, baseUrl, rate));
}

/**
 * Conservative shape for an id the live overlay surfaced that this build has
 * never verified. Cost stays zero so pi reports $0.00 rather than an invented
 * number. Agnes-family heuristics inherit the nearest verified family's window
 * and output cap; a truly unknown id gets the small safe floor.
 */
export const UNKNOWN_MODEL_DEFAULTS = {
  contextWindow: 32_768,
  maxTokens: 4_096,
} as const;

export function guessContextWindow(id: string): number {
  if (/^agnes-.*pro(?:$|-)/i.test(id)) return 1_000_000;
  if (/^agnes-.*flash(?:$|-)/i.test(id)) return 524_288;
  return UNKNOWN_MODEL_DEFAULTS.contextWindow;
}

export function guessMaxTokens(id: string): number {
  if (/^agnes-(.*pro|.*flash)(?:$|-)/i.test(id)) return 65_536;
  return UNKNOWN_MODEL_DEFAULTS.maxTokens;
}

/**
 * Every current Agnes chat model documents the `chat_template_kwargs` extension
 * field, so an unseen `agnes-*` chat id inherits the toggle. A non-Agnes id
 * (should not reach here — the listing only carries Agnes ids) gets no control.
 */
export function guessThinking(id: string): ThinkingLevelMap | undefined {
  return /^agnes-/i.test(id) ? { ...AGNES_THINKING_LEVELS } : undefined;
}

export function unknownModelToModel(
  id: string,
  region: Region,
  baseUrl: string,
): AgnesModel {
  const levels = guessThinking(id);
  const model: AgnesModel = {
    id,
    name: id,
    api: "openai-completions",
    provider: PROVIDER_IDS[region],
    baseUrl,
    reasoning: levels !== undefined,
    input: ["text"],
    cost: { ...ZERO_COST },
    contextWindow: guessContextWindow(id),
    maxTokens: guessMaxTokens(id),
    compat: { ...CHAT_COMPAT },
  };
  if (levels) model.thinkingLevelMap = levels;
  return model;
}
