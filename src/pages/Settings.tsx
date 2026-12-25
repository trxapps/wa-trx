import {
  CheckCircle2,
  Copy,
  LogOut,
  RefreshCw,
  ShieldCheck,
  XCircle,
} from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { getWebhookDisplayUrl } from "../services/api";
import { fetchSettingsStatus } from "../services/auth";
import type { SettingsStatus } from "../types/auth";

interface SettingsProps {
  token: string;
  sessionExpiresAt: string;
  onLogout: () => Promise<void>;
  onUnauthorized: () => void;
}

function StatusValue({ ok, trueLabel, falseLabel }: { ok: boolean; trueLabel: string; falseLabel: string }) {
  return (
    <span
      className={`inline-flex items-center gap-1.5 text-sm font-medium ${
        ok ? "text-[#065f46]" : "text-[#54656f]"
      }`}
    >
      {ok ? <CheckCircle2 className="h-4 w-4 text-[#008069]" /> : <XCircle className="h-4 w-4 text-[#8c9aa2]" />}
      {ok ? trueLabel : falseLabel}
    </span>
  );
}

export function Settings({ token, sessionExpiresAt, onLogout, onUnauthorized }: SettingsProps) {
  const [status, setStatus] = useState<SettingsStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const webhookUrl = getWebhookDisplayUrl();

  const loadStatus = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await fetchSettingsStatus(token, onUnauthorized);
      setStatus(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not check configuration status.");
    } finally {
      setLoading(false);
    }
  }, [token, onUnauthorized]);

  useEffect(() => {
    void loadStatus();
  }, [loadStatus]);

  async function handleCopyWebhook() {
    try {
      await navigator.clipboard.writeText(webhookUrl);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  }

  return (
    <section className="flex flex-col h-full bg-[#f7f8f7]" aria-label="Settings">
      <header className="shrink-0 h-14 px-4 sm:px-6 bg-white border-b border-[#e1e6e3] flex items-center justify-between pt-safe">
        <h1 className="text-[19px] font-bold tracking-tight text-[#111b21] font-[var(--font-display)]">
          Settings
        </h1>
        <button
          type="button"
          onClick={() => void loadStatus()}
          disabled={loading}
          aria-label="Refresh connection status"
          className="min-h-[44px] px-3 rounded-xl text-sm font-medium text-[#006b57] hover:bg-[#e7f6f2] inline-flex items-center gap-1.5 disabled:opacity-50"
        >
          <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
          <span className="hidden sm:inline">Refresh</span>
        </button>
      </header>

      <div className="flex-1 overflow-y-auto px-4 sm:px-6 py-6">
        <div className="max-w-2xl mx-auto space-y-6">
          {error && (
            <p role="alert" className="text-sm text-[#b42318] bg-[#fef3f2] border border-[#fecdca] rounded-xl px-4 py-3">
              {error}
            </p>
          )}

          {/* Connection status */}
          <div className="bg-white rounded-2xl border border-[#e1e6e3] divide-y divide-[#eff2f0]">
            <div className="px-5 py-4 flex items-center justify-between gap-4">
              <div>
                <h2 className="text-sm font-semibold text-[#111b21]">WhatsApp Cloud API</h2>
                <p className="text-xs text-[#54656f] mt-0.5">
                  Requires server-side WHATSAPP_ACCESS_TOKEN and WHATSAPP_PHONE_NUMBER_ID
                </p>
              </div>
              <StatusValue
                ok={Boolean(status?.whatsapp_connected)}
                trueLabel="Configured"
                falseLabel="Not configured"
              />
            </div>

            <div className="px-5 py-4 flex items-center justify-between gap-4">
              <span className="text-sm text-[#54656f]">Phone Number ID</span>
              <span className="text-sm font-mono tabular-nums text-[#111b21]">
                {status?.phone_number_id_masked ?? "Not configured"}
              </span>
            </div>

            <div className="px-5 py-4 flex items-center justify-between gap-4">
              <span className="text-sm text-[#54656f]">Business Account ID</span>
              <span className="text-sm font-mono tabular-nums text-[#111b21]">
                {status?.waba_id_masked ?? "Not configured"}
              </span>
            </div>

            <div className="px-5 py-4 flex items-center justify-between gap-4">
              <span className="text-sm text-[#54656f]">Graph API version</span>
              <span className="text-sm font-mono text-[#111b21]">
                {status?.api_version ?? "v22.0"}
              </span>
            </div>

            <div className="px-5 py-4 flex items-center justify-between gap-4">
              <span className="text-sm text-[#54656f]">Backend runtime</span>
              <span className="text-sm text-[#111b21]">
                {status?.backend_mode === "supabase"
                  ? "Supabase Edge Functions"
                  : "Local Express Preview"}
              </span>
            </div>
          </div>

          {/* Webhook status */}
          <div className="bg-white rounded-2xl border border-[#e1e6e3] divide-y divide-[#eff2f0]">
            <div className="px-5 py-4 flex items-center justify-between gap-4">
              <div>
                <h2 className="text-sm font-semibold text-[#111b21]">Webhook verification & signing</h2>
                <p className="text-xs text-[#54656f] mt-0.5">
                  Requires WHATSAPP_VERIFY_TOKEN and WHATSAPP_APP_SECRET
                </p>
              </div>
              <StatusValue
                ok={Boolean(status?.webhook_configured)}
                trueLabel="Ready"
                falseLabel="Incomplete"
              />
            </div>

            <div className="px-5 py-4 space-y-2">
              <span className="block text-xs font-medium text-[#54656f]">Callback URL</span>
              <div className="flex items-center gap-2">
                <code className="flex-1 min-w-0 truncate px-3 py-2.5 rounded-xl bg-[#f4f6f5] border border-[#e1e6e3] text-xs font-mono text-[#111b21]">
                  {webhookUrl}
                </code>
                <button
                  type="button"
                  onClick={() => void handleCopyWebhook()}
                  className="shrink-0 min-h-[40px] px-3.5 rounded-xl border border-[#d5ddd9] bg-white text-xs font-medium text-[#111b21] hover:bg-[#f0f2f1] inline-flex items-center gap-1.5"
                >
                  <Copy className="h-3.5 w-3.5" />
                  <span>{copied ? "Copied" : "Copy"}</span>
                </button>
              </div>
              <p className="text-xs text-[#667781]">
                Subscribe to the <code className="font-mono text-[#111b21]">messages</code> webhook field in Meta App Dashboard.
              </p>
            </div>

            <div className="px-5 py-4 flex items-center justify-between gap-4">
              <span className="text-sm text-[#54656f]">API & database health</span>
              <StatusValue
                ok={Boolean(status?.api_healthy && status?.database_healthy)}
                trueLabel="Healthy"
                falseLabel="Unavailable"
              />
            </div>

            <div className="px-5 py-4 flex items-center justify-between gap-4">
              <span className="text-sm text-[#54656f]">Processed webhook events</span>
              <span className="text-sm font-mono tabular-nums text-[#111b21]">
                {status?.webhook_event_count ?? 0}
              </span>
            </div>
          </div>

          {/* Security summary */}
          <div className="bg-white rounded-2xl border border-[#e1e6e3] px-5 py-4 space-y-2.5">
            <div className="flex items-center gap-2 text-sm font-semibold text-[#111b21]">
              <ShieldCheck className="h-4 w-4 text-[#008069]" />
              <span>Security posture</span>
            </div>
            <ul className="text-sm text-[#54656f] space-y-1.5 leading-relaxed">
              <li>Secrets and access tokens remain strictly on the server.</li>
              <li>Session tokens stay in memory only and reset on browser reload.</li>
              <li>Webhook POST payloads verify X-Hub-Signature-256 against the raw body.</li>
              <li>
                Current session expires{" "}
                <span className="text-[#111b21] tabular-nums">
                  {new Date(sessionExpiresAt).toLocaleTimeString([], {
                    hour: "2-digit",
                    minute: "2-digit",
                  })}
                </span>
                .
              </li>
            </ul>
          </div>

          {/* Logout */}
          <div className="pb-6">
            <button
              type="button"
              onClick={() => void onLogout()}
              className="w-full min-h-[48px] rounded-xl border border-[#f0c7c3] bg-white hover:bg-[#fef3f2] text-[#b42318] text-sm font-semibold flex items-center justify-center gap-2 transition-colors"
            >
              <LogOut className="h-4 w-4" />
              <span>Log out</span>
            </button>
          </div>
        </div>
      </div>
    </section>
  );
}
