const ORDER_STATUSES = ["pending", "pending_review", "confirmed", "shipped", "delivered", "cancelled"];

const STATUS_PIPELINE = ["pending_review", "confirmed", "shipped", "delivered"];

const ALLOWED_TRANSITIONS = {
  pending_review: ["confirmed", "cancelled"],
  pending: ["confirmed", "cancelled"],
  confirmed: ["shipped", "cancelled"],
  shipped: ["delivered", "cancelled"],
  delivered: ["cancelled"],
  cancelled: [],
};

function isValidStatus(status) {
  return ORDER_STATUSES.includes(String(status || "").toLowerCase());
}

function canTransition(fromStatus, toStatus) {
  const from = String(fromStatus || "").toLowerCase();
  const to = String(toStatus || "").toLowerCase();
  if (from === to) return true;
  if (to === "cancelled") return from !== "cancelled";
  return (ALLOWED_TRANSITIONS[from] || []).includes(to);
}

function normalizeForPipeline(status) {
  const current = String(status || "").toLowerCase();
  if (current === "pending") return "pending_review";
  return current;
}

function nextPipelineStatus(status) {
  const current = normalizeForPipeline(status);
  const idx = STATUS_PIPELINE.indexOf(current);
  if (idx < 0 || idx >= STATUS_PIPELINE.length - 1) return null;
  return STATUS_PIPELINE[idx + 1];
}

const CUSTOMER_CANCELLABLE = new Set(["pending", "pending_review", "confirmed", "shipped"]);

function canCustomerCancel(status) {
  return CUSTOMER_CANCELLABLE.has(String(status || "").toLowerCase());
}

function getReturnWindowDays() {
  const days = Number(process.env.ORDER_RETURN_WINDOW_DAYS || 10);
  return Number.isFinite(days) && days > 0 ? days : 10;
}

function getEffectiveDeliveredAt(order) {
  if (!order) return null;
  if (order.deliveredAt) return new Date(order.deliveredAt);
  if (String(order.status || "").toLowerCase() === "delivered" && order.createdAt) {
    return new Date(order.createdAt);
  }
  return null;
}

function canCustomerRequestReturn(order) {
  if (!order || String(order.status || "").toLowerCase() !== "delivered") return false;
  if (!getEffectiveDeliveredAt(order)) return false;
  const status = String(order.returnStatus || "").toLowerCase();
  if (status === "requested" || status === "approved" || status === "completed") return false;

  const windowDays = getReturnWindowDays();
  const deliveredAt = getEffectiveDeliveredAt(order);
  const deadline = new Date(deliveredAt);
  deadline.setDate(deadline.getDate() + windowDays);
  return new Date() <= deadline;
}

function getReturnDeadline(order) {
  const deliveredAt = getEffectiveDeliveredAt(order);
  if (!deliveredAt) return null;
  const deadline = new Date(deliveredAt);
  deadline.setDate(deadline.getDate() + getReturnWindowDays());
  return deadline;
}

module.exports = {
  ORDER_STATUSES,
  STATUS_PIPELINE,
  ALLOWED_TRANSITIONS,
  isValidStatus,
  canTransition,
  nextPipelineStatus,
  canCustomerCancel,
  canCustomerRequestReturn,
  getReturnWindowDays,
  getReturnDeadline,
};
