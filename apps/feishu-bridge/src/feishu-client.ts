export interface FeishuConfig {
  appId: string;
  appSecret: string;
}

interface TokenCache {
  token: string;
  /** epoch seconds */
  expiresAt: number;
}

let cache: TokenCache | null = null;

export async function getTenantAccessToken(cfg: FeishuConfig): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  if (cache && cache.expiresAt > now + 120) return cache.token;
  const res = await fetch("https://open.feishu.cn/open-apis/auth/v3/tenant_access_token/internal", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ app_id: cfg.appId, app_secret: cfg.appSecret }),
  });
  if (!res.ok) {
    throw new Error(`Feishu tenant token failed: HTTP ${res.status}`);
  }
  const json = (await res.json()) as { code?: number; tenant_access_token?: string; expire?: number; msg?: string };
  if (json.code !== 0 || !json.tenant_access_token) {
    throw new Error(`Feishu tenant token error: ${json.msg ?? JSON.stringify(json)}`);
  }
  const expire = json.expire ?? 7200;
  cache = { token: json.tenant_access_token, expiresAt: now + expire - 300 };
  return cache.token;
}

export async function sendTextToChat(cfg: FeishuConfig, chatId: string, text: string): Promise<void> {
  const token = await getTenantAccessToken(cfg);
  const max = 18000;
  const bodyText = text.length > max ? `${text.slice(0, max - 20)}\n\n…(truncated)` : text;
  const url = new URL("https://open.feishu.cn/open-apis/im/v1/messages");
  url.searchParams.set("receive_id_type", "chat_id");
  const res = await fetch(url, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      receive_id: chatId,
      msg_type: "text",
      content: JSON.stringify({ text: bodyText }),
    }),
  });
  const json = (await res.json()) as { code?: number; msg?: string };
  if (!res.ok || json.code !== 0) {
    throw new Error(`Feishu send message failed: HTTP ${res.status} ${JSON.stringify(json)}`);
  }
}
