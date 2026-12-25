import { Image as ImageIcon, Upload } from "lucide-react";
import { useRef, useState } from "react";
import {
  extractDataKeysFromText,
  resolvePreviewImageSrc,
  stripDataUriPrefix,
} from "../../lib/orderFlowBindings";
import type { FlowComponentDraft } from "../../types/flows";

interface ImageComponentInspectorProps {
  component: FlowComponentDraft;
  orderDataMap: Record<string, string>;
  onChange: (patch: Partial<FlowComponentDraft>) => void;
}

const IMAGE_ORDER_BINDINGS = [
  { key: "product_image", label: "Order item #1", token: "${data.product_image}" },
  { key: "product_image_2", label: "Order item #2", token: "${data.product_image_2}" },
  { key: "product_image_3", label: "Order item #3", token: "${data.product_image_3}" },
];

const ASPECT_OPTIONS = [
  { value: 1, label: "1:1 (Square)" },
  { value: 1.33, label: "4:3 (Standard)" },
  { value: 1.77, label: "16:9 (Wide)" },
  { value: 1.91, label: "1.91:1 (Banner)" },
  { value: 0.75, label: "3:4 (Portrait)" },
];

async function compressFileToBase64(file: File): Promise<{
  dataUri: string;
  sizeKb: number;
}> {
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error("Could not decode image."));
      el.src = objectUrl;
    });

    const maxSide = 720;
    const scale = Math.min(1, maxSide / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
    const width = Math.max(1, Math.round(img.naturalWidth * scale));
    const height = Math.max(1, Math.round(img.naturalHeight * scale));

    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Canvas context unavailable.");
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(img, 0, 0, width, height);

    let quality = 0.82;
    let dataUri = canvas.toDataURL("image/jpeg", quality);
    // Keep encoded payload compact (< ~260 KB raw equivalent) for Meta WhatsApp Flows
    while (dataUri.length > 340_000 && quality > 0.4) {
      quality -= 0.12;
      dataUri = canvas.toDataURL("image/jpeg", quality);
    }

    const base64Body = stripDataUriPrefix(dataUri);
    const approxBytes = Math.ceil((base64Body.length * 3) / 4);
    return { dataUri, sizeKb: Math.max(1, Math.round(approxBytes / 1024)) };
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export function FlowPreviewImage({
  component,
  orderDataMap,
  className = "",
}: {
  component: FlowComponentDraft;
  orderDataMap: Record<string, string>;
  className?: string;
}) {
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const rawSrc = (component.src ?? "").trim();
  const dataKeys = extractDataKeysFromText(rawSrc);

  let resolved: string | null = null;
  if (dataKeys.length > 0) {
    const key = dataKeys[0];
    resolved = resolvePreviewImageSrc(orderDataMap[key]);
  } else {
    resolved = resolvePreviewImageSrc(rawSrc);
  }

  const ratio =
    typeof component.aspectRatio === "number" && Number.isFinite(component.aspectRatio) && component.aspectRatio > 0
      ? component.aspectRatio
      : 1;
  const objectFitClass = component.scaleType === "contain" ? "object-contain" : "object-cover";

  if (!resolved || failedSrc === resolved) {
    return (
      <div
        style={{ aspectRatio: String(ratio) }}
        className={`w-full rounded-xl border border-dashed border-[#cdd6d1] bg-[#f4f6f5] flex flex-col items-center justify-center gap-1 text-[#667781] px-3 text-center ${className}`}
      >
        <ImageIcon className="h-5 w-5 text-[#8c9aa2]" aria-hidden="true" />
        <span className="text-[11px] leading-tight">
          {dataKeys.length > 0
            ? `No image URL on ${dataKeys[0]}`
            : "Upload or bind product_image"}
        </span>
      </div>
    );
  }

  return (
    <div
      style={{ aspectRatio: String(ratio) }}
      className={`w-full rounded-xl overflow-hidden bg-[#f4f6f5] border border-[#e5eae7] ${className}`}
    >
      <img
        src={resolved}
        alt={component.altText || "Flow image"}
        referrerPolicy="no-referrer"
        onError={() => setFailedSrc(resolved)}
        className={`w-full h-full ${objectFitClass}`}
      />
    </div>
  );
}

export function ImageComponentInspector({
  component,
  orderDataMap,
  onChange,
}: ImageComponentInspectorProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);

  const srcValue = component.src ?? "";
  const isDynamic = srcValue.includes("${data.");
  const approxKb =
    !isDynamic && srcValue.trim()
      ? Math.max(1, Math.round((stripDataUriPrefix(srcValue).length * 3) / 4 / 1024))
      : null;

  async function handleFileSelect(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) {
      setUploadError("Use JPG, PNG, or WebP images.");
      return;
    }
    setUploadError(null);
    setUploading(true);
    try {
      const { dataUri } = await compressFileToBase64(file);
      onChange({
        src: component.stripDataPrefix === false ? dataUri : stripDataUriPrefix(dataUri),
      });
    } catch {
      setUploadError("Could not process image file.");
    } finally {
      setUploading(false);
    }
  }

  return (
    <div className="space-y-3">
      {/* Dynamic trx_orders image bindings */}
      <div className="space-y-1.5">
        <span className="text-xs text-[#54656f]">Image source</span>
        <div className="flex flex-wrap gap-1.5">
          {IMAGE_ORDER_BINDINGS.map((binding) => {
            const active = srcValue.trim() === binding.token;
            return (
              <button
                key={binding.key}
                type="button"
                onClick={() => onChange({ src: binding.token })}
                className={`min-h-[32px] px-2.5 rounded-lg border text-xs font-medium transition-colors ${
                  active
                    ? "bg-[#e7f6f2] border-[#008069] text-[#006b57]"
                    : "bg-white border-[#d5ddd9] text-[#54656f] hover:text-[#111b21]"
                }`}
              >
                {binding.label}
              </button>
            );
          })}
          <button
            type="button"
            disabled={uploading}
            onClick={() => fileInputRef.current?.click()}
            className="min-h-[32px] px-2.5 rounded-lg border border-dashed border-[#008069] text-[#006b57] hover:bg-[#e7f6f2] text-xs font-medium inline-flex items-center gap-1 disabled:opacity-50"
          >
            <Upload className="h-3 w-3" />
            {uploading ? "Converting..." : "Upload image"}
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            onChange={(e) => void handleFileSelect(e)}
            className="hidden"
          />
        </div>
      </div>

      {uploadError && (
        <p role="alert" className="text-[11px] text-[#b42318]">
          {uploadError}
        </p>
      )}

      {/* Source value (dynamic token or Base64) */}
      <div className="space-y-1">
        <div className="flex items-center justify-between gap-2 text-xs">
          <label className="text-[#54656f]">
            {isDynamic ? "Bound trx_orders field" : "Base64 image data"}
          </label>
          {approxKb !== null && (
            <span className={`font-mono tabular-nums ${approxKb > 300 ? "text-[#b42318]" : "text-[#667781]"}`}>
              ~{approxKb} KB{approxKb > 300 ? " (max 300 KB)" : ""}
            </span>
          )}
        </div>
        <textarea
          rows={isDynamic ? 1 : 2}
          value={srcValue}
          onChange={(e) => onChange({ src: e.target.value })}
          placeholder="${data.product_image} or Base64 string"
          aria-label="Image source or Base64"
          className="w-full px-2.5 py-1.5 rounded-lg border border-[#d5ddd9] bg-white text-[11px] font-mono text-[#111b21]"
        />
        <p className="text-[11px] text-[#667781] leading-snug">
          Meta Flows renders Base64 images (max 3 per screen, ~300 KB). When bound to{" "}
          <code className="font-mono">product_image</code>, <code className="font-mono">wa-send-order-confirmation</code>{" "}
          auto-converts the order image URL to Base64 on send.
        </p>
      </div>

      {/* Layout properties */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div className="space-y-1">
          <label className="text-xs text-[#54656f]">Scale type</label>
          <select
            value={component.scaleType ?? "cover"}
            onChange={(e) => onChange({ scaleType: e.target.value as "cover" | "contain" })}
            className="w-full min-h-[38px] px-3 rounded-lg border border-[#d5ddd9] bg-white text-sm text-[#111b21]"
          >
            <option value="cover">cover (fill &amp; crop)</option>
            <option value="contain">contain (fit entire image)</option>
          </select>
        </div>

        <div className="space-y-1">
          <label className="text-xs text-[#54656f]">Aspect ratio</label>
          <select
            value={String(component.aspectRatio ?? 1)}
            onChange={(e) => onChange({ aspectRatio: Number(e.target.value) })}
            className="w-full min-h-[38px] px-3 rounded-lg border border-[#d5ddd9] bg-white text-sm text-[#111b21]"
          >
            {ASPECT_OPTIONS.map((opt) => (
              <option key={opt.value} value={String(opt.value)}>
                {opt.label}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-[1fr_92px_92px] gap-3">
        <div className="space-y-1">
          <label className="text-xs text-[#54656f]">Alt text</label>
          <input
            type="text"
            value={component.altText ?? ""}
            onChange={(e) => onChange({ altText: e.target.value })}
            placeholder="Foto produk"
            className="w-full min-h-[38px] px-3 rounded-lg border border-[#d5ddd9] bg-white text-sm text-[#111b21]"
          />
        </div>
        <div className="space-y-1">
          <label className="text-xs text-[#54656f]">Width (px)</label>
          <input
            type="number"
            min={1}
            value={component.width ?? ""}
            onChange={(e) =>
              onChange({ width: e.target.value ? Number(e.target.value) : undefined })
            }
            placeholder="auto"
            className="w-full min-h-[38px] px-2.5 rounded-lg border border-[#d5ddd9] bg-white text-xs font-mono text-[#111b21]"
          />
        </div>
        <div className="space-y-1">
          <label className="text-xs text-[#54656f]">Height (px)</label>
          <input
            type="number"
            min={1}
            value={component.height ?? ""}
            onChange={(e) =>
              onChange({ height: e.target.value ? Number(e.target.value) : undefined })
            }
            placeholder="auto"
            className="w-full min-h-[38px] px-2.5 rounded-lg border border-[#d5ddd9] bg-white text-xs font-mono text-[#111b21]"
          />
        </div>
      </div>

      {!isDynamic && (
        <label className="inline-flex items-center gap-2 text-xs text-[#111b21] cursor-pointer">
          <input
            type="checkbox"
            checked={component.stripDataPrefix !== false}
            onChange={(e) => onChange({ stripDataPrefix: e.target.checked })}
            className="h-4 w-4 accent-[#008069]"
          />
          Strip <code className="font-mono text-[11px]">data:image/...;base64,</code> prefix in Flow JSON
        </label>
      )}

      {/* Inline miniature preview */}
      <div className="max-w-[140px]">
        <FlowPreviewImage component={component} orderDataMap={orderDataMap} />
      </div>
    </div>
  );
}
