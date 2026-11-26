#!/usr/bin/env node
/**
 * Regenerate the model table in README.md from catalog.ts.
 *
 * The README never hand-maintains counts: `npm run readme:check` fails when the
 * marker region differs from the catalog, so a catalog edit cannot ship with a
 * stale table.
 *
 *   node scripts/sync-readme-model-table.mjs          # rewrite the region
 *   node scripts/sync-readme-model-table.mjs --check  # exit 1 when stale
 */
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const PKG_ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const README = join(PKG_ROOT, "README.md");
const BEGIN = "<!-- MODELS:BEGIN -->";
const END = "<!-- MODELS:END -->";

const { CATALOG } = await import(join(PKG_ROOT, "catalog.ts"));

function provenanceMarker(provenance) {
  switch (provenance) {
    case "documented":
      return "†";
    case "measured":
      return "‡";
    case "estimate":
      return "§";
    default:
      return "";
  }
}

function formatCachePrice(n) {
  // For cache prices: use 3 decimal places if needed, otherwise 2
  // 0.3 → "0.30", 0.045 → "0.045", 0.005 → "0.005"
  const fixed2 = n.toFixed(2);
  const fixed3 = n.toFixed(3);
  // If rounding to 2 places loses precision, use 3
  if (Math.abs(n - parseFloat(fixed2)) > 0.0001) {
    return fixed3;
  }
  return fixed2;
}

function formatPrice(price) {
  return `$${price.input.toFixed(2)} / $${price.output.toFixed(2)} / $${formatCachePrice(price.cacheRead)}`;
}

function formatCnyPrice(price) {
  return `¥${price.input.toFixed(2)} / ¥${price.output.toFixed(2)} / ¥${formatCachePrice(price.cacheRead)}`;
}

function render() {
  const header =
    "| id | context | max out | intl USD | CN CNY | notes |\n" +
    "|---|---|---|---|---|---|";
  const rows = CATALOG.map((entry) => {
    const windowMarker = provenanceMarker(entry.windowProvenance);
    const maxOutMarker = "‡"; // maxTokens is always measured
    const context = `${entry.contextWindow.toLocaleString("en-US")} ${windowMarker}`;
    const maxOut = `${entry.maxTokens.toLocaleString("en-US")} ${maxOutMarker}`;
    const intlUsd = formatPrice(entry.usd);
    const cnCny = formatCnyPrice(entry.cny);
    
    // Generate notes from catalog data
    let notes = "";
    if (entry.windowNote) {
      // Use windowNote for theta-like entries
      notes = "window undocumented";
    } else if (entry.priceNote) {
      // Extract key info from priceNote
      if (entry.priceNote.includes("Retires")) {
        notes = "trial $0/¥0 today; **retires 2026-11-30**";
      } else if (entry.priceNote.includes("Angel User Trial")) {
        notes = "trial $0/¥0 today";
      }
    }
    
    return `| \`${entry.id}\` | ${context} | ${maxOut} | ${intlUsd} | ${cnCny} | ${notes} |`;
  });
  return [header, ...rows].join("\n");
}

const current = readFileSync(README, "utf8");
const beginAt = current.indexOf(BEGIN);
const endAt = current.indexOf(END);
if (beginAt === -1 || endAt === -1 || endAt < beginAt) {
  console.error("sync-readme: MODELS markers not found in README.md");
  process.exit(1);
}

const next = `${BEGIN}\n${render()}\n${END}`;
const updated = current.slice(0, beginAt) + next + current.slice(endAt + END.length);

if (process.argv.includes("--check")) {
  if (updated === current) {
    console.log("readme: model table is in sync with catalog.ts");
    process.exit(0);
  }
  console.error("readme: model table is STALE — run `node scripts/sync-readme-model-table.mjs`");
  process.exit(1);
}

writeFileSync(README, updated);
console.log(`readme: wrote ${CATALOG.length} model rows`);
