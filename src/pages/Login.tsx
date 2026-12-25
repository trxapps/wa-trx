import { Eye, EyeOff, Lock } from "lucide-react";
import { useEffect, useState } from "react";
import { BrandMark } from "../components/ui/BrandMark";

interface LoginProps {
  setupRequired: boolean;
  authError: string | null;
  submitting: boolean;
  lockoutUntilMs: number | null;
  onSubmitPin: (pin: string) => Promise<boolean>;
  onSubmitInitialPin: (pin: string) => Promise<boolean>;
  onClearError: () => void;
}

export function Login({
  setupRequired,
  authError,
  submitting,
  lockoutUntilMs,
  onSubmitPin,
  onSubmitInitialPin,
  onClearError,
}: LoginProps) {
  const [pin, setPin] = useState("");
  const [confirmPin, setConfirmPin] = useState("");
  const [showPin, setShowPin] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);
  const [secondsLeft, setSecondsLeft] = useState(0);

  useEffect(() => {
    if (!lockoutUntilMs) {
      setSecondsLeft(0);
      return;
    }
    const tick = () => {
      const remaining = Math.max(0, Math.ceil((lockoutUntilMs - Date.now()) / 1000));
      setSecondsLeft(remaining);
    };
    tick();
    const timer = window.setInterval(tick, 1000);
    return () => window.clearInterval(timer);
  }, [lockoutUntilMs]);

  const isLocked = secondsLeft > 0;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setLocalError(null);

    if (setupRequired) {
      if (pin.trim().length < 4) {
        setLocalError("Choose a PIN with at least 4 characters.");
        return;
      }
      if (pin !== confirmPin) {
        setLocalError("PIN confirmation does not match.");
        return;
      }
      const ok = await onSubmitInitialPin(pin.trim());
      if (ok) {
        setPin("");
        setConfirmPin("");
      }
      return;
    }

    if (!pin) {
      setLocalError("Enter your access PIN.");
      return;
    }

    const ok = await onSubmitPin(pin);
    // Clear PIN from state immediately after submission completes on success
    if (ok) {
      setPin("");
    }
  }

  const displayError = localError || authError;

  return (
    <main className="min-h-[100dvh] bg-[#f0f2f1] flex flex-col items-center justify-center px-4 py-10">
      <div className="w-full max-w-[400px] bg-white rounded-3xl border border-[#e1e6e3] p-7 sm:p-8 shadow-[0_1px_3px_rgba(17,27,33,0.04)]">
        <div className="flex flex-col items-center text-center mb-7">
          <BrandMark size={52} className="mb-4" />
          <h1 className="text-[22px] font-bold tracking-tight text-[#111b21] font-[var(--font-display)]">
            CloudChat
          </h1>
          <p className="mt-1.5 text-sm text-[#54656f] max-w-[280px] leading-relaxed">
            {setupRequired
              ? "Set a temporary access PIN for this preview session."
              : "Enter your shared access PIN to open WhatsApp Business messages."}
          </p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4" autoComplete="off">
          <div className="space-y-1.5">
            <label htmlFor="pin-input" className="block text-sm font-medium text-[#111b21]">
              {setupRequired ? "Create access PIN" : "Access PIN"}
            </label>
            <div className="relative flex items-center">
              <input
                id="pin-input"
                type={showPin ? "text" : "password"}
                inputMode="text"
                autoComplete="off"
                autoFocus
                disabled={submitting || isLocked}
                value={pin}
                onChange={(e) => {
                  setPin(e.target.value);
                  setLocalError(null);
                  onClearError();
                }}
                placeholder={setupRequired ? "Minimum 4 characters" : "Enter PIN"}
                className="w-full min-h-[48px] pl-4 pr-12 rounded-xl border border-[#d5ddd9] bg-white text-[15px] tracking-wider text-[#111b21] placeholder:tracking-normal placeholder:text-[#7c8a92] disabled:bg-[#f7f8f7] disabled:text-[#7c8a92]"
                required
              />
              <button
                type="button"
                onClick={() => setShowPin((prev) => !prev)}
                aria-label={showPin ? "Hide PIN" : "Show PIN"}
                className="absolute right-1 min-h-[44px] min-w-[44px] flex items-center justify-center rounded-lg text-[#54656f] hover:text-[#111b21] transition-colors"
              >
                {showPin ? <EyeOff className="h-[18px] w-[18px]" /> : <Eye className="h-[18px] w-[18px]" />}
              </button>
            </div>
          </div>

          {setupRequired && (
            <div className="space-y-1.5">
              <label htmlFor="pin-confirm" className="block text-sm font-medium text-[#111b21]">
                Confirm PIN
              </label>
              <input
                id="pin-confirm"
                type={showPin ? "text" : "password"}
                autoComplete="off"
                disabled={submitting}
                value={confirmPin}
                onChange={(e) => {
                  setConfirmPin(e.target.value);
                  setLocalError(null);
                }}
                placeholder="Re-enter PIN"
                className="w-full min-h-[48px] px-4 rounded-xl border border-[#d5ddd9] bg-white text-[15px] tracking-wider text-[#111b21] placeholder:tracking-normal placeholder:text-[#7c8a92]"
                required
              />
            </div>
          )}

          {displayError && (
            <p
              role="alert"
              className="text-sm text-[#b42318] bg-[#fef3f2] border border-[#fecdca] rounded-xl px-3.5 py-2.5 leading-snug"
            >
              {displayError}
              {isLocked ? (
                <span className="block mt-1 font-mono text-xs tabular-nums">
                  Retry in {Math.floor(secondsLeft / 60)}:{String(secondsLeft % 60).padStart(2, "0")}
                </span>
              ) : null}
            </p>
          )}

          <button
            type="submit"
            disabled={submitting || isLocked}
            className="w-full min-h-[48px] rounded-xl bg-[#008069] hover:bg-[#006b57] text-white text-[15px] font-medium flex items-center justify-center gap-2 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
          >
            <Lock className="h-4 w-4" />
            <span>
              {submitting
                ? "Verifying..."
                : setupRequired
                ? "Set PIN & continue"
                : "Log in"}
            </span>
          </button>
        </form>

        <p className="mt-6 text-center text-xs text-[#667781] leading-relaxed">
          {setupRequired
            ? "For production, set PIN_LOGIN in your server or Supabase Edge Function Secrets."
            : "Sessions stay in memory only and reset when you reload the browser."}
        </p>
      </div>
    </main>
  );
}
