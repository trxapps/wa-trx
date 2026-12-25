import type { FlowCategory, FlowComponentDraft, FlowJsonVersion, FlowScreenDraft } from "../types/flows";
import {
  extractDataKeysFromText,
  ORDER_FLOW_FIELD_MAP,
  stripDataUriPrefix,
  TRANSPARENT_1PX_PNG_BASE64,
} from "./orderFlowBindings";

export interface FlowPreset {
  id: string;
  label: string;
  description: string;
  name: string;
  category: FlowCategory;
  screens: FlowScreenDraft[];
}

export function uid(prefix = "cmp"): string {
  return `${prefix}_${Math.random().toString(36).slice(2, 8)}`;
}

export const FLOW_PRESETS: FlowPreset[] = [
  {
    id: "order_confirm",
    label: "Order Confirmation",
    description: "Confirm or cancel an order with delivery notes",
    name: "order_confirmation_flow",
    category: "CUSTOMER_SUPPORT",
    screens: [
      {
        id: "CONFIRM_ORDER",
        title: "Konfirmasi Pesanan",
        terminal: true,
        success: true,
        components: [
          {
            id: uid(),
            type: "Image",
            src: "${data.product_image}",
            scaleType: "cover",
            aspectRatio: 1,
            altText: "Foto produk pesanan",
            stripDataPrefix: true,
          },
          { id: uid(), type: "TextHeading", text: "${data.order_heading}" },
          {
            id: uid(),
            type: "TextBody",
            text: "${data.order_summary_text}",
          },
          {
            id: uid(),
            type: "RadioButtonsGroup",
            name: "decision",
            label: "Tindakan",
            required: true,
            options: [
              { id: "confirm", title: "Ya, konfirmasi pesanan" },
              { id: "reject", title: "Batalkan pesanan" },
            ],
          },
          {
            id: uid(),
            type: "TextArea",
            name: "delivery_note",
            label: "Catatan pengiriman (opsional)",
            required: false,
            helperText: "Contoh: titip di satpam atau patokan rumah",
          },
          {
            id: uid(),
            type: "Footer",
            label: "Kirim Konfirmasi",
            footerAction: "complete",
          },
        ],
      },
    ],
  },
  {
    id: "wa_get_orders",
    label: "WA Get Orders",
    description: "Multi-screen order summary from wa-get-orders with product image and confirmation",
    name: "wa_get_orders_flow",
    category: "CUSTOMER_SUPPORT",
    screens: [
      {
        id: "ORDER_SUMMARY",
        title: "Detail Pesanan",
        terminal: false,
        success: false,
        components: [
          {
            id: uid(),
            type: "Image",
            src: "${data.product_image}",
            scaleType: "cover",
            aspectRatio: 1,
            altText: "Foto produk pesanan",
            stripDataPrefix: true,
          },
          { id: uid(), type: "TextHeading", text: "${data.order_heading}" },
          {
            id: uid(),
            type: "TextSubheading",
            text: "${data.order_subheading}",
          },
          {
            id: uid(),
            type: "TextBody",
            text: "${data.order_summary_text}",
          },
          {
            id: uid(),
            type: "Footer",
            label: "Lanjut Konfirmasi",
            footerAction: "navigate",
            nextScreenId: "ORDER_ACTION",
          },
        ],
      },
      {
        id: "ORDER_ACTION",
        title: "Konfirmasi Order",
        terminal: true,
        success: true,
        components: [
          { id: uid(), type: "TextHeading", text: "${data.order_heading}" },
          {
            id: uid(),
            type: "TextBody",
            text: "${data.order_action_text}",
          },
          {
            id: uid(),
            type: "RadioButtonsGroup",
            name: "decision",
            label: "Tindakan",
            required: true,
            options: [
              { id: "confirm", title: "Ya, konfirmasi pesanan" },
              { id: "reject", title: "Batalkan pesanan" },
            ],
          },
          {
            id: uid(),
            type: "TextArea",
            name: "delivery_note",
            label: "Catatan pengiriman (opsional)",
            required: false,
            helperText: "Contoh: titip di satpam atau patokan rumah",
          },
          {
            id: uid(),
            type: "OptIn",
            name: "data_verified",
            label: "Alamat dan pesanan sudah sesuai",
            required: true,
          },
          {
            id: uid(),
            type: "Footer",
            label: "Kirim Konfirmasi",
            footerAction: "complete",
          },
        ],
      },
    ],
  },
  {
    id: "appointment",
    label: "Appointment Booking",
    description: "Date picker, time slot, and customer contact",
    name: "appointment_booking_flow",
    category: "APPOINTMENT_BOOKING",
    screens: [
      {
        id: "SCHEDULE_SCREEN",
        title: "Jadwalkan Janji",
        terminal: false,
        success: false,
        components: [
          { id: uid(), type: "TextHeading", text: "Pilih Tanggal & Waktu" },
          { id: uid(), type: "DatePicker", name: "booking_date", label: "Tanggal", required: true },
          {
            id: uid(),
            type: "Dropdown",
            name: "time_slot",
            label: "Sesi Waktu",
            required: true,
            options: [
              { id: "09_00", title: "09:00 - 11:00" },
              { id: "13_00", title: "13:00 - 15:00" },
              { id: "16_00", title: "16:00 - 18:00" },
            ],
          },
          {
            id: uid(),
            type: "Footer",
            label: "Lanjut",
            footerAction: "navigate",
            nextScreenId: "CONTACT_SCREEN",
          },
        ],
      },
      {
        id: "CONTACT_SCREEN",
        title: "Data Kontak",
        terminal: true,
        success: true,
        components: [
          { id: uid(), type: "TextHeading", text: "Detail Kontak" },
          { id: uid(), type: "TextInput", name: "full_name", label: "Nama lengkap", inputType: "text", required: true },
          { id: uid(), type: "TextInput", name: "email", label: "Email", inputType: "email", required: false },
          { id: uid(), type: "Footer", label: "Konfirmasi Jadwal", footerAction: "complete" },
        ],
      },
    ],
  },
  {
    id: "feedback",
    label: "Customer Survey",
    description: "Rating scale and open feedback",
    name: "customer_feedback_flow",
    category: "SURVEY",
    screens: [
      {
        id: "SURVEY_SCREEN",
        title: "Penilaian Layanan",
        terminal: true,
        success: true,
        components: [
          { id: uid(), type: "TextHeading", text: "Bagaimana layanan kami?" },
          {
            id: uid(),
            type: "RadioButtonsGroup",
            name: "rating",
            label: "Pilih penilaian",
            required: true,
            options: [
              { id: "5", title: "Sangat puas (5/5)" },
              { id: "4", title: "Puas (4/5)" },
              { id: "3", title: "Cukup (3/5)" },
              { id: "2", title: "Kurang puas (2/5)" },
            ],
          },
          { id: uid(), type: "TextArea", name: "comment", label: "Masukan tambahan", required: false },
          { id: uid(), type: "Footer", label: "Kirim", footerAction: "complete" },
        ],
      },
    ],
  },
  {
    id: "blank",
    label: "Blank Screen",
    description: "Start from an empty screen",
    name: "custom_flow",
    category: "OTHER",
    screens: [
      {
        id: "START_SCREEN",
        title: "Start",
        terminal: true,
        success: true,
        components: [
          { id: uid(), type: "TextHeading", text: "Hello" },
          { id: uid(), type: "Footer", label: "Submit", footerAction: "complete" },
        ],
      },
    ],
  },
];

