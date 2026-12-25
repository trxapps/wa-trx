import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import dotenv from "dotenv";
import express, { type NextFunction, type Request, type Response } from "express";

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const MAX_FAILED_ATTEMPTS = 5;
const WINDOW_MS = 15 * 60 * 1000;
const LOCKOUT_MS = 15 * 60 * 1000;
const SESSION_TTL_HOURS = 12;

type MessageStatus = "pending" | "accepted" | "sent" | "delivered" | "read" | "failed";

interface ContactRecord {
  id: string;
  phone_number: string;
  wa_id: string;
  display_name: string;
  created_at: string;
  updated_at: string;
}

interface ConversationRecord {
  id: string;
  contact_id: string;
  last_message_at: string | null;
  last_message_preview: string;
  last_message_direction: "inbound" | "outbound" | null;
  last_message_status: MessageStatus | null;
  unread_count: number;
  updated_at: string;
}

interface MessageRecord {
  id: string;
  conversation_id: string;
  wamid: string | null;
  client_request_id: string | null;
  direction: "inbound" | "outbound";
  message_type: string;
  message_content: Record<string, unknown>;
  message_status: MessageStatus;
  interactive_response: Record<string, unknown> | null;
  flow_response: Record<string, unknown> | null;
  error_message: string | null;
  created_at: string;
  updated_at: string;
}

interface SessionRecord {
  id: string;
  tokenHash: string;
  expiresAt: number;
  revokedAt: number | null;
}

interface AttemptRecord {
  failedCount: number;
  windowStartedAt: number;
  lockedUntil: number | null;
}

const STATUS_RANK: Record<MessageStatus, number> = {
  pending: 0,
  accepted: 1,
  sent: 2,
  delivered: 3,
  read: 4,
  failed: 5,
};

// In-memory preview store (starts clean with zero fabricated contacts or messages).
// Production persistence uses Supabase PostgreSQL + Edge Functions in /supabase.
const sessions = new Map<string, SessionRecord>();
const attempts = new Map<string, AttemptRecord>();
const contactsByWaId = new Map<string, ContactRecord>();
const contactsById = new Map<string, ContactRecord>();
const conversationsByContactId = new Map<string, ConversationRecord>();
const conversationsById = new Map<string, ConversationRecord>();
const messagesByConversation = new Map<string, MessageRecord[]>();
const messagesByWamid = new Map<string, MessageRecord>();
const messagesByClientReqId = new Map<string, MessageRecord>();
const webhookEventKeys = new Set<string>();
let webhookEventCount = 0;
let lastWebhookAt: string | null = null;

// One-time preview PIN hash used ONLY when PIN_LOGIN env var is unset.
// Never persists to disk; overridden immediately whenever PIN_LOGIN is configured.
let claimedPreviewPinHash: { salt: string; hash: string } | null = null;

function sha256Hex(value: string): string {
  return crypto.createHash("sha256").update(value).digest("hex");
}

function timingSafeEqualString(a: string, b: string): boolean {
  const hashA = crypto.createHash("sha256").update(a).digest();
  const hashB = crypto.createHash("sha256").update(b).digest();
  const sameLen = a.length === b.length;
  return crypto.timingSafeEqual(hashA, hashB) && sameLen;
}

function hashPinScrypt(pin: string, salt?: string): { salt: string; hash: string } {
  const useSalt = salt ?? crypto.randomBytes(16).toString("hex");
  const hash = crypto.scryptSync(pin, useSalt, 64).toString("hex");
  return { salt: useSalt, hash };
}

function verifyClaimedPin(pin: string, stored: { salt: string; hash: string }): boolean {
  const candidate = crypto.scryptSync(pin, stored.salt, 64);
  const expected = Buffer.from(stored.hash, "hex");
  if (candidate.length !== expected.length) return false;
  return crypto.timingSafeEqual(candidate, expected);
}

function generateOpaqueToken(): string {
  return crypto.randomBytes(32).toString("base64url");
}

function maskIdentifier(value: string | undefined): string | null {
  const trimmed = value?.trim();
  if (!trimmed) return null;
  if (trimmed.length <= 4) return "••••";
  return `${"•".repeat(Math.min(8, trimmed.length - 4))}${trimmed.slice(-4)}`;
}

function normalizePhone(input: unknown): string | null {
  if (typeof input !== "string") return null;
  const digits = input.replace(/\D/g, "");
  return digits.length >= 7 && digits.length <= 15 ? digits : null;
}

function cleanText(input: unknown): string {
  return typeof input === "string" ? input.trim() : "";
}

function isEnvPinConfigured(): boolean {
  return Boolean(process.env.PIN_LOGIN?.trim());
}

function isSetupRequired(): boolean {
  return !isEnvPinConfigured() && claimedPreviewPinHash === null;
}

