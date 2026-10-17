const twilio = require("twilio");
const config = require("../config/twilio");

let client = null;

function getClient() {
  if (!config.hasCredentials()) return null;
  if (!client) {
    client = twilio(config.accountSid, config.authToken);
  }
  return client;
}

function normalizeWhatsAppAddress(phone) {
  if (!phone) return null;
  const raw = String(phone).trim();
  if (raw.startsWith("whatsapp:")) return raw;
  const digits = raw.replace(/\D/g, "");
  if (!digits) return null;
  let normalized = digits;
  if (normalized.length === 10) normalized = `91${normalized}`;
  return `whatsapp:+${normalized}`;
}

function normalizeSmsAddress(phone) {
  if (!phone) return null;
  const digits = String(phone).replace(/\D/g, "");
  if (!digits) return null;
  let normalized = digits;
  if (normalized.length === 10) normalized = `91${normalized}`;
  return `+${normalized}`;
}

function validateWebhook(req, webhookUrl) {
  const url = webhookUrl || config.webhookUrl;
  if (!config.authToken || !url) return true;
  const signature = req.headers["x-twilio-signature"];
  if (!signature) return false;
  return twilio.validateRequest(config.authToken, signature, url, req.body || {});
}

async function sendWhatsApp({ to, body }) {
  const twilioClient = getClient();
  const destination = normalizeWhatsAppAddress(to);
  if (!twilioClient || !destination || !body || !config.whatsappFrom) {
    return { ok: false, skipped: true, reason: "WhatsApp not configured or invalid recipient" };
  }

  try {
    const message = await twilioClient.messages.create({
      from: config.whatsappFrom,
      to: destination,
      body: String(body).slice(0, 1600),
    });
    return { ok: true, sid: message.sid };
  } catch (err) {
    console.error("[twilio] WhatsApp send failed:", err.message);
    return { ok: false, error: err.message };
  }
}

async function sendSms({ to, body }) {
  const twilioClient = getClient();
  const destination = normalizeSmsAddress(to);
  if (!twilioClient || !destination || !body || !config.smsFrom) {
    return { ok: false, skipped: true, reason: "SMS not configured or invalid recipient" };
  }

  try {
    const message = await twilioClient.messages.create({
      from: config.smsFrom,
      to: destination,
      body: String(body).slice(0, 1600),
    });
    return { ok: true, sid: message.sid };
  } catch (err) {
    console.error("[twilio] SMS send failed:", err.message);
    return { ok: false, error: err.message };
  }
}

async function sendChannelMessage({ channel, to, body }) {
  if (channel === "whatsapp") return sendWhatsApp({ to, body });
  if (channel === "sms") return sendSms({ to, body });
  return { ok: false, skipped: true, reason: "Channel does not support outbound messaging" };
}

async function notifyBusiness(body) {
  if (!config.notificationsEnabled) {
    return { ok: false, skipped: true, reason: "Notifications disabled" };
  }
  return sendWhatsApp({ to: config.whatsappNotifyTo, body });
}

async function initiateVoiceCall({ to, twimlUrl }) {
  const twilioClient = getClient();
  const destination = normalizeSmsAddress(to);
  if (!twilioClient || !destination || !config.voiceFrom) {
    return { ok: false, skipped: true, reason: "Voice not configured" };
  }

  try {
    const call = await twilioClient.calls.create({
      from: config.voiceFrom,
      to: destination,
      url: twimlUrl,
    });
    return { ok: true, sid: call.sid };
  } catch (err) {
    console.error("[twilio] voice call failed:", err.message);
    return { ok: false, error: err.message };
  }
}

module.exports = {
  getClient,
  normalizeWhatsAppAddress,
  normalizeSmsAddress,
  validateWebhook,
  sendWhatsApp,
  sendSms,
  sendChannelMessage,
  notifyBusiness,
  initiateVoiceCall,
  isConfigured: () => config.isConfigured(),
};