const INPUT_TYPES = new Set([
  "TextInput",
  "TextArea",
  "RadioButtonsGroup",
  "CheckboxGroup",
  "Dropdown",
  "DatePicker",
  "OptIn",
]);

export function sanitizeScreenId(raw: string): string {
  const cleaned = raw.toUpperCase().replace(/[^A-Z0-9_]/g, "_").replace(/_+/g, "_");
  return cleaned || "SCREEN_1";
}

export function sanitizeFieldName(raw: string): string {
  const cleaned = raw.toLowerCase().replace(/[^a-z0-9_]/g, "_").replace(/_+/g, "_");
  return cleaned || "field_1";
}

export function collectFlowDataKeys(
  screens: FlowScreenDraft[],
  includeOrderId = false
): string[] {
  const keys = new Set<string>();
  for (const screen of screens) {
    for (const key of extractDataKeysFromText(screen.title)) {
      keys.add(key);
    }
    for (const cmp of screen.components) {
      for (const key of extractDataKeysFromText(cmp.text)) {
        keys.add(key);
      }
      for (const key of extractDataKeysFromText(cmp.label)) {
        keys.add(key);
      }
      for (const key of extractDataKeysFromText(cmp.helperText)) {
        keys.add(key);
      }
      for (const key of extractDataKeysFromText(cmp.src)) {
        keys.add(key);
      }
      for (const key of extractDataKeysFromText(cmp.altText)) {
        keys.add(key);
      }
    }
  }
  const hasOrderToken = Array.from(keys).some((k) => ORDER_FLOW_FIELD_MAP.has(k));
  if (includeOrderId || hasOrderToken) {
    keys.add("order_id");
  }
  return Array.from(keys);
}

