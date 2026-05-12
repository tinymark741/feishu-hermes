import Fastify from "fastify";
import { decryptFeishuEvent } from "./feishu-decrypt.js";
import { sendTextToChat } from "./feishu-client.js";
import { assertFeishuCreds, loadPipelineConfig } from "./config.js";
import {
  InMemoryDeduper,
  RateLimiter,
  runDigestAndNotify,
} from "./pipeline.js";
import { buildEchoReply } from "./templates.js";

const deduper = new InMemoryDeduper();

function parseJsonRecord(raw: string): Record<string, unknown> {
  return JSON.parse(raw) as Record<string, unknown>;
}

function unwrapFeishuBody(body: Record<string, unknown>, encryptKey?: string): Record<string, unknown> {
  const enc = body.encrypt;
  if (typeof enc === "string" && encryptKey) {
    const decrypted = decryptFeishuEvent(enc, encryptKey);
    return parseJsonRecord(decrypted);
  }
  return body;
}

function isSchema2UrlVerification(payload: Record<string, unknown>): string | null {
  if (payload.schema !== "2.0") return null;
  const header = payload.header as Record<string, unknown> | undefined;
  if (header?.event_type !== "url_verification") return null;
  const ev = payload.event as Record<string, unknown> | undefined;
  const ch = ev?.challenge;
  return typeof ch === "string" ? ch : null;
}

function isUrlVerification(payload: Record<string, unknown>): payload is { challenge: string } {
  return payload.type === "url_verification" && typeof (payload as { challenge?: string }).challenge === "string";
}

function parseImText(payload: Record<string, unknown>): { chatId: string; text: string } | null {
  if (payload.schema === "2.0") {
    const header = payload.header as Record<string, unknown> | undefined;
    if (header?.event_type !== "im.message.receive_v1") return null;
    const ev = payload.event as Record<string, unknown> | undefined;
    const msg = ev?.message as Record<string, unknown> | undefined;
    if (!msg?.chat_id) return null;
    const chatId = String(msg.chat_id);
    let text = "";
    if (msg.message_type === "text" && typeof msg.content === "string") {
      try {
        const c = JSON.parse(msg.content) as { text?: string };
        text = (c.text ?? "").trim();
      } catch {
        text = "";
      }
    }
    return { chatId, text };
  }
  return null;
}

async function main(): Promise<void> {
  const cfg = loadPipelineConfig();
  assertFeishuCreds(cfg);
  const limiter = new RateLimiter(cfg.rateLimitMs);
  const encryptKey = process.env.FEISHU_ENCRYPT_KEY?.trim();
  const defaultChatId = process.env.FEISHU_DEFAULT_CHAT_ID?.trim();
  const pollMs = Number(process.env.POLL_INTERVAL_MS ?? "300000");

  const app = Fastify({ logger: true });

  app.get("/healthz", async () => ({ ok: true }));

  app.post("/feishu/events", async (req, reply) => {
    const bodyUnknown = req.body;
    const payload0 =
      typeof bodyUnknown === "object" && bodyUnknown !== null
        ? (bodyUnknown as Record<string, unknown>)
        : {};
    let payload: Record<string, unknown> = payload0;

    if (typeof (payload0 as { encrypt?: unknown }).encrypt === "string" && !encryptKey) {
      reply.code(400).send({ error: "encrypt_key_required" });
      return;
    }
    try {
      payload = unwrapFeishuBody(payload, encryptKey);
    } catch (e) {
      app.log.error(e, "decrypt_failed");
      reply.code(400).send({ error: "decrypt_failed" });
      return;
    }

    const schema2Challenge = isSchema2UrlVerification(payload);
    if (schema2Challenge) {
      return reply.send({ challenge: schema2Challenge });
    }

    if (isUrlVerification(payload)) {
      return reply.send({ challenge: payload.challenge });
    }

    reply.code(200).send({});
    const parsed = parseImText(payload);
    if (!parsed) return;
    const { chatId, text } = parsed;
    const lower = text.toLowerCase();
    void (async () => {
      try {
        if (lower === "digest" || text === "摘要") {
          await runDigestAndNotify(cfg, deduper, limiter, chatId, true);
          return;
        }
        if (lower === "help" || text === "帮助") {
          await sendTextToChat(
            cfg.feishu,
            chatId,
            [
              "Hermes 飞书机器人",
              "",
              "- 发送 `digest`：触发一次情报摘要（RSS + 行情 + 可选 Agent）",
              "- 发送任意文字：回显帮助（避免误触大模型调用）",
              "",
              "环境变量：FEISHU_APP_ID / FEISHU_APP_SECRET / FEISHU_DEFAULT_CHAT_ID（可选，用于定时推送）",
              "CURSOR_API_KEY / HERMES_RUNTIME / HERMES_LOCAL_CWD / HERMES_CLOUD_REPOS_JSON",
              "FINNHUB_API_KEY / SYMBOLS / RSS_FEEDS(JSON) / POLL_INTERVAL_MS / RATE_LIMIT_MIN_MS",
            ].join("\n"),
          );
          return;
        }
        await sendTextToChat(cfg.feishu, chatId, buildEchoReply(text));
      } catch (e) {
        app.log.error(e, "im_handler_failed");
      }
    })();
  });

  if (defaultChatId && pollMs > 0) {
    const timer = setInterval(() => {
      void runDigestAndNotify(cfg, deduper, limiter, defaultChatId, false).catch((e) =>
        app.log.error(e, "poll_digest_failed"),
      );
    }, pollMs);
    timer.unref();
  }

  const port = Number(process.env.PORT ?? "3000");
  await app.listen({ port, host: "0.0.0.0" });
  app.log.info(`listening on :${port}`);
}

void main().catch((err) => {
  console.error(err);
  process.exit(1);
});
