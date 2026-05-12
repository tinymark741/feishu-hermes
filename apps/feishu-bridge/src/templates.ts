import type { Signal } from "@hermes/signals";
import type { VolatilityPrediction } from "@hermes/agents";

const DISCLAIMER_ZH =
  "【免责声明】本消息由自动化系统生成，不构成投资建议、证券推荐或任何交易邀约。市场有风险，决策需谨慎。";

export function buildVolatilitySection(parsed: VolatilityPrediction | null, raw: string): string {
  if (parsed) {
    const lines = [
      `**方向提示**: ${parsed.direction_hint}`,
      `**主观置信度(0-1)**: ${parsed.confidence_0_to_1}`,
      `**驱动因素**: ${parsed.drivers.join("；")}`,
      `**风险**: ${parsed.risks.join("；")}`,
      `**下一步关注**: ${parsed.watch_next.join("；")}`,
      "",
      parsed.disclaimer || DISCLAIMER_ZH,
    ];
    return ["## 动荡情景分析（子 Agent）", "", ...lines].join("\n");
  }
  return ["## 动荡情景分析（子 Agent）", "", raw.slice(0, 3500)].join("\n");
}

export function buildDigestMessage(input: {
  generatedAtIso: string;
  mainMarkdown: string;
  volatilityMarkdown: string;
  sources: Signal[];
}): string {
  const src = input.sources
    .map((s) => `- ${s.title}${s.url ? ` (${s.url})` : ""} _${s.source}_`)
    .join("\n");
  return [
    `# Hermes 美股情报 digest`,
    "",
    `_生成时间（UTC）: ${input.generatedAtIso}_`,
    "",
    input.mainMarkdown,
    "",
    input.volatilityMarkdown,
    "",
    "## 本次引用信号（节选）",
    "",
    src || "_（无）_",
    "",
    DISCLAIMER_ZH,
  ].join("\n");
}

export function buildEchoReply(userText: string): string {
  return [
    "收到。你可以发送：",
    "- `digest`：立即拉取 RSS/行情并推送摘要（受频控影响可能合并）",
    "- `help`：显示帮助",
    "",
    `你刚说：${userText}`,
    "",
    DISCLAIMER_ZH,
  ].join("\n");
}
