const chatbotService = require("../services/chatbotService");
const { initiateVoiceCall } = require("../services/twilioService");
const config = require("../config/twilio");

exports.listSessions = async (req, res) => {
  try {
    const status = req.query.status ? String(req.query.status) : "all";
    const channel = req.query.channel ? String(req.query.channel) : "all";
    const search = req.query.search ? String(req.query.search).trim() : "";
    const sessions = await chatbotService.listSessions({ status, channel, search });
    return res.json(sessions);
  } catch (err) {
    return res.status(500).json({ error: err.message });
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

exports.sendReply = async (req, res) => {
  try {
    const body = String(req.body.message || "").trim();
    const result = await chatbotService.sendAgentReply({
      sessionId: req.params.id,
      adminUserId: req.userId,
      body,
    });
    return res.json(result);
  } catch (err) {
    const status = err.status || 500;
    return res.status(status).json({ error: err.message || "Could not send reply" });
  }
};

exports.updateStatus = async (req, res) => {
  try {
    const status = String(req.body.status || "").trim();
    if (!["bot", "agent", "closed"].includes(status)) {
      return res.status(400).json({ error: "Invalid status" });
    }
    const session = await chatbotService.updateSessionStatus(
      req.params.id,
      status,
      req.userId,
    );
    return res.json(session);
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
};

exports.initiateCall = async (req, res) => {
  try {
    const session = await chatbotService.getSessionHistory(req.params.id);
    if (!session) return res.status(404).json({ error: "Session not found" });
    if (!session.phone) {
      return res.status(400).json({ error: "No phone number on this conversation" });
    }
    if (!config.isVoiceEnabled()) {
      return res.status(503).json({ error: "Voice is not enabled" });
    }

    const baseUrl = (process.env.BASE_URL || "").replace(/\/$/, "");
    const result = await initiateVoiceCall({
      to: session.phone.replace(/^whatsapp:/, ""),
      twimlUrl: `${baseUrl}/dcc/chat/voice/connect`,
    });

    if (!result.ok) {
      return res.status(502).json({ error: result.error || "Could not start call" });
    }

    return res.json({ ok: true, sid: result.sid });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
};
