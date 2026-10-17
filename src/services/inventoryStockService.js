const prisma = require("../config/prisma");

function availableFromInventory(inv) {
  if (!inv) return 0;
  return Math.max(0, (inv.quantity || 0) - (inv.reservedQuantity || 0));
}

async function getUserCartQty(tx, userId, skuId) {
  if (!userId) return 0;
  const cart = await tx.cart.findFirst({
    where: { userId },
    include: { cartItems: { where: { skuId }, select: { quantity: true } } },
  });
  return cart?.cartItems?.[0]?.quantity ?? 0;
}

/**
 * Max quantity this user may hold in cart for a SKU (accounts for their existing reservation).
 */
async function getMaxCartQuantity(tx, userId, skuId) {
  const inv = await tx.inventory.findUnique({ where: { skuId } });
  if (!inv) return 0;
  const userQty = await getUserCartQty(tx, userId, skuId);
  const netReserved = Math.max(0, (inv.reservedQuantity || 0) - userQty);
  return Math.max(0, inv.quantity - netReserved);
}

async function getAvailabilityMap(skuIds) {
  const ids = [...new Set(skuIds.map(Number).filter(Boolean))];
  if (!ids.length) return {};

  const rows = await prisma.inventory.findMany({
    where: { skuId: { in: ids } },
    select: { skuId: true, quantity: true, reservedQuantity: true },
  });
  const bySku = Object.fromEntries(rows.map((r) => [r.skuId, r]));

  return Object.fromEntries(
    ids.map((id) => [id, availableFromInventory(bySku[id])])
  );
}

/**
 * Clamp cart lines to stock. Returns { items, warnings }.
 */
async function clampCartItems(tx, userId, items) {
  const warnings = [];
  const clamped = [];

  for (const row of items) {
    const skuId = Number(row.skuId);
    const requested = Math.max(0, Number(row.quantity) || 0);
    if (!skuId || requested <= 0) continue;

    const maxQty = await getMaxCartQuantity(tx, userId, skuId);
    if (maxQty <= 0) {
      warnings.push({ skuId, requested, allowed: 0, message: `SKU #${skuId} is out of stock` });
      continue;
    }

    const allowed = Math.min(requested, maxQty);
    if (allowed < requested) {
      warnings.push({
        skuId,
        requested,
        allowed,
        message: `Only ${allowed} unit(s) available for SKU #${skuId}`,
      });
    }
    clamped.push({ skuId, quantity: allowed });
  }

  return { items: clamped, warnings };
}

/**
 * Validate order lines; throws Error with message if insufficient stock.
 */
async function validateOrderStock(tx, userId, items) {
  for (const row of items) {
    const skuId = Number(row.skuId);
    const qty = Math.max(1, Number(row.quantity) || 1);
    const maxQty = await getMaxCartQuantity(tx, userId, skuId);
    if (qty > maxQty) {
      const sku = await tx.sKU.findUnique({
        where: { skuId },
        include: { product: true, color: true, size: true },
      });
      const label = sku
        ? `${sku.product?.productName || "Item"} (${sku.color?.colorName || "—"}, ${sku.size?.sizeName || "—"})`
        : `SKU #${skuId}`;
      if (maxQty <= 0) {
        throw new Error(`${label} is out of stock`);
      }
      throw new Error(`Only ${maxQty} unit(s) of ${label} available`);
    }
  }
}

async function reconcileReservedForSkus(tx, skuIds) {
  const ids = [...new Set(skuIds.map(Number).filter((id) => Number.isFinite(id) && id > 0))];
  if (!ids.length) return;

  for (const skuId of ids) {
    const sum = await tx.cartItem.aggregate({
      where: { skuId },
      _sum: { quantity: true },
    });
    const reserved = sum._sum.quantity || 0;
    const inv = await tx.inventory.findUnique({ where: { skuId } });
    if (inv) {
      await tx.inventory.update({
        where: { skuId },
        data: { reservedQuantity: reserved },
      });
    }
  }
}

module.exports = {
  availableFromInventory,
  getMaxCartQuantity,
  getAvailabilityMap,
  clampCartItems,
  validateOrderStock,
  reconcileReservedForSkus,
};
