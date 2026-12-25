import { sha256Hex, timingSafeEqualString, verifyMetaSignature } from "../_shared/crypto.ts";
import { ensureConversationForContact } from "../_shared/meta.ts";
import { getServiceClient } from "../_shared/supabase.ts";

const STATUS_RANK: Record<string, number> = {
  pending: 0,
  accepted: 1,
  sent: 2,
  delivered: 3,
  read: 4,
  failed: 5,
};

const ORDER_CONFIRM_STATUS_RANK: Record<string, number> = {
  pending: 0,
  queued: 1,
  sent: 2,
  delivered: 3,
  read: 4,
  confirmed: 5,
  rejected: 5,
  failed: 6,
};

function classifyOrderDecision(text: string): "confirmed" | "rejected" | null {
  const value = text.toLowerCase();
  if (
    value.startsWith("order_confirm:") ||
    /\b(confirm|confirmed|konfirmasi|setuju|approve|yes|ya|ok)\b/.test(value)
  ) {
    return "confirmed";
  }
  if (
    value.startsWith("order_reject:") ||
    /\b(reject|rejected|tolak|batal|cancel|cancelled|tidak|no)\b/.test(value)
  ) {
    return "rejected";
  }
  return null;
}

async function syncOrderFromInboundReply(
  supabase: ReturnType<typeof getServiceClient>,
  msg: Record<string, unknown>,
  parsed: ReturnType<typeof parseMessageContent>
) {
  try {
    const contextWamid =
      typeof (msg.context as Record<string, unknown> | undefined)?.id === "string"
        ? ((msg.context as Record<string, unknown>).id as string)
        : null;

    let orderId: string | null = null;
    let decision: "confirmed" | "rejected" | null = null;
    let isFlow = false;

    if (parsed.type === "button_reply" || parsed.type === "list_reply") {
      const replyId = typeof parsed.interactiveResponse?.id === "string" ? parsed.interactiveResponse.id : "";
      const replyTitle = typeof parsed.interactiveResponse?.title === "string" ? parsed.interactiveResponse.title : "";

      if (replyId.startsWith("order_confirm:")) {
        orderId = replyId.slice("order_confirm:".length).trim();
        decision = "confirmed";
      } else if (replyId.startsWith("order_reject:")) {
        orderId = replyId.slice("order_reject:".length).trim();
        decision = "rejected";
      } else {
        decision = classifyOrderDecision(`${replyId} ${replyTitle}`);
      }
    } else if (parsed.type === "flow_response" && parsed.flowResponse) {
      isFlow = true;
      const flowToken =
        typeof parsed.flowResponse.flow_token === "string"
          ? parsed.flowResponse.flow_token
          : "";
      if (flowToken.startsWith("order:")) {
        const parts = flowToken.split(":");
        if (parts[1]) orderId = parts[1];
      }
      const responseJson = (parsed.flowResponse.response_json as Record<string, unknown>) ?? {};
      const decisionField = String(
        responseJson.action ??
          responseJson.decision ??
          responseJson.confirmation ??
          responseJson.status ??
          ""
      );
      decision = classifyOrderDecision(decisionField);
    } else {
      return;
    }

    if (!orderId && !contextWamid) return;

    const query = supabase
      .from("trx_orders")
      .select("id, status, whatsapp_confirmation_status, whatsapp_flow_status");

    const { data: order } = orderId
      ? await query.eq("id", orderId).maybeSingle()
      : await query.eq("whatsapp_confirmation_wamid", contextWamid!).maybeSingle();

    if (!order) return;

    const updatePatch: Record<string, unknown> = {};
    if (decision === "confirmed") {
      updatePatch.whatsapp_confirmation_status = "confirmed";
      updatePatch.whatsapp_confirmed_at = new Date().toISOString();
      updatePatch.whatsapp_last_error = null;
      if (isFlow) updatePatch.whatsapp_flow_status = "confirmed";
      if (order.status === "pending") updatePatch.status = "confirmed";
    } else if (decision === "rejected") {
      updatePatch.whatsapp_confirmation_status = "rejected";
      if (isFlow) updatePatch.whatsapp_flow_status = "rejected";
    } else if (isFlow) {
      updatePatch.whatsapp_flow_status = "submitted";
    }

    if (Object.keys(updatePatch).length > 0) {
      await supabase.from("trx_orders").update(updatePatch).eq("id", order.id);
    }
  } catch (err) {
    console.error("trx_orders inbound sync skipped:", err instanceof Error ? err.message : "unknown");
  }
}

