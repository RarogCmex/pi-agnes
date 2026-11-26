/**
 * Catalog invariants and data provenance.
 *
 * The catalog is the source of truth for every number pi shows or bills, so a
 * hand-edited row that breaks a rule (a zero price with no note, an output cap
 * above the window, a re-added excluded id) must fail here rather than at
 * runtime against a paid gateway.
 */

import assert from "node:assert/strict";
import test, { describe } from "node:test";
import {
  CATALOG,
  CATALOG_BY_ID,
  EXCLUDED_ID_PATTERN,
  EXCLUDED_MODELS,
  isExcludedModelId,
  isKnownModelId,
} from "../catalog.ts";

const EXPECTED_IDS = [
  "agnes-2.5-flash",
  "agnes-2.5-pro",
  "agnes-2.5-pro-beta",
  "agnes-2.5-pro-theta",
  "agnes-3.0-flash",
  "agnes-3.0-pro",
];

describe("catalog shape", () => {
  test("registers exactly the six live chat ids, uniquely", () => {
    assert.deepEqual(
      CATALOG.map((entry) => entry.id),
      EXPECTED_IDS,
    );
    assert.equal(CATALOG_BY_ID.size, CATALOG.length, "duplicate model id");
  });

  test("windows are positive and never below the published output cap", () => {
    for (const entry of CATALOG) {
      assert.ok(entry.contextWindow > 0, `${entry.id} contextWindow`);
      assert.ok(entry.maxTokens > 0, `${entry.id} maxTokens`);
      assert.ok(
        entry.maxTokens <= entry.contextWindow,
        `${entry.id}: maxTokens ${entry.maxTokens} > contextWindow ${entry.contextWindow}`,
      );
      assert.ok(entry.name.length > 0, `${entry.id} has no display name`);
      assert.deepEqual(entry.input, ["text"], `${entry.id} is text-only (image unmeasured)`);
      assert.equal(entry.thinking.kind, "toggle", `${entry.id} is a toggle world`);
    }
  });
});

describe("measured numbers are pinned to their probe", () => {
  test("flash windows are the measured 524288, not the docs' 512000", () => {
    // Oversized-prompt rejection on both hosts, 2026-11-26.
    assert.equal(CATALOG_BY_ID.get("agnes-2.5-flash")!.contextWindow, 524_288);
    assert.equal(CATALOG_BY_ID.get("agnes-3.0-flash")!.contextWindow, 524_288);
    assert.equal(CATALOG_BY_ID.get("agnes-2.5-flash")!.windowProvenance, "measured");
    assert.equal(CATALOG_BY_ID.get("agnes-3.0-flash")!.windowProvenance, "measured");
  });

  test("output caps come from the cap oracle (max_tokens=99999999)", () => {
    const expected: Record<string, number> = {
      "agnes-2.5-flash": 65_536,
      "agnes-2.5-pro": 65_536,
      "agnes-2.5-pro-beta": 65_536,
      "agnes-2.5-pro-theta": 65_536,
      "agnes-3.0-flash": 65_536,
      "agnes-3.0-pro": 262_144,
    };
    for (const [id, cap] of Object.entries(expected)) {
      assert.equal(CATALOG_BY_ID.get(id)!.maxTokens, cap, id);
    }
  });

  test("pro windows stay documented hypotheses, theta is marked an estimate", () => {
    assert.equal(CATALOG_BY_ID.get("agnes-2.5-pro")!.contextWindow, 1_000_000);
    assert.equal(CATALOG_BY_ID.get("agnes-2.5-pro")!.windowProvenance, "documented");
    assert.equal(CATALOG_BY_ID.get("agnes-3.0-pro")!.windowProvenance, "documented");
    const theta = CATALOG_BY_ID.get("agnes-2.5-pro-theta")!;
    assert.equal(theta.windowProvenance, "estimate");
    assert.ok(theta.windowNote?.includes("undocumented"));
    assert.ok(theta.contextWindow < 1_000_000, "estimate must be conservative");
  });
});

describe("prices", () => {
  test("every list price is positive and cacheRead never exceeds fresh input", () => {
    for (const entry of CATALOG) {
      for (const [currency, price] of [
        ["usd", entry.usd],
        ["cny", entry.cny],
      ] as const) {
        assert.ok(price.input > 0, `${entry.id} ${currency} input`);
        assert.ok(price.output > 0, `${entry.id} ${currency} output`);
        assert.ok(price.cacheRead > 0, `${entry.id} ${currency} cacheRead`);
        assert.ok(
          price.cacheRead <= price.input,
          `${entry.id} ${currency}: cacheRead ${price.cacheRead} > input ${price.input}`,
        );
      }
    }
  });

  test("published prices are the LIST column, never the promotional trial price", () => {
    const flash = CATALOG_BY_ID.get("agnes-2.5-flash")!;
    assert.equal(flash.usd.input, 0.05);
    assert.equal(flash.cny.input, 0.35);
    assert.match(flash.priceNote ?? "", /Trial/i);
    assert.match(flash.priceNote ?? "", /2026-11-30/);
    const pro = CATALOG_BY_ID.get("agnes-2.5-pro")!;
    assert.equal(pro.usd.input, 0.45);
    assert.equal(pro.cny.input, 3.0);
  });

  test("intl and CN price books are independent (no shared conversion factor)", () => {
    const pro = CATALOG_BY_ID.get("agnes-2.5-pro")!;
    assert.notEqual(pro.usd.input / pro.cny.input, 1);
    // ~6.7–7× CNY/USD, matching the official pages read 2026-11-26.
    const ratio = pro.cny.input / pro.usd.input;
    assert.ok(ratio > 6.5 && ratio < 7.0, `ratio ${ratio}`);
  });
});

describe("deliberate exclusions", () => {
  test("records each excluded id with a reason", () => {
    const ids = EXCLUDED_MODELS.map((entry) => entry.id);
    for (const id of ["agnes-2.0-flash", "agnes-2.5-pro-alpha", "agnes-sys1-1.0"]) {
      assert.ok(ids.includes(id), `${id} missing from EXCLUDED_MODELS`);
    }
    for (const entry of EXCLUDED_MODELS) {
      assert.ok(entry.reason.length > 20, `${entry.id} needs a real reason`);
      assert.equal(CATALOG_BY_ID.has(entry.id), false, `${entry.id} is both registered and excluded`);
    }
  });

  test("known = registered ∪ excluded, and media ids are excluded", () => {
    for (const entry of CATALOG) assert.equal(isKnownModelId(entry.id), true);
    for (const entry of EXCLUDED_MODELS) assert.equal(isKnownModelId(entry.id), true);
    for (const id of [
      "agnes-image-2.0-flash",
      "agnes-image-2.5-flash",
      "agnes-video-2.5",
      "agnes-video-2.5-flash",
      "agnes-whisper-x",
    ]) {
      assert.equal(isExcludedModelId(id), true, id);
      assert.equal(isKnownModelId(id), true, `${id} must be decided, not unknown`);
      assert.equal(CATALOG_BY_ID.has(id), false);
    }
    assert.equal(EXCLUDED_ID_PATTERN.test("agnes-2.5-pro"), false);
    assert.equal(isExcludedModelId("agnes-future-pro"), false);
  });
});
