# CloudChat — Audit, Architecture, API Contracts & Deployment Runbook

## Phase 1 — Initial Repository Audit

- **Starting state**: Minimal React 19 + Vite 8 + TypeScript + Tailwind CSS v4 + Express scaffold (`src/App.tsx` empty placeholder, no Supabase config, no Edge Functions, no Vercel config).
- **Missing components added**:
  - Supabase PostgreSQL migration (`supabase/migrations/20261224000001_wa_schema.sql`)
  - Supabase Edge Functions (`supabase/functions/wa-*`) with shared crypto, auth, CORS, validation, and Meta Cloud API helpers
  - `supabase/config.toml` with `verify_jwt = false` (enforcing custom opaque bearer session checks inside each protected function and Meta HMAC verification inside `wa-webhook`)
  - Mobile-first WhatsApp Business UI (`Login`, `ChatList`, `ChatDetail`, `MessageComposer`, `Settings`)
  - Local Express preview server (`server.ts`) mirroring the exact Edge Function contracts when `VITE_SUPABASE_URL` is unset
  - Vercel SPA config (`vercel.json`) and `.env.example`

## Phase 2 — Architecture & Security Model

- **Authentication**: Single shared credential `PIN_LOGIN` (no Supabase Auth, no email/username/signup).
  - Constant-time SHA-256 comparison prevents timing leaks.
  - Persistent rate limiting and 15-minute lockout after 5 consecutive failed attempts (`wa_login_attempts`).
  - Opaque 256-bit cryptographically random bearer token returned once, held in React state memory only (never `localStorage` or `sessionStorage`).
  - PostgreSQL stores only the SHA-256 `token_hash` in `wa_sessions`.
  - Reloading the browser clears the in-memory token and requires PIN login again.
  - In local preview when `PIN_LOGIN` is unset, a one-time setup form claims an in-memory `scrypt` PIN hash and locks itself immediately. Configuring `PIN_LOGIN` always overrides it.
- **Database (`wa_` prefix, RLS enabled, zero public policies)**:
  - `wa_sessions` — hashed opaque bearer tokens, expiration, revocation.
  - `wa_login_attempts` — persistent failed PIN counters & lockout timestamps.
  - `wa_contacts` — normalized phone number, `wa_id`, display name, metadata.
  - `wa_conversations` — last message preview/direction/status/timestamp, unread count.
  - `wa_messages` — `wamid` (unique), `client_request_id` (unique idempotency key), direction, message type, JSONB content, status, `interactive_response`, `flow_response`.
  - `wa_webhook_events` — unique `event_key` for idempotent Meta webhook processing.
- **Realtime Signal Table (`public.wa_realtime_events`)**:
  - Enabled in `supabase_realtime` publication with read-only `SELECT` policy for `anon`/`authenticated`.
  - Contains **only** non-PII signals (`event_type`, `conversation_id`, `message_id`, `created_at`) emitted by `SECURITY DEFINER` triggers on `wa_messages` and `wa_conversations`.
  - Frontend subscribes via `@supabase/supabase-js` (with `persistSession: false`) and immediately refetches private message/conversation payloads through authenticated Edge Functions using the `PIN_LOGIN` bearer token.
- **Official Meta Graph API**:
  - Endpoint: `POST https://graph.facebook.com/{WHATSAPP_API_VERSION}/{WHATSAPP_PHONE_NUMBER_ID}/messages`
  - Default API version: `v22.0` (configurable via `WHATSAPP_API_VERSION`).
  - Outgoing statuses are recorded as `accepted` upon HTTP 200 and only advance to `sent`, `delivered`, `read`, or `failed` via signed `wa-webhook` notifications.
  - Supports text, interactive reply buttons (max 3, title max 20 chars), interactive list messages (max 10 sections, max 10 total rows), and published WhatsApp Flows (`flow_message_version: "3"`, `navigate` or `data_exchange`).
  - No `wa-flow-endpoint` is scaffolded since sending published `navigate` Flows requires no encrypted data-exchange endpoint.

## Edge Function Contracts

