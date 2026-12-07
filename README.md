# pi-agnes

Agnes AI provider plugin for [pi](https://github.com/earendil-works/pi). It
registers **two independent regional providers** over one curated catalog:

| provider id | region | base URL | currency | key env var |
|---|---|---|---|---|
| `agnes` | international | `https://apihub.agnes-ai.com/v1` | USD | `AGNES_API_KEY` |
| `agnes-cn` | China | `https://api.agnes-ai.cn/v1` | CNY | `AGNES_CN_API_KEY` |

The hosts are separate platforms: live 2026-11-26, CN keys answer `401` on the
intl host and intl keys answer `401` on the CN host; the price books and
promotions differ; a CNY balance is not spendable in USD. Sharing one id would
misreport cost and hide entitlements. pi ships no built-in `agnes`
(`KnownProvider`, checked against pi-ai 1.6.1), so there is no id collision.

Optional mirror/proxy overrides: `AGNES_BASE_URL`, `AGNES_CN_BASE_URL`.
The CNY→USD rate is the house-shared dated rate `6.7252` (2026-09-15),
overridable per session with `AGNES_CNY_PER_USD`.

## Install

```bash
node scripts/link-pi.mjs     # one-time: symlinks pi's own packages for typecheck/tests
pi install git:github.com/RarogCmex/pi-agnes@main
export AGNES_API_KEY=…       # international
export AGNES_CN_API_KEY=…    # China
```

Or run without installing: `pi -e ./index.ts --list-models`.
`/login agnes` and `/login agnes-cn` store keys in pi's auth store and point at
the regional console (`platform.agnes-ai.com` / `platform.agnes-ai.cn`).

## Models

Prices are **list prices per 1M tokens** (input / output / cached input);
`cacheWrite` is 0 because Agnes publishes no separate cache-write price. The
CNY column is converted to USD for pi at the dated rate above. Promotional
Angel User Trial prices ($0/¥0 for `default` accounts) are noted, never booked.

<!-- MODELS:BEGIN -->
| id | context | max out | intl USD | CN CNY | notes |
|---|---|---|---|---|---|
| `agnes-2.5-flash` | 524,288 ‡ | 65,536 ‡ | $0.05 / $0.15 / $0.005 | ¥0.35 / ¥1.00 / ¥0.035 | trial $0/¥0 today; **retires 2026-11-30** |
| `agnes-2.5-pro` | 1,000,000 † | 65,536 ‡ | $0.45 / $0.90 / $0.045 | ¥3.00 / ¥6.00 / ¥0.30 |  |
| `agnes-2.5-pro-beta` | 1,000,000 † | 65,536 ‡ | $0.10 / $0.30 / $0.01 | ¥0.70 / ¥2.10 / ¥0.07 |  |
| `agnes-2.5-pro-theta` | 128,000 § | 65,536 ‡ | $0.10 / $0.30 / $0.01 | ¥0.70 / ¥2.00 / ¥0.07 | window undocumented |
| `agnes-3.0-flash` | 524,288 ‡ | 65,536 ‡ | $0.05 / $0.15 / $0.005 | ¥0.35 / ¥1.00 / ¥0.035 | trial $0/¥0 today |
| `agnes-3.0-pro` | 1,000,000 † | 262,144 ‡ | $0.10 / $0.30 / $0.01 | ¥0.70 / ¥2.00 / ¥0.07 |  |
<!-- MODELS:END -->

Legend (every row is dated 2026-11-26):

- **† documented** — read from the official model pages (`wiki.agnes-ai.com/en/docs/agnes-25-pro.md`
  etc.). A hypothesis, not measured: the accounts cannot fund a rejection probe
  on a paid id (the pre-charge 403 runs before context validation).
- **‡ measured** — context by an oversized prompt rejected pre-inference
  ("The input (700312 tokens) is longer than the model's context length (524288
  tokens)"); output caps by the cap oracle (`max_tokens: 99999999` → 400 naming
  the ceiling), both on both hosts. Note the flash window is **524288**, not the
  docs' rounded 512000.
