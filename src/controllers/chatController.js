const { MessagingResponse, VoiceResponse } = require("twilio").twiml;
const config = require("../config/twilio");
const chatbotService = require("../services/chatbotService");
const {
  validateWebhook,
  normalizeWhatsAppAddress,
  normalizeSmsAddress,
  initiateVoiceCall,
} = require("../services/twilioService");

exports.getConfig = (_req, res) => {
  const baseUrl = (process.env.BASE_URL || "").replace(/\/$/, "");
  return res.json({
    chatEnabled: config.chatbotEnabled,
    whatsappEnabled: config.isWhatsAppEnabled(),
    whatsappNumber: config.publicWhatsAppNumber(),
    smsEnabled: config.isSmsEnabled(),
    smsNumber: config.publicSmsNumber(),
    voiceEnabled: config.isVoiceEnabled(),
    voiceNumber: config.publicVoiceNumber(),
    quickReplies: chatbotService.QUICK_REPLIES,
    greeting: chatbotService.GREETING,
    channels: {
      web: config.chatbotEnabled,
      whatsapp: config.isWhatsAppEnabled(),
      sms: config.isSmsEnabled(),
      voice: config.isVoiceEnabled(),
    },
    voiceCallbackPath: baseUrl ? `${baseUrl}/dcc/chat/voice/connect` : "",
  });
};

exports.sendWebMessage = async (req, res) => {
  try {
    const message = String(req.body.message || "").trim();
    const sessionId = req.body.sessionId ? String(req.body.sessionId) : null;
    const userId = req.userId || null;

    const result = await chatbotService.processMessage({
      sessionId,
      message,
      userId,
      channel: "web",
    });

    return res.json(result);
  } catch (err) {
    const status = err.status || 500;
    return res.status(status).json({ error: err.message || "Could not process message" });
  }
};

