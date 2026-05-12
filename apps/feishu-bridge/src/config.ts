import type { PipelineConfig } from "./pipeline.js";

function readNumber(name: string, fallback: number): number {
  const v = process.env[name];
  if (!v) return fallback;
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}

function readJson<T>(raw: string | undefined, fallback: T): T {
  if (!raw?.trim()) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function loadPipelineConfig(): PipelineConfig {
  const appId = process.env.FEISHU_APP_ID?.trim() ?? "";
  const appSecret = process.env.FEISHU_APP_SECRET?.trim() ?? "";
  const rssFeeds = readJson<{ url: string; label: string }[]>(process.env.RSS_FEEDS, [
    { url: "https://feeds.a.dj.com/rss/RSSMarketsMain.xml", label: "DJ Markets" },
    { url: "https://www.sec.gov/news/pressreleases.rss", label: "SEC Press Releases" },
  ]);
  const symbols = (process.env.SYMBOLS ?? "SPY,QQQ,AAPL")
    .split(",")
    .map((s: string) => s.trim())
    .filter(Boolean);
  return {
    feishu: { appId, appSecret },
    finnhubApiKey: process.env.FINNHUB_API_KEY?.trim() || undefined,
    symbols,
    rssFeeds,
    calendarUrl: process.env.CALENDAR_JSON_URL?.trim() || undefined,
    rateLimitMs: readNumber("RATE_LIMIT_MIN_MS", 60_000),
    maxItems: readNumber("DIGEST_MAX_ITEMS", 12),
  };
}

export function assertFeishuCreds(cfg: PipelineConfig): void {
  if (!cfg.feishu.appId || !cfg.feishu.appSecret) {
    throw new Error("FEISHU_APP_ID and FEISHU_APP_SECRET are required");
  }
}