| Function | Method | Auth | Purpose |
| --- | --- | --- | --- |
| `wa-login` | `POST` | Public (rate-limited) | Verify `PIN_LOGIN`, return one-time opaque `session_token` & `expires_at` |
| `wa-session` | `GET` | Bearer session | Validate current session token |
| `wa-logout` | `POST` | Bearer session | Revoke current session hash |
| `wa-settings` | `GET` | Bearer session | Return masked Phone Number ID, WABA ID, API version, webhook & health status |
| `wa-webhook` | `GET` | `hub.verify_token` | Meta webhook subscription verification challenge |
| `wa-webhook` | `POST` | `X-Hub-Signature-256` | Validate raw-body HMAC, deduplicate, process messages/replies/`nfm_reply`/statuses |
| `wa-get-conversations` | `GET` | Bearer session | List/search conversations sorted by `last_message_at` |
| `wa-get-messages` | `GET` | Bearer session | Fetch messages for `conversation_id` and optionally reset unread count |
| `wa-send-message` | `POST` | Bearer session | Validate & send official text message |
| `wa-send-interactive` | `POST` | Bearer session | Validate & send reply button or list message |
| `wa-send-flow` | `POST` | Bearer session | Validate & send published WhatsApp Flow message |
| `wa-get-orders` | `GET` | Bearer session | List/search `public.trx_orders` with status & WhatsApp confirmation filters |
| `wa-send-order-confirmation` | `POST` | Bearer session | Send order confirmation via Buttons, Flow, or Text and sync `trx_orders` |
| `wa-media` | `GET` | Bearer session | Securely proxy WhatsApp Cloud API image bytes (`media_id`) with Meta host allowlist |
| `wa-flows` | `GET`, `POST` | Bearer session | List, create draft/published Flows, and publish Flows via Meta Graph API |

## Phase 4 — Verification Checklist (Execute with Meta Test Number)

1. Valid & invalid `PIN_LOGIN`, 5-attempt lockout (`HTTP 429`), browser reload clears session.
2. Unauthenticated requests to protected functions return `HTTP 401`.
3. `GET wa-webhook` succeeds with valid `hub.verify_token` and rejects mismatches with `HTTP 403`.
4. `POST wa-webhook` rejects missing/invalid `X-Hub-Signature-256` with `HTTP 401`.
5. Duplicate webhook events (`event_key`) are ignored idempotently.
6. Inbound text, `button_reply`, `list_reply`, and `nfm_reply` persist and render inside the conversation.
7. Outbound text, reply buttons, list, and Flow send requests record `accepted` status and update on `sent` / `delivered` / `read` / `failed` webhook statuses.

## Phase 5 — Deployment Order (Requires Approval Before Production)

1. Link project: `supabase link --project-ref axednjikcambzbkxyqpp`
2. Run migration: `supabase db push`
3. Add backend secrets directly in **Supabase Dashboard -> Project Settings -> Edge Functions -> Secrets** (or via `supabase secrets set KEY=VALUE --project-ref axednjikcambzbkxyqpp`) — do not use `.env` files for backend secrets:
   - `PIN_LOGIN`
   - `WHATSAPP_ACCESS_TOKEN`
   - `WHATSAPP_APP_SECRET`
   - `WHATSAPP_VERIFY_TOKEN`
   - `WHATSAPP_PHONE_NUMBER_ID`
   - `WHATSAPP_BUSINESS_ACCOUNT_ID`
   - `WHATSAPP_API_VERSION` (e.g., `v22.0`)
   - `ALLOWED_ORIGINS` (your Vercel domain + preview URL)
   (`SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` are injected automatically by Supabase Edge Functions.)
4. Deploy Edge Functions: `supabase functions deploy --project-ref axednjikcambzbkxyqpp --no-verify-jwt` (per `supabase/config.toml`)
5. Configure Meta App Dashboard webhook callback URL to `https://axednjikcambzbkxyqpp.supabase.co/functions/v1/wa-webhook` and subscribe to `messages`.
6. Deploy frontend to Vercel Preview using only `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY`.
7. Verify end-to-end with a Meta test number before approving Vercel Production deployment.
