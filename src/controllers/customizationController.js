const prisma = require("../config/prisma");
const {
  notifyCustomizationCreated,
  notifyCustomizationUpdate,
} = require("../services/notificationService");

const MAX_NOTES = 2000;
const MAX_IMAGES = 10;

const ALLOWED_STATUSES = [
  "PENDING",
  "IN_REVIEW",
  "QUOTED",
  "APPROVED",
  "REJECTED",
  "COMPLETED",
];

const ALLOWED_MEASUREMENT_KEYS = [
  "bust",
  "waist",
  "hip",
  "shoulder",
  "sleeveLength",
  "length",
  "inseam",
  "thigh",
  "knee",
  "neck",
  "height",
  "unit",
];

function sanitizeMeasurements(input) {
  if (!input || typeof input !== "object") return null;
  const out = {};
  for (const key of ALLOWED_MEASUREMENT_KEYS) {
    if (input[key] == null || input[key] === "") continue;
    if (key === "unit") {
      const v = String(input[key]).toLowerCase();
      out.unit = v === "in" || v === "inch" ? "in" : "cm";
    } else {
      const n = Number(input[key]);
      if (Number.isFinite(n) && n >= 0 && n < 500) out[key] = n;
    }
  }
  const hasValues = Object.keys(out).some((k) => k !== "unit");
  return hasValues ? out : null;
}

function sanitizeImages(list) {
  return (Array.isArray(list) ? list : [])
    .filter((url) => typeof url === "string" && url.trim())
    .slice(0, MAX_IMAGES);
}

exports.customerCreate = async (req, res) => {
  try {
    const userId = req.userId;
    const productId = Number(req.body.productId);
    if (!Number.isFinite(productId)) {
      return res.status(400).json({ error: "productId is required" });
    }

    const product = await prisma.product.findUnique({ where: { productId } });
    if (!product) return res.status(404).json({ error: "Product not found" });

    const skuId = req.body.skuId ? Number(req.body.skuId) : null;
    const colorId = req.body.colorId ? Number(req.body.colorId) : null;
    const customColorName = req.body.customColorName
      ? String(req.body.customColorName).trim().slice(0, 120)
      : null;
    const modelNotes = req.body.modelNotes
      ? String(req.body.modelNotes).trim().slice(0, 500)
      : null;
    const notes = req.body.notes ? String(req.body.notes).trim().slice(0, MAX_NOTES) : null;
    const measurements = sanitizeMeasurements(req.body.measurements);
    const imageUrls = sanitizeImages(req.body.imageUrls);

    if (!measurements && !modelNotes && !notes && !colorId && !customColorName && !imageUrls.length) {
      return res
        .status(400)
        .json({ error: "Please provide at least a color, measurements, model or description." });
    }

    const request = await prisma.customizationRequest.create({
      data: {
        userId,
        productId,
        skuId: skuId || null,
        colorId: colorId || null,
        customColorName,
        modelNotes,
        measurements: measurements || undefined,
        notes,
        status: "PENDING",
        images: { create: imageUrls.map((imageUrl, i) => ({ imageUrl, sortOrder: i })) },
      },
      include: {
        product: { select: { productId: true, productName: true } },
        color: { select: { colorId: true, colorName: true } },
        images: { orderBy: { sortOrder: "asc" } },
        replies: { orderBy: { createdAt: "asc" } },
      },
    });

    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, name: true },
    });
    notifyCustomizationCreated(request, user, product.productName).catch(() => {});

    return res.status(201).json(request);
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
};

