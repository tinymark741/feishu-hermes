import { Agent } from "@cursor/sdk";
import type { AgentOptions } from "@cursor/sdk";
import type { Signal } from "@hermes/signals";

export interface VolatilityPrediction {
  direction_hint: "up" | "down" | "mixed" | "uncertain";
  confidence_0_to_1: number;
  drivers: string[];
  risks: string[];
  watch_next: string[];
  disclaimer: string;
}

function getApiKey(): string | undefined {
  return process.env.CURSOR_API_KEY?.trim() || undefined;
}

export function buildAgentOptions(): AgentOptions {
  const apiKey = getApiKey();
  if (!apiKey) throw new Error("CURSOR_API_KEY is not set");
  const runtime = (process.env.HERMES_RUNTIME ?? "local").toLowerCase();
  const modelId = process.env.HERMES_MODEL_ID ?? "composer-2";
  const base: AgentOptions = {
    apiKey,
    model: { id: modelId },
  };
  if (runtime === "cloud") {
    const raw = process.env.HERMES_CLOUD_REPOS_JSON;
    if (!raw?.trim()) {
      throw new Error("HERMES_RUNTIME=cloud requires HERMES_CLOUD_REPOS_JSON (JSON array of { url, startingRef? })");
    }
    const repos = JSON.parse(raw) as Array<{ url: string; startingRef?: string; prUrl?: string }>;
    if (!Array.isArray(repos) || repos.length === 0) {
      throw new Error("HERMES_CLOUD_REPOS_JSON must be a non-empty JSON array");
    }
    return {
      ...base,
      cloud: {
        repos,
        skipReviewerRequest: true,
      },
    };
  }
  const cwd = process.env.HERMES_LOCAL_CWD?.trim() || process.cwd();
  return {
    ...base,
    local: {
      cwd,
      settingSources: [],
    },
  };
}

function extractJsonObject(text: string): string | null {
  const fence = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const body = fence?.[1]?.trim() ?? text.trim();
  const start = body.indexOf("{");
  const end = body.lastIndexOf("}");
  if (start === -1 || end === -1 || end <= start) return null;
  return body.slice(start, end + 1);
}

export function parseVolatilityJson(text: string): VolatilityPrediction | null {
  const slice = extractJsonObject(text);
  if (!slice) return null;
  try {
    const v = JSON.parse(slice) as VolatilityPrediction;
    if (!v || typeof v !== "object") return null;
    return v;
  } catch {
    return null;
  }
}

export async function runHermesMain(signals: Signal[]): Promise<string> {
  const apiKey = getApiKey();
  if (!apiKey || process.env.HERMES_MAIN_DISABLED === "true") {
    return fallbackMainSummary(signals);
  }
  const payload = JSON.stringify(signals, null, 2);
  const prompt = `You are Hermes, a US equities intelligence assistant. Summarize the following normalized signals for a Chinese reader.
Rules:
- Use concise Markdown with sections: 摘要, 关键标的, 需要关注的风险, 下一步跟踪.
- Do not claim certainty; phrase as scenario analysis.
- Reference sources by title and URL when present.
- End with a one-line disclaimer: 非投资建议，仅供参考。

Signals JSON:
${payload}`;
  const opts = buildAgentOptions();
  const result = await Agent.prompt(prompt, opts);
  if (result.status === "error") {
    return `Hermes 主 Agent 运行失败（status=error）。将使用降级摘要。\n\n${fallbackMainSummary(signals)}`;
  }
  return (result.result ?? "").trim() || fallbackMainSummary(signals);
}

export async function runVolatilitySubcall(factPack: string): Promise<{ text: string; parsed: VolatilityPrediction | null }> {
  const apiKey = getApiKey();
  if (!apiKey || process.env.HERMES_MAIN_DISABLED === "true") {
    return { text: volatilityFallback(factPack), parsed: null };
  }
  const prompt = `You are a specialized US equities volatility sub-agent.
Input fact pack (may be Markdown or JSON-like text):
---
${factPack}
---

Output ONLY valid JSON (no markdown fences) matching this TypeScript interface:
{
  "direction_hint": "up" | "down" | "mixed" | "uncertain",
  "confidence_0_to_1": number,
  "drivers": string[],
  "risks": string[],
  "watch_next": string[],
  "disclaimer": string
}

Rules:
- confidence_0_to_1 is your subjective calibration, not a market guarantee.
- drivers/risks/watch_next should be short strings in Chinese.
- disclaimer must state this is not investment advice.`;
  const opts = buildAgentOptions();
  const result = await Agent.prompt(prompt, opts);
  const text = (result.result ?? "").trim();
  const parsed = parseVolatilityJson(text);
  return { text, parsed };
}

function fallbackMainSummary(signals: Signal[]): string {
  const lines = signals.slice(0, 12).map((s) => `- **${s.title}** (${s.source})${s.url ? ` ${s.url}` : ""}`);
  return [
    "## 摘要（离线降级）",
    "",
    ...lines,
    "",
    "_非投资建议，仅供参考。_",
    "",
    "_提示：设置 CURSOR_API_KEY 并确保 HERMES_RUNTIME 与本地 cwd 或云端 repos 配置正确，以启用 Cursor Agent。_",
  ].join("\n");
}

function volatilityFallback(factPack: string): string {
  return [
    "## 动荡情景分析（离线降级）",
    "",
    "无法调用 Cursor Agent；以下为占位输出。",
    "",
    "```json",
    JSON.stringify(
      {
        direction_hint: "uncertain",
        confidence_0_to_1: 0.2,
        drivers: ["数据不足 / Agent 未启用"],
        risks: ["模型与数据可能存在滞后或偏差"],
        watch_next: ["启用 CURSOR_API_KEY 后重试"],
        disclaimer: "非投资建议，仅供参考。",
      } satisfies VolatilityPrediction,
      null,
      2,
    ),
    "```",
    "",
    "_Fact pack preview:_",
    factPack.slice(0, 800),
  ].join("\n");
}