function getClientAttemptKey(req: Request): string {
  const ip = req.ip || req.socket.remoteAddress || "local";
  return sha256Hex(`pin:${ip}`);
}

function getBearerToken(req: Request): string | null {
  const header = req.headers.authorization;
  if (!header || !header.toLowerCase().startsWith("bearer ")) return null;
  const token = header.slice(7).trim();
  return token.length >= 16 ? token : null;
}

function requireAuth(
  req: Request,
  res: Response,
  next: NextFunction
): void {
  const token = getBearerToken(req);
  if (!token) {
    res.status(401).json({
      ok: false,
      error: { code: "UNAUTHORIZED", message: "Authentication required." },
    });
    return;
  }

  const tokenHash = sha256Hex(token);
  const session = sessions.get(tokenHash);
  if (!session || session.revokedAt !== null || session.expiresAt <= Date.now()) {
    res.status(401).json({
      ok: false,
      error: { code: "SESSION_EXPIRED", message: "Session has expired. Please log in again." },
    });
    return;
  }

  res.locals.session = session;
  next();
}

function ensureConversation(phone: string, displayName?: string): {
  contact: ContactRecord;
  conversation: ConversationRecord;
} {
  const waId = phone.replace(/\D/g, "");
  const nowIso = new Date().toISOString();

  let contact = contactsByWaId.get(waId);
  if (!contact) {
    contact = {
      id: crypto.randomUUID(),
      phone_number: waId,
      wa_id: waId,
      display_name: displayName?.trim() || `+${waId}`,
      created_at: nowIso,
      updated_at: nowIso,
    };
    contactsByWaId.set(waId, contact);
    contactsById.set(contact.id, contact);
  } else if (displayName?.trim() && contact.display_name !== displayName.trim()) {
    contact.display_name = displayName.trim();
    contact.updated_at = nowIso;
  }

  let conversation = conversationsByContactId.get(contact.id);
  if (!conversation) {
    conversation = {
      id: crypto.randomUUID(),
      contact_id: contact.id,
      last_message_at: null,
      last_message_preview: "",
      last_message_direction: null,
      last_message_status: null,
      unread_count: 0,
      updated_at: nowIso,
    };
    conversationsByContactId.set(contact.id, conversation);
    conversationsById.set(conversation.id, conversation);
    messagesByConversation.set(conversation.id, []);
  }

  return { contact, conversation };
}

function saveMessage(record: MessageRecord, preview: string): void {
  const list = messagesByConversation.get(record.conversation_id) ?? [];
  list.push(record);
  messagesByConversation.set(record.conversation_id, list);

  if (record.wamid) messagesByWamid.set(record.wamid, record);
  if (record.client_request_id) messagesByClientReqId.set(record.client_request_id, record);

  const conv = conversationsById.get(record.conversation_id);
  if (conv) {
    conv.last_message_at = record.created_at;
    conv.last_message_preview = preview.slice(0, 120);
    conv.last_message_direction = record.direction;
    conv.last_message_status = record.message_status;
    conv.updated_at = record.created_at;
    if (record.direction === "inbound") {
      conv.unread_count += 1;
    }
  }
}

function getMetaConfig() {
  const accessToken = process.env.WHATSAPP_ACCESS_TOKEN?.trim();
  const phoneNumberId = process.env.WHATSAPP_PHONE_NUMBER_ID?.trim();
  const apiVersion = process.env.WHATSAPP_API_VERSION?.trim() || "v22.0";
  if (!accessToken || !phoneNumberId) return null;
  return { accessToken, phoneNumberId, apiVersion };
}

async function callMetaMessagesApi(
  config: { accessToken: string; phoneNumberId: string; apiVersion: string },
  payload: Record<string, unknown>
): Promise<{
  ok: boolean;
  status: number;
  wamid?: string;
  errorMessage?: string;
}> {
  const endpoint = `https://graph.facebook.com/${config.apiVersion}/${config.phoneNumberId}/messages`;
  const resp = await fetch(endpoint, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${config.accessToken}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(payload),
  });

  let data: Record<string, unknown> = {};
  try {
    data = (await resp.json()) as Record<string, unknown>;
  } catch {
    data = {};
  }

  if (!resp.ok) {
    const errObj = data.error as Record<string, unknown> | undefined;
    const message =
      typeof errObj?.message === "string"
        ? errObj.message
        : `WhatsApp Cloud API returned HTTP ${resp.status}.`;
    return { ok: false, status: resp.status, errorMessage: message };
  }

  const msgs = Array.isArray(data.messages) ? data.messages : [];
  const first = msgs[0] as Record<string, unknown> | undefined;
  return {
    ok: true,
    status: resp.status,
    wamid: typeof first?.id === "string" ? first.id : undefined,
  };
}