async function syncOrderFromStatus(
  supabase: ReturnType<typeof getServiceClient>,
  wamid: string,
  statusValue: string,
  errorMessage: string | null
) {
  try {
    const { data: order } = await supabase
      .from("trx_orders")
      .select("id, whatsapp_confirmation_status")
      .eq("whatsapp_confirmation_wamid", wamid)
      .maybeSingle();

    if (!order) return;

    const currentRank = ORDER_CONFIRM_STATUS_RANK[order.whatsapp_confirmation_status] ?? 0;
    const nextRank = ORDER_CONFIRM_STATUS_RANK[statusValue] ?? 0;
    // Never overwrite confirmed/rejected decisions with late delivery receipts.
    if (
      (order.whatsapp_confirmation_status === "confirmed" ||
        order.whatsapp_confirmation_status === "rejected") &&
      statusValue !== "failed"
    ) {
      return;
    }

    if (statusValue === "failed" || nextRank >= currentRank) {
      await supabase
        .from("trx_orders")
        .update({
          whatsapp_confirmation_status: statusValue,
          ...(errorMessage ? { whatsapp_last_error: errorMessage } : {}),
        })
        .eq("id", order.id);
    }
  } catch (err) {
    console.error("trx_orders status sync skipped:", err instanceof Error ? err.message : "unknown");
  }
}

function parseMessageContent(msg: Record<string, unknown>): {
  type: string;
  content: Record<string, unknown>;
  preview: string;
  interactiveResponse: Record<string, unknown> | null;
  flowResponse: Record<string, unknown> | null;
} {
  const msgType = typeof msg.type === "string" ? msg.type : "unknown";

  if (msgType === "text") {
    const body = typeof (msg.text as Record<string, unknown>)?.body === "string"
      ? ((msg.text as Record<string, unknown>).body as string)
      : "";
    return {
      type: "text",
      content: { body },
      preview: body.slice(0, 120),
      interactiveResponse: null,
      flowResponse: null,
    };
  }

  if (msgType === "image" || msgType === "sticker") {
    const media = (msg[msgType] as Record<string, unknown>) ?? {};
    const mediaId = typeof media.id === "string" ? media.id : null;
    const caption = typeof media.caption === "string" ? media.caption : "";
    const mimeType = typeof media.mime_type === "string" ? media.mime_type : null;
    const sha256 = typeof media.sha256 === "string" ? media.sha256 : null;
    return {
      type: "image",
      content: {
        body: caption,
        caption,
        media_id: mediaId,
        mime_type: mimeType,
        sha256,
        is_sticker: msgType === "sticker",
      },
      preview: caption ? caption.slice(0, 120) : msgType === "sticker" ? "Sticker" : "Photo",
      interactiveResponse: null,
      flowResponse: null,
    };
  }

  if (msgType === "interactive") {
    const interactive = (msg.interactive as Record<string, unknown>) ?? {};
    const subType = typeof interactive.type === "string" ? interactive.type : "interactive";

    if (subType === "button_reply") {
      const reply = (interactive.button_reply as Record<string, unknown>) ?? {};
      const title = typeof reply.title === "string" ? reply.title : "Button reply";
      return {
        type: "button_reply",
        content: { body: title, button_id: reply.id ?? null, title },
        preview: title.slice(0, 120),
        interactiveResponse: { type: "button_reply", id: reply.id ?? null, title },
        flowResponse: null,
      };
    }

    if (subType === "list_reply") {
      const reply = (interactive.list_reply as Record<string, unknown>) ?? {};
      const title = typeof reply.title === "string" ? reply.title : "List reply";
      return {
        type: "list_reply",
        content: {
          body: title,
          row_id: reply.id ?? null,
          title,
          description: reply.description ?? null,
        },
        preview: title.slice(0, 120),
        interactiveResponse: {
          type: "list_reply",
          id: reply.id ?? null,
          title,
          description: reply.description ?? null,
        },
        flowResponse: null,
      };
    }

    if (subType === "nfm_reply") {
      const nfm = (interactive.nfm_reply as Record<string, unknown>) ?? {};
      const rawResponseJson = typeof nfm.response_json === "string" ? nfm.response_json : "{}";
      let parsedJson: Record<string, unknown> = {};
      try {
        parsedJson = JSON.parse(rawResponseJson) as Record<string, unknown>;
      } catch {
        parsedJson = { raw: rawResponseJson };
      }

      const context = (msg.context as Record<string, unknown>) ?? {};
      const bodyLabel = typeof nfm.body === "string" ? nfm.body : "Flow response submitted";

      return {
        type: "flow_response",
        content: {
          body: bodyLabel,
          name: nfm.name ?? "flow",
          original_wamid: context.id ?? null,
        },
        preview: `Flow response: ${bodyLabel}`.slice(0, 120),
        interactiveResponse: null,
        flowResponse: {
          flow_token: typeof parsedJson.flow_token === "string" ? parsedJson.flow_token : null,
          name: typeof nfm.name === "string" ? nfm.name : "flow",
          response_json: parsedJson,
          original_message_wamid: typeof context.id === "string" ? context.id : null,
        },
      };
    }

    return {
      type: "interactive",
      content: { body: `Interactive message (${subType})` },
      preview: `Interactive (${subType})`,
      interactiveResponse: interactive,
      flowResponse: null,
    };
  }

  return {
    type: msgType,
    content: { body: `[${msgType} message]` },
    preview: `[${msgType}]`,
    interactiveResponse: null,
    flowResponse: null,
  };
}

