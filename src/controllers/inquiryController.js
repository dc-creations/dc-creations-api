const prisma = require("../config/prisma");
const {
  notifyInquiryCreated,
  notifyInquiryReply,
} = require("../services/notificationService");

const MAX_TEXT_CHARS = 1000;
const MAX_IMAGES = 10;

function stripHtml(html) {
  return String(html || "")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

exports.customerCreate = async (req, res) => {
  try {
    const userId = req.userId;
    const subject = String(req.body.subject || "").trim();
    const messageHtml = String(req.body.messageHtml || "").trim();
    let imageUrls = Array.isArray(req.body.imageUrls) ? req.body.imageUrls : [];

    const plain = stripHtml(messageHtml);
    if (!subject) return res.status(400).json({ error: "Subject is required" });
    if (!plain) return res.status(400).json({ error: "Message is required" });
    if (plain.length > MAX_TEXT_CHARS) {
      return res.status(400).json({ error: `Message cannot exceed ${MAX_TEXT_CHARS} characters` });
    }

    imageUrls = imageUrls.filter((url) => typeof url === "string" && url.trim()).slice(0, MAX_IMAGES);

    const inquiry = await prisma.inquiry.create({
      data: {
        userId,
        subject,
        messageHtml,
        images: { create: imageUrls.map((imageUrl, i) => ({ imageUrl, sortOrder: i })) },
      },
      include: {
        images: { orderBy: { sortOrder: "asc" } },
        replies: { orderBy: { createdAt: "asc" } },
      },
    });

    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: { name: true, email: true },
    });
    notifyInquiryCreated(inquiry, user).catch(() => {});

    return res.status(201).json(inquiry);
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
};

exports.customerListMine = async (req, res) => {
  try {
    const userId = req.userId;
    const inquiries = await prisma.inquiry.findMany({
      where: { userId },
      orderBy: { createdAt: "desc" },
      include: {
        images: { orderBy: { sortOrder: "asc" } },
        replies: { orderBy: { createdAt: "asc" } },
      },
    });
    return res.json(inquiries);
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
};

exports.adminList = async (req, res) => {
  try {
    const status = String(req.query.status || "").toUpperCase();
    const where = status && ["OPEN", "RESPONDED", "CLOSED"].includes(status) ? { status } : {};
    const inquiries = await prisma.inquiry.findMany({
      where,
      orderBy: { createdAt: "desc" },
      include: {
        user: { select: { id: true, name: true, email: true } },
        images: { orderBy: { sortOrder: "asc" } },
        replies: {
          orderBy: { createdAt: "asc" },
          include: { adminUser: { select: { id: true, name: true, email: true } } },
        },
      },
    });
    return res.json(inquiries);
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
};

/**
 * PATCH /admin/inquiries/:id/status
 * Allows admins to reopen (OPEN) or close (CLOSED) an inquiry.
 * RESPONDED is set automatically by adminReply and is not directly settable.
 */
exports.adminUpdateStatus = async (req, res) => {
  try {
    const inquiryId = Number(req.params.id);
    if (Number.isNaN(inquiryId)) return res.status(400).json({ error: "Invalid inquiry id" });
    const status = String(req.body.status || "").toUpperCase();
    if (!["OPEN", "CLOSED"].includes(status)) {
      return res.status(400).json({ error: "Status must be OPEN or CLOSED" });
    }
    const updated = await prisma.inquiry.update({
      where: { id: inquiryId },
      data: { status },
    });
    return res.json(updated);
  } catch (err) {
    if (err.code === "P2025") return res.status(404).json({ error: "Inquiry not found" });
    return res.status(500).json({ error: err.message });
  }
};

exports.adminReply = async (req, res) => {
  try {
    const inquiryId = Number(req.params.id);
    const messageHtml = String(req.body.messageHtml || "").trim();
    const plain = stripHtml(messageHtml);
    if (Number.isNaN(inquiryId)) return res.status(400).json({ error: "Invalid inquiry id" });
    if (!plain) return res.status(400).json({ error: "Reply is required" });
    if (plain.length > MAX_TEXT_CHARS) {
      return res.status(400).json({ error: `Reply cannot exceed ${MAX_TEXT_CHARS} characters` });
    }

    const reply = await prisma.inquiryReply.create({
      data: {
        inquiryId,
        adminUserId: req.userId ?? null,
        messageHtml,
      },
    });

    await prisma.inquiry.update({
      where: { id: inquiryId },
      data: { status: "RESPONDED" },
    });

    notifyInquiryReply(inquiryId, messageHtml).catch(() => {});

    return res.status(201).json(reply);
  } catch (err) {
    if (err.code === "P2025") return res.status(404).json({ error: "Inquiry not found" });
    return res.status(500).json({ error: err.message });
  }
};
