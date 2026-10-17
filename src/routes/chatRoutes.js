const express = require("express");
const chatController = require("../controllers/chatController");
const authMiddleware = require("../middleware/authMiddleware");

const router = express.Router();
const formParser = express.urlencoded({ extended: false });

router.get("/config", chatController.getConfig);
router.post("/session/start", authMiddleware.optionalAuth, chatController.startWebSession);
router.post("/message", authMiddleware.optionalAuth, chatController.sendWebMessage);
router.get("/session/:id", authMiddleware.requireAuth, authMiddleware.requireAdmin, chatController.getSession);
router.post("/voice/callback", authMiddleware.optionalAuth, chatController.requestVoiceCallback);

router.post("/whatsapp/incoming", formParser, chatController.whatsappIncoming);
router.post("/whatsapp/status", formParser, chatController.whatsappStatus);

router.post("/sms/incoming", formParser, chatController.smsIncoming);
router.post("/sms/status", formParser, chatController.smsStatus);

router.post("/voice/incoming", formParser, chatController.voiceIncoming);
router.post("/voice/process", formParser, chatController.voiceProcess);
router.post("/voice/connect", formParser, chatController.voiceConnect);
router.post("/voice/status", formParser, chatController.voiceStatus);

module.exports = router;
