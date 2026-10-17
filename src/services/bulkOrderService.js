/**
 * Bulk order thresholds (override via .env).
 * An order is flagged when ANY rule matches.
 */
function getThresholds() {
  return {
    minTotal: Number(process.env.BULK_ORDER_MIN_TOTAL) || 25000,
    minTotalQty: Number(process.env.BULK_ORDER_MIN_TOTAL_QTY) || 10,
    minLineQty: Number(process.env.BULK_ORDER_MIN_LINE_QTY) || 5,
  };
}

/**
 * @param {{ total: number, items: Array<{ quantity: number }> }} orderDraft
 */
function evaluateBulkOrder(orderDraft) {
  const { minTotal, minTotalQty, minLineQty } = getThresholds();
  const items = orderDraft.items || [];
  const totalQty = items.reduce((sum, row) => sum + Math.max(0, Number(row.quantity) || 0), 0);
  const maxLineQty = items.reduce(
    (max, row) => Math.max(max, Math.max(0, Number(row.quantity) || 0)),
    0
  );
  const total = Number(orderDraft.total) || 0;

  const reasons = [];
  if (total >= minTotal) {
    reasons.push(`Order total ≥ ₹${minTotal.toLocaleString("en-IN")}`);
  }
  if (totalQty >= minTotalQty) {
    reasons.push(`${totalQty} units (≥ ${minTotalQty})`);
  }
  if (maxLineQty >= minLineQty) {
    reasons.push(`Single line quantity ${maxLineQty} (≥ ${minLineQty})`);
  }

  return {
    isBulk: reasons.length > 0,
    reason: reasons.join("; "),
    totalQty,
    maxLineQty,
  };
}

module.exports = {
  getThresholds,
  evaluateBulkOrder,
};