- **§ estimate** — Agnes publishes no context window for theta on either the
  model or pricing page. Third-party curation says 128K while the pro family
  documents 1M; 128K is chosen so pi compacts earlier rather than risking a
  rejected request. Change it when Agnes documents the real number.

### Deliberately not registered

| id | reason |
|---|---|
| `agnes-2.0-flash` | Deprecated (docs: migrate to 2.5-flash); absent from `GET /v1/models` on both hosts, live 2026-11-26. |
| `agnes-2.5-pro-alpha` | Hosted API deprecated (model page, read 2026-11-26); chat route answered 403 on 2026-09-30 (`rows.csv`). Its fields still validate (cap-oracle 400), but no generation was attempted. |
| `agnes-sys1-1.0` | Decision model served by `POST /v1/systemone`; the chat route answers a 400 guard naming that endpoint (measured 2026-11-26). |

Media ids (`agnes-image-*`, `agnes-video-*`) are excluded by pattern; see
Surfaces below.

## Surfaces — three states, each dated

| surface | state | evidence (2026-11-26) |
|---|---|---|
| `POST /v1/chat/completions` | **registered** (both providers) | cap oracle, bounded generations, thinking toggle, error dialect all measured here |
| `POST /v1/responses` | exists, deliberately not added | 200 on 2.5-flash, but `max_tokens:8` produced `output_tokens:21` and `max_output_tokens:8` produced 14 — the cap is ignored; not a primary route |
| `POST /v1/messages` | exists, deliberately not added | 200 with Bearer + `anthropic-version`; an alternate dialect with no measured advantage over chat |
| `POST /v1/images/generations` | exists, deliberately not added | media endpoint, not a chat surface; docs/plugin request shapes diverge; generation costs money and was not probed |
| `POST /v1/videos` (+ `/agnesapi` poll) | exists, deliberately not added | async media; same reason |
| `POST /v1/systemone` | exists, deliberately not added | decision endpoint, different contract |
| `POST /v1/messages/count_tokens` | **checked and absent** | 404 plain `Invalid URL` envelope — no free prompt sizer |

The historical alias host `apihub.agnes-ai.cn` is **not** registered as a third
id. It carries the intl pool's keys (accepts KEY6/KEY8, rejects CN keys) and its
listing matches the intl listing; equivalence beyond `/v1/models` is unverified.

## Thinking

Agnes is a **toggle world**. The canonical wiring sends the documented field via
pi's `chat-template` compat:

```json
{ "chat_template_kwargs": { "enable_thinking": false } }
```

- `off` → `enable_thinking:false`; every other level → `true`. Measured on intl
  `agnes-2.5-flash`: the default is thinking **ON** (8/8 tokens reasoning,
  empty content), and `false` suppresses it (`content:"OK"`). CN 2.5-flash and
  intl 3.0-flash default **OFF**, which is why `off` must always be sent
  explicitly rather than omitted.
- The effort vocabulary `none|minimal|low|medium|high|xhigh|max` is accepted and
  behaviourally honoured on both 2.x and 3.x flash (`none` off, `max` all
  reasoning, `minimal` accepted on 2.x), but it is **undocumented** and unprobed
  on pro models — so it is recorded in `AGNES_THINKING_LEVELS` as metadata and
  not sent. Flip `thinkingFormat`/`supportsReasoningEffort` only after measuring
  the pro families.
- `thinkingLevelMap.off` maps to `"none"` (never `null`), so `off` stays
  selectable. Mapping it to `null` would make pi clamp `off` upward to a thinking
  level and bill reasoning the user turned off.

## Errors and overflow

