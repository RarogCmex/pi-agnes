/**
 * Provider assembly for both Agnes regions.
 *
 * Split out from `index.ts` so it loads under plain Node (and `node --test`):
 * everything here resolves through pi-ai's core entrypoint. The one symbol
 * that does not — `openAICompletionsApi`, which pi's loader serves from the
 * compat entrypoint — is injected by `index.ts` instead of imported here.
 */

import {
  createProvider,
  envApiKeyAuth,
  type ApiKeyAuth,
  type Provider,
  type ProviderStreams,
} from "@earendil-works/pi-ai";
import type { Region } from "./catalog.ts";
import { fetchAgnesModels } from "./discovery.ts";
import {
  API_KEY_ENV_VARS,
  AUTH_NAMES,
  BASE_URL_ENV_VARS,
  buildModels,
  CONSOLE_URLS,
  DEFAULT_BASE_URLS,
  PROVIDER_IDS,
  PROVIDER_NAMES,
  type GatewayApi,
} from "./models.ts";

export interface RegionConfig {
  region: Region;
  id: string;
  name: string;
  baseUrl: string;
  apiKeyEnv: string;
  baseUrlEnv: string;
  authName: string;
  consoleUrl: string;
  /** Human label used by the error rewrites. */
  label: string;
}

export const REGION_CONFIGS: Record<Region, RegionConfig> = {
  intl: {
    region: "intl",
    id: PROVIDER_IDS.intl,
    name: PROVIDER_NAMES.intl,
    baseUrl: DEFAULT_BASE_URLS.intl,
    apiKeyEnv: API_KEY_ENV_VARS.intl,
    baseUrlEnv: BASE_URL_ENV_VARS.intl,
    authName: AUTH_NAMES.intl,
    consoleUrl: CONSOLE_URLS.intl,
    label: "Agnes AI (international)",
  },
  cn: {
    region: "cn",
    id: PROVIDER_IDS.cn,
    name: PROVIDER_NAMES.cn,
    baseUrl: DEFAULT_BASE_URLS.cn,
    apiKeyEnv: API_KEY_ENV_VARS.cn,
    baseUrlEnv: BASE_URL_ENV_VARS.cn,
    authName: AUTH_NAMES.cn,
    consoleUrl: CONSOLE_URLS.cn,
    label: "Agnes AI China",
  },
};

type EnvReader = (name: string) => string | undefined;

const processEnv: EnvReader = (name) =>
  typeof process !== "undefined" ? process.env?.[name] : undefined;

/** Endpoint override for a proxy or mirror, trimmed of trailing slashes. */
export function resolveBaseUrl(
  region: Region,
  env: EnvReader = processEnv,
): string {
  const trimmed = env(REGION_CONFIGS[region].baseUrlEnv)?.trim().replace(/\/+$/, "");
  return trimmed ? trimmed : REGION_CONFIGS[region].baseUrl;
}

/**
 * Stored-key-then-env resolution with two Agnes touches: the regional console
 * during `/login`, and whitespace trimming on both paths. A key pasted with a
 * trailing newline is rejected with the same opaque 401 as a revoked one
 * (measured 2026-11-26), which reads like an account problem rather than a
 * stray character.
 */
export function agnesApiKeyAuth(config: RegionConfig): ApiKeyAuth {
  const base = envApiKeyAuth(config.authName, [config.apiKeyEnv]);
  return {
    ...base,

    async login(interaction) {
      interaction.signal.throwIfAborted();
      interaction.notify({
        type: "info",
        message: `Create an Agnes AI API key in the ${config.label} console:`,
        links: [{ url: config.consoleUrl, label: `${config.label} console` }],
      });
      const entered = await interaction.prompt({
        type: "secret",
        message: config.authName,
        placeholder: "paste the key",
      });
      interaction.signal.throwIfAborted();
      const key = entered.trim();
      if (!key) throw new Error("No API key entered.");
      // No shape check: Agnes does not publish a key prefix, and rejecting on a
      // guessed shape would lock users out the moment the format changes.
      return { type: "api_key", key };
    },

    async resolve(input) {
      const resolved = await base.resolve(input);
      const key = resolved?.auth.apiKey?.trim();
      if (!resolved || !key) return undefined;
      return { ...resolved, auth: { ...resolved.auth, apiKey: key } };
    },
  };
}

/**
 * Build one regional provider.
 *
 * `models` is the curated baseline, always present and never network-dependent.
 * `fetchModels` layers live discovery on top: pi merges the overlay per id and
 * persists it, so a new `agnes-*` release appears without a catalog edit while
 * a failed listing degrades to the baseline.
 *
 * Only the `openai-completions` surface is registered. `/v1/responses` and
 * `/v1/messages` exist and answer 200, but Responses was measured ignoring
 * `max_tokens`/`max_output_tokens` (output_tokens 21 and 14 against a requested
 * 8) and neither alternate surface is documented as a primary route; they are
 * recorded as "exists, deliberately not added" in the README.
 */
export function buildAgnesProvider(
  region: Region,
  api: ProviderStreams,
  baseUrl: string = resolveBaseUrl(region),
): Provider<GatewayApi> {
  const config = REGION_CONFIGS[region];
  return createProvider<GatewayApi>({
    id: config.id,
    name: config.name,
    baseUrl,
    auth: { apiKey: agnesApiKeyAuth(config) },
    models: buildModels(region, baseUrl),
    fetchModels: (context) => fetchAgnesModels(region, baseUrl, context),
    api: { "openai-completions": api },
  });
}
