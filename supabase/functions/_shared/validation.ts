export interface ValidationError {
  field: string;
  message: string;
}

export function normalizePhoneNumber(input: unknown): string | null {
  if (typeof input !== "string") return null;
  const digits = input.replace(/\D/g, "");
  if (digits.length < 7 || digits.length > 15) return null;
  return digits;
}

export function cleanText(input: unknown): string {
  return typeof input === "string" ? input.trim() : "";
}

export function validateTextMessage(body: Record<string, unknown>): {
  errors: ValidationError[];
  to?: string;
  text?: string;
  previewUrl?: boolean;
  clientRequestId?: string;
} {
  const errors: ValidationError[] = [];
  const to = normalizePhoneNumber(body.to);
  const text = cleanText(body.body ?? body.text);
  const previewUrl = Boolean(body.preview_url);
  const clientRequestId = cleanText(body.client_request_id) || undefined;

  if (!to) {
    errors.push({ field: "to", message: "Enter a valid phone number in international format (7-15 digits)." });
  }
  if (!text) {
    errors.push({ field: "body", message: "Message body cannot be empty." });
  } else if (text.length > 4096) {
    errors.push({ field: "body", message: "Text messages cannot exceed 4,096 characters." });
  }

  return { errors, to: to ?? undefined, text, previewUrl, clientRequestId };
}

export function buildInteractivePayload(body: Record<string, unknown>): {
  errors: ValidationError[];
  to?: string;
  interactiveType?: "button" | "list";
  interactive?: Record<string, unknown>;
  previewText?: string;
  clientRequestId?: string;
} {
  const errors: ValidationError[] = [];
  const to = normalizePhoneNumber(body.to);
  const kind = body.interactive_type === "list" ? "list" : "button";
  const bodyText = cleanText(body.body);
  const headerText = cleanText(body.header);
  const footerText = cleanText(body.footer);
  const clientRequestId = cleanText(body.client_request_id) || undefined;

  if (!to) errors.push({ field: "to", message: "Enter a valid recipient phone number (7-15 digits)." });
  if (headerText.length > 60) errors.push({ field: "header", message: "Header cannot exceed 60 characters." });
  if (footerText.length > 60) errors.push({ field: "footer", message: "Footer cannot exceed 60 characters." });

  if (kind === "button") {
    if (!bodyText) errors.push({ field: "body", message: "Body text is required." });
    if (bodyText.length > 1024) errors.push({ field: "body", message: "Reply button body cannot exceed 1,024 characters." });

    const rawButtons = Array.isArray(body.buttons) ? body.buttons : [];
    if (rawButtons.length < 1 || rawButtons.length > 3) {
      errors.push({ field: "buttons", message: "Provide between 1 and 3 reply buttons." });
    }

    const seenIds = new Set<string>();
    const buttons: Array<{ type: "reply"; reply: { id: string; title: string } }> = [];

    rawButtons.forEach((btn, idx) => {
      const id = cleanText((btn as Record<string, unknown>)?.id);
      const title = cleanText((btn as Record<string, unknown>)?.title);
      if (!id) errors.push({ field: `buttons[${idx}].id`, message: `Button ${idx + 1} ID is required.` });
      if (id.length > 256) errors.push({ field: `buttons[${idx}].id`, message: `Button ${idx + 1} ID exceeds 256 characters.` });
      if (seenIds.has(id)) errors.push({ field: `buttons[${idx}].id`, message: `Duplicate button ID "${id}".` });
      if (!title) errors.push({ field: `buttons[${idx}].title`, message: `Button ${idx + 1} title is required.` });
      if (title.length > 20) errors.push({ field: `buttons[${idx}].title`, message: `Button ${idx + 1} title exceeds 20 characters.` });
      seenIds.add(id);
      buttons.push({ type: "reply", reply: { id, title } });
    });

    const interactive: Record<string, unknown> = {
      type: "button",
      body: { text: bodyText },
      action: { buttons },
    };
    if (headerText) interactive.header = { type: "text", text: headerText };
    if (footerText) interactive.footer = { text: footerText };

    return {
      errors,
      to: to ?? undefined,
      interactiveType: "button",
      interactive,
      previewText: bodyText.slice(0, 120),
      clientRequestId,
    };
  }

  // List message
  if (!bodyText) errors.push({ field: "body", message: "Body text is required." });
  if (bodyText.length > 4096) errors.push({ field: "body", message: "List message body cannot exceed 4,096 characters." });

  const actionButton = cleanText(body.button_text);
  if (!actionButton) errors.push({ field: "button_text", message: "List trigger button text is required." });
  if (actionButton.length > 20) errors.push({ field: "button_text", message: "List trigger button text exceeds 20 characters." });

  const rawSections = Array.isArray(body.sections) ? body.sections : [];
  if (rawSections.length < 1 || rawSections.length > 10) {
    errors.push({ field: "sections", message: "Provide between 1 and 10 sections." });
  }

  let totalRows = 0;
  const seenRowIds = new Set<string>();
  const sections: Array<{
    title?: string;
    rows: Array<{ id: string; title: string; description?: string }>;
  }> = [];

  rawSections.forEach((sec, sIdx) => {
    const secRecord = sec as Record<string, unknown>;
    const secTitle = cleanText(secRecord?.title);
    if (secTitle.length > 24) {
      errors.push({ field: `sections[${sIdx}].title`, message: `Section ${sIdx + 1} title exceeds 24 characters.` });
    }
    const rawRows = Array.isArray(secRecord?.rows) ? secRecord.rows : [];
    if (rawRows.length < 1) {
      errors.push({ field: `sections[${sIdx}].rows`, message: `Section ${sIdx + 1} needs at least one row.` });
    }
    const rows: Array<{ id: string; title: string; description?: string }> = [];
    rawRows.forEach((row, rIdx) => {
      totalRows += 1;
      const rowRecord = row as Record<string, unknown>;
      const id = cleanText(rowRecord?.id);
      const title = cleanText(rowRecord?.title);
      const description = cleanText(rowRecord?.description);
      if (!id) errors.push({ field: `sections[${sIdx}].rows[${rIdx}].id`, message: `Row ID is required in section ${sIdx + 1}.` });
      if (id.length > 200) errors.push({ field: `sections[${sIdx}].rows[${rIdx}].id`, message: `Row ID exceeds 200 characters.` });
      if (seenRowIds.has(id)) errors.push({ field: `sections[${sIdx}].rows[${rIdx}].id`, message: `Duplicate row ID "${id}".` });
      if (!title) errors.push({ field: `sections[${sIdx}].rows[${rIdx}].title`, message: `Row title is required in section ${sIdx + 1}.` });
      if (title.length > 24) errors.push({ field: `sections[${sIdx}].rows[${rIdx}].title`, message: `Row title exceeds 24 characters.` });
      if (description.length > 72) errors.push({ field: `sections[${sIdx}].rows[${rIdx}].description`, message: `Row description exceeds 72 characters.` });
      seenRowIds.add(id);
      rows.push(description ? { id, title, description } : { id, title });
    });
    sections.push(secTitle ? { title: secTitle, rows } : { rows });
  });

  if (totalRows > 10) {
    errors.push({ field: "sections", message: "Interactive list messages allow at most 10 rows total across all sections." });
  }

  const interactive: Record<string, unknown> = {
    type: "list",
    body: { text: bodyText },
    action: { button: actionButton, sections },
  };
  if (headerText) interactive.header = { type: "text", text: headerText };
  if (footerText) interactive.footer = { text: footerText };

  return {
    errors,
    to: to ?? undefined,
    interactiveType: "list",
    interactive,
    previewText: bodyText.slice(0, 120),
    clientRequestId,
  };
}