- **Overflow needs no rewrite.** The measured wording ("The input (N tokens) is
  longer than the model's context length (M tokens).") matches pi-ai's own
  Together/LiteLLM pattern, so `isContextOverflow` is true and auto-compaction
  fires. `normalizeOverflowError` asserts this against the real classifier and
  only adds the `context_length_exceeded:` marker for a future dialect pi would
  miss (e.g. thousands separators).
- **401** (`Invalid token` / `无效的令牌` / `Token not provided` / `未提供令牌`)
  → a readable sentence naming the regional console, `/login` and the env var.
- **403 `insufficient_user_quota`** (near-zero balance; Agnes answers 403, not
  the documented 402) → a billing sentence that says the key was accepted and
  rotating it will not help. There is no public usage/balance API (measured
  2026-11-26), so the rewrite points at the console.
- Both rewrites keep the original body, stay non-retryable, and never trigger
  compaction (asserted against pi-ai's real classifiers). Persistent TUI help
  entries are deduped and suppressed in print mode so `pi -p` still prints the
  error.

## Discovery

`GET /v1/models` requires a bearer key (401 without). On refresh the overlay is
**additive and unknowns-only**: known ids keep curated prices/caps, excluded ids
can never return, and any failure returns `[]` so the baseline survives. An
unseen `agnes-*` chat id inherits the nearest family's window/output cap and the
toggle map, with zero cost (never an invented price).

There is deliberately **no `before_provider_request` hook**: the toggle lives in
`compat.chatTemplateKwargs`, Agnes accepts pi's message shapes (content may be a
string or an array), and blank tool results were not observed to fail.
`test/entry.test.ts` asserts the absence, so adding one later is a deliberate
act.

## Verification log (2026-11-26)

- **Offline:** `npm run typecheck` clean against pi-ai 1.6.1 (symlinked types);
  `npm test` green — 93 tests (wire format across 6 models × 2 regions × 7
  thinking levels, catalog invariants, recorded-body error tests against pi's
  real classifiers, discovery, auth, fake-pi entry). The suite is offline by
  construction (`test/no-network.ts` makes any dial-out throw).
- **Live harness** (`npm run live -- --overflow`): 26/26 checks passed — key
  oracle, garbage-key 401, listing parity (13 intl / 12 CN), cap oracle for all
  six ids on both hosts, bounded generations on trial-$0 flash ids, thinking
  on/off behavioural readout, paid-pro pre-charge 403, oversized-prompt overflow.
- **Real pi:** `pi install` + `--list-models` shows exactly 12 rows (6 per
  provider); a dead-key `pi -p` prints the rewritten auth message in print mode;
  `pi -p --thinking off` answers `OK` through both `agnes` and `agnes-cn`.
- **Spend: $0.00.** Every accepted call landed on a trial-$0 flash id (cost
  headers `0.0`); every paid probe was rejected pre-inference. Full per-call
  ledger with sha256/12 key fingerprints:
  `research/providers/agnes/raw/build-ledger.json`.

### Not verified

- Enforced **context windows for the paid pro models** (1M is documented, not
  measured) and theta (estimate above).
- Prompt-cache TTL (needed before declaring `promptCache`; cache warming is
  never enabled here).
- Image/video generation and their documented 400 traps (they cost money).
- Whether alpha's chat permission still 403s (only its field validation was
  probed).
- Root cause of the intermittent intl spurious `401 Invalid token` (measured by
  the research lane; CN was stable).
- Multi-turn tool-call replay beyond the offline wire tests and single-turn
  generations.

## Development

```bash
node scripts/link-pi.mjs   # link pi's packages (machine-specific, gitignored)
npm run typecheck          # tsc against the linked pi types
npm test                   # offline suite (no network)
npm run live               # live checks, gated on keys, $0 design
npm run live -- --overflow # add the oversized-prompt probe (~2.5 MB)
```

`secret.env` and `*.env` are gitignored from the first commit. `node_modules`
contains machine-specific symlinks — never commit them.