exports.customerListMine = async (req, res) => {
  try {
    const userId = req.userId;
    const list = await prisma.customizationRequest.findMany({
      where: { userId },
      orderBy: { createdAt: "desc" },
      include: {
        product: { select: { productId: true, productName: true } },
        color: { select: { colorId: true, colorName: true } },
        images: { orderBy: { sortOrder: "asc" } },
        replies: { orderBy: { createdAt: "asc" } },
      },
    });
    return res.json(list);
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
};

exports.adminList = async (req, res) => {
  try {
    const status = String(req.query.status || "").toUpperCase();
    const where = ALLOWED_STATUSES.includes(status) ? { status } : {};
    const list = await prisma.customizationRequest.findMany({
      where,
      orderBy: { createdAt: "desc" },
      include: {
        user: { select: { id: true, name: true, email: true } },
        product: {
          select: {
            productId: true,
            productName: true,
            basePrice: true,
            // Fallback thumbnail — used when the request has no chosen SKU.
            skus: {
              take: 1,
              select: {
                images: { take: 1, select: { imageUrl: true, desktopUrl: true, mobileUrl: true } },
              },
            },
          },
        },
        // Show the customer's chosen SKU's thumbnail when they picked one.
        sku: {
          select: {
            skuId: true,
            images: { take: 1, select: { imageUrl: true, desktopUrl: true, mobileUrl: true } },
          },
        },
        color: { select: { colorId: true, colorName: true } },
        images: { orderBy: { sortOrder: "asc" } },
        replies: {
          orderBy: { createdAt: "asc" },
          include: { adminUser: { select: { id: true, name: true, email: true } } },
        },
      },
    });
    return res.json(list);
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
};

exports.adminRespond = async (req, res) => {
  try {
    const requestId = Number(req.params.id);
    if (Number.isNaN(requestId)) return res.status(400).json({ error: "Invalid request id" });

    const messageHtml = String(req.body.messageHtml || "").trim();
    const statusUpdate = String(req.body.statusUpdate || "").toUpperCase();
    const quotedPrice = req.body.quotedPrice != null ? Number(req.body.quotedPrice) : null;
    const leadTimeDays = req.body.leadTimeDays != null ? Number(req.body.leadTimeDays) : null;

    const hasStatus = ALLOWED_STATUSES.includes(statusUpdate);
    const plain = messageHtml.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();

    if (!plain && !hasStatus && quotedPrice == null && leadTimeDays == null) {
      return res
        .status(400)
        .json({ error: "Provide a message, a status change, quote, or lead time." });
    }

    const reply = await prisma.customizationReply.create({
      data: {
        requestId,
        adminUserId: req.userId ?? null,
        messageHtml: messageHtml || "",
        statusUpdate: hasStatus ? statusUpdate : null,
        quotedPrice: Number.isFinite(quotedPrice) ? quotedPrice : null,
        leadTimeDays: Number.isFinite(leadTimeDays) ? leadTimeDays : null,
      },
    });

    const nextStatus = hasStatus ? statusUpdate : "IN_REVIEW";
    await prisma.customizationRequest.update({
      where: { id: requestId },
      data: {
        status: nextStatus,
        quotedPrice: Number.isFinite(quotedPrice) ? quotedPrice : undefined,
        leadTimeDays: Number.isFinite(leadTimeDays) ? leadTimeDays : undefined,
      },
    });

    notifyCustomizationUpdate(requestId).catch(() => {});

    return res.status(201).json(reply);
  } catch (err) {
    if (err.code === "P2025") return res.status(404).json({ error: "Request not found" });
    return res.status(500).json({ error: err.message });
  }
};

exports.adminUpdateStatus = async (req, res) => {
  try {
    const requestId = Number(req.params.id);
    const status = String(req.body.status || "").toUpperCase();
    if (!ALLOWED_STATUSES.includes(status)) {
      return res.status(400).json({ error: "Invalid status" });
    }
    const updated = await prisma.customizationRequest.update({
      where: { id: requestId },
      data: { status },
    });
    notifyCustomizationUpdate(requestId).catch(() => {});
    return res.json(updated);
  } catch (err) {
    if (err.code === "P2025") return res.status(404).json({ error: "Request not found" });
    return res.status(500).json({ error: err.message });
  }
};
