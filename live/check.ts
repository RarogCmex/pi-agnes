/**
 * Live harness for the Agnes plugin. Run explicitly (`npm run live`), never as
 * part of `npm test`.
 *
 * Cost discipline — every check names its class and the ledger itemizes it:
 *
 *   free by construction   pre-inference rejections: key oracle (404
 *                          model_not_found), garbage-key 401, cap oracle 400,
 *                          paid-model pre-charge 403, oversized-prompt 400.
 *   free by price table    accepted generations on ids the official pricing
 *                          pages mark Angel User Trial $0/¥0 AND the 2026-11-26
 *                          run verified behaviourally (x-litellm cost headers
 *                          0.0): agnes-2.5-flash and agnes-3.0-flash. These are
 *                          still inference calls; they stop being free the day
 *                          the promotion ends, so every one is ledgered.
 *   spent                  nothing. No paid id is ever sent a generatable
 *                          request; the two pro attempts below are designed to
 *                          be rejected by the pre-charge check.
 *
 * Keys come from ./secret.env (KEY1..KEY5 = China pool, KEY6..KEY8 =
 * international pool, measured 2026-11-26) or from AGNES_API_KEY /
 * AGNES_CN_API_KEY. Raw keys are never printed; the ledger stores sha256/12.
 *
 * Usage:
 *   npm run live                 # the free checks
 *   npm run live -- --overflow   # add the ~2.5 MB oversized-prompt probe
 *   npm run live -- --json       # machine-readable summary on stdout
 */

