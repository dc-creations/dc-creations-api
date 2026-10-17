const prisma = require("../config/prisma");
const { availableFromInventory } = require("../services/inventoryStockService");

function variantLabel(sku) {
  const parts = [sku.color?.colorName, sku.size?.sizeName].filter(Boolean);
  return parts.length ? ` (${parts.join(", ")})` : "";
}

/**
 * GET /stock-alerts/status?skuIds=1,2,3
 */
exports.status = async (req, res) => {
  try {
    const skuIds = String(req.query.skuIds || "")
      .split(",")
      .map((id) => Number(id))
      .filter(Boolean);

    if (!skuIds.length) {
      return res.json({ subscribed: {} });
    }

    const rows = await prisma.stockAlert.findMany({
      where: {
        userId: req.userId,
        skuId: { in: skuIds },
        notifiedAt: null,
      },
      select: { skuId: true },
    });

    const active = new Set(rows.map((r) => r.skuId));
    const subscribed = Object.fromEntries(skuIds.map((id) => [id, active.has(id)]));

    return res.json({ subscribed });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
};

/**
 * POST /stock-alerts — Body: { skuId }
 */
exports.subscribe = async (req, res) => {
  try {
    const skuId = Number(req.body?.skuId);
    if (!skuId) {
      return res.status(400).json({ error: "skuId is required" });
    }

    const sku = await prisma.sKU.findUnique({
      where: { skuId },
      include: {
        product: { select: { productName: true } },
        color: { select: { colorName: true } },
        size: { select: { sizeName: true } },
        inventory: true,
      },
    });
    if (!sku) {
      return res.status(404).json({ error: "SKU not found" });
    }

    if (availableFromInventory(sku.inventory) > 0) {
      return res.status(409).json({ error: "This item is currently in stock." });
    }

    await prisma.stockAlert.upsert({
      where: { userId_skuId: { userId: req.userId, skuId } },
      create: { userId: req.userId, skuId },
      update: { notifiedAt: null },
    });

    return res.status(201).json({
      subscribed: true,
      message: `We'll notify you when ${sku.product.productName}${variantLabel(sku)} is back in stock.`,
    });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
};

/**
 * DELETE /stock-alerts/:skuId
 */
exports.unsubscribe = async (req, res) => {
  try {
    const skuId = Number(req.params.skuId);
    if (!skuId) {
      return res.status(400).json({ error: "Invalid skuId" });
    }

    await prisma.stockAlert.deleteMany({
      where: { userId: req.userId, skuId },
    });

    return res.json({ subscribed: false });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
};
