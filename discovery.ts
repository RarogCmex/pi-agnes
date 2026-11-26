/**
 * Live model discovery — the dynamic half of a semi-dynamic catalog.
 *
 * `GET /v1/models` exists on both hosts but is NOT public: without a bearer
 * token it answers 401 `Token not provided` / `未提供令牌` (measured
 * 2026-11-26). So the overlay resolves the effective key itself — the refresh
 * context's credential first, then the region's env var — and returns `[]`
 * when neither exists.
 *
 * Like every sibling, the overlay is additive and unknowns-only: known ids keep
 * their curated windows/prices (a listing does not freeze today's FX rate or a
 * measured cap), deliberately excluded ids can never come back, and a failed or
 * empty listing leaves the baseline untouched instead of emptying the picker.
 */

import type { RefreshModelsContext } from "@earendil-works/pi-ai";
import {
  EXCLUDED_ID_PATTERN,
  isKnownModelId,
  type Region,
} from "./catalog.ts";
import {
  API_KEY_ENV_VARS,
  unknownModelToModel,
  type AgnesModel,
} from "./models.ts";

/** `GET /v1/models` body: {"object":"list","data":[{"id":"agnes-…",…}]}. */
interface ModelsResponse {
  object?: string;
  data?: { id?: unknown }[];
}

/** Pull model ids out of a `/v1/models` body. Pure so it is testable offline. */
export function parseModelIds(payload: unknown): string[] {
  if (typeof payload !== "object" || payload === null) return [];
  const data = (payload as ModelsResponse).data;
  if (!Array.isArray(data)) return [];
  const ids: string[] = [];
  for (const entry of data) {
    if (typeof entry !== "object" || entry === null) continue;
    const id = (entry as { id?: unknown }).id;
    if (typeof id !== "string" || !id.trim()) continue;
    const trimmed = id.trim();
    // Deliberately excluded ids (media, sys1, deprecated) are dropped here too,
    // so the exact-id backstop and the regex are two signals for one decision.
    if (EXCLUDED_ID_PATTERN.test(trimmed)) continue;
    ids.push(trimmed);
  }
  return [...new Set(ids)];
}

/**
 * Overlay for discovered ids the catalog does not know. Known ids are skipped
 * so a plugin update to curated prices/caps wins without waiting for a refresh.
 */
export function buildOverlay(
  ids: readonly string[],
  region: Region,
  baseUrl: string,
): AgnesModel[] {
  return ids
    .filter((id) => !isKnownModelId(id))
    .map((id) => unknownModelToModel(id, region, baseUrl));
}

/** The effective key for the listing call: context credential, else env. */
export function resolveDiscoveryKey(
  region: Region,
  credential: RefreshModelsContext["credential"],
  env: (name: string) => string | undefined = (n) => process.env[n],
): string | undefined {
  const fromCredential =
    credential?.type === "api_key" ? credential.key?.trim() : undefined;
  if (fromCredential) return fromCredential;
  const fromEnv = env(API_KEY_ENV_VARS[region])?.trim();
  return fromEnv ? fromEnv : undefined;
}

/**
 * `fetchModels` implementation. Never throws: returning `[]` leaves the curated
 * baseline (and any previously persisted overlay) untouched, so an offline
 * start degrades to "static catalog" instead of "broken provider".
 */
export async function fetchAgnesModels(
  region: Region,
  baseUrl: string,
  context: RefreshModelsContext,
  timeoutMs = 8_000,
): Promise<AgnesModel[]> {
  if (!context.allowNetwork || context.signal.aborted) return [];

  const key = resolveDiscoveryKey(region, context.credential);
  if (!key) return [];

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const onAbort = () => controller.abort();
  context.signal.addEventListener("abort", onAbort, { once: true });

  try {
    const url = `${baseUrl.replace(/\/+$/, "")}/models`;
    const response = await fetch(url, {
      headers: { Authorization: `Bearer ${key}` },
      signal: controller.signal,
    });
    if (!response.ok) return [];
    const ids = parseModelIds(await response.json());
    return buildOverlay(ids, region, baseUrl);
  } catch {
    return [];
  } finally {
    clearTimeout(timer);
    context.signal.removeEventListener("abort", onAbort);
  }
}
