const prisma = require("../config/prisma");
const {
  availableFromInventory,
  clampCartItems,
} = require("../services/inventoryStockService");

/**
 * Recompute reservedQuantity for given skuIds: sum of all CartItem.quantity for that sku across all carts.
 */
async function updateReservedForSkus(tx, skuIds) {
  if (!skuIds.length) return;
  const ids = [...new Set(skuIds)];
  for (const skuId of ids) {
    const sum = await tx.cartItem.aggregate({
      where: { skuId },
      _sum: { quantity: true }
    });
    const reserved = sum._sum.quantity || 0;
    await tx.inventory.upsert({
      where: { skuId },
      update: { reservedQuantity: reserved },
      create: { skuId, quantity: 0, reservedQuantity: reserved }
    });
  }
}

/**
 * GET /cart - Get current user's cart with items
 */
exports.getCart = async (req, res) => {
  try {
    const cart = await prisma.cart.findFirst({
      where: { userId: req.userId },
      include: {
        cartItems: {
          include: {
            sku: {
              include: {
                product: true,
                color: true,
                size: true,
                images: { take: 1, orderBy: { displayOrder: "asc" } },
                inventory: true,
              }
            }
          }
        }
      }
    });
    if (!cart) return res.json({ id: null, items: [] });

    const skuIds = cart.cartItems.map((ci) => ci.skuId);
    let inventoryBySku = Object.fromEntries(
      cart.cartItems.map((ci) => [ci.skuId, ci.sku?.inventory])
    );

    if (skuIds.length) {
      await prisma.$transaction(async (tx) => {
        await updateReservedForSkus(tx, skuIds);
      });
      const freshInv = await prisma.inventory.findMany({
        where: { skuId: { in: skuIds } },
        select: { skuId: true, quantity: true, reservedQuantity: true },
      });
      inventoryBySku = Object.fromEntries(freshInv.map((inv) => [inv.skuId, inv]));
    }

    const items = cart.cartItems.map((ci) => ({
      cartItemId: ci.id,
      skuId: ci.skuId,
      quantity: ci.quantity,
      availableQty: availableFromInventory(inventoryBySku[ci.skuId]),
      sku: ci.sku
    }));
    return res.json({ id: cart.id, items });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
};

/**
 * POST /cart/sync - Replace user's cart with payload. Body: { items: [{ skuId, quantity }] }
 * Merges by skuId (one row per product). Updates inventory reservedQuantity for affected SKUs.
 */
exports.syncCart = async (req, res) => {
  try {
    const { items } = req.body || {};
    const list = Array.isArray(items) ? items : [];
    const bySku = new Map();
    for (const i of list) {
      const skuId = Number(i.skuId);
      if (!skuId) continue;
      const qty = Math.max(0, Number(i.quantity) || 0);
      if (qty > 0) bySku.set(skuId, (bySku.get(skuId) || 0) + qty);
    }
    const normalized = [...bySku.entries()].map(([skuId, quantity]) => ({ skuId, quantity }));

    const result = await prisma.$transaction(async (tx) => {
      let cart = await tx.cart.findFirst({ where: { userId: req.userId } });
      if (!cart) {
        cart = await tx.cart.create({
          data: { userId: req.userId }
        });
      }

      const existing = await tx.cartItem.findMany({
        where: { cartId: cart.id },
        select: { skuId: true }
      });
      const affectedSkuIds = new Set([
        ...existing.map((e) => e.skuId),
        ...normalized.map((n) => n.skuId)
      ]);

      // Reconcile reservations from actual carts before clamping (fixes orphan reserved qty).
      await updateReservedForSkus(tx, [...affectedSkuIds]);

      const { items: stockSafeItems, warnings } = await clampCartItems(tx, req.userId, normalized);

      await tx.cartItem.deleteMany({ where: { cartId: cart.id } });

      for (const row of stockSafeItems) {
        await tx.cartItem.create({
          data: { cartId: cart.id, skuId: row.skuId, quantity: row.quantity }
        });
      }

      await tx.cart.update({
        where: { id: cart.id },
        data: { updatedAt: new Date() }
      });

      await updateReservedForSkus(tx, [...affectedSkuIds]);
      return { cartId: cart.id, warnings };
    });

    return res.json(result);
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
};
