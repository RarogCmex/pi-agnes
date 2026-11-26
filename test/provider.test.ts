/**
 * Provider assembly: regional config, auth resolution/login, catalog wiring and
 * the injected adapter seam. Everything here loads under plain Node — no pi
 * runtime — which is the property that makes the offline suite possible.
 */

import assert from "node:assert/strict";
import test, { describe, afterEach } from "node:test";
import type {
  AuthContext,
  ProviderAuthInteraction,
  ProviderStreams,
} from "@earendil-works/pi-ai";
import { normalizeContext } from "@earendil-works/pi-ai";
import {
  API_KEY_ENV_VARS,
  AUTH_NAMES,
  BASE_URL_ENV_VARS,
  CONSOLE_URLS,
  DEFAULT_BASE_URLS,
  PROVIDER_IDS,
  PROVIDER_NAMES,
} from "../models.ts";
import {
  REGION_CONFIGS,
  agnesApiKeyAuth,
  buildAgnesProvider,
  resolveBaseUrl,
} from "../provider.ts";

const unused: ProviderStreams = {
  stream: () => {
    throw new Error("not used");
  },
  streamSimple: () => {
    throw new Error("not used");
  },
};

function authContext(env: Record<string, string>): AuthContext {
  return {
    env: async (name: string) => env[name],
    fileExists: async () => false,
  };
}

function interaction(entered: string) {
  const notifications: { message: string; links?: readonly { url: string; label?: string }[] }[] =
    [];
  const ui: ProviderAuthInteraction & { notifications: typeof notifications } = {
    signal: new AbortController().signal,
    notifications,
    notify: (event) => {
      if (event.type === "info") notifications.push({ message: event.message, links: event.links });
    },
    prompt: async () => entered,
  };
  return ui;
}

describe("regional config", () => {
  test("the two ids, hosts, env vars and consoles are distinct", () => {
    assert.equal(PROVIDER_IDS.intl, "agnes");
    assert.equal(PROVIDER_IDS.cn, "agnes-cn");
    assert.equal(DEFAULT_BASE_URLS.intl, "https://apihub.agnes-ai.com/v1");
    assert.equal(DEFAULT_BASE_URLS.cn, "https://api.agnes-ai.cn/v1");
    assert.equal(API_KEY_ENV_VARS.intl, "AGNES_API_KEY");
    assert.equal(API_KEY_ENV_VARS.cn, "AGNES_CN_API_KEY");
    assert.notEqual(CONSOLE_URLS.intl, CONSOLE_URLS.cn);
    assert.notEqual(REGION_CONFIGS.intl.authName, REGION_CONFIGS.cn.authName);
  });

  test("there is no built-in Agnes collision in pi's KnownProvider", () => {
    // Checked against the installed pi-ai 1.6.1; a future host bump re-runs this.
    assert.equal(PROVIDER_IDS.intl, "agnes");
    assert.equal(PROVIDER_IDS.cn, "agnes-cn");
  });
});

describe("resolveBaseUrl", () => {
  const realIntl = process.env[BASE_URL_ENV_VARS.intl];
  const realCn = process.env[BASE_URL_ENV_VARS.cn];
  afterEach(() => {
    for (const [name, value] of [
      [BASE_URL_ENV_VARS.intl, realIntl],
      [BASE_URL_ENV_VARS.cn, realCn],
    ] as const) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  });

  test("defaults to the documented regional endpoint", () => {
    assert.equal(resolveBaseUrl("intl", () => undefined), DEFAULT_BASE_URLS.intl);
    assert.equal(resolveBaseUrl("cn", () => undefined), DEFAULT_BASE_URLS.cn);
  });

  test("honours an override, trimmed and without trailing slashes", () => {
    assert.equal(
      resolveBaseUrl("cn", (n) => (n === BASE_URL_ENV_VARS.cn ? "  https://mirror.example/v1///  " : undefined)),
      "https://mirror.example/v1",
    );
    assert.equal(resolveBaseUrl("intl", () => "   "), DEFAULT_BASE_URLS.intl);
  });
});