function parseInboundMessage(msg: Record<string, unknown>) {
  const msgType = typeof msg.type === "string" ? msg.type : "unknown";

  if (msgType === "text") {
    const body =
      typeof (msg.text as Record<string, unknown>)?.body === "string"
        ? ((msg.text as Record<string, unknown>).body as string)
        : "";
    return {
      type: "text",
      content: { body },
      preview: body,
      interactiveResponse: null,
      flowResponse: null,
    };
  }

  if (msgType === "interactive") {
    const interactive = (msg.interactive as Record<string, unknown>) ?? {};
    const subType = typeof interactive.type === "string" ? interactive.type : "interactive";

    if (subType === "button_reply") {
      const reply = (interactive.button_reply as Record<string, unknown>) ?? {};
      const title = typeof reply.title === "string" ? reply.title : "Button reply";
      return {
        type: "button_reply",
        content: { body: title, button_id: reply.id ?? null, title },
        preview: title,
        interactiveResponse: { type: "button_reply", id: reply.id ?? null, title },
        flowResponse: null,
      };
    }

    if (subType === "list_reply") {
      const reply = (interactive.list_reply as Record<string, unknown>) ?? {};
      const title = typeof reply.title === "string" ? reply.title : "List reply";
      return {
        type: "list_reply",
        content: { body: title, row_id: reply.id ?? null, title, description: reply.description ?? null },
        preview: title,
        interactiveResponse: {
          type: "list_reply",
          id: reply.id ?? null,
          title,
          description: reply.description ?? null,
        },
        flowResponse: null,
      };
    }

    if (subType === "nfm_reply") {
      const nfm = (interactive.nfm_reply as Record<string, unknown>) ?? {};
      const rawJson = typeof nfm.response_json === "string" ? nfm.response_json : "{}";
      let parsed: Record<string, unknown> = {};
      try {
        parsed = JSON.parse(rawJson) as Record<string, unknown>;
      } catch {
        parsed = { raw: rawJson };
      }
      const context = (msg.context as Record<string, unknown>) ?? {};
      const bodyLabel = typeof nfm.body === "string" ? nfm.body : "Flow response submitted";

      return {
        type: "flow_response",
        content: { body: bodyLabel, name: nfm.name ?? "flow", original_wamid: context.id ?? null },
        preview: `Flow response: ${bodyLabel}`,
        interactiveResponse: null,
        flowResponse: {
          flow_token: typeof parsed.flow_token === "string" ? parsed.flow_token : null,
          name: typeof nfm.name === "string" ? nfm.name : "flow",
          response_json: parsed,
          original_message_wamid: typeof context.id === "string" ? context.id : null,
        },
      };
    }
  }

  return {
    type: msgType,
    content: { body: `[${msgType} message]` },
    preview: `[${msgType}]`,
    interactiveResponse: null,
    flowResponse: null,
  };
}

