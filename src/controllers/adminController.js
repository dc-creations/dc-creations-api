const prisma = require("../config/prisma");

/**
 * GET /admin/abandoned-carts - List carts that have items (abandoned carts).
 * One cart per user (most recently updated). Items merged by skuId (one line per product).
 * Optionally ?olderThanMinutes=30 to only include carts not updated in last N minutes.
 */
exports.abandonedCarts = async (req, res) => {
  try {
    const olderThanMinutes = req.query.olderThanMinutes
      ? Math.max(0, Number(req.query.olderThanMinutes))
      : 0;

    const carts = await prisma.cart.findMany({
      where: {
        cartItems: { some: {} }
      },
      include: {
        user: { select: { id: true, name: true, email: true } },
        cartItems: {
          include: {
            sku: {
              include: {
                product: true,
                color: true,
                size: true
              }
            }
          }
        }
      },
      orderBy: { updatedAt: "desc" }
    });

    let list = carts;
    if (olderThanMinutes > 0) {
      const cutoff = new Date(Date.now() - olderThanMinutes * 60 * 1000);
      list = carts.filter((c) => c.updatedAt < cutoff);
    }

    // One cart per user: keep only the most recent cart per userId (or per cart for guests)
    const byUser = new Map();
    for (const cart of list) {
      const key = cart.userId != null ? `user-${cart.userId}` : `guest-${cart.id}`;
      if (!byUser.has(key)) byUser.set(key, cart);
    }
    const uniqueCarts = [...byUser.values()];

    const result = uniqueCarts.map((cart) => {
      // Merge items by skuId so each product appears once with total quantity
      const bySku = new Map();
      for (const ci of cart.cartItems) {
        const key = ci.skuId;
        const price = ci.sku.skuPrice ?? ci.sku.product?.basePrice ?? 0;
        if (!bySku.has(key)) {
          bySku.set(key, {
            skuId: ci.skuId,
            productName: ci.sku.product?.productName,
            colorName: ci.sku.color?.colorName,
            sizeName: ci.sku.size?.sizeName,
            quantity: 0,
            unitPrice: price,
            lineTotal: 0
          });
        }
        const row = bySku.get(key);
        row.quantity += ci.quantity;
        row.lineTotal = row.quantity * row.unitPrice;
      }
      const items = [...bySku.values()];
      const total = items.reduce((s, i) => s + i.lineTotal, 0);
      const itemCount = items.reduce((s, i) => s + i.quantity, 0);

      return {
        id: cart.id,
        userId: cart.userId,
        customerName: cart.user?.name ?? "Guest",
        customerEmail: cart.user?.email ?? null,
        lastActive: cart.updatedAt,
        itemCount,
        total,
        items
      };
    });

    return res.json(result);
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
};

/**
 * DELETE /admin/abandoned-carts/:id - Delete an abandoned cart (works for both guest
 * and logged-in users). After deletion, inventory reservedQuantity is recomputed for
 * every SKU that was in the cart so stock becomes available again.
 */
exports.deleteAbandonedCart = async (req, res) => {
  const cartId = Number(req.params.id);
  if (!cartId || Number.isNaN(cartId)) {
    return res.status(400).json({ error: "Invalid cart id" });
  }

  try {
    const result = await prisma.$transaction(async (tx) => {
      const cart = await tx.cart.findUnique({
        where: { id: cartId },
        include: { cartItems: { select: { skuId: true } } }
      });
      if (!cart) {
        return { notFound: true };
      }

      const affectedSkuIds = [...new Set(cart.cartItems.map((ci) => ci.skuId))];

      await tx.cartItem.deleteMany({ where: { cartId } });
      await tx.cart.delete({ where: { id: cartId } });

      // Recompute reservedQuantity for every SKU that was in this cart.
      for (const skuId of affectedSkuIds) {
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

      return { notFound: false, affectedSkuIds };
    });

    if (result.notFound) {
      return res.status(404).json({ error: "Cart not found" });
    }

    return res.json({
      message: "Abandoned cart deleted",
      cartId,
      affectedSkuIds: result.affectedSkuIds
    });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
};
