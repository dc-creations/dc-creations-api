const path = require("path");
require("dotenv").config({ path: path.join(__dirname, "..", "..", ".env") });

function envFlag(name, fallback = false) {
  const value = process.env[name];
  if (value == null || value === "") return fallback;
  return ["1", "true", "yes", "on"].includes(String(value).toLowerCase());
}

function normalizeWhatsAppAddress(value) {
  if (!value) return "";
  const raw = String(value).trim();
  if (raw.startsWith("whatsapp:")) return raw;
  const digits = raw.replace(/\D/g, "");
  if (!digits) return raw;
  return `whatsapp:+${digits}`;
}

function normalizePhone(value) {
  if (!value) return "";
  const raw = String(value).trim();
  const digits = raw.replace(/\D/g, "");
  if (!digits) return "";
  return `+${digits}`;
}

function publicDigits(value) {
  return normalizePhone(value).replace(/^\+/, "");
}

module.exports = {
  get accountSid() {
    return process.env.TWILIO_ACCOUNT_SID || "";
  },
  get authToken() {
    return process.env.TWILIO_AUTH_TOKEN || "";
  },
  get whatsappFrom() {
    return normalizeWhatsAppAddress(process.env.TWILIO_WHATSAPP_FROM);
  },
  get whatsappNotifyTo() {
    return normalizeWhatsAppAddress(process.env.TWILIO_WHATSAPP_NOTIFY_TO);
  },
  get phoneNumber() {
    return normalizePhone(process.env.TWILIO_PHONE_NUMBER || process.env.TWILIO_SMS_FROM || "");
  },
  get smsFrom() {
    return normalizePhone(process.env.TWILIO_SMS_FROM || process.env.TWILIO_PHONE_NUMBER || "");
  },
  get voiceFrom() {
    return normalizePhone(process.env.TWILIO_VOICE_FROM || process.env.TWILIO_PHONE_NUMBER || "");
  },
  get voiceForwardTo() {
    return normalizePhone(process.env.TWILIO_VOICE_FORWARD_TO || process.env.TWILIO_WHATSAPP_NOTIFY_TO || "");
  },
  get webhookUrl() {
    return (process.env.TWILIO_WEBHOOK_URL || "").trim();
  },
  get smsWebhookUrl() {
    return (process.env.TWILIO_SMS_WEBHOOK_URL || "").trim();
  },
  get voiceWebhookUrl() {
    return (process.env.TWILIO_VOICE_WEBHOOK_URL || "").trim();
  },
  get notificationsEnabled() {
    return envFlag("TWILIO_NOTIFICATIONS_ENABLED", true);
  },
  get chatbotEnabled() {
    return envFlag("TWILIO_CHATBOT_ENABLED", true);
  },
  get whatsappEnabled() {
    return envFlag("TWILIO_WHATSAPP_ENABLED", true);
  },
  get smsEnabled() {
    return envFlag("TWILIO_SMS_ENABLED", true);
  },
  get voiceEnabled() {
    return envFlag("TWILIO_VOICE_ENABLED", true);
  },
  hasCredentials() {
    return Boolean(this.accountSid && this.authToken);
  },
  isConfigured() {
    return Boolean(this.hasCredentials() && this.whatsappFrom);
  },
  isWhatsAppEnabled() {
    return this.whatsappEnabled && this.isConfigured();
  },
  isSmsEnabled() {
    return this.smsEnabled && this.hasCredentials() && Boolean(this.smsFrom);
  },
  isVoiceEnabled() {
    return this.voiceEnabled && this.hasCredentials() && Boolean(this.voiceFrom);
  },
  publicWhatsAppNumber() {
    return publicDigits(this.whatsappFrom);
  },
  publicSmsNumber() {
    return publicDigits(this.smsFrom);
  },
  publicVoiceNumber() {
    return publicDigits(this.voiceFrom);
  },
};
