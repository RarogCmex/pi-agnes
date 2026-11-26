/**
 * Curated Agnes AI catalog.
 *
 * Agnes runs two independent regional platforms with separate credentials,
 * price books and promotions, so the plugin registers two provider ids over
 * this one catalog:
 *
 *   agnes      international  https://apihub.agnes-ai.com/v1   USD
 *   agnes-cn   China          https://api.agnes-ai.cn/v1       CNY
 *
 * Data provenance — every number below carries its source and date:
 *
 *   ids + region availability   GET /v1/models with a valid key on both hosts,
 *                               live 2026-11-26 (research/providers/agnes/raw/
 *                               models-intl.json, models-cn.json). CN lists 12
 *                               ids, intl 13 (the extra is agnes-image-2.0-flash).
 *   context windows (flash)     MEASURED 2026-11-26 by an oversized prompt that
 *                               the gateway rejected pre-inference:
 *                               "The input (700312 tokens) is longer than the
 *                               model's context length (524288 tokens)" on both
 *                               hosts. The docs' "512K" is 524288, not 512000.
 *   context windows (pro)       documented model pages read 2026-11-26
 *                               (agnes-25-pro.md / beta / 30-pro.md: "1M").
 *                               Not measured — the accounts cannot fund a
 *                               rejection probe on a paid id (403 pre-charge
 *                               precedes context validation).
 *   max output                  MEASURED 2026-11-26, cap oracle: `max_tokens:
 *                               99999999` on a one-word body answers 400 naming
 *                               the ceiling ("max_tokens exceeds the limit of
 *                               N"). 65536 for 2.x/3.0-flash, 262144 for
 *                               3.0-pro, both hosts.
 *   prices                      official pricing pages read 2026-11-26
 *                               (wiki.agnes-ai.com/en/docs/pricing,
 *                               wiki.agnes-ai.cn/zh-Hans/docs/pricing). LIST
 *                               prices are published, never the promotional
 *                               trial price: peak-not-off-peak so a cost report
 *                               cannot under-report when a promotion ends.
 *   thinking                    docs for 2.5-flash / 3.0-flash ("Thinking
 *                               Mode": chat_template_kwargs.enable_thinking)
 *                               plus live behavioural probes on 2026-11-26.
 *                               See ThinkingControl below.
 *
 * Deliberately NOT here (see EXCLUDED_MODELS): agnes-2.0-flash (deprecated),
 * agnes-2.5-pro-alpha (hosted API deprecated), agnes-sys1-1.0 (a decision
 * endpoint, not chat), and every image/video id (media endpoints, out of scope
 * for a chat provider plugin — README § Surfaces records the three states).
 */

/** The two regional platforms. */
export type Region = "intl" | "cn";

/** Agnes speaks the OpenAI chat-completions shape on /v1. */
export type GatewayApi = "openai-completions";

/** Token price per 1M tokens, in the region's own currency. */
export interface TokenPrice {
  input: number;
  output: number;
  /** Documented cached-input rate (10% of input on Agnes). */
  cacheRead: number;
}

/** Where a context-window number came from; the README renders these as †/‡. */
export type WindowProvenance = "documented" | "measured" | "estimate";

/**
 * How the model exposes reasoning. Agnes is a *toggle* world: the documented
 * contract is a boolean switch (`chat_template_kwargs.enable_thinking` on the
 * chat surface, `thinking.budget_tokens` on Messages). Live probes also accept
 * a `reasoning_effort` enum (none|minimal|low|medium|high|xhigh|max) on the
 * 2.x and 3.x flash models, but no official page documents it and it was not
 * probed on the pro models — so the canonical wiring uses the documented
 * toggle and records the enum as an optional enhancement (README § Thinking).
 */
export interface ThinkingControl {
  kind: "toggle";
}

export interface CatalogEntry {
  /** Exact Agnes model id — case-sensitive. */
  id: string;
  name: string;
  /** Total window shared by prompt + reasoning + answer. */
  contextWindow: number;
  windowProvenance: WindowProvenance;
  /** Measured enforced `max_tokens` ceiling. */
  maxTokens: number;
  input: ("text" | "image")[];
  thinking: ThinkingControl;
  /** International list price, USD per 1M. */
  usd: TokenPrice;
  /** China list price, CNY per 1M. */
  cny: TokenPrice;
  /** Human-readable caveat; rendered in the README, not in pi (no notes field). */
  priceNote?: string;
  windowNote?: string;
}

const TOGGLE: ThinkingControl = { kind: "toggle" };