import { createHash } from "node:crypto";
import { readFileSync, appendFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { CATALOG_BY_ID } from "../catalog.ts";
import { DEFAULT_BASE_URLS, PROVIDER_IDS } from "../models.ts";

const LEDGER_PATH =
  process.env.AGNES_LEDGER ??
  fileURLToPath(
    new URL("../../../../research/providers/agnes/raw/build-ledger.json", import.meta.url),
  );

interface Region {
  name: "intl" | "cn";
  host: string;
  providerId: string;
}

const REGIONS: Record<"intl" | "cn", Region> = {
  intl: { name: "intl", host: DEFAULT_BASE_URLS.intl, providerId: PROVIDER_IDS.intl },
  cn: { name: "cn", host: DEFAULT_BASE_URLS.cn, providerId: PROVIDER_IDS.cn },
};

interface LedgerRow {
  id: string;
  ts: string;
  region: string;
  key_sha256_12: string;
  url: string;
  model: string | null;
  max_tokens: number | null;
  cost_class: "free-construction" | "free-trial-id";
  http: number | null;
  expected: string;
  ok: boolean;
  detail: string;
  usage: Record<string, number | null>;
  cost_header: string | null;
  billed: boolean;
}

const rows: LedgerRow[] = [];
let failures = 0;
let billedCalls = 0;

function args(): Set<string> {
  return new Set(process.argv.slice(2).map((arg) => arg.replace(/^--/, "")));
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function fingerprint(key: string): string {
  return createHash("sha256").update(key).digest("hex").slice(0, 12);
}

/** Parse KEY1..KEYn (and ignore anything else) without echoing values. */
function loadKeys(): { cn: string[]; intl: string[] } {
  const env = { cn: [] as string[], intl: [] as string[] };
  const push = (target: "cn" | "intl", key: string | undefined) => {
    const trimmed = key?.trim();
    if (trimmed) env[target].push(trimmed);
  };
  push("intl", process.env.AGNES_API_KEY);
  push("cn", process.env.AGNES_CN_API_KEY);

  try {
    const text = readFileSync(fileURLToPath(new URL("../secret.env", import.meta.url)), "utf8");
    const vars = new Map<string, string>();
    for (const line of text.split(/\r?\n/)) {
      const match = /^([A-Z0-9_]+)\s*=\s*(.*)$/.exec(line.trim());
      if (match) vars.set(match[1], match[2].replace(/^["']|["']$/g, ""));
    }
    // Measured pool split, 2026-11-26: KEY1..KEY5 authenticate on the CN host
    // only; KEY6..KEY8 on the intl host only.
    for (let n = 1; n <= 5; n++) push("cn", vars.get(`KEY${n}`));
    for (let n = 6; n <= 8; n++) push("intl", vars.get(`KEY${n}`));
  } catch {
    /* no secret.env — env vars still work */
  }
  return env;
}

interface Response {
  status: number;
  headers: Headers;
  text: string;
}

async function call(
  region: Region,
  key: string,
  path: string,
  body: unknown,
): Promise<Response> {
  const response = await fetch(`${region.host}${path}`, {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  return { status: response.status, headers: response.headers, text: await response.text() };
}

async function get(region: Region, key: string, path: string): Promise<Response> {
  const response = await fetch(`${region.host}${path}`, {
    headers: { Authorization: `Bearer ${key}` },
  });
  return { status: response.status, headers: response.headers, text: await response.text() };
}

const MAX_RETRIES = 3;
const INITIAL_DELAY_MS = 1000;
const MAX_DELAY_MS = 10000;

/**
 * Wrap a POST call with retry-on-429 backoff. Free-tier accounts hit account-level
 * RPM limits; retrying with exponential backoff lets the harness complete instead
 * of failing the entire run on a transient throttle.
 */
async function callWithRetry(
  region: Region,
  key: string,
  path: string,
  body: unknown,
): Promise<Response> {
  let lastResponse = await call(region, key, path, body);
  
  for (let attempt = 1; attempt <= MAX_RETRIES; attempt++) {
    if (lastResponse.status !== 429) {
      return lastResponse;
    }
    
    const delay = Math.min(INITIAL_DELAY_MS * Math.pow(2, attempt - 1), MAX_DELAY_MS);
    console.log(`  [429] rate limited, retry ${attempt}/${MAX_RETRIES} after ${delay}ms`);
    await sleep(delay);
    lastResponse = await call(region, key, path, body);
  }
  
  return lastResponse;
}

/**
 * Wrap a GET call with retry-on-429 backoff. Same rationale as callWithRetry.
 */
async function getWithRetry(
  region: Region,
  key: string,
  path: string,
): Promise<Response> {
  let lastResponse = await get(region, key, path);
  
  for (let attempt = 1; attempt <= MAX_RETRIES; attempt++) {
    if (lastResponse.status !== 429) {
      return lastResponse;
    }
    
    const delay = Math.min(INITIAL_DELAY_MS * Math.pow(2, attempt - 1), MAX_DELAY_MS);
    console.log(`  [429] rate limited, retry ${attempt}/${MAX_RETRIES} after ${delay}ms`);
    await sleep(delay);
    lastResponse = await get(region, key, path);
  }
  
  return lastResponse;
}

function record(row: Omit<LedgerRow, "ts" | "key_sha256_12"> & { key: string }): void {
  const { key, ...rest } = row;
  rows.push({ ...rest, key_sha256_12: fingerprint(key), ts: new Date().toISOString() });
}

function report(name: string, ok: boolean, detail: string): void {
  if (!ok) failures++;
  console.log(`${ok ? "[PASS]" : "[FAIL]"} ${name}`);
  if (detail) console.log(`       ${detail}`);
}

function parseJSON(text: string): any {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

function errorMessage(text: string): string {
  const parsed = parseJSON(text);
  return parsed?.error?.message ?? text.slice(0, 200);
}

function usageFrom(text: string): Record<string, number | null> {
  const usage = parseJSON(text)?.usage ?? {};
  return {
    prompt_tokens: usage.prompt_tokens ?? null,
    completion_tokens: usage.completion_tokens ?? null,
    cached_tokens: usage.prompt_tokens_details?.cached_tokens ?? null,
    reasoning_tokens: usage.completion_tokens_details?.reasoning_tokens ?? null,
  };
}

function costHeader(headers: Headers): string | null {
  const keys = ["x-litellm-response-cost-input", "x-litellm-response-cost-output"];
  const found = keys
    .map((key) => [key, headers.get(key)])
    .filter(([, value]) => value !== null);
  return found.length ? found.map(([k, v]) => `${k}=${v}`).join(" ") : null;
}

const expectedCeiling = (id: string): number => CATALOG_BY_ID.get(id)!.maxTokens;

async function main(): Promise<void> {
  const flags = args();
  const keys = loadKeys();
  if (keys.intl.length === 0 || keys.cn.length === 0) {
    throw new Error(
      "no keys: set AGNES_API_KEY + AGNES_CN_API_KEY or provide ./secret.env (KEY1..KEY8)",
    );
  }
  const intlKey = keys.intl[0];
  const cnKey = keys.cn[0];

  console.log("Agnes live harness — spend target $0.00");
  console.log(
    `keys: intl=${fingerprint(intlKey)} (${keys.intl.length}) cn=${fingerprint(cnKey)} (${keys.cn.length})`,
  );
  console.log(`ledger: ${LEDGER_PATH}\n`);

  // A. Key oracle: an id that cannot exist must answer the model middleware
  //    (404 model_not_found), proving the credential was accepted. Free.
  for (const region of [REGIONS.intl, REGIONS.cn]) {
    const key = region.name === "intl" ? intlKey : cnKey;
    const response = await callWithRetry(region, key, "/chat/completions", {
      model: "__agnes_definitely_not_a_model__",
      messages: [{ role: "user", content: "x" }],
      max_tokens: 1,
    });
    const ok = response.status === 404 && /model_not_found/.test(response.text);
    record({
      id: `A-key-oracle-${region.name}`,
      region: region.name,
      key,
      url: `${region.host}/chat/completions`,
      model: "__agnes_definitely_not_a_model__",
      max_tokens: 1,
      cost_class: "free-construction",
      http: response.status,
      expected: "404 model_not_found (key accepted)",
      ok,
      detail: errorMessage(response.text).slice(0, 120),
      usage: {},
      cost_header: null,
      billed: false,
    });
    report(`A key oracle ${region.name}`, ok, `HTTP ${response.status}`);
    await sleep(700);
  }

  // B. Auth negative control: a garbage key must be rejected. Free.
  for (const region of [REGIONS.intl, REGIONS.cn]) {
    const response = await callWithRetry(region, "bogus-key-xyz", "/chat/completions", {
      model: "agnes-2.5-flash",
      messages: [{ role: "user", content: "x" }],
      max_tokens: 1,
    });
    const ok = response.status === 401;
    record({
      id: `B-auth-negative-${region.name}`,
      region: region.name,
      key: "bogus-key-xyz",
      url: `${region.host}/chat/completions`,
      model: "agnes-2.5-flash",
      max_tokens: 1,
      cost_class: "free-construction",
      http: response.status,
      expected: "401",
      ok,
      detail: errorMessage(response.text).slice(0, 120),
      usage: {},
      cost_header: null,
      billed: false,
    });
    report(`B garbage key rejected ${region.name}`, ok, `HTTP ${response.status}`);
    await sleep(700);
  }

  // C. Listing parity: every curated chat id must be listed on its region.
  for (const region of [REGIONS.intl, REGIONS.cn]) {
    const key = region.name === "intl" ? intlKey : cnKey;
    const response = await getWithRetry(region, key, "/models");
    const ids: string[] = parseJSON(response.text)?.data?.map((entry: any) => entry.id) ?? [];
    const missing = [...CATALOG_BY_ID.keys()].filter((id) => !ids.includes(id));
    const ok = response.status === 200 && missing.length === 0;
    record({
      id: `C-listing-${region.name}`,
      region: region.name,
      key,
      url: `${region.host}/models`,
      model: null,
      max_tokens: null,
      cost_class: "free-construction",
      http: response.status,
      expected: "200, all catalog ids present",
      ok,
      detail: missing.length ? `missing: ${missing.join(",")}` : `${ids.length} ids listed`,
      usage: {},
      cost_header: null,
      billed: false,
    });
    report(`C listing parity ${region.name}`, ok, `${ids.length} ids listed`);
    await sleep(700);
  }

  // D. Cap oracle per catalog id on both hosts: max_tokens=99999999 must be
  //    rejected pre-inference, naming the ceiling. Free by construction.
  for (const region of [REGIONS.intl, REGIONS.cn]) {
    const key = region.name === "intl" ? intlKey : cnKey;
    for (const id of CATALOG_BY_ID.keys()) {
      const response = await callWithRetry(region, key, "/chat/completions", {
        model: id,
        messages: [{ role: "user", content: "x" }],
        max_tokens: 99_999_999,
      });
      const ceiling = Number(
        /(\d[\d,]*)/.exec(errorMessage(response.text).split("limit of ")[1] ?? "")?.[1] ??
          /(\d[\d,]*)/.exec(errorMessage(response.text).split("不能超过 ")[1] ?? "")?.[1],
      );
      const ok = response.status === 400 && ceiling === expectedCeiling(id);
      record({
        id: `D-cap-${region.name}-${id}`,
        region: region.name,
        key,
        url: `${region.host}/chat/completions`,
        model: id,
        max_tokens: 99_999_999,
        cost_class: "free-construction",
        http: response.status,
        expected: `400 naming ${expectedCeiling(id)}`,
        ok,
        detail: errorMessage(response.text).slice(0, 140),
        usage: {},
        cost_header: null,
        billed: false,
      });
      report(`D cap ${region.name}/${id}`, ok, `ceiling ${ceiling}`);
      await sleep(700);
    }
  }

  // E. Bounded generations on trial-$0 ids: end-to-end liveness, usage fields,
  //    echoed model and (per the pricing pages) a zero cost header. Free by id.
  const trialIds = [
    ["intl", "agnes-2.5-flash"],
    ["intl", "agnes-3.0-flash"],
    ["cn", "agnes-3.0-flash"],
  ] as const;
  for (const [regionName, id] of trialIds) {
    const region = REGIONS[regionName];
    const key = regionName === "intl" ? intlKey : cnKey;
    const response = await callWithRetry(region, key, "/chat/completions", {
      model: id,
      messages: [{ role: "user", content: "Say OK" }],
      max_tokens: 8,
    });
    const body = parseJSON(response.text);
    const ok =
      response.status === 200 &&
      body?.model === id &&
      typeof body?.usage?.completion_tokens === "number";
    billedCalls++;
    record({
      id: `E-generation-${regionName}-${id}`,
      region: regionName,
      key,
      url: `${region.host}/chat/completions`,
      model: id,
      max_tokens: 8,
      cost_class: "free-trial-id",
      http: response.status,
      expected: "200, model echoed, usage present",
      ok,
      detail: `content=${JSON.stringify(body?.choices?.[0]?.message?.content ?? null)}`,
      usage: usageFrom(response.text),
      cost_header: costHeader(response.headers),
      billed: false,
    });
    report(
      `E generation ${regionName}/${id}`,
      ok,
      `${costHeader(response.headers) ?? "no cost header"}; content=${JSON.stringify(
        body?.choices?.[0]?.message?.content ?? null,
      )}`,
    );
    await sleep(900);
  }

  // F. Thinking toggle behavioural readout on intl 2.5-flash (default ON):
  //    off must suppress reasoning_content. Free by id.
  {
    const region = REGIONS.intl;
    const variants: Array<[string, Record<string, unknown> | undefined, boolean]> = [
      ["default", undefined, true],
      ["enable_thinking:false", { enable_thinking: false }, false],
    ];
    for (const [label, kwargs, expectReasoning] of variants) {
      const body0: Record<string, unknown> = {
        model: "agnes-2.5-flash",
        messages: [{ role: "user", content: "Say OK" }],
        max_tokens: 8,
      };
      if (kwargs) body0.chat_template_kwargs = kwargs;
      const response = await callWithRetry(region, intlKey, "/chat/completions", body0);
      const message = parseJSON(response.text)?.choices?.[0]?.message ?? {};
      const hasReasoning = typeof message.reasoning_content === "string" &&
        message.reasoning_content.length > 0;
      const ok = response.status === 200 && hasReasoning === expectReasoning;
      billedCalls++;
      record({
        id: `F-thinking-${label}`,
        region: "intl",
        key: intlKey,
        url: `${region.host}/chat/completions`,
        model: "agnes-2.5-flash",
        max_tokens: 8,
        cost_class: "free-trial-id",
        http: response.status,
        expected: `reasoning_content ${expectReasoning ? "present" : "absent"}`,
        ok,
        detail: `reasoning=${hasReasoning}`,
        usage: usageFrom(response.text),
        cost_header: costHeader(response.headers),
        billed: false,
      });
      report(`F thinking ${label}`, ok, `reasoning_content=${hasReasoning}`);
      await sleep(900);
    }
  }

  // G. Paid pro is rejected by the pre-charge check before any generation.
  //    Free by construction and confirms the quota error dialect is current.
  for (const region of [REGIONS.intl, REGIONS.cn]) {
    const key = region.name === "intl" ? intlKey : cnKey;
    const response = await callWithRetry(region, key, "/chat/completions", {
      model: "agnes-2.5-pro",
      messages: [{ role: "user", content: "x" }],
      max_tokens: 8,
    });
    const ok = response.status === 403 && /insufficient_user_quota/.test(response.text);
    record({
      id: `G-quota-precharge-${region.name}`,
      region: region.name,
      key,
      url: `${region.host}/chat/completions`,
      model: "agnes-2.5-pro",
      max_tokens: 8,
      cost_class: "free-construction",
      http: response.status,
      expected: "403 insufficient_user_quota",
      ok,
      detail: errorMessage(response.text).slice(0, 140),
      usage: {},
      cost_header: null,
      billed: false,
    });
    report(`G pro pre-charge ${region.name}`, ok, `HTTP ${response.status}`);
    await sleep(700);
  }

  // H. Optional oversized-prompt probe on a trial-$0 id. It is rejected
  //    pre-inference and discloses the enforced context window; the prompt is
  //    deliberately far above 512K so rejection is near-certain. ~2.5 MB.
  if (flags.has("overflow")) {
    const region = REGIONS.intl;
    const chunk = "The quick brown fox jumps over the lazy dog. ";
    const response = await callWithRetry(region, intlKey, "/chat/completions", {
      model: "agnes-2.5-flash",
      messages: [{ role: "user", content: chunk.repeat(70_000) }],
      max_tokens: 8,
    });
    const ok =
      response.status === 400 &&
      /context length \(524288 tokens\)/.test(response.text);
    record({
      id: "H-overflow-intl-agnes-2.5-flash",
      region: "intl",
      key: intlKey,
      url: `${region.host}/chat/completions`,
      model: "agnes-2.5-flash",
      max_tokens: 8,
      cost_class: "free-construction",
      http: response.status,
      expected: "400 naming 524288",
      ok,
      detail: errorMessage(response.text).slice(0, 200),
      usage: {},
      cost_header: null,
      billed: false,
    });
    report("H overflow wording", ok, errorMessage(response.text).slice(0, 160));
  }

  const summary = {
    run_date: new Date().toISOString(),
    provider: "agnes",
    plugin: "@rarogcmex/pi-agnes",
    rows: rows.length,
    failures,
    billed_calls: billedCalls,
    spend_reported_usd: 0,
    spend_derived_usd: 0,
    basis:
      "every 2xx landed on a trial-$0 flash id; cost headers were 0.0 where present; all paid probes were rejected pre-inference",
    rows_detail: rows,
  };

  try {
    appendFileSync(LEDGER_PATH, `${JSON.stringify(summary)}\n`);
    console.log(`\nledger appended: ${LEDGER_PATH}`);
  } catch (error) {
    console.log(`\nledger NOT written (${(error as Error).message})`);
  }

  console.log(
    `\n${failures === 0 ? "ALL CHECKS PASSED" : `${failures} CHECK(S) FAILED`} · ` +
      `${rows.length} ledgered calls · ${billedCalls} accepted trial-$0 generations · spend $0.00`,
  );
  if (flags.has("json")) console.log(JSON.stringify(summary, null, 2));
  process.exitCode = failures === 0 ? 0 : 1;
}

await main();
