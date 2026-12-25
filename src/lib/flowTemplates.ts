import type { FlowCategory, FlowComponentDraft, FlowJsonVersion, FlowScreenDraft } from "../types/flows";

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
          { id: uid(), type: "TextHeading", text: "Konfirmasi Pesanan Anda" },
          {
            id: uid(),
            type: "TextBody",
            text: "Mohon periksa pesanan Anda dan pilih tindakan di bawah ini.",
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

export function compileMetaFlowJson(
  version: FlowJsonVersion,
  screens: FlowScreenDraft[]
): Record<string, unknown> {
  const compiledScreens = screens.map((screen, sIdx) => {
    const screenId = sanitizeScreenId(screen.id || `SCREEN_${sIdx + 1}`);
    const fieldNames = screen.components
      .filter((c) => INPUT_TYPES.has(c.type) && c.name)
      .map((c) => sanitizeFieldName(c.name!));

    const payloadBindings: Record<string, string> = {};
    fieldNames.forEach((fn) => {
      payloadBindings[fn] = `\${form.${fn}}`;
    });

    const children = screen.components.map((cmp): Record<string, unknown> => {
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
        return {
          type: "Footer",
          label: cmp.label || "Continue",
          "on-click-action": {
            name: "navigate",
            next: { type: "screen", name: sanitizeScreenId(cmp.nextScreenId) },
            payload: payloadBindings,
          },
        };
      }

      return {
        type: "Footer",
        label: cmp.label || "Submit",
        "on-click-action": {
          name: "complete",
          payload: payloadBindings,
        },
      };
    });

    return {
      id: screenId,
      title: screen.title || screenId,
      terminal: Boolean(screen.terminal),
      ...(screen.terminal ? { success: Boolean(screen.success) } : {}),
      data: {},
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
