/**
 * Discovery overlay: parse the recorded regional listings, keep the overlay
 * additive/unknowns-only, and prove the fetch never throws.
 */

import assert from "node:assert/strict";
import test, { describe, afterEach } from "node:test";
import type { RefreshModelsContext } from "@earendil-works/pi-ai";
import { RECORDED_BODIES } from "./fixtures.ts";
import { buildOverlay, fetchAgnesModels, parseModelIds, resolveDiscoveryKey } from "../discovery.ts";
import { DEFAULT_BASE_URLS, PROVIDER_IDS } from "../models.ts";

const realFetch = globalThis.fetch;
const realEnv = process.env.AGNES_API_KEY;

afterEach(() => {
  globalThis.fetch = realFetch;
  if (realEnv === undefined) delete process.env.AGNES_API_KEY;
  else process.env.AGNES_API_KEY = realEnv;
});

function makeContext(overrides: Partial<RefreshModelsContext> = {}): RefreshModelsContext {
  return {
    allowNetwork: true,
    signal: new AbortController().signal,
    publish: async () => true,
    ...overrides,
  } as RefreshModelsContext;
}

const payload = (...ids: string[]) => ({
  object: "list",
  data: ids.map((id) => ({ id, object: "model", created: 0, owned_by: "custom" })),
});

describe("parseModelIds", () => {
  test("reads the exact recorded CN and intl listings", () => {
    // Both listings carry the same seven chat-ish ids; media/sys1 ids are
    // dropped by the exact pattern. Alpha is kept here and excluded at the
    // overlay boundary (a deliberate decision, not an unknown id).
    const expectedChatIds = [
      "agnes-2.5-flash",
      "agnes-2.5-pro",
      "agnes-2.5-pro-alpha",
      "agnes-2.5-pro-beta",
      "agnes-2.5-pro-theta",
      "agnes-3.0-flash",
      "agnes-3.0-pro",
    ];
    const sorted = (ids: string[]) => [...ids].sort();
    assert.deepEqual(
      sorted(parseModelIds(JSON.parse(RECORDED_BODIES.MODELS_CN))),
      sorted(expectedChatIds),
    );
    assert.deepEqual(
      sorted(parseModelIds(JSON.parse(RECORDED_BODIES.MODELS_INTL))),
      sorted(expectedChatIds),
    );
  });

  test("dedupes, trims and survives malformed payloads", () => {
    assert.deepEqual(parseModelIds(payload("agnes-x", "agnes-x ", "agnes-x")), ["agnes-x"]);
    assert.deepEqual(parseModelIds(null), []);
    assert.deepEqual(parseModelIds({}), []);
    assert.deepEqual(parseModelIds({ data: "nope" }), []);
    assert.deepEqual(parseModelIds({ data: [null, 1, {}, { id: "" }] }), []);
  });
});

describe("buildOverlay", () => {
  test("the current listings produce no overlay: every chat id is curated or excluded", () => {
    for (const region of ["intl", "cn"] as const) {
      const body = region === "cn" ? RECORDED_BODIES.MODELS_CN : RECORDED_BODIES.MODELS_INTL;
      const overlay = buildOverlay(parseModelIds(JSON.parse(body)), region, DEFAULT_BASE_URLS[region]);
      assert.deepEqual(overlay, [], `${region} listing should add nothing`);
    }
  });

  test("adds an unknown Agnes id with family heuristics and zero cost", () => {
    const overlay = buildOverlay(["agnes-2.5-flash", "agnes-9.0-flash"], "intl", DEFAULT_BASE_URLS.intl);
    assert.equal(overlay.length, 1);
    assert.equal(overlay[0].id, "agnes-9.0-flash");
    assert.equal(overlay[0].provider, PROVIDER_IDS.intl);
    assert.equal(overlay[0].contextWindow, 524_288);
    assert.deepEqual(overlay[0].cost, { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 });
  });

  test("never re-adds an excluded id", () => {
    const overlay = buildOverlay(
      ["agnes-2.0-flash", "agnes-sys1-1.0", "agnes-image-2.5-flash"],
      "cn",
      DEFAULT_BASE_URLS.cn,
    );
    assert.deepEqual(overlay, []);
  });
});

