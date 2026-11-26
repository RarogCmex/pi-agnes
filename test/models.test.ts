/**
 * Catalog → pi Model conversion: currency, compat flags, thinking metadata and
 * the conservative shape handed to ids the live overlay discovers.
 */

import assert from "node:assert/strict";
import test, { describe } from "node:test";
import {
  clampThinkingLevel,
  getSupportedThinkingLevels,
} from "@earendil-works/pi-ai";
import { CATALOG_BY_ID } from "../catalog.ts";
import {
  AGNES_THINKING_LEVELS,
  buildModels,
  CHAT_COMPAT,
  cnyPerUsd,
  cnyToUsd,
  DEFAULT_BASE_URLS,
  DEFAULT_CNY_PER_USD,
  entryToModel,
  guessContextWindow,
  guessMaxTokens,
  PROVIDER_IDS,
  unknownModelToModel,
} from "../models.ts";

describe("currency", () => {
  test("CNY converts at the dated house rate, rounded to 6 decimals", () => {
    assert.equal(DEFAULT_CNY_PER_USD, 6.7252);
    const pro = entryToModel(
      CATALOG_BY_ID.get("agnes-2.5-pro")!,
      "cn",
      DEFAULT_BASE_URLS.cn,
      DEFAULT_CNY_PER_USD,
    );
    assert.equal(pro.cost.input, 0.446083); // ¥3.00 / 6.7252
    assert.equal(pro.cost.output, 0.892167); // ¥6.00
    assert.equal(pro.cost.cacheRead, 0.044608); // ¥0.30
    assert.equal(pro.cost.cacheWrite, 0);
  });

  test("the international platform passes USD through unchanged", () => {
    const flash = entryToModel(
      CATALOG_BY_ID.get("agnes-2.5-flash")!,
      "intl",
      DEFAULT_BASE_URLS.intl,
    );
    assert.equal(flash.cost.input, 0.05);
    assert.equal(flash.cost.output, 0.15);
    assert.equal(flash.cost.cacheRead, 0.005);
  });

  test("cnyToUsd is exact at the rate and zero-safe", () => {
    assert.equal(cnyToUsd(0, DEFAULT_CNY_PER_USD), 0);
    assert.equal(cnyToUsd(DEFAULT_CNY_PER_USD, DEFAULT_CNY_PER_USD), 1);
  });

  test("the rate is overridable through AGNES_CNY_PER_USD", () => {
    assert.equal(cnyPerUsd(() => "7"), 7);
    assert.equal(cnyPerUsd(() => " 6.9 "), 6.9);
    assert.equal(cnyPerUsd(() => "0"), DEFAULT_CNY_PER_USD);
    assert.equal(cnyPerUsd(() => "nope"), DEFAULT_CNY_PER_USD);
    assert.equal(cnyPerUsd(() => undefined), DEFAULT_CNY_PER_USD);
  });
});

describe("both regional providers", () => {
  test("register under their own id/name/baseUrl with the right currency", () => {
    const intl = buildModels("intl", DEFAULT_BASE_URLS.intl);
    const cn = buildModels("cn", DEFAULT_BASE_URLS.cn);
    assert.equal(intl.length, cn.length);
    for (const model of intl) {
      assert.equal(model.provider, "agnes");
      assert.equal(model.api, "openai-completions");
      assert.equal(model.baseUrl, "https://apihub.agnes-ai.com/v1");
    }
    for (const model of cn) {
      assert.equal(model.provider, "agnes-cn");
      assert.equal(model.baseUrl, "https://api.agnes-ai.cn/v1");
    }
    const intlFlash = intl.find((m) => m.id === "agnes-2.5-flash")!;
    const cnFlash = cn.find((m) => m.id === "agnes-2.5-flash")!;
    assert.equal(intlFlash.cost.input, 0.05);
    // ¥0.35 / 6.7252 — independent of the USD column (ratio ~7, not 6.7252).
    assert.equal(cnFlash.cost.input, 0.052043);
  });

  test("publish measured windows and caps, not the docs' rounded numbers", () => {
    const flash = buildModels("intl", DEFAULT_BASE_URLS.intl).find(
      (m) => m.id === "agnes-2.5-flash",
    )!;
    assert.equal(flash.contextWindow, 524_288);
    assert.equal(flash.maxTokens, 65_536);
    const pro3 = buildModels("intl", DEFAULT_BASE_URLS.intl).find(
      (m) => m.id === "agnes-3.0-pro",
    )!;
    assert.equal(pro3.maxTokens, 262_144);
  });
});