export function buildFlowPayload(body: Record<string, unknown>): {
  errors: ValidationError[];
  to?: string;
  interactive?: Record<string, unknown>;
  flowId?: string;
  flowToken?: string;
  flowCta?: string;
  previewText?: string;
  clientRequestId?: string;
} {
  const errors: ValidationError[] = [];
  const to = normalizePhoneNumber(body.to);
  const bodyText = cleanText(body.body);
  const headerText = cleanText(body.header);
  const footerText = cleanText(body.footer);
  const flowId = cleanText(body.flow_id);
  const flowCta = cleanText(body.flow_cta);
  const flowToken = cleanText(body.flow_token) || crypto.randomUUID();
  const flowAction = body.flow_action === "data_exchange" ? "data_exchange" : "navigate";
  const mode = body.mode === "draft" ? "draft" : "published";
  const screen = cleanText(body.screen);
  const clientRequestId = cleanText(body.client_request_id) || undefined;

  if (!to) errors.push({ field: "to", message: "Enter a valid recipient phone number (7-15 digits)." });
  if (!bodyText) errors.push({ field: "body", message: "Flow message body is required." });
  if (bodyText.length > 1024) errors.push({ field: "body", message: "Flow message body cannot exceed 1,024 characters." });
  if (headerText.length > 60) errors.push({ field: "header", message: "Header cannot exceed 60 characters." });
  if (footerText.length > 60) errors.push({ field: "footer", message: "Footer cannot exceed 60 characters." });
  if (!flowId) errors.push({ field: "flow_id", message: "Published Flow ID is required." });
  if (!flowCta) errors.push({ field: "flow_cta", message: "Flow CTA button text is required." });
  if (flowCta.length > 20) errors.push({ field: "flow_cta", message: "Flow CTA text cannot exceed 20 characters." });

  const parameters: Record<string, unknown> = {
    flow_message_version: "3",
    flow_token: flowToken,
    flow_id: flowId,
    flow_cta: flowCta,
    flow_action: flowAction,
    mode,
  };

  if (flowAction === "navigate") {
    const actionPayload: Record<string, unknown> = {};
    if (screen) actionPayload.screen = screen;
    if (body.data && typeof body.data === "object" && !Array.isArray(body.data)) {
      actionPayload.data = body.data;
    }
    if (Object.keys(actionPayload).length > 0) {
      parameters.flow_action_payload = actionPayload;
    }
  }

  const interactive: Record<string, unknown> = {
    type: "flow",
    body: { text: bodyText },
    action: {
      name: "flow",
      parameters,
    },
  };
  if (headerText) interactive.header = { type: "text", text: headerText };
  if (footerText) interactive.footer = { text: footerText };

  return {
    errors,
    to: to ?? undefined,
    interactive,
    flowId,
    flowToken,
    flowCta,
    previewText: `${flowCta}: ${bodyText}`.slice(0, 120),
    clientRequestId,
  };
}
