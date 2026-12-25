import { formatMYRAmount, normalizeWhatsAppPhone } from "./order-utils.ts";

Deno.test("normalizes Malaysian local mobile numbers to country code 60", () => {
  if (normalizeWhatsAppPhone("012-345 6789") !== "60123456789") {
    throw new Error("Malaysian local number was not normalized.");
  }
});

Deno.test("preserves an already international Malaysian number", () => {
  if (normalizeWhatsAppPhone("+60 12-345 6789") !== "60123456789") {
    throw new Error("International Malaysian number was changed.");
  }
});

Deno.test("preserves Indonesian local-number compatibility", () => {
  if (normalizeWhatsAppPhone("0812-3456-7890") !== "6281234567890") {
    throw new Error("Indonesian local number was not normalized.");
  }
});

Deno.test("formats order amounts in RM, not IDR", () => {
  const formatted = formatMYRAmount(1234.5);
  if (!formatted.startsWith("RM ") || formatted.includes("Rp")) {
    throw new Error(`Unexpected MYR amount format: ${formatted}`);
  }
});