describe("resolveDiscoveryKey", () => {
  test("prefers the refresh credential, then the regional env var", () => {
    assert.equal(
      resolveDiscoveryKey("intl", { type: "api_key", key: "  cred-key  " }, () => "env-key"),
      "cred-key",
    );
    assert.equal(
      resolveDiscoveryKey("cn", undefined, (n) => (n === "AGNES_CN_API_KEY" ? " cn-env " : undefined)),
      "cn-env",
    );
    assert.equal(resolveDiscoveryKey("intl", undefined, () => undefined), undefined);
  });
});

describe("fetchAgnesModels", () => {
  test("returns an overlay from a live-shaped listing and sends the bearer header", async () => {
    let seen: { url: string; auth: string | null } | undefined;
    globalThis.fetch = (async (input: any, init: any) => {
      seen = { url: String(input), auth: init?.headers?.Authorization ?? null };
      return new Response(JSON.stringify(payload("agnes-2.5-flash", "agnes-9.0-pro")), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    }) as unknown as typeof fetch;

    const models = await fetchAgnesModels(
      "intl",
      DEFAULT_BASE_URLS.intl,
      makeContext({ credential: { type: "api_key", key: "cred-key" } }),
    );
    assert.deepEqual(models.map((m) => m.id), ["agnes-9.0-pro"]);
    assert.equal(seen?.url, "https://apihub.agnes-ai.com/v1/models");
    assert.equal(seen?.auth, "Bearer cred-key");
  });

  test("falls back to the regional env var when there is no credential", async () => {
    process.env.AGNES_API_KEY = "env-key";
    let auth: string | null = null;
    globalThis.fetch = (async (_input: any, init: any) => {
      auth = init?.headers?.Authorization ?? null;
      return new Response(JSON.stringify(payload("agnes-9.0-flash")), { status: 200 });
    }) as unknown as typeof fetch;
    const models = await fetchAgnesModels("intl", DEFAULT_BASE_URLS.intl, makeContext());
    assert.deepEqual(models.map((m) => m.id), ["agnes-9.0-flash"]);
    assert.equal(auth, "Bearer env-key");
  });

  test("is inert without a key, network permission or a live signal", async () => {
    globalThis.fetch = (async () => {
      throw new Error("must not be called");
    }) as unknown as typeof fetch;
    assert.deepEqual(await fetchAgnesModels("intl", DEFAULT_BASE_URLS.intl, makeContext()), []);
    assert.deepEqual(
      await fetchAgnesModels(
        "intl",
        DEFAULT_BASE_URLS.intl,
        makeContext({ allowNetwork: false, credential: { type: "api_key", key: "k" } }),
      ),
      [],
    );
    const aborted = new AbortController();
    aborted.abort();
    assert.deepEqual(
      await fetchAgnesModels(
        "intl",
        DEFAULT_BASE_URLS.intl,
        makeContext({ signal: aborted.signal, credential: { type: "api_key", key: "k" } }),
      ),
      [],
    );
  });

  test("never throws — a failed listing degrades to the curated baseline", async () => {
    globalThis.fetch = (async () => new Response("nope", { status: 401 })) as unknown as typeof fetch;
    assert.deepEqual(
      await fetchAgnesModels(
        "cn",
        DEFAULT_BASE_URLS.cn,
        makeContext({ credential: { type: "api_key", key: "bad" } }),
      ),
      [],
    );

    globalThis.fetch = (async () => {
      throw new Error("ECONNREFUSED");
    }) as unknown as typeof fetch;
    assert.deepEqual(
      await fetchAgnesModels(
        "cn",
        DEFAULT_BASE_URLS.cn,
        makeContext({ credential: { type: "api_key", key: "k" } }),
      ),
      [],
    );
  });
});