exports.getSession = async (req, res) => {
  try {
    const session = await chatbotService.getSessionHistory(req.params.id);
    if (!session) return res.status(404).json({ error: "Session not found" });
    return res.json(session);
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
};

exports.startWebSession = async (req, res) => {
  try {
    const userId = req.userId || null;
    const session = await chatbotService.getOrCreateSession({
      channel: "web",
      userId,
    });
    await chatbotService.appendMessage(session.id, "bot", chatbotService.GREETING);
    return res.json({
      sessionId: session.id,
      reply: chatbotService.GREETING,
      suggestions: chatbotService.QUICK_REPLIES,
      handoff: false,
    });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
};

exports.whatsappIncoming = async (req, res) => {
  try {
    if (!validateWebhook(req, config.webhookUrl)) {
      return res.status(403).send("Forbidden");
    }

    const from = normalizeWhatsAppAddress(req.body.From);
    const body = String(req.body.Body || "").trim();

    const result = await chatbotService.processMessage({
      message: body || "hello",
      channel: "whatsapp",
      phone: from,
    });

    const twiml = new MessagingResponse();
    if (result.agentMode && result.handoff) {
      twiml.message(result.reply);
    } else {
      twiml.message(result.reply);
    }
    res.type("text/xml");
    return res.send(twiml.toString());
  } catch (err) {
    const twiml = new MessagingResponse();
    twiml.message("Sorry, something went wrong. Please try again in a moment.");
    res.type("text/xml");
    return res.send(twiml.toString());
  }
};

exports.smsIncoming = async (req, res) => {
  try {
    if (!validateWebhook(req, config.smsWebhookUrl || config.webhookUrl)) {
      return res.status(403).send("Forbidden");
    }

    const from = normalizeSmsAddress(req.body.From);
    const body = String(req.body.Body || "").trim();

    const result = await chatbotService.processMessage({
      message: body || "hello",
      channel: "sms",
      phone: from,
    });

    const twiml = new MessagingResponse();
    twiml.message(result.reply);
    res.type("text/xml");
    return res.send(twiml.toString());
  } catch (err) {
    const twiml = new MessagingResponse();
    twiml.message("Sorry, something went wrong. Please try again.");
    res.type("text/xml");
    return res.send(twiml.toString());
  }
};

exports.voiceIncoming = async (req, res) => {
  const twiml = new VoiceResponse();
  const baseUrl = (process.env.BASE_URL || "").replace(/\/$/, "");

  if (!config.isVoiceEnabled()) {
    twiml.say({ voice: "Polly.Aditi" }, "Voice support is unavailable right now. Please message us on WhatsApp.");
    twiml.hangup();
    res.type("text/xml");
    return res.send(twiml.toString());
  }

  const gather = twiml.gather({
    input: "speech",
    speechTimeout: "auto",
    action: baseUrl ? `${baseUrl}/dcc/chat/voice/process` : "/dcc/chat/voice/process",
    method: "POST",
  });
  gather.say(
    { voice: "Polly.Aditi" },
    "Welcome to D C Creations. Ask about orders, sizing, shipping, or custom designs. You can also say talk to our team.",
  );

  twiml.say({ voice: "Polly.Aditi" }, "We did not hear anything. Goodbye.");
  twiml.hangup();
  res.type("text/xml");
  return res.send(twiml.toString());
};

exports.voiceProcess = async (req, res) => {
  const twiml = new VoiceResponse();
  const baseUrl = (process.env.BASE_URL || "").replace(/\/$/, "");
  const from = normalizeSmsAddress(req.body.From);
  const speech = String(req.body.SpeechResult || "").trim();

  try {
    const result = await chatbotService.processMessage({
      message: speech || "hello",
      channel: "voice",
      phone: from,
    });

    if (result.handoff && config.voiceForwardTo) {
      twiml.say({ voice: "Polly.Aditi" }, "Connecting you to our styling team. Please hold.");
      twiml.dial(config.voiceForwardTo);
    } else {
      twiml.say({ voice: "Polly.Aditi" }, result.reply);
      twiml.redirect({ method: "POST" }, baseUrl ? `${baseUrl}/dcc/chat/voice/incoming` : "/dcc/chat/voice/incoming");
    }
  } catch {
    twiml.say({ voice: "Polly.Aditi" }, "Sorry, something went wrong. Please try again later.");
    twiml.hangup();
  }

  res.type("text/xml");
  return res.send(twiml.toString());
};

exports.voiceConnect = (_req, res) => {
  const twiml = new VoiceResponse();
  if (config.voiceForwardTo) {
    twiml.say({ voice: "Polly.Aditi" }, "Connecting you to D C Creations.");
    twiml.dial(config.voiceForwardTo);
  } else {
    twiml.say({ voice: "Polly.Aditi" }, "Our team is unavailable right now.");
    twiml.hangup();
  }
  res.type("text/xml");
  return res.send(twiml.toString());
};

exports.requestVoiceCallback = async (req, res) => {
  try {
    const phone = String(req.body.phone || "").trim();
    if (!phone) {
      return res.status(400).json({ error: "Phone number is required" });
    }
    if (!config.isVoiceEnabled()) {
      return res.status(503).json({ error: "Voice is not enabled" });
    }

    const baseUrl = (process.env.BASE_URL || "").replace(/\/$/, "");
    const twimlUrl = `${baseUrl}/dcc/chat/voice/connect`;
    const result = await initiateVoiceCall({ to: phone, twimlUrl });

    if (!result.ok) {
      return res.status(502).json({ error: result.error || "Could not start call" });
    }

    await chatbotService.processMessage({
      message: "Customer requested a voice callback",
      channel: "voice",
      phone: normalizeSmsAddress(phone),
    });

    return res.json({ ok: true, message: "We are calling you now." });
  } catch (err) {
    return res.status(500).json({ error: err.message || "Could not request call" });
  }
};

exports.whatsappStatus = (_req, res) => {
  res.status(200).send("OK");
};

exports.smsStatus = (_req, res) => {
  res.status(200).send("OK");
};

exports.voiceStatus = (_req, res) => {
  res.status(200).send("OK");
};