export function compileMetaFlowJson(
  version: FlowJsonVersion,
  screens: FlowScreenDraft[],
  options?: { includeOrderId?: boolean }
): Record<string, unknown> {
  const flowDataKeys = collectFlowDataKeys(screens, Boolean(options?.includeOrderId));
  const dataSchemaPerScreen = screens.map((screen) => {
    const keys = new Set<string>();
    for (const key of extractDataKeysFromText(screen.title)) keys.add(key);
    for (const cmp of screen.components) {
      for (const key of extractDataKeysFromText(cmp.text)) keys.add(key);
      for (const key of extractDataKeysFromText(cmp.label)) keys.add(key);
      for (const key of extractDataKeysFromText(cmp.helperText)) keys.add(key);
      for (const key of extractDataKeysFromText(cmp.src)) keys.add(key);
      for (const key of extractDataKeysFromText(cmp.altText)) keys.add(key);
    }
    if (options?.includeOrderId || flowDataKeys.includes("order_id")) {
      keys.add("order_id");
    }
    return Array.from(keys);
  });

  // Ensure the entry screen declares every data key referenced anywhere in the flow
  // so wa-send-order-confirmation can pass all required values via flow_action_payload.
  if (dataSchemaPerScreen[0]) {
    const entrySet = new Set([...dataSchemaPerScreen[0], ...flowDataKeys]);
    dataSchemaPerScreen[0] = Array.from(entrySet);
  }

  const compiledScreens = screens.map((screen, sIdx) => {
    const screenId = sanitizeScreenId(screen.id || `SCREEN_${sIdx + 1}`);
    const screenDataKeys = dataSchemaPerScreen[sIdx] ?? [];
    const dataSchema: Record<string, { type: "string"; __example__: string }> = {};
    for (const key of screenDataKeys) {
      const def = ORDER_FLOW_FIELD_MAP.get(key);
      dataSchema[key] = {
        type: "string",
        __example__: def ? def.example : `example_${key}`,
      };
    }

    const fieldNames = screen.components
      .filter((c) => INPUT_TYPES.has(c.type) && c.name)
      .map((c) => sanitizeFieldName(c.name!));

    const completePayloadBindings: Record<string, string> = {};
    if (screenDataKeys.includes("order_id")) {
      completePayloadBindings.order_id = "${data.order_id}";
    }
    if (screenDataKeys.includes("order_number")) {
      completePayloadBindings.order_number = "${data.order_number}";
    }
    fieldNames.forEach((fn) => {
      completePayloadBindings[fn] = `\${form.${fn}}`;
    });

    const children = screen.components.map((cmp): Record<string, unknown> => {
      if (cmp.type === "Image") {
        const rawSrc = (cmp.src ?? "").trim();
        const compiledSrc = rawSrc.includes("${data.")
          ? rawSrc
          : rawSrc
          ? cmp.stripDataPrefix === false
            ? rawSrc
            : stripDataUriPrefix(rawSrc)
          : TRANSPARENT_1PX_PNG_BASE64;
        const out: Record<string, unknown> = {
          type: "Image",
          src: compiledSrc,
          "scale-type": cmp.scaleType === "contain" ? "contain" : "cover",
        };
        if (typeof cmp.aspectRatio === "number" && Number.isFinite(cmp.aspectRatio) && cmp.aspectRatio > 0) {
          out["aspect-ratio"] = cmp.aspectRatio;
        }
        if (typeof cmp.width === "number" && Number.isFinite(cmp.width) && cmp.width > 0) {
          out.width = Math.round(cmp.width);
        }
        if (typeof cmp.height === "number" && Number.isFinite(cmp.height) && cmp.height > 0) {
          out.height = Math.round(cmp.height);
        }
        if (cmp.altText?.trim()) {
          out["alt-text"] = cmp.altText.trim();
        }
        return out;
      }

      if (
        cmp.type === "TextHeading" ||
        cmp.type === "TextSubheading" ||
        cmp.type === "TextBody" ||
        cmp.type === "TextCaption"
      ) {
        return { type: cmp.type, text: cmp.text || "" };
      }

      if (cmp.type === "TextInput") {
        const out: Record<string, unknown> = {
          type: "TextInput",
          name: sanitizeFieldName(cmp.name || "text_input"),
          label: cmp.label || "Input",
          "input-type": cmp.inputType || "text",
          required: Boolean(cmp.required),
        };
        if (cmp.helperText?.trim()) out["helper-text"] = cmp.helperText.trim();
        return out;
      }

      if (cmp.type === "TextArea") {
        const out: Record<string, unknown> = {
          type: "TextArea",
          name: sanitizeFieldName(cmp.name || "text_area"),
          label: cmp.label || "Notes",
          required: Boolean(cmp.required),
        };
        if (cmp.helperText?.trim()) out["helper-text"] = cmp.helperText.trim();
        return out;
      }

      if (
        cmp.type === "RadioButtonsGroup" ||
        cmp.type === "CheckboxGroup" ||
        cmp.type === "Dropdown"
      ) {
        return {
          type: cmp.type,
          name: sanitizeFieldName(cmp.name || "selection"),
          label: cmp.label || "Choose",
          required: Boolean(cmp.required),
          "data-source": (cmp.options ?? []).map((opt, idx) => ({
            id: sanitizeFieldName(opt.id || `opt_${idx + 1}`),
            title: opt.title || `Option ${idx + 1}`,
            ...(opt.description?.trim() ? { description: opt.description.trim() } : {}),
          })),
        };
      }

      if (cmp.type === "DatePicker") {
        return {
          type: "DatePicker",
          name: sanitizeFieldName(cmp.name || "selected_date"),
          label: cmp.label || "Select date",
          required: Boolean(cmp.required),
        };
      }

      if (cmp.type === "OptIn") {
        return {
          type: "OptIn",
          name: sanitizeFieldName(cmp.name || "opt_in"),
          label: cmp.label || "I agree",
          required: Boolean(cmp.required),
        };
      }

      // Footer
      if (cmp.footerAction === "navigate" && cmp.nextScreenId) {
        const targetId = sanitizeScreenId(cmp.nextScreenId);
        const targetIdx = screens.findIndex((s) => sanitizeScreenId(s.id) === targetId);
        const targetDataKeys = targetIdx >= 0 ? dataSchemaPerScreen[targetIdx] ?? [] : [];
        const navPayload: Record<string, string> = {};
        for (const key of targetDataKeys) {
          if (screenDataKeys.includes(key)) {
            navPayload[key] = `\${data.${key}}`;
          }
        }
        fieldNames.forEach((fn) => {
          navPayload[fn] = `\${form.${fn}}`;
        });
        return {
          type: "Footer",
          label: cmp.label || "Continue",
          "on-click-action": {
            name: "navigate",
            next: { type: "screen", name: targetId },
            payload: navPayload,
          },
        };
      }

      return {
        type: "Footer",
        label: cmp.label || "Submit",
        "on-click-action": {
          name: "complete",
          payload: completePayloadBindings,
        },
      };
    });

    return {
      id: screenId,
      title: screen.title || screenId,
      terminal: Boolean(screen.terminal),
      ...(screen.terminal ? { success: Boolean(screen.success) } : {}),
      data: dataSchema,
      layout: {
        type: "SingleColumnLayout",
        children,
      },
    };
  });

  return {
    version,
    screens: compiledScreens,
  };
}

