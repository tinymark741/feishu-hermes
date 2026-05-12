import type { Signal } from "@hermes/signals";
import { XMLParser } from "fast-xml-parser";

const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: "@_",
  textNodeName: "#text",
  isArray: (name) => name === "item" || name === "entry",
});

function pickText(node: unknown): string {
  if (node == null) return "";
  if (typeof node === "string") return node;
  if (typeof node === "object" && "#text" in (node as object)) {
    const t = (node as { "#text"?: string })["#text"];
    return typeof t === "string" ? t : "";
  }
  return "";
}

function stripHtml(s: string): string {
  return s.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
}

export async function fetchRssAsSignals(feedUrl: string, sourceLabel: string): Promise<Signal[]> {
  const res = await fetch(feedUrl, {
    headers: { "User-Agent": "hermes-feishu-bridge/0.1" },
  });
  if (!res.ok) throw new Error(`RSS fetch failed ${res.status}: ${feedUrl}`);
  const xml = await res.text();
  const doc = parser.parse(xml) as Record<string, unknown>;
  const channel = (doc.rss as Record<string, unknown> | undefined)?.channel as Record<string, unknown> | undefined;
  const items = (channel?.item as Record<string, unknown>[] | Record<string, unknown> | undefined) ?? [];
  const itemList = Array.isArray(items) ? items : items ? [items] : [];

  const atomFeed = doc.feed as Record<string, unknown> | undefined;
  const entries = (atomFeed?.entry as Record<string, unknown>[] | Record<string, unknown> | undefined) ?? [];
  const entryList = Array.isArray(entries) ? entries : entries ? [entries] : [];

  const out: Signal[] = [];

  for (const it of itemList) {
    const title = stripHtml(pickText(it.title) || String(it.title ?? ""));
    const link = typeof it.link === "string" ? it.link : pickText((it.link as Record<string, unknown>)?.["#text"]);
    const pubDate = pickText(it.pubDate) || pickText(it["dc:date"]) || new Date().toISOString();
    const description = stripHtml(pickText(it.description) || pickText(it["content:encoded"]) || "");
    out.push({
      id: "",
      kind: "news",
      title,
      summary: description.slice(0, 500),
      url: link,
      source: sourceLabel,
      publishedAt: pubDate,
    });
  }

  for (const en of entryList) {
    const title = stripHtml(pickText(en.title) || String(en.title ?? ""));
    let link = "";
    const linkNode = en.link as Record<string, unknown> | string | undefined;
    if (typeof linkNode === "string") link = linkNode;
    else if (linkNode && typeof linkNode === "object") {
      link = String(linkNode["@_href"] ?? linkNode["href"] ?? "");
    }
    const updated = pickText(en.updated) || pickText(en.published) || new Date().toISOString();
    const summary = stripHtml(pickText(en.summary) || pickText(en.content) || "");
    out.push({
      id: "",
      kind: "news",
      title,
      summary: summary.slice(0, 500),
      url: link,
      source: sourceLabel,
      publishedAt: updated,
    });
  }

  return out;
}

export interface FinnhubQuote {
  c: number;
  d: number;
  dp: number;
  h: number;
  l: number;
  o: number;
  pc: number;
  t: number;
}

export async function fetchFinnhubQuote(symbol: string, apiKey: string): Promise<FinnhubQuote> {
  const u = new URL("https://finnhub.io/api/v1/quote");
  u.searchParams.set("symbol", symbol);
  u.searchParams.set("token", apiKey);
  const res = await fetch(u);
  if (!res.ok) throw new Error(`Finnhub quote failed ${res.status} for ${symbol}`);
  return (await res.json()) as FinnhubQuote;
}

export async function fetchMarketQuoteSignals(
  symbols: string[],
  apiKey: string,
): Promise<Signal[]> {
  const out: Signal[] = [];
  for (const sym of symbols) {
    const q = await fetchFinnhubQuote(sym, apiKey);
    const changePct = q.pc ? ((q.c - q.pc) / q.pc) * 100 : 0;
    const summary = `Last ${q.c} (${changePct >= 0 ? "+" : ""}${changePct.toFixed(2)}% vs prev close ${q.pc})`;
    out.push({
      id: "",
      kind: "market_quote",
      title: `${sym} quote`,
      summary,
      url: `finnhub://quote/${sym}`,
      source: "finnhub",
      publishedAt: new Date((q.t || Date.now() / 1000) * 1000).toISOString(),
      symbols: [sym],
      raw: q as unknown as Record<string, unknown>,
    });
  }
  return out;
}

/** Optional: TradingEconomics-style calendar often needs paid key; stub returns empty unless CALENDAR_URL set */
export async function fetchCalendarSignalsFromJsonUrl(calendarUrl: string): Promise<Signal[]> {
  const res = await fetch(calendarUrl, { headers: { "User-Agent": "hermes-feishu-bridge/0.1" } });
  if (!res.ok) return [];
  const data = (await res.json()) as { events?: { title: string; time: string; country?: string; impact?: string }[] };
  const events = data.events ?? [];
  return events.map((e) => ({
    id: "",
    kind: "calendar" as const,
    title: e.title,
    summary: `${e.country ?? ""} ${e.impact ?? ""}`.trim(),
    source: "calendar",
    publishedAt: e.time,
  }));
}