Deno.serve(async (req) => {
  // GET: Meta Webhook Verification Challenge
  if (req.method === "GET") {
    const verifyToken = Deno.env.get("WHATSAPP_VERIFY_TOKEN")?.trim();
    if (!verifyToken) {
      return new Response("Webhook verify token not configured.", { status: 503 });
    }

    const url = new URL(req.url);
    const mode = url.searchParams.get("hub.mode") ?? "";
    const token = url.searchParams.get("hub.verify_token") ?? "";
    const challenge = url.searchParams.get("hub.challenge") ?? "";

    const valid = mode === "subscribe" && (await timingSafeEqualString(token, verifyToken));
    if (!valid || !challenge) {
      return new Response("Verification failed.", { status: 403 });
    }

    return new Response(challenge, {
      status: 200,
      headers: { "Content-Type": "text/plain; charset=utf-8" },
    });
  }

  if (req.method !== "POST") {
    return new Response("Method not allowed.", { status: 405 });
  }

  const appSecret = Deno.env.get("WHATSAPP_APP_SECRET")?.trim();
  if (!appSecret) {
    return new Response("Webhook app secret not configured.", { status: 503 });
  }

  const rawBuffer = new Uint8Array(await req.arrayBuffer());
  const signature = req.headers.get("x-hub-signature-256");
  const isSignatureValid = await verifyMetaSignature(rawBuffer, signature, appSecret);

  if (!isSignatureValid) {
    return new Response("Invalid signature.", { status: 401 });
  }

  let payload: Record<string, unknown>;
  try {
    payload = JSON.parse(new TextDecoder().decode(rawBuffer)) as Record<string, unknown>;
  } catch {
    return new Response("Invalid JSON.", { status: 400 });
  }

  const supabase = getServiceClient();
  const entries = Array.isArray(payload.entry) ? payload.entry : [];

  try {
    for (const rawEntry of entries) {
      const entry = rawEntry as Record<string, unknown>;
      const changes = Array.isArray(entry.changes) ? entry.changes : [];

      for (const rawChange of changes) {
        const change = rawChange as Record<string, unknown>;
        const value = (change.value as Record<string, unknown>) ?? {};
        const contacts = Array.isArray(value.contacts) ? value.contacts : [];
        const contactMap = new Map<string, string>();

        for (const c of contacts) {
          const contact = c as Record<string, unknown>;
          const waId = typeof contact.wa_id === "string" ? contact.wa_id : "";
          const profileName =
            typeof (contact.profile as Record<string, unknown>)?.name === "string"
              ? ((contact.profile as Record<string, unknown>).name as string)
              : "";
          if (waId && profileName) contactMap.set(waId, profileName);
        }

        // Handle incoming messages
        const messages = Array.isArray(value.messages) ? value.messages : [];
        for (const rawMsg of messages) {
          const msg = rawMsg as Record<string, unknown>;
          const wamid = typeof msg.id === "string" ? msg.id : "";
          const from = typeof msg.from === "string" ? msg.from : "";
          const tsSec = Number(msg.timestamp ?? "0");
          const createdAt =
            Number.isFinite(tsSec) && tsSec > 0
              ? new Date(tsSec * 1000).toISOString()
              : new Date().toISOString();

          const eventKey = wamid
            ? `msg:${wamid}`
            : `msg:${await sha256Hex(JSON.stringify(msg))}`;

          const { error: eventInsertErr } = await supabase
            .from("wa_webhook_events")
            .insert({
              event_key: eventKey,
              event_type: "message",
              payload: msg,
              processing_status: "received",
            });

          // Unique violation => already processed, skip idempotently
          if (eventInsertErr?.code === "23505") {
            continue;
          }

          if (!from) {
            await supabase
              .from("wa_webhook_events")
              .update({
                processing_status: "ignored",
                error_message: "Missing sender phone number.",
                processed_at: new Date().toISOString(),
              })
              .eq("event_key", eventKey);
            continue;
          }

          const { conversationId } = await ensureConversationForContact(
            supabase,
            from,
            contactMap.get(from)
          );

          const parsed = parseMessageContent(msg);

          const { error: msgInsertErr } = await supabase.from("wa_messages").insert({
            conversation_id: conversationId,
            wamid: wamid || null,
            direction: "inbound",
            message_type: parsed.type,
            message_content: parsed.content,
            message_status: "delivered",
            interactive_response: parsed.interactiveResponse,
            flow_response: parsed.flowResponse,
            raw_metadata: {
              context: msg.context ?? null,
              timestamp: msg.timestamp ?? null,
            },
            created_at: createdAt,
          });

          if (msgInsertErr && msgInsertErr.code !== "23505") {
            await supabase
              .from("wa_webhook_events")
              .update({
                processing_status: "failed",
                error_message: msgInsertErr.message,
                processed_at: new Date().toISOString(),
              })
              .eq("event_key", eventKey);
            continue;
          }

          // Increment unread count and update conversation preview
          const { data: currentConv } = await supabase
            .from("wa_conversations")
            .select("unread_count")
            .eq("id", conversationId)
            .single();

          await supabase
            .from("wa_conversations")
            .update({
              last_message_at: createdAt,
              last_message_preview: parsed.preview,
              last_message_direction: "inbound",
              last_message_status: "delivered",
              unread_count: (currentConv?.unread_count ?? 0) + 1,
            })
            .eq("id", conversationId);

          await syncOrderFromInboundReply(supabase, msg, parsed);

          await supabase
            .from("wa_webhook_events")
            .update({
              processing_status: "processed",
              processed_at: new Date().toISOString(),
            })
            .eq("event_key", eventKey);
        }

        // Handle outgoing message status updates
        const statuses = Array.isArray(value.statuses) ? value.statuses : [];
        for (const rawStatus of statuses) {
          const st = rawStatus as Record<string, unknown>;
          const wamid = typeof st.id === "string" ? st.id : "";
          const statusValue = typeof st.status === "string" ? st.status.toLowerCase() : "";
          const tsSec = typeof st.timestamp === "string" ? st.timestamp : String(st.timestamp ?? "");
          const eventKey = `status:${wamid}:${statusValue}:${tsSec}`;

          const { error: eventInsertErr } = await supabase
            .from("wa_webhook_events")
            .insert({
              event_key: eventKey,
              event_type: "status",
              payload: st,
              processing_status: "received",
            });

          if (eventInsertErr?.code === "23505") continue;

          if (!wamid || !(statusValue in STATUS_RANK)) {
            await supabase
              .from("wa_webhook_events")
              .update({
                processing_status: "ignored",
                processed_at: new Date().toISOString(),
              })
              .eq("event_key", eventKey);
            continue;
          }

          const { data: existingMsg } = await supabase
            .from("wa_messages")
            .select("id, conversation_id, message_status")
            .eq("wamid", wamid)
            .maybeSingle();

          if (existingMsg) {
            const currentRank = STATUS_RANK[existingMsg.message_status] ?? 0;
            const nextRank = STATUS_RANK[statusValue] ?? 0;
            const shouldUpdate = statusValue === "failed" || nextRank >= currentRank;

            if (shouldUpdate) {
              const firstErr = Array.isArray(st.errors)
                ? (st.errors[0] as Record<string, unknown> | undefined)
                : undefined;
              const errorMessage =
                statusValue === "failed" && typeof firstErr?.title === "string"
                  ? firstErr.title
                  : statusValue === "failed" && typeof firstErr?.message === "string"
                  ? firstErr.message
                  : null;

              await supabase
                .from("wa_messages")
                .update({
                  message_status: statusValue,
                  ...(errorMessage ? { error_message: errorMessage } : {}),
                })
                .eq("id", existingMsg.id);

              await supabase
                .from("wa_conversations")
                .update({ last_message_status: statusValue })
                .eq("id", existingMsg.conversation_id)
                .eq("last_message_direction", "outbound");
            }
          }

          const stFirstErr = Array.isArray(st.errors)
            ? (st.errors[0] as Record<string, unknown> | undefined)
            : undefined;
          const stErrorMsg =
            statusValue === "failed" && typeof stFirstErr?.title === "string"
              ? stFirstErr.title
              : statusValue === "failed" && typeof stFirstErr?.message === "string"
              ? stFirstErr.message
              : null;
          await syncOrderFromStatus(supabase, wamid, statusValue, stErrorMsg);

          await supabase
            .from("wa_webhook_events")
            .update({
              processing_status: "processed",
              processed_at: new Date().toISOString(),
            })
            .eq("event_key", eventKey);
        }
      }
    }
  } catch (err) {
    console.error("wa-webhook processing error", err instanceof Error ? err.message : "unknown");
    return new Response("Webhook processing failed.", { status: 500 });
  }

  return new Response(JSON.stringify({ ok: true }), {
    status: 200,
    headers: { "Content-Type": "application/json" },
  });
});