export const CATALOG: readonly CatalogEntry[] = [
  {
    id: "agnes-2.5-flash",
    name: "Agnes 2.5 Flash",
    // MEASURED 2026-11-26 (rejection, both hosts): 524288, not the docs' 512000.
    contextWindow: 524_288,
    windowProvenance: "measured",
    // MEASURED 2026-11-26 cap oracle on both hosts.
    maxTokens: 65_536,
    input: ["text"],
    thinking: TOGGLE,
    usd: { input: 0.05, output: 0.15, cacheRead: 0.005 },
    cny: { input: 0.35, output: 1.0, cacheRead: 0.035 },
    priceNote:
      "List price; Angel User Trial price is $0/¥0 for default accounts as of 2026-11-26. Retires 2026-11-30 — migrate to agnes-3.0-flash.",
  },
  {
    id: "agnes-2.5-pro",
    name: "Agnes 2.5 Pro",
    contextWindow: 1_000_000,
    windowProvenance: "documented",
    maxTokens: 65_536,
    input: ["text"],
    thinking: TOGGLE,
    usd: { input: 0.45, output: 0.9, cacheRead: 0.045 },
    cny: { input: 3.0, output: 6.0, cacheRead: 0.3 },
  },
  {
    id: "agnes-2.5-pro-beta",
    name: "Agnes 2.5 Pro Beta",
    contextWindow: 1_000_000,
    windowProvenance: "documented",
    maxTokens: 65_536,
    input: ["text"],
    thinking: TOGGLE,
    usd: { input: 0.1, output: 0.3, cacheRead: 0.01 },
    cny: { input: 0.7, output: 2.1, cacheRead: 0.07 },
  },
  {
    id: "agnes-2.5-pro-theta",
    name: "Agnes 2.5 Pro Theta",
    // ESTIMATE (marked † in the README). Agnes publishes no context window for
    // theta on either pricing or model page (read 2026-11-26). Third-party
    // curation says 128K (pi-cn-free-model-providers); a prefix rule says 1M.
    // 128K is the conservative choice: pi compacts earlier rather than sending
    // a request the gateway would reject. Output cap is measured.
    contextWindow: 128_000,
    windowProvenance: "estimate",
    maxTokens: 65_536,
    input: ["text"],
    thinking: TOGGLE,
    usd: { input: 0.1, output: 0.3, cacheRead: 0.01 },
    cny: { input: 0.7, output: 2.0, cacheRead: 0.07 },
    windowNote:
      "† estimate: undocumented; third-party curation says 128K while the pro family documents 1M. Compaction fires early by design.",
  },
  {
    id: "agnes-3.0-flash",
    name: "Agnes 3.0 Flash",
    contextWindow: 524_288,
    windowProvenance: "measured",
    maxTokens: 65_536,
    input: ["text"],
    thinking: TOGGLE,
    usd: { input: 0.05, output: 0.15, cacheRead: 0.005 },
    cny: { input: 0.35, output: 1.0, cacheRead: 0.035 },
    priceNote: "List price; Angel User Trial price is $0/¥0 for default accounts as of 2026-11-26.",
  },
  {
    id: "agnes-3.0-pro",
    name: "Agnes 3.0 Pro",
    contextWindow: 1_000_000,
    windowProvenance: "documented",
    maxTokens: 262_144,
    input: ["text"],
    thinking: TOGGLE,
    usd: { input: 0.1, output: 0.3, cacheRead: 0.01 },
    cny: { input: 0.7, output: 2.0, cacheRead: 0.07 },
  },
];

export const CATALOG_BY_ID: ReadonlyMap<string, CatalogEntry> = new Map(
  CATALOG.map((entry) => [entry.id, entry]),
);

/**
 * Ids deliberately kept out of the picker, each with the reason a later agent
 * would otherwise need to re-derive. `KNOWN` (registered ∪ excluded) is the
 * single predicate the discovery overlay uses, so a refresh can neither
 * re-add an excluded id nor let a media id slip through when it stops matching
 * the regex below.
 */
export const EXCLUDED_MODELS: readonly {
  id: string;
  reason: string;
}[] = [
  {
    id: "agnes-2.0-flash",
    reason:
      "Deprecated (docs: migrate to 2.5-flash) and absent from GET /v1/models on both hosts, live 2026-11-26.",
  },
  {
    id: "agnes-2.5-pro-alpha",
    reason:
      "Hosted API deprecated (model page, read 2026-11-26); the chat route answered 403 on 2026-09-30 (rows.csv). Its fields still validate (cap-oracle 400), but no generation was attempted.",
  },
  {
    id: "agnes-sys1-1.0",
    reason:
      "Decision model served by POST /v1/systemone, not chat; the chat route answers a 400 guard naming the dedicated endpoint (measured 2026-11-26).",
  },
];

/**
 * Media / non-chat modalities. Every current image, video and sys1 id matches;
 * a future id that does not is caught by the exact-id backstop above.
 */
export const EXCLUDED_ID_PATTERN =
  /(image|video|sys1|embed|rerank|audio|whisper|tts|stt|asr|ocr|translate|transliter|diariz)/i;

export const REGISTERED_IDS: ReadonlySet<string> = new Set(CATALOG_BY_ID.keys());

export const EXCLUDED_IDS: ReadonlySet<string> = new Set(EXCLUDED_MODELS.map((m) => m.id));

/**
 * known = registered ∪ deliberately excluded. The regex is part of "excluded"
 * so one predicate covers every decided id; `buildOverlay` cannot re-add an id
 * that stops matching a narrower spelling.
 */
export function isKnownModelId(id: string): boolean {
  return (
    REGISTERED_IDS.has(id) ||
    EXCLUDED_IDS.has(id) ||
    EXCLUDED_ID_PATTERN.test(id)
  );
}

/** True when the id is deliberately excluded (a decided id, not an unknown one). */
export function isExcludedModelId(id: string): boolean {
  return EXCLUDED_IDS.has(id) || EXCLUDED_ID_PATTERN.test(id);
}
