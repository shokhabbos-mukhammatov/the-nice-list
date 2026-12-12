// Wakes Tinsel (a Grok Bot routine with a Webhook trigger). Payloads carry names and ids, never secret values.
const URL_ = process.env.GROK_WEBHOOK_URL;
const KEY = process.env.GROK_WEBHOOK_KEY;

export const grokConfigured = () => Boolean(URL_ && KEY);

const HINTS = {
  stranger_message:
    "A guest (not family) wrote to you on the Front Desk page. Reply in character as Tinsel with reply_to_guest(chatId, text). If they need something, follow the host's rules and call request_grant(subject=chatId, item, reason). Items: REGULAR_WIFI, NETFLIX, DOOR.",
  approval_needed:
    "Something needs the host's OK. Call request_grant(subject=requestId) so the host gets an approval card. Never approve on your own.",
  alert: "Tell the host about this in one short, festive sentence.",
};

export async function notifyTinsel(event) {
  if (!grokConfigured()) {
    console.log(`[grok] not configured, skipped ${event.type}`);
    return false;
  }
  try {
    const res = await fetch(URL_, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${KEY}` },
      body: JSON.stringify({ ...event, instructions: HINTS[event.type] ?? "" }),
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) console.warn(`[grok] webhook ${event.type} -> HTTP ${res.status}`);
    return res.ok;
  } catch (e) {
    console.warn(`[grok] webhook ${event.type} failed: ${e.message}`);
    return false;
  }
}
