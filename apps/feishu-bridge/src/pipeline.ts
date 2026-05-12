import { mergeSignalBatches, signalFingerprint, type Signal } from "@hermes/signals";
import {
  fetchCalendarSignalsFromJsonUrl,
  fetchMarketQuoteSignals,
  fetchRssAsSignals,
} from "@hermes/ingestors";
import { runHermesMain, runVolatilitySubcall } from "@hermes/agents";
import { sendTextToChat, type FeishuConfig } from "./feishu-client.js";
import { buildDigestMessage, buildVolatilitySection } from "./templates.js";

export interface PipelineConfig {
  feishu: FeishuConfig;
  finnhubApiKey?: string;
  symbols: string[];
  rssFeeds: { url: string; label: string }[];
  calendarUrl?: string;
  /** Minimum milliseconds between proactive pushes to the same chat */
  rateLimitMs: number;
  /** Merge digest: max items listed */
  maxItems: number;
}

export class InMemoryDeduper {
  private readonly seen = new Set<string>();
  /**
   * De-duplicates non-market signals so RSS spam does not repeat.
   * Market quotes always pass through (same symbol updates each poll).
   */
  remember(signals: Signal[]): Signal[] {
    const quotes = signals.filter((s) => s.kind === "market_quote");
    const rest = signals.filter((s) => s.kind !== "market_quote");
    const newRest = mergeSignalBatches([rest], this.seen);
    return [...quotes, ...newRest];
  }
  has(s: Signal): boolean {
    return this.seen.has(signalFingerprint(s));
  }
}

export class RateLimiter {
  private last = 0;
  constructor(private readonly minIntervalMs: number) {}
  canSend(now = Date.now()): boolean {
    return now - this.last >= this.minIntervalMs;
  }
  markSent(now = Date.now()): void {
    this.last = now;
  }
}

export async function collectSignals(cfg: PipelineConfig): Promise<Signal[]> {
  const batches: Signal[][] = [];
  for (const feed of cfg.rssFeeds) {
    try {
      batches.push(await fetchRssAsSignals(feed.url, feed.label));
    } catch (e) {
      console.error(`RSS ingest failed (${feed.label}):`, e);
    }
  }
  if (cfg.finnhubApiKey && cfg.symbols.length > 0) {
    try {
      batches.push(await fetchMarketQuoteSignals(cfg.symbols, cfg.finnhubApiKey));
    } catch (e) {
      console.error("Market quote ingest failed:", e);
    }
  }
  if (cfg.calendarUrl) {
    try {
      batches.push(await fetchCalendarSignalsFromJsonUrl(cfg.calendarUrl));
    } catch (e) {
      console.error("Calendar ingest failed:", e);
    }
  }
  return mergeSignalBatches(batches, new Set());
}

export async function runDigestAndNotify(
  cfg: PipelineConfig,
  deduper: InMemoryDeduper,
  limiter: RateLimiter,
  chatId: string,
  force = false,
): Promise<void> {
  const fresh = deduper.remember(await collectSignals(cfg));
  if (fresh.length === 0) return;
  if (!force && !limiter.canSend()) {
    console.log("Rate limit: skip proactive digest");
    return;
  }
  const main = await runHermesMain(fresh.slice(0, Math.min(40, Math.max(cfg.maxItems, 5))));
  const factPack = [
    "## Fact pack",
    "",
    "```json",
    JSON.stringify(fresh.slice(0, 40), null, 2),
    "```",
    "",
    "## Hermes summary",
    "",
    main,
  ].join("\n");
  const vol = await runVolatilitySubcall(factPack);
  const body = buildDigestMessage({
    generatedAtIso: new Date().toISOString(),
    mainMarkdown: main,
    volatilityMarkdown: buildVolatilitySection(vol.parsed, vol.text),
    sources: fresh.slice(0, cfg.maxItems),
  });
  await sendTextToChat(cfg.feishu, chatId, body);
  limiter.markSent();
}