const prisma = require("../config/prisma");

/**
 * GET /wishlist - List current user's wishlist (skuIds and details)
 */
exports.list = async (req, res) => {
  try {
    const rows = await prisma.wishlist.findMany({
      where: { userId: req.userId },
      orderBy: { createdAt: "desc" },
      include: {
        sku: {
          include: {
            product: true,
            color: true,
            size: true,
            images: { take: 1, orderBy: { displayOrder: "asc" } },
            inventory: true,
          },
        },
      }
    });
    const items = rows.map((r) => ({
      id: r.id,
      skuId: r.skuId,
      createdAt: r.createdAt,
      sku: r.sku
    }));
    return res.json(items);
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
};

/**
 * POST /wishlist - Add SKU to wishlist. Body: { skuId }
 */
exports.add = async (req, res) => {
  try {
    const skuId = Number(req.body?.skuId);
    if (!skuId) return res.status(400).json({ error: "skuId is required" });
    const sku = await prisma.sKU.findUnique({ where: { skuId } });
    if (!sku) return res.status(404).json({ error: "SKU not found" });

    const wish = await prisma.wishlist.upsert({
      where: {
        userId_skuId: { userId: req.userId, skuId }
      },
      create: { userId: req.userId, skuId },
      update: {}
    });
    return res.status(201).json(wish);
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
};

/**
 * DELETE /wishlist/:skuId - Remove SKU from wishlist
 */
exports.remove = async (req, res) => {
  try {
    const skuId = Number(req.params.skuId);
    await prisma.wishlist.deleteMany({
      where: { userId: req.userId, skuId }
    });
    return res.status(204).send();
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
};
