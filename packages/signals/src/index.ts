import { createHash } from "node:crypto";

export type SignalKind = "news" | "market_quote" | "calendar" | "social" | "other";

export interface Signal {
  id: string;
  kind: SignalKind;
  title: string;
  summary: string;
  url?: string;
  source: string;
  publishedAt: string;
  /** Optional tickers e.g. AAPL, SPY */
  symbols?: string[];
  raw?: Record<string, unknown>;
}

export function signalFingerprint(s: Pick<Signal, "url" | "title" | "publishedAt" | "kind">): string {
  const key = s.url?.trim() || `${s.kind}|${s.title}|${s.publishedAt}`;
  return createHash("sha256").update(key).digest("hex");
}

export function dedupeSignals(signals: Signal[], seenFingerprints: Set<string>): Signal[] {
  const out: Signal[] = [];
  for (const s of signals) {
    const fp = signalFingerprint(s);
    if (seenFingerprints.has(fp)) continue;
    seenFingerprints.add(fp);
    out.push({ ...s, id: s.id || fp.slice(0, 16) });
  }
  return out;
}

export function mergeSignalBatches(
  batches: Signal[][],
  seenFingerprints: Set<string>,
): Signal[] {
  const flat = batches.flat();
  return dedupeSignals(flat, seenFingerprints);
}