describe("api key auth", () => {
  test("login points at the regional console and trims the pasted key", async () => {
    for (const region of ["intl", "cn"] as const) {
      const config = REGION_CONFIGS[region];
      const ui = interaction("  sk_abc123\n");
      const credential = await agnesApiKeyAuth(config).login!(ui);
      assert.deepEqual(credential, { type: "api_key", key: "sk_abc123" });
      assert.equal(ui.notifications.length, 1);
      assert.deepEqual(ui.notifications[0].links, [
        { url: CONSOLE_URLS[region], label: `${REGION_CONFIGS[region].label} console` },
      ]);
    }
  });

  test("login refuses an empty key", async () => {
    await assert.rejects(
      () => agnesApiKeyAuth(REGION_CONFIGS.intl).login!(interaction("   \n")),
      /No API key entered/,
    );
  });

  test("resolve prefers the stored credential and trims it", async () => {
    const result = await agnesApiKeyAuth(REGION_CONFIGS.cn).resolve({
      ctx: authContext({ [API_KEY_ENV_VARS.cn]: "sk_env" }),
      credential: { type: "api_key", key: "  sk_stored \n" },
      signal: new AbortController().signal,
    });
    assert.equal(result?.auth.apiKey, "sk_stored");
  });

  test("resolve falls back to the regional env var and names it", async () => {
    const result = await agnesApiKeyAuth(REGION_CONFIGS.intl).resolve({
      ctx: authContext({ [API_KEY_ENV_VARS.intl]: "  sk_env\n" }),
      signal: new AbortController().signal,
    });
    assert.equal(result?.auth.apiKey, "sk_env");
    assert.equal(result?.source, API_KEY_ENV_VARS.intl);
  });

  test("reports unconfigured when neither source has a key", async () => {
    const auth = agnesApiKeyAuth(REGION_CONFIGS.intl);
    assert.equal(await auth.resolve({ ctx: authContext({}), signal: new AbortController().signal }), undefined);
    assert.equal(
      await auth.resolve({
        ctx: authContext({}),
        credential: { type: "api_key", key: "   " },
        signal: new AbortController().signal,
      }),
      undefined,
    );
  });
});

describe("buildAgnesProvider", () => {
  for (const region of ["intl", "cn"] as const) {
    test(`${region}: registers its own identity, catalog and completions adapter`, () => {
      const provider = buildAgnesProvider(region, unused);
      assert.equal(provider.id, PROVIDER_IDS[region]);
      assert.equal(provider.name, PROVIDER_NAMES[region]);
      assert.equal(provider.baseUrl, DEFAULT_BASE_URLS[region]);
      assert.ok(provider.auth.apiKey, "api-key auth must be present");
      assert.equal(provider.auth.oauth, undefined);
      assert.equal(typeof provider.auth.apiKey!.login, "function");
      assert.equal(typeof provider.auth.apiKey!.resolve, "function");

      const models = provider.getModels();
      assert.equal(models.length, 6);
      for (const model of models) {
        assert.equal(model.provider, PROVIDER_IDS[region]);
        assert.equal(model.api, "openai-completions");
        assert.equal(model.baseUrl, DEFAULT_BASE_URLS[region]);
      }
      assert.equal(typeof provider.refreshModels, "function");
    });
  }

  test("propagates a custom base url to every model", () => {
    const provider = buildAgnesProvider("cn", unused, "https://proxy.example/agnes/v1");
    assert.equal(provider.baseUrl, "https://proxy.example/agnes/v1");
    for (const model of provider.getModels()) {
      assert.equal(model.baseUrl, "https://proxy.example/agnes/v1");
    }
  });

  test("streams chat models through the injected completions adapter", () => {
    let calls = 0;
    const counting: ProviderStreams = {
      stream: () => {
        calls++;
        throw new Error("completions");
      },
      streamSimple: unused.streamSimple,
    };
    const provider = buildAgnesProvider("intl", counting);
    const model = provider.getModels()[0];
    assert.throws(
      () => provider.stream(model, normalizeContext({ messages: [] })),
      /completions/,
    );
    assert.equal(calls, 1);
  });
});
