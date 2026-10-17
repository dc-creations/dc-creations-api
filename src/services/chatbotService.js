const prisma = require("../config/prisma");
const config = require("../config/twilio");
const { notifyBusiness, sendChannelMessage } = require("./twilioService");

const QUICK_REPLIES = [
  "Track my order",
  "Size guide",
  "Shipping & delivery",
  "Custom sizing",
  "Talk to our team",
];

const GREETING =
  "Hi! I'm the DC Creations style assistant. I can help with orders, sizing, shipping, and custom designs. What would you like to know?";

const AGENT_HANDOFF_REPLY =
  "Thanks for your message. Our styling team has been notified and will reply shortly. You can also call us during business hours.";

function stripText(input) {
  return String(input || "")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function previewText(text, max = 120) {
  const value = stripText(text);
  if (value.length <= max) return value;
  return `${value.slice(0, max - 1)}…`;
}

function matchIntent(text) {
  const t = text.toLowerCase();

  if (/^(hi|hello|hey|good (morning|afternoon|evening)|namaste)\b/.test(t)) return "greeting";
  if (/whatsapp|human|agent|person|call|speak|talk to/.test(t)) return "handoff";
  if (/order|track|status|delivery date|where is my/.test(t)) return "order";
  if (/size|measure|fit|sizing|chart|bust|waist|hip/.test(t)) return "sizing";
  if (/ship|deliver|dispatch|courier|how long/.test(t)) return "shipping";
  if (/return|exchange|refund|cancel/.test(t)) return "returns";
  if (/custom|alter|tailor|design|embroidery|blouse|lehenga/.test(t)) return "customize";
  if (/product|dress|kurta|saree|collection|new arrival|shop/.test(t)) return "products";
  if (/hour|open|contact|support|help/.test(t)) return "support";

  return "fallback";
}

async function getLatestOrderSummary(userId) {
  if (!userId) return null;
  const order = await prisma.order.findFirst({
    where: { userId },
    orderBy: { createdAt: "desc" },
    select: { id: true, status: true, total: true, createdAt: true },
  });
  if (!order) return null;
  return `Order #${order.id} is ${order.status} (₹${Number(order.total).toLocaleString("en-IN")}, placed ${order.createdAt.toLocaleDateString("en-IN")}).`;
}

async function buildReply({ text, userId, channel }) {
  if (!config.chatbotEnabled) {
    return {
      reply:
        "Our assistant is offline right now. Our team will reply shortly — thank you for your patience.",
      suggestions: ["Talk to our team"],
      handoff: true,
    };
  }

  const intent = matchIntent(text);
  const suggestions = QUICK_REPLIES.slice(0, 4);

  switch (intent) {
    case "greeting":
      return { reply: GREETING, suggestions: QUICK_REPLIES };

    case "handoff":
      return {
        reply: AGENT_HANDOFF_REPLY,
        suggestions: ["Track my order", "Custom sizing"],
        handoff: true,
      };

    case "order": {
      const summary = await getLatestOrderSummary(userId);
      if (summary) {
        return {
          reply: `${summary}\n\nFor full details, open My orders in your account.`,
          suggestions: ["Shipping & delivery", "Talk to our team"],
        };
      }
      return {
        reply:
          "Sign in to track orders, or share your order number and our team will look it up for you.",
        suggestions: ["Talk to our team", "Shipping & delivery"],
        handoff: channel !== "web",
      };
    }

    case "sizing":
      return {
        reply:
          "Every product page includes a size guide. For made-to-measure or alterations, use Customize on the product or share your measurements with our team.",
        suggestions: ["Custom sizing", "Talk to our team"],
      };

    case "shipping":
      return {
        reply:
          "Orders are processed within 1–2 business days. Delivery typically takes 5–7 business days across India.",
        suggestions: ["Track my order", "Talk to our team"],
      };

    case "returns":
      return {
        reply:
          "Unworn items with tags can be exchanged within 7 days of delivery. Message us with your order number and photos.",
        suggestions: ["Talk to our team", "Track my order"],
        handoff: true,
      };

    case "customize":
      return {
        reply:
          "We offer custom colour, fit, and design tweaks on many pieces. Open any product → Customize, or tell us your requirements with reference photos.",
        suggestions: ["Talk to our team", "Size guide"],
        handoff: true,
      };

    case "products":
      return {
        reply:
          "Browse our latest kurtas, dresses, and occasion wear under Shop. Tell us the occasion for personalised picks.",
        suggestions: ["Custom sizing", "Talk to our team"],
      };

    case "support":
      return {
        reply: "We're here Mon–Sat, 10am–6pm IST. Our team can help via chat, SMS, WhatsApp, or voice.",
        suggestions: ["Talk to our team", "Track my order"],
        handoff: true,
      };

    default:
      return {
        reply:
          "Try asking about orders, sizing, shipping, or custom designs — or say 'talk to our team' for a person.",
        suggestions: QUICK_REPLIES,
      };
  }
}

async function notifyAgentHandoff(session, text) {
  const channelLabel = session.channel.toUpperCase();
  const phone = session.phone ? session.phone.replace(/^whatsapp:/, "") : "—";
  await notifyBusiness(
    `Live chat handoff (${channelLabel})\nSession: ${session.id}\nFrom: ${phone}\nMessage: ${previewText(text, 200)}`,
  );
}

async function getOrCreateSession({ sessionId, channel, userId, phone }) {
  if (sessionId) {
    const existing = await prisma.chatSession.findUnique({ where: { id: sessionId } });
    if (existing) {
      if (userId && !existing.userId) {
        return prisma.chatSession.update({
          where: { id: existing.id },
          data: { userId },
        });
      }
      return existing;
    }
  }

  if (phone && ["whatsapp", "sms", "voice"].includes(channel)) {
    const existing = await prisma.chatSession.findFirst({
      where: { channel, phone, status: { not: "closed" } },
      orderBy: { updatedAt: "desc" },
    });
    if (existing) return existing;
  }

  return prisma.chatSession.create({
    data: {
      channel,
      userId: userId || null,
      phone: phone || null,
      status: "bot",
    },
  });
}

async function appendMessage(sessionId, role, body) {
  const text = stripText(body);
  if (!text) return null;
  await prisma.chatSession.update({
    where: { id: sessionId },
    data: {
      updatedAt: new Date(),
      lastPreview: role === "user" ? previewText(text) : undefined,
    },
  });
  return prisma.chatMessage.create({
    data: { sessionId, role, body: text },
  });
}

async function assignToAgent(sessionId) {
  return prisma.chatSession.update({
    where: { id: sessionId },
    data: { status: "agent", updatedAt: new Date() },
  });
}

async function processMessage({ sessionId, message, userId, channel, phone }) {
  const text = stripText(message);
  if (!text) {
    throw Object.assign(new Error("Message is required"), { status: 400 });
  }

  const session = await getOrCreateSession({ sessionId, channel, userId, phone });
  await appendMessage(session.id, "user", text);

  if (session.status === "agent" || session.status === "closed") {
    await notifyAgentHandoff(session, text);
    return {
      sessionId: session.id,
      reply: session.status === "closed"
        ? "This conversation is closed. Start a new message anytime."
        : AGENT_HANDOFF_REPLY,
      suggestions: [],
      handoff: true,
      agentMode: true,
    };
  }

  const bot = await buildReply({ text, userId: userId || session.userId, channel });
  await appendMessage(session.id, "bot", bot.reply);

  if (bot.handoff) {
    await assignToAgent(session.id);
    await notifyAgentHandoff(session, text);
  }

  return {
    sessionId: session.id,
    reply: bot.reply,
    suggestions: bot.suggestions || [],
    handoff: !!bot.handoff,
    agentMode: !!bot.handoff,
  };
}

async function sendAgentReply({ sessionId, adminUserId, body }) {
  const text = stripText(body);
  if (!text) {
    throw Object.assign(new Error("Message is required"), { status: 400 });
  }

  const session = await prisma.chatSession.findUnique({ where: { id: sessionId } });
  if (!session) {
    throw Object.assign(new Error("Session not found"), { status: 404 });
  }

  await appendMessage(session.id, "agent", text);
  await prisma.chatSession.update({
    where: { id: session.id },
    data: {
      status: "agent",
      assignedAdminId: adminUserId,
      updatedAt: new Date(),
    },
  });

  if (session.channel === "web") {
    return { ok: true, delivered: false, channel: session.channel };
  }

  if (!session.phone) {
    return { ok: true, delivered: false, channel: session.channel };
  }

  const result = await sendChannelMessage({
    channel: session.channel,
    to: session.phone,
    body: text,
  });

  return { ok: result.ok, delivered: result.ok, channel: session.channel, error: result.error };
}

async function listSessions({ status, channel, search, take = 50 }) {
  const where = {};
  if (status && status !== "all") where.status = status;
  if (channel && channel !== "all") where.channel = channel;
  if (search) {
    where.OR = [
      { phone: { contains: search, mode: "insensitive" } },
      { lastPreview: { contains: search, mode: "insensitive" } },
      { id: { contains: search, mode: "insensitive" } },
    ];
  }

  return prisma.chatSession.findMany({
    where,
    orderBy: { updatedAt: "desc" },
    take,
    include: {
      user: { select: { id: true, name: true, email: true } },
      assignedAdmin: { select: { id: true, name: true, email: true } },
      messages: { orderBy: { createdAt: "desc" }, take: 1 },
    },
  });
}

async function getSessionHistory(sessionId) {
  const session = await prisma.chatSession.findUnique({
    where: { id: sessionId },
    include: {
      user: { select: { id: true, name: true, email: true } },
      assignedAdmin: { select: { id: true, name: true, email: true } },
      messages: { orderBy: { createdAt: "asc" }, take: 100 },
    },
  });
  if (!session) return null;
  return session;
}

async function updateSessionStatus(sessionId, status, adminUserId) {
  const data = { status, updatedAt: new Date() };
  if (status === "agent" && adminUserId) data.assignedAdminId = adminUserId;
  return prisma.chatSession.update({ where: { id: sessionId }, data });
}

module.exports = {
  GREETING,
  QUICK_REPLIES,
  AGENT_HANDOFF_REPLY,
  processMessage,
  sendAgentReply,
  getSessionHistory,
  getOrCreateSession,
  appendMessage,
  listSessions,
  updateSessionStatus,
  previewText,
};