export function createDefaultComponent(type: FlowComponentDraft["type"]): FlowComponentDraft {
  switch (type) {
    case "Image":
      return {
        id: uid("img"),
        type,
        src: "${data.product_image}",
        scaleType: "cover",
        aspectRatio: 1,
        altText: "Foto produk pesanan",
        stripDataPrefix: true,
      };
    case "TextHeading":
      return { id: uid(), type, text: "Heading text" };
    case "TextSubheading":
      return { id: uid(), type, text: "Subheading text" };
    case "TextBody":
      return { id: uid(), type, text: "Add helpful instructions here." };
    case "TextCaption":
      return { id: uid(), type, text: "Optional caption note." };
    case "TextInput":
      return { id: uid(), type, name: uid("input"), label: "Field label", inputType: "text", required: false };
    case "TextArea":
      return { id: uid(), type, name: uid("note"), label: "Comments", required: false };
    case "RadioButtonsGroup":
      return {
        id: uid(),
        type,
        name: uid("choice"),
        label: "Select one",
        required: true,
        options: [
          { id: "option_1", title: "Option 1" },
          { id: "option_2", title: "Option 2" },
        ],
      };
    case "CheckboxGroup":
      return {
        id: uid(),
        type,
        name: uid("checks"),
        label: "Select all that apply",
        required: false,
        options: [
          { id: "item_1", title: "Item 1" },
          { id: "item_2", title: "Item 2" },
        ],
      };
    case "Dropdown":
      return {
        id: uid(),
        type,
        name: uid("dropdown"),
        label: "Choose option",
        required: true,
        options: [
          { id: "val_1", title: "First option" },
          { id: "val_2", title: "Second option" },
        ],
      };
    case "DatePicker":
      return { id: uid(), type, name: uid("date"), label: "Preferred date", required: true };
    case "OptIn":
      return { id: uid(), type, name: uid("agree"), label: "I accept the terms", required: true };
    case "Footer":
      return { id: uid(), type, label: "Continue", footerAction: "complete" };
  }
}