function createServerApp() {
  const app = express();
  app.disable("x-powered-by");

  // Capture raw body specifically for Meta X-Hub-Signature-256 verification
  app.use(
    express.json({
      limit: "256kb",
      verify: (req: Request, _res: Response, buf: Buffer) => {
        if (req.originalUrl.startsWith("/api/wa-webhook")) {
          (req as Request & { rawBody?: Buffer }).rawBody = buf;
        }
      },
    })
  );

  // Security headers for API responses
  app.use("/api", (_req, res, next) => {
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("X-Content-Type-Options", "nosniff");
    next();
  });

  // Public bootstrap check so Login page knows if preview PIN setup is required
  app.get("/api/wa-login", (_req, res) => {
    res.json({
      ok: true,
      backend_mode: "preview_server",
      setup_required: isSetupRequired(),
      pin_env_configured: isEnvPinConfigured(),
    });
  });

  // First-run PIN setup (strictly disabled once claimed OR when PIN_LOGIN env var is configured)
  app.post("/api/wa-setup-pin", (req, res) => {
    if (isEnvPinConfigured()) {
      res.status(409).json({
        ok: false,
        error: { code: "PIN_ALREADY_SET", message: "PIN_LOGIN is already configured via environment secrets." },
      });
      return;
    }
    if (claimedPreviewPinHash !== null) {
      res.status(409).json({
        ok: false,
        error: { code: "SETUP_LOCKED", message: "Preview PIN has already been configured." },
      });
      return;
    }

    const pin = typeof req.body?.pin === "string" ? req.body.pin.trim() : "";
    if (pin.length < 4 || pin.length > 32) {
      res.status(400).json({
        ok: false,
        error: { code: "INVALID_PIN_LENGTH", message: "Choose a PIN between 4 and 32 characters." },
      });
      return;
    }

    claimedPreviewPinHash = hashPinScrypt(pin);
    const rawToken = generateOpaqueToken();
    const tokenHash = sha256Hex(rawToken);
    const expiresAt = Date.now() + SESSION_TTL_HOURS * 60 * 60 * 1000;

    sessions.set(tokenHash, {
      id: crypto.randomUUID(),
      tokenHash,
      expiresAt,
      revokedAt: null,
    });

    res.status(201).json({
      ok: true,
      session_token: rawToken,
      expires_at: new Date(expiresAt).toISOString(),
    });
  });

  // POST /api/wa-login
  app.post("/api/wa-login", (req, res) => {
    if (isSetupRequired()) {
      res.status(409).json({
        ok: false,
        error: { code: "SETUP_REQUIRED", message: "Set an initial access PIN before signing in." },
      });
      return;
    }

    const pin = typeof req.body?.pin === "string" ? req.body.pin : "";
    if (!pin) {
      res.status(400).json({
        ok: false,
        error: { code: "PIN_REQUIRED", message: "Enter your PIN to continue." },
      });
      return;
    }

    const key = getClientAttemptKey(req);
    const now = Date.now();
    const attempt = attempts.get(key);

    if (attempt?.lockedUntil && attempt.lockedUntil > now) {
      const retryAfterSec = Math.ceil((attempt.lockedUntil - now) / 1000);
      res.status(429).json({
        ok: false,
        error: {
          code: "RATE_LIMITED",
          message: `Too many failed attempts. Try again in ${Math.ceil(retryAfterSec / 60)} min.`,
        },
        retry_after_seconds: retryAfterSec,
      });
      return;
    }

    const envPin = process.env.PIN_LOGIN?.trim();
    const isValid = envPin
      ? timingSafeEqualString(pin, envPin)
      : claimedPreviewPinHash !== null && verifyClaimedPin(pin, claimedPreviewPinHash);

    if (!isValid) {
      const windowExpired = !attempt || now - attempt.windowStartedAt > WINDOW_MS;
      const failedCount = windowExpired ? 1 : attempt.failedCount + 1;
      const windowStartedAt = windowExpired ? now : attempt.windowStartedAt;
      const lockedUntil = failedCount >= MAX_FAILED_ATTEMPTS ? now + LOCKOUT_MS : null;

      attempts.set(key, { failedCount, windowStartedAt, lockedUntil });

      if (lockedUntil) {
        res.status(429).json({
          ok: false,
          error: {
            code: "RATE_LIMITED",
            message: "Too many failed attempts. Login is temporarily locked for 15 minutes.",
          },
          retry_after_seconds: Math.ceil(LOCKOUT_MS / 1000),
        });
        return;
      }

      const remaining = Math.max(0, MAX_FAILED_ATTEMPTS - failedCount);
      res.status(401).json({
        ok: false,
        error: {
          code: "INVALID_PIN",
          message: `Incorrect PIN. ${remaining} attempt${remaining === 1 ? "" : "s"} remaining before lockout.`,
        },
      });
      return;
    }

    attempts.delete(key);

    const rawToken = generateOpaqueToken();
    const tokenHash = sha256Hex(rawToken);
    const expiresAt = now + SESSION_TTL_HOURS * 60 * 60 * 1000;

    sessions.set(tokenHash, {
      id: crypto.randomUUID(),
      tokenHash,
      expiresAt,
      revokedAt: null,
    });

    res.json({
      ok: true,
      session_token: rawToken,
      expires_at: new Date(expiresAt).toISOString(),
    });
  });

  app.get("/api/wa-session", requireAuth, (_req, res) => {
    const session = res.locals.session as SessionRecord;
    res.json({
      ok: true,
      authenticated: true,
      expires_at: new Date(session.expiresAt).toISOString(),
    });
  });

  app.post("/api/wa-logout", requireAuth, (_req, res) => {
    const session = res.locals.session as SessionRecord;
    session.revokedAt = Date.now();
    sessions.delete(session.tokenHash);
    res.json({ ok: true, revoked: true });
  });

  app.get("/api/wa-settings", requireAuth, (_req, res) => {
    const accessTokenSet = Boolean(process.env.WHATSAPP_ACCESS_TOKEN?.trim());
    const appSecretSet = Boolean(process.env.WHATSAPP_APP_SECRET?.trim());
    const verifyTokenSet = Boolean(process.env.WHATSAPP_VERIFY_TOKEN?.trim());
    const phoneNumberId = process.env.WHATSAPP_PHONE_NUMBER_ID?.trim();
    const wabaId = process.env.WHATSAPP_BUSINESS_ACCOUNT_ID?.trim();
    const apiVersion = process.env.WHATSAPP_API_VERSION?.trim() || "v22.0";

    res.json({
      ok: true,
      backend_mode: "preview_server",
      whatsapp_connected: Boolean(accessTokenSet && phoneNumberId),
      phone_number_id_masked: maskIdentifier(phoneNumberId),
      waba_id_masked: maskIdentifier(wabaId),
      api_version: apiVersion,
      webhook_configured: Boolean(appSecretSet && verifyTokenSet),
      verify_token_configured: verifyTokenSet,
      app_secret_configured: appSecretSet,
      access_token_configured: accessTokenSet,
      api_healthy: true,
      database_healthy: true,
      last_webhook_at: lastWebhookAt,
      webhook_event_count: webhookEventCount,
    });
  });

  // Public Meta Webhook verification (GET)
  app.get("/api/wa-webhook", (req, res) => {
    const verifyToken = process.env.WHATSAPP_VERIFY_TOKEN?.trim();
    if (!verifyToken) {
      res.status(503).send("WHATSAPP_VERIFY_TOKEN is not configured.");
      return;
    }
    const mode = String(req.query["hub.mode"] ?? "");
    const token = String(req.query["hub.verify_token"] ?? "");
    const challenge = String(req.query["hub.challenge"] ?? "");

    if (mode !== "subscribe" || !timingSafeEqualString(token, verifyToken) || !challenge) {
      res.status(403).send("Verification failed.");
      return;
    }

    res.status(200).type("text/plain").send(challenge);
  });

  // Public Meta Webhook event receiver (POST) with HMAC-SHA256 validation
  app.post("/api/wa-webhook", (req, res) => {
    const appSecret = process.env.WHATSAPP_APP_SECRET?.trim();
    if (!appSecret) {
      res.status(503).send("WHATSAPP_APP_SECRET is not configured.");
      return;
    }

    const rawBody = (req as Request & { rawBody?: Buffer }).rawBody;
    const signatureHeader = req.headers["x-hub-signature-256"];
    if (!rawBody || typeof signatureHeader !== "string" || !signatureHeader.startsWith("sha256=")) {
      res.status(401).send("Invalid signature.");
      return;
    }

    const expected = `sha256=${crypto.createHmac("sha256", appSecret).update(rawBody).digest("hex")}`;
    if (!timingSafeEqualString(signatureHeader.trim().toLowerCase(), expected.toLowerCase())) {
      res.status(401).send("Invalid signature.");
      return;
    }

    const payload = (req.body ?? {}) as Record<string, unknown>;
    const entries = Array.isArray(payload.entry) ? payload.entry : [];

    for (const rawEntry of entries) {
      const entry = rawEntry as Record<string, unknown>;
      const changes = Array.isArray(entry.changes) ? entry.changes : [];

      for (const rawChange of changes) {
        const value = ((rawChange as Record<string, unknown>).value as Record<string, unknown>) ?? {};
        const contacts = Array.isArray(value.contacts) ? value.contacts : [];
        const contactNames = new Map<string, string>();
        for (const c of contacts) {
          const item = c as Record<string, unknown>;
          const waId = typeof item.wa_id === "string" ? item.wa_id : "";
          const name = (item.profile as Record<string, unknown>)?.name;
          if (waId && typeof name === "string") contactNames.set(waId, name);
        }

        const inbound = Array.isArray(value.messages) ? value.messages : [];
        for (const rawMsg of inbound) {
          const msg = rawMsg as Record<string, unknown>;
          const wamid = typeof msg.id === "string" ? msg.id : "";
          const eventKey = wamid ? `msg:${wamid}` : `msg:${sha256Hex(JSON.stringify(msg))}`;
          if (webhookEventKeys.has(eventKey)) continue;
          webhookEventKeys.add(eventKey);
          webhookEventCount += 1;
          lastWebhookAt = new Date().toISOString();

          const from = typeof msg.from === "string" ? msg.from : "";
          if (!from) continue;

          const { conversation } = ensureConversation(from, contactNames.get(from));
          const parsed = parseInboundMessage(msg);
          const tsSec = Number(msg.timestamp ?? "0");
          const createdAt =
            Number.isFinite(tsSec) && tsSec > 0
              ? new Date(tsSec * 1000).toISOString()
              : new Date().toISOString();

          saveMessage(
            {
              id: crypto.randomUUID(),
              conversation_id: conversation.id,
              wamid: wamid || null,
              client_request_id: null,
              direction: "inbound",
              message_type: parsed.type,
              message_content: parsed.content,
              message_status: "delivered",
              interactive_response: parsed.interactiveResponse,
              flow_response: parsed.flowResponse,
              error_message: null,
              created_at: createdAt,
              updated_at: createdAt,
            },
            parsed.preview
          );
        }

        const statuses = Array.isArray(value.statuses) ? value.statuses : [];
        for (const rawSt of statuses) {
          const st = rawSt as Record<string, unknown>;
          const wamid = typeof st.id === "string" ? st.id : "";
          const nextStatus = typeof st.status === "string" ? (st.status.toLowerCase() as MessageStatus) : null;
          const ts = String(st.timestamp ?? "");
          const eventKey = `status:${wamid}:${nextStatus}:${ts}`;
          if (webhookEventKeys.has(eventKey)) continue;
          webhookEventKeys.add(eventKey);
          webhookEventCount += 1;
          lastWebhookAt = new Date().toISOString();

          if (!wamid || !nextStatus || !(nextStatus in STATUS_RANK)) continue;
          const existing = messagesByWamid.get(wamid);
          if (!existing) continue;

          if (nextStatus === "failed" || STATUS_RANK[nextStatus] >= STATUS_RANK[existing.message_status]) {
            existing.message_status = nextStatus;
            existing.updated_at = new Date().toISOString();
            const conv = conversationsById.get(existing.conversation_id);
            if (conv && conv.last_message_direction === "outbound") {
              conv.last_message_status = nextStatus;
            }
          }
        }
      }
    }

    res.json({ ok: true });
  });

  app.get("/api/wa-get-conversations", requireAuth, (req, res) => {
    const q = String(req.query.q ?? "").trim().toLowerCase();
    const list = Array.from(conversationsById.values())
      .map((conv) => {
        const contact = contactsById.get(conv.contact_id);
        return {
          id: conv.id,
          contact_id: conv.contact_id,
          contact_name: contact?.display_name ?? "Unknown",
          phone_number: contact?.phone_number ?? "",
          wa_id: contact?.wa_id ?? "",
          last_message_at: conv.last_message_at,
          last_message_preview: conv.last_message_preview,
          last_message_direction: conv.last_message_direction,
          last_message_status: conv.last_message_status,
          unread_count: conv.unread_count,
        };
      })
      .filter((item) => {
        if (!q) return true;
        return (
          item.contact_name.toLowerCase().includes(q) ||
          item.phone_number.includes(q) ||
          item.last_message_preview.toLowerCase().includes(q)
        );
      })
      .sort((a, b) => {
        const ta = a.last_message_at ? new Date(a.last_message_at).getTime() : 0;
        const tb = b.last_message_at ? new Date(b.last_message_at).getTime() : 0;
        return tb - ta;
      });

    res.json({ ok: true, conversations: list });
  });

  app.get("/api/wa-get-messages", requireAuth, (req, res) => {
    const conversationId = String(req.query.conversation_id ?? "").trim();
    const markRead = req.query.mark_read !== "false";

    if (!conversationId) {
      res.status(400).json({
        ok: false,
        error: { code: "INVALID_REQUEST", message: "conversation_id is required." },
      });
      return;
    }

    const conv = conversationsById.get(conversationId);
    if (!conv) {
      res.status(404).json({
        ok: false,
        error: { code: "NOT_FOUND", message: "Conversation not found." },
      });
      return;
    }

    if (markRead) conv.unread_count = 0;
    const contact = contactsById.get(conv.contact_id);
    const msgs = messagesByConversation.get(conversationId) ?? [];

    res.json({
      ok: true,
      conversation: {
        id: conv.id,
        contact_name: contact?.display_name ?? "Unknown",
        phone_number: contact?.phone_number ?? "",
        wa_id: contact?.wa_id ?? "",
      },
      messages: msgs,
    });
  });

  async function handleOutboundSend(
    res: Response,
    params: {
      to: string;
      messageType: "text" | "interactive_buttons" | "interactive_list" | "flow";
      content: Record<string, unknown>;
      preview: string;
      metaPayload: Record<string, unknown>;
      clientRequestId?: string;
    }
  ) {
    if (params.clientRequestId && messagesByClientReqId.has(params.clientRequestId)) {
      res.json({
        ok: true,
        duplicate: true,
        message: messagesByClientReqId.get(params.clientRequestId),
      });
      return;
    }

    const metaConfig = getMetaConfig();
    if (!metaConfig) {
      res.status(503).json({
        ok: false,
        error: {
          code: "WHATSAPP_NOT_CONFIGURED",
          message:
            "WhatsApp Cloud API credentials are not set. Configure WHATSAPP_ACCESS_TOKEN and WHATSAPP_PHONE_NUMBER_ID in server secrets (or Supabase Edge Function Secrets).",
        },
      });
      return;
    }

    const { conversation } = ensureConversation(params.to);
    const result = await callMetaMessagesApi(metaConfig, params.metaPayload);
    const nowIso = new Date().toISOString();
    const status: MessageStatus = result.ok ? "accepted" : "failed";

    const record: MessageRecord = {
      id: crypto.randomUUID(),
      conversation_id: conversation.id,
      wamid: result.wamid ?? null,
      client_request_id: params.clientRequestId ?? null,
      direction: "outbound",
      message_type: params.messageType,
      message_content: params.content,
      message_status: status,
      interactive_response: null,
      flow_response: null,
      error_message: result.errorMessage ?? null,
      created_at: nowIso,
      updated_at: nowIso,
    };

    saveMessage(record, params.preview);

    if (!result.ok) {
      res.status(result.status >= 400 && result.status < 600 ? result.status : 502).json({
        ok: false,
        error: {
          code: "META_API_ERROR",
          message: result.errorMessage ?? "WhatsApp Cloud API rejected the request.",
        },
        message: record,
      });
      return;
    }

    res.json({
      ok: true,
      wamid: record.wamid,
      status: "accepted",
      conversation_id: conversation.id,
      message: record,
    });
  }

  app.post("/api/wa-send-message", requireAuth, async (req, res) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const to = normalizePhone(body.to);
    const text = cleanText(body.body ?? body.text);
    const previewUrl = Boolean(body.preview_url);
    const clientRequestId = cleanText(body.client_request_id) || undefined;

    if (!to) {
      res.status(400).json({ ok: false, error: { code: "VALIDATION_ERROR", message: "Enter a valid phone number (7-15 digits)." } });
      return;
    }
    if (!text || text.length > 4096) {
      res.status(400).json({ ok: false, error: { code: "VALIDATION_ERROR", message: "Message body must be between 1 and 4,096 characters." } });
      return;
    }

    await handleOutboundSend(res, {
      to,
      messageType: "text",
      content: { body: text, preview_url: previewUrl },
      preview: text,
      clientRequestId,
      metaPayload: {
        messaging_product: "whatsapp",
        recipient_type: "individual",
        to,
        type: "text",
        text: { preview_url: previewUrl, body: text },
      },
    });
  });

  app.post("/api/wa-send-interactive", requireAuth, async (req, res) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const to = normalizePhone(body.to);
    const kind = body.interactive_type === "list" ? "list" : "button";
    const bodyText = cleanText(body.body);
    const headerText = cleanText(body.header);
    const footerText = cleanText(body.footer);
    const clientRequestId = cleanText(body.client_request_id) || undefined;

    if (!to) {
      res.status(400).json({ ok: false, error: { code: "VALIDATION_ERROR", message: "Enter a valid phone number (7-15 digits)." } });
      return;
    }
    if (headerText.length > 60 || footerText.length > 60) {
      res.status(400).json({ ok: false, error: { code: "VALIDATION_ERROR", message: "Header and footer cannot exceed 60 characters." } });
      return;
    }

    if (kind === "button") {
      if (!bodyText || bodyText.length > 1024) {
        res.status(400).json({ ok: false, error: { code: "VALIDATION_ERROR", message: "Body must be 1 to 1,024 characters." } });
        return;
      }
      const rawButtons = Array.isArray(body.buttons) ? body.buttons : [];
      if (rawButtons.length < 1 || rawButtons.length > 3) {
        res.status(400).json({ ok: false, error: { code: "VALIDATION_ERROR", message: "Provide 1 to 3 reply buttons." } });
        return;
      }
      const seen = new Set<string>();
      const buttons = [];
      for (const b of rawButtons) {
        const id = cleanText((b as Record<string, unknown>)?.id);
        const title = cleanText((b as Record<string, unknown>)?.title);
        if (!id || id.length > 256 || seen.has(id) || !title || title.length > 20) {
          res.status(400).json({ ok: false, error: { code: "VALIDATION_ERROR", message: "Each button needs a unique ID (max 256) and title (max 20)." } });
          return;
        }
        seen.add(id);
        buttons.push({ type: "reply", reply: { id, title } });
      }
      const interactive: Record<string, unknown> = {
        type: "button",
        body: { text: bodyText },
        action: { buttons },
      };
      if (headerText) interactive.header = { type: "text", text: headerText };
      if (footerText) interactive.footer = { text: footerText };

      await handleOutboundSend(res, {
        to,
        messageType: "interactive_buttons",
        content: interactive,
        preview: bodyText,
        clientRequestId,
        metaPayload: { messaging_product: "whatsapp", recipient_type: "individual", to, type: "interactive", interactive },
      });
      return;
    }

    const buttonText = cleanText(body.button_text);
    const rawSections = Array.isArray(body.sections) ? body.sections : [];
    if (!bodyText || bodyText.length > 4096 || !buttonText || buttonText.length > 20 || rawSections.length < 1 || rawSections.length > 10) {
      res.status(400).json({ ok: false, error: { code: "VALIDATION_ERROR", message: "Invalid list message fields or limits exceeded." } });
      return;
    }
    let totalRows = 0;
    const seenIds = new Set<string>();
    const sections = [];
    for (const s of rawSections) {
      const sr = s as Record<string, unknown>;
      const title = cleanText(sr.title);
      const rawRows = Array.isArray(sr.rows) ? sr.rows : [];
      if (title.length > 24 || rawRows.length < 1) {
        res.status(400).json({ ok: false, error: { code: "VALIDATION_ERROR", message: "Each section needs at least 1 row and title <= 24 chars." } });
        return;
      }
      const rows = [];
      for (const r of rawRows) {
        totalRows += 1;
        const rr = r as Record<string, unknown>;
        const id = cleanText(rr.id);
        const rTitle = cleanText(rr.title);
        const desc = cleanText(rr.description);
        if (!id || id.length > 200 || seenIds.has(id) || !rTitle || rTitle.length > 24 || desc.length > 72) {
          res.status(400).json({ ok: false, error: { code: "VALIDATION_ERROR", message: "Check row ID (unique, <=200), title (<=24), and description (<=72)." } });
          return;
        }
        seenIds.add(id);
        rows.push(desc ? { id, title: rTitle, description: desc } : { id, title: rTitle });
      }
      sections.push(title ? { title, rows } : { rows });
    }
    if (totalRows > 10) {
      res.status(400).json({ ok: false, error: { code: "VALIDATION_ERROR", message: "List messages allow at most 10 rows total." } });
      return;
    }
    const interactive: Record<string, unknown> = {
      type: "list",
      body: { text: bodyText },
      action: { button: buttonText, sections },
    };
    if (headerText) interactive.header = { type: "text", text: headerText };
    if (footerText) interactive.footer = { text: footerText };

    await handleOutboundSend(res, {
      to,
      messageType: "interactive_list",
      content: interactive,
      preview: bodyText,
      clientRequestId,
      metaPayload: { messaging_product: "whatsapp", recipient_type: "individual", to, type: "interactive", interactive },
    });
  });

  app.post("/api/wa-send-flow", requireAuth, async (req, res) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const to = normalizePhone(body.to);
    const bodyText = cleanText(body.body);
    const headerText = cleanText(body.header);
    const footerText = cleanText(body.footer);
    const flowId = cleanText(body.flow_id);
    const flowCta = cleanText(body.flow_cta);
    const flowToken = cleanText(body.flow_token) || crypto.randomUUID();
    const flowAction = body.flow_action === "data_exchange" ? "data_exchange" : "navigate";
    const mode = body.mode === "draft" ? "draft" : "published";
    const screen = cleanText(body.screen);
    const clientRequestId = cleanText(body.client_request_id) || undefined;

    if (!to || !bodyText || bodyText.length > 1024 || !flowId || !flowCta || flowCta.length > 20) {
      res.status(400).json({ ok: false, error: { code: "VALIDATION_ERROR", message: "Verify recipient phone, body (<=1024), Flow ID, and CTA text (<=20)." } });
      return;
    }

    const parameters: Record<string, unknown> = {
      flow_message_version: "3",
      flow_token: flowToken,
      flow_id: flowId,
      flow_cta: flowCta,
      flow_action: flowAction,
      mode,
    };

    if (flowAction === "navigate") {
      const actionPayload: Record<string, unknown> = {};
      if (screen) actionPayload.screen = screen;
      if (body.data && typeof body.data === "object" && !Array.isArray(body.data)) {
        actionPayload.data = body.data;
      }
      if (Object.keys(actionPayload).length > 0) parameters.flow_action_payload = actionPayload;
    }

    const interactive: Record<string, unknown> = {
      type: "flow",
      body: { text: bodyText },
      action: { name: "flow", parameters },
    };
    if (headerText) interactive.header = { type: "text", text: headerText };
    if (footerText) interactive.footer = { text: footerText };

    await handleOutboundSend(res, {
      to,
      messageType: "flow",
      content: interactive,
      preview: `${flowCta}: ${bodyText}`,
      clientRequestId,
      metaPayload: { messaging_product: "whatsapp", recipient_type: "individual", to, type: "interactive", interactive },
    });
  });

  return app;
}

async function startServer() {
  const app = createServerApp();
  const isProd = process.env.NODE_ENV === "production";

  if (!isProd) {
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, "dist");
    if (fs.existsSync(distDir)) {
      app.use(express.static(distDir));
      app.get("*", (req, res) => {
        if (req.path.startsWith("/api/")) {
          res.status(404).json({ ok: false, error: { code: "NOT_FOUND", message: "API route not found." } });
          return;
        }
        res.sendFile(path.join(distDir, "index.html"));
      });
    }
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`CloudChat server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error("Failed to start server:", err);
  process.exit(1);
});
