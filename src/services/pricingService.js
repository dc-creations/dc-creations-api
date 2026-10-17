function roundMoney(value) {
  return Math.round(Number(value || 0) * 100) / 100;
}

function getListUnitPrice(sku) {
  if (!sku) return 0;
  return Number(sku.skuPrice ?? sku.product?.basePrice ?? 0);
}

function getDiscountPercent(sku) {
  const pct = Number(sku?.discountPercent ?? 0);
  if (!Number.isFinite(pct) || pct <= 0) return 0;
  return Math.min(100, pct);
}

function getEffectiveUnitPrice(sku) {
  const list = getListUnitPrice(sku);
  const pct = getDiscountPercent(sku);
  if (pct <= 0) return roundMoney(list);
  return roundMoney(list * (1 - pct / 100));
}

function computeLineTotals(sku, quantity) {
  const qty = Math.max(1, Number(quantity) || 1);
  const listUnitPrice = getListUnitPrice(sku);
  const unitPrice = getEffectiveUnitPrice(sku);
  const lineSubtotal = roundMoney(unitPrice * qty);
  const lineListTotal = roundMoney(listUnitPrice * qty);
  const skuDiscountAmount = roundMoney(Math.max(0, lineListTotal - lineSubtotal));
  return {
    qty,
    listUnitPrice: roundMoney(listUnitPrice),
    unitPrice,
    lineSubtotal,
    skuDiscountAmount,
    discountPercent: getDiscountPercent(sku),
  };
}

async function buildOrderPricing(tx, items) {
  const orderItems = [];
  let subtotal = 0;
  let skuDiscountTotal = 0;

  for (const row of items) {
    const sku = await tx.sKU.findUnique({
      where: { skuId: row.skuId },
      include: { product: true },
    });
    if (!sku) throw Object.assign(new Error(`SKU ${row.skuId} not found`), { httpStatus: 400 });

    const line = computeLineTotals(sku, row.quantity);
    subtotal += line.lineSubtotal;
    skuDiscountTotal += line.skuDiscountAmount;
    orderItems.push({
      skuId: sku.skuId,
      quantity: line.qty,
      unitPrice: line.unitPrice,
      listUnitPrice: line.listUnitPrice,
      discountPercent: line.discountPercent,
    });
  }

  return {
    orderItems,
    subtotal: roundMoney(subtotal),
    skuDiscountTotal: roundMoney(skuDiscountTotal),
  };
}

module.exports = {
  roundMoney,
  getListUnitPrice,
  getDiscountPercent,
  getEffectiveUnitPrice,
  computeLineTotals,
  buildOrderPricing,
};
