export function normalizeWhatsAppPhone(input: string): string | null {
  let digits = input.replace(/\D/g, "");

  if (digits.startsWith("08")) {
    digits = `62${digits.slice(1)}`;
  } else if (digits.startsWith("0")) {
    // TRX is a Malaysian store; local Malaysian numbers use the +60 country code.
    digits = `60${digits.slice(1)}`;
  }

  if (digits.length < 7 || digits.length > 15) return null;
  return digits;
}

export function formatMYRAmount(value: number | string): string {
  const amount = Number(value);
  if (!Number.isFinite(amount)) return String(value);

  const formatted = new Intl.NumberFormat("ms-MY", {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  }).format(amount);

  return `RM ${formatted}`;
}
