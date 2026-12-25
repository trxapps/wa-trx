import { getInitials } from "../../lib/format";

interface AvatarProps {
  name: string;
  phone: string;
  size?: "sm" | "md" | "lg";
}

const TONES = [
  "bg-[#e2ece9] text-[#115e52]",
  "bg-[#e6ecef] text-[#284b63]",
  "bg-[#eae8f0] text-[#453f5e]",
  "bg-[#eceae2] text-[#544c3a]",
  "bg-[#e3ece5] text-[#275938]",
];

function toneIndex(seed: string): number {
  let hash = 0;
  for (let i = 0; i < seed.length; i++) {
    hash = (hash * 31 + seed.charCodeAt(i)) | 0;
  }
  return Math.abs(hash) % TONES.length;
}

export function Avatar({ name, phone, size = "md" }: AvatarProps) {
  const initials = getInitials(name, phone);
  const tone = TONES[toneIndex(phone || name)];
  const dims =
    size === "sm"
      ? "h-9 w-9 text-xs"
      : size === "lg"
      ? "h-12 w-12 text-sm"
      : "h-11 w-11 text-sm";

  return (
    <div
      className={`shrink-0 rounded-full flex items-center justify-center font-semibold tracking-tight select-none ${dims} ${tone}`}
      aria-hidden="true"
    >
      {initials}
    </div>
  );
}
