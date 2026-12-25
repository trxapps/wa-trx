import { ImageOff, RefreshCw, X } from "lucide-react";
import { useEffect, useState } from "react";
import { isSupabaseConfigured, SUPABASE_PUBLISHABLE_KEY, SUPABASE_URL } from "../../services/api";

interface WhatsAppImageProps {
  token: string;
  mediaId?: string | null;
  imageUrl?: string | null;
  caption?: string;
  isSticker?: boolean;
  onUnauthorized?: () => void;
}

function isSafeHttpsUrl(raw?: string | null): string | null {
  if (!raw) return null;
  try {
    const parsed = new URL(raw);
    return parsed.protocol === "https:" ? parsed.toString() : null;
  } catch {
    return null;
  }
}

export function WhatsAppImage({
  token,
  mediaId,
  imageUrl,
  caption,
  isSticker = false,
  onUnauthorized,
}: WhatsAppImageProps) {
  const safeDirectUrl = isSafeHttpsUrl(imageUrl);
  const [objectUrl, setObjectUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState(Boolean(mediaId && !safeDirectUrl));
  const [error, setError] = useState<string | null>(null);
  const [retryCount, setRetryCount] = useState(0);
  const [lightboxOpen, setLightboxOpen] = useState(false);

  useEffect(() => {
    if (!mediaId || safeDirectUrl) return;

    let active = true;
    let createdUrl: string | null = null;
    const controller = new AbortController();

    setLoading(true);
    setError(null);

    const endpoint = isSupabaseConfigured
      ? `${SUPABASE_URL}/functions/v1/wa-media?media_id=${encodeURIComponent(mediaId)}`
      : `/api/wa-media?media_id=${encodeURIComponent(mediaId)}`;

    const headers: Record<string, string> = {
      Authorization: `Bearer ${token}`,
    };
    if (isSupabaseConfigured && SUPABASE_PUBLISHABLE_KEY) {
      headers["apikey"] = SUPABASE_PUBLISHABLE_KEY;
    }

    (async () => {
      try {
        const resp = await fetch(endpoint, {
          method: "GET",
          headers,
          signal: controller.signal,
          credentials: "omit",
        });

        if (resp.status === 401 && onUnauthorized) {
          onUnauthorized();
          return;
        }

        if (!resp.ok) {
          let message = `Unable to load image (HTTP ${resp.status}).`;
          try {
            const errJson = (await resp.json()) as { error?: { message?: string } };
            if (errJson.error?.message) message = errJson.error.message;
          } catch {
            // Keep default message
          }
          if (active) setError(message);
          return;
        }

        const blob = await resp.blob();
        createdUrl = URL.createObjectURL(blob);
        if (active) {
          setObjectUrl(createdUrl);
        } else {
          URL.revokeObjectURL(createdUrl);
        }
      } catch (err) {
        if ((err as Error).name !== "AbortError" && active) {
          setError("Could not download image from WhatsApp Cloud API.");
        }
      } finally {
        if (active) setLoading(false);
      }
    })();

    return () => {
      active = false;
      controller.abort();
      if (createdUrl) {
        URL.revokeObjectURL(createdUrl);
      }
    };
  }, [mediaId, safeDirectUrl, token, retryCount, onUnauthorized]);

  useEffect(() => {
    if (!lightboxOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setLightboxOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [lightboxOpen]);

  const src = safeDirectUrl ?? objectUrl;

  if (loading) {
    return (
      <div
        className={`rounded-xl bg-[#e9eeeb] animate-pulse flex items-center justify-center text-xs text-[#54656f] ${
          isSticker ? "h-36 w-36" : "h-52 w-64 max-w-full"
        }`}
        aria-label="Loading image"
      >
        Loading image...
      </div>
    );
  }

  if (error || !src) {
    return (
      <div className="rounded-xl bg-[#f4f6f5] border border-[#dce2df] px-3.5 py-3 flex items-start gap-2.5 text-xs text-[#54656f] max-w-[280px]">
        <ImageOff className="h-4 w-4 text-[#8c9aa2] shrink-0 mt-0.5" />
        <div className="min-w-0 flex-1 space-y-1.5">
          <p className="leading-snug">{error || "Image unavailable."}</p>
          {mediaId && (
            <button
              type="button"
              onClick={() => setRetryCount((c) => c + 1)}
              className="inline-flex items-center gap-1 font-medium text-[#006b57] hover:underline"
            >
              <RefreshCw className="h-3 w-3" />
              Retry
            </button>
          )}
        </div>
      </div>
    );
  }

  return (
    <>
      <button
        type="button"
        onClick={() => setLightboxOpen(true)}
        className="block rounded-xl overflow-hidden focus-visible:outline-2 focus-visible:outline-[#008069]"
        aria-label={caption ? `Open image: ${caption}` : "Open image preview"}
      >
        <img
          src={src}
          alt={caption || "WhatsApp image"}
          referrerPolicy="no-referrer"
          className={
            isSticker
              ? "max-h-40 max-w-[160px] object-contain"
              : "max-h-80 w-full min-w-[180px] max-w-[340px] object-cover bg-[#f4f6f5]"
          }
        />
      </button>

      {lightboxOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/85 backdrop-blur-xs flex flex-col items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Image preview"
          onClick={() => setLightboxOpen(false)}
        >
          <button
            type="button"
            onClick={() => setLightboxOpen(false)}
            aria-label="Close image preview"
            className="absolute top-4 right-4 min-h-[44px] min-w-[44px] rounded-full bg-white/15 hover:bg-white/25 text-white flex items-center justify-center"
          >
            <X className="h-5 w-5" />
          </button>
          <img
            src={src}
            alt={caption || "WhatsApp image"}
            referrerPolicy="no-referrer"
            onClick={(e) => e.stopPropagation()}
            className="max-h-[82dvh] max-w-[92vw] object-contain rounded-lg"
          />
          {caption && (
            <p
              onClick={(e) => e.stopPropagation()}
              className="mt-3 text-sm text-white/95 max-w-xl text-center leading-relaxed"
            >
              {caption}
            </p>
          )}
        </div>
      )}
    </>
  );
}
