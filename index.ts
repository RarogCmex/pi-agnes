/**
 * Agnes AI provider for pi — two regional providers over one catalog.
 *
 * Registers `agnes` (international, https://apihub.agnes-ai.com/v1, USD,
 * AGNES_API_KEY) and `agnes-cn` (China, https://api.agnes-ai.cn/v1, CNY,
 * AGNES_CN_API_KEY). The hosts, key pools and price books are independent:
 * live 2026-11-26, CN keys answer 401 on the intl host and vice versa, and a
 * CNY balance is not spendable in USD. Sharing one id would misreport cost and
 * hide entitlements.
 *
 * Only the OpenAI chat-completions surface is registered. `/v1/responses` and
 * `/v1/messages` exist and answered 200 on 2026-11-26, but Responses ignored
 * its own cap (`max_tokens:8` produced `output_tokens:21`) and Messages is an
 * alternate dialect with no measured advantage; both are recorded as "exists,
 * deliberately not added" in the README. pi ships no built-in `agnes`
 * (`KnownProvider`, checked in pi-ai 1.6.1), so there is no id collision.
 *
 * Two hooks, both gated to the Agnes provider ids:
 *   - `message_end` rewrites overflow/auth/quota errors so pi's classifiers and
 *     the user both see the right thing. Overflow needs no rewrite (pi's
 *     Together/LiteLLM pattern already matches the measured wording); auth and
 *     quota get readable sentences that preserve the original body.
 *   - `turn_end` appends a persistent help entry (TUI only — appending after the
 *     errored assistant message makes `pi -p` print nothing).
 *
 * There is deliberately **no** `before_provider_request` hook: the thinking
 * toggle is expressed in `compat.chatTemplateKwargs`, and Agnes accepts pi's
 * message shapes (content may be a string or an array; blank tool results were
 * not observed to fail). test/entry.test.ts asserts that absence, so adding a
 * hook later is a deliberate act.
 *
 * NOTE on this import: pi's extension loader aliases the bare
 * "@earendil-works/pi-ai" specifier to pi-ai's compat entrypoint, a strict
 * superset of the core one that re-exports `openAICompletionsApi`. Subpaths
 * other than /compat, /oauth and /providers/all are NOT aliased. tsconfig.json
 * mirrors the loader's alias so `npm run typecheck` sees what pi sees. This is
 * the only pi-runtime-only import in the package; everything else lives in
 * modules plain Node can load, which is what makes them testable.
 */
import { openAICompletionsApi } from "@earendil-works/pi-ai";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import {
  classifyHelp,
  clarifyAuthError,
  clarifyQuotaError,
  normalizeOverflowError,
  regionOf,
  shouldClarify,
  shouldClarifyQuota,
} from "./errors.ts";
import { PROVIDER_IDS } from "./models.ts";
import { buildAgnesProvider } from "./provider.ts";

const ALL_PROVIDER_IDS = new Set<string>([
  PROVIDER_IDS.intl,
  PROVIDER_IDS.cn,
]);

export default function (pi: ExtensionAPI) {
  pi.on("message_end", (event) => {
    const message = event.message;
    if (message.role !== "assistant") return;
    if (message.stopReason !== "error") return;
    if (!ALL_PROVIDER_IDS.has(message.provider ?? "")) return;

    // Overflow first: it is the one rewrite that changes pi's behaviour
    // (auto-compaction). On Agnes it is currently a no-op because pi already
    // classifies the measured wording.
    const overflow = normalizeOverflowError(message.errorMessage ?? "");
    if (overflow) return { message: { ...message, errorMessage: overflow } };

    // Quota before auth: it is the more specific claim (both arrive as 4xx and
    // the quota body carries the vendor code pi keys on).
    if (shouldClarifyQuota(message)) {
      const quota = clarifyQuotaError(message.errorMessage ?? "", regionOf(message));
      if (quota) return { message: { ...message, errorMessage: quota } };
    }

    if (!shouldClarify(message)) return;
    const errorMessage = clarifyAuthError(message.errorMessage ?? "", regionOf(message));
    if (!errorMessage) return;
    return { message: { ...message, errorMessage } };
  });

  // Persistent helper entry, TUI only. Deduped via customType so a re-emit of
  // the same turn cannot stack duplicates.
  pi.on("turn_end", (event, ctx) => {
    if (!ctx.hasUI) return;
    if (event.outcome !== "error") return;
    const msg = event.message as unknown as {
      role: string;
      stopReason?: string;
      provider?: string;
      errorMessage?: string;
    };
    if (msg.role !== "assistant" || msg.stopReason !== "error") return;
    if (!ALL_PROVIDER_IDS.has(msg.provider ?? "")) return;

    // classifyHelp reads both the raw vendor text and our own message_end
    // rewrite (which quotes `insufficient_user_quota` to explain the auth/quota
    // distinction), so the persistent entry cannot be misclassified.
    const kind = classifyHelp(msg);
    if (!kind) return;
    const region = regionOf(msg);
    const providerId = PROVIDER_IDS[region];
    const customType = `${providerId}-${kind}-help`;
    if (
      event.entries.some(
        (entry) => (entry as { customType?: string }).customType === customType,
      )
    ) {
      return;
    }
    const content = kind === "quota"
      ? `${providerId}: the account has insufficient balance/quota (HTTP 403, ` +
        "`insufficient_user_quota`). The key was accepted, so rotating it will not help. " +
        `Top up or check usage at ${region === "cn" ? "https://platform.agnes-ai.cn" : "https://platform.agnes-ai.com"} ` +
        `(no public usage/balance API).`
      : `${providerId}: authentication failed (HTTP 401). Agnes rejected the key, or the ` +
        "request carried no `Authorization: Bearer …` header. Create or verify a key at " +
        `${
          region === "cn" ? "https://platform.agnes-ai.cn" : "https://platform.agnes-ai.com"
        }, then run \`/login ${providerId}\` or set ` +
        `${region === "cn" ? "AGNES_CN_API_KEY" : "AGNES_API_KEY"}.`;
    return {
      entries: [
        ...event.entries,
        {
          type: "custom_message",
          customType,
          content,
          display: true,
        },
      ],
    };
  });

  const api = openAICompletionsApi();
  pi.registerProvider(buildAgnesProvider("intl", api));
  pi.registerProvider(buildAgnesProvider("cn", api));
}
