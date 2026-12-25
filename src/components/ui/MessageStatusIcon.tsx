import { AlertCircle, Check, CheckCheck, Clock } from "lucide-react";
import { getStatusLabel } from "../../lib/format";
import type { MessageStatus } from "../../types/whatsapp";

interface MessageStatusIconProps {
  status: MessageStatus;
  className?: string;
}

export function MessageStatusIcon({ status, className = "" }: MessageStatusIconProps) {
  const label = getStatusLabel(status);

  if (status === "pending" || status === "accepted") {
    return (
      <span title={label} aria-label={label} className={`inline-flex items-center text-[#667781] ${className}`}>
        <Clock className="h-3.5 w-3.5" strokeWidth={2} />
      </span>
    );
  }

  if (status === "sent") {
    return (
      <span title={label} aria-label={label} className={`inline-flex items-center text-[#667781] ${className}`}>
        <Check className="h-3.5 w-3.5" strokeWidth={2.2} />
      </span>
    );
  }

  if (status === "delivered") {
    return (
      <span title={label} aria-label={label} className={`inline-flex items-center text-[#667781] ${className}`}>
        <CheckCheck className="h-3.5 w-3.5" strokeWidth={2.2} />
      </span>
    );
  }

  if (status === "read") {
    return (
      <span title={label} aria-label={label} className={`inline-flex items-center text-[#0284c7] ${className}`}>
        <CheckCheck className="h-3.5 w-3.5" strokeWidth={2.3} />
      </span>
    );
  }

  return (
    <span title={label} aria-label={label} className={`inline-flex items-center text-[#b42318] ${className}`}>
      <AlertCircle className="h-3.5 w-3.5" strokeWidth={2.2} />
    </span>
  );
}