describe("request-shape compat flags", () => {
  test("pin the measured/documented flags on every model", () => {
    for (const model of buildModels("intl", DEFAULT_BASE_URLS.intl)) {
      assert.deepEqual(model.compat, { ...CHAT_COMPAT }, model.id);
    }
    assert.equal(CHAT_COMPAT.maxTokensField, "max_tokens");
    assert.equal(CHAT_COMPAT.thinkingFormat, "chat-template");
    assert.deepEqual(CHAT_COMPAT.chatTemplateKwargs, {
      enable_thinking: { $var: "thinking.enabled" },
    });
    assert.equal(CHAT_COMPAT.supportsReasoningEffort, false);
    assert.equal(CHAT_COMPAT.supportsDeveloperRole, false);
    assert.equal(CHAT_COMPAT.supportsStore, false);
    assert.equal(CHAT_COMPAT.supportsLongCacheRetention, false);
    assert.equal(CHAT_COMPAT.supportsStrictMode, false);
    assert.equal(CHAT_COMPAT.supportsUsageInStreaming, true);
    assert.equal(CHAT_COMPAT.supportsFinishReason, true);
  });
});

describe("thinking metadata", () => {
  const model = entryToModel(
    CATALOG_BY_ID.get("agnes-2.5-flash")!,
    "intl",
    DEFAULT_BASE_URLS.intl,
  );

  test("reasoning is on and every pi level stays selectable", () => {
    assert.equal(model.reasoning, true);
    assert.deepEqual(model.thinkingLevelMap, AGNES_THINKING_LEVELS);
    assert.deepEqual(getSupportedThinkingLevels(model), [
      "off",
      "minimal",
      "low",
      "medium",
      "high",
      "xhigh",
      "max",
    ]);
  });

  test("off never clamps upward (which would bill disabled thinking)", () => {
    assert.equal(clampThinkingLevel(model, "off"), "off");
  });

  test("the map carries only Agnes-legal effort tokens", () => {
    const legal = new Set(["none", "minimal", "low", "medium", "high", "xhigh", "max"]);
    for (const [level, value] of Object.entries(AGNES_THINKING_LEVELS)) {
      assert.equal(typeof value, "string", level);
      assert.ok(legal.has(value as string), `${level} → ${value}`);
    }
  });
});

describe("unknown ids from discovery", () => {
  test("Agnes-family heuristics inherit window/cap/thinking, never a price", () => {
    const future = unknownModelToModel("agnes-3.5-flash", "intl", DEFAULT_BASE_URLS.intl);
    assert.equal(future.contextWindow, 524_288);
    assert.equal(future.maxTokens, 65_536);
    assert.equal(future.reasoning, true);
    assert.deepEqual(future.thinkingLevelMap, AGNES_THINKING_LEVELS);
    assert.deepEqual(future.cost, { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 });
    assert.equal(future.provider, PROVIDER_IDS.intl);
    assert.equal(future.baseUrl, DEFAULT_BASE_URLS.intl);

    const futurePro = unknownModelToModel("agnes-4.0-pro", "cn", DEFAULT_BASE_URLS.cn);
    assert.equal(futurePro.contextWindow, 1_000_000);
    assert.equal(futurePro.maxTokens, 65_536);
  });

  test("an unrecognised id gets the small safe floor and no thinking control", () => {
    const mystery = unknownModelToModel("mystery-model", "intl", DEFAULT_BASE_URLS.intl);
    assert.equal(mystery.contextWindow, 32_768);
    assert.equal(mystery.maxTokens, 4_096);
    assert.equal(mystery.reasoning, false);
    assert.equal(mystery.thinkingLevelMap, undefined);
  });

  test("guessers agree with the conversion function", () => {
    assert.equal(guessContextWindow("agnes-9.9-flash-2"), 524_288);
    assert.equal(guessContextWindow("agnes-9.9-pro-beta"), 1_000_000);
    assert.equal(guessContextWindow("other"), 32_768);
    assert.equal(guessMaxTokens("agnes-9.9-flash-2"), 65_536);
    assert.equal(guessMaxTokens("other"), 4_096);
  });
});
