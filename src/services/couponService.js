const { roundMoney } = require("./pricingService");

function normalizeCouponCode(code) {
  return String(code || "").trim().toUpperCase();
}

function isCouponExpired(coupon) {
  if (!coupon?.expiry) return false;
  return new Date(coupon.expiry) < new Date();
}

function computeCouponDiscount(coupon, subtotal) {
  const base = roundMoney(subtotal);
  if (base <= 0) return 0;

  if (coupon.type === "percentage") {
    const pct = Math.max(0, Math.min(100, Number(coupon.value) || 0));
    return roundMoney(Math.min(base, base * (pct / 100)));
  }

  const flat = Math.max(0, Number(coupon.value) || 0);
  return roundMoney(Math.min(base, flat));
}

async function findCouponByCode(tx, code) {
  const normalized = normalizeCouponCode(code);
  if (!normalized) return null;
  return tx.coupon.findUnique({ where: { code: normalized } });
}

async function validateCouponForOrder(tx, { code, userId, subtotal, isBulkOrder }) {
  const normalized = normalizeCouponCode(code);
  if (!normalized) {
    return { valid: false, message: "Enter a coupon code" };
  }

  const coupon = await findCouponByCode(tx, normalized);
  if (!coupon) {
    return { valid: false, message: "Invalid coupon code" };
  }
  if (!coupon.active) {
    return { valid: false, message: "This coupon is no longer active" };
  }
  if (isCouponExpired(coupon)) {
    return { valid: false, message: "This coupon has expired" };
  }
  if (isBulkOrder && coupon.excludeBulkOrders) {
    return { valid: false, message: "Coupons cannot be applied to bulk orders" };
  }

  const minOrder = roundMoney(coupon.minOrder);
  if (roundMoney(subtotal) < minOrder) {
    return {
      valid: false,
      message: `Minimum order of ₹${minOrder.toLocaleString("en-IN")} required for this coupon`,
    };
  }

  if (coupon.usageLimit != null && coupon.usedCount >= coupon.usageLimit) {
    return { valid: false, message: "This coupon has reached its usage limit" };
  }

  if (coupon.oncePerUser && userId) {
    const prior = await tx.couponRedemption.findFirst({
      where: { couponId: coupon.id, userId },
    });
    if (prior) {
      return { valid: false, message: "You have already used this coupon" };
    }
  }

  const discountAmount = computeCouponDiscount(coupon, subtotal);
  if (discountAmount <= 0) {
    return { valid: false, message: "Coupon cannot be applied to this order" };
  }

  return {
    valid: true,
    coupon,
    discountAmount,
    message: "Coupon applied successfully",
    code: coupon.code,
    type: coupon.type,
    value: coupon.value,
  };
}

async function redeemCoupon(tx, { coupon, userId, orderId, amount }) {
  await tx.couponRedemption.create({
    data: {
      couponId: coupon.id,
      userId,
      orderId,
      amount: roundMoney(amount),
    },
  });
  await tx.coupon.update({
    where: { id: coupon.id },
    data: { usedCount: { increment: 1 } },
  });
}

async function restoreCouponOnCancel(tx, orderId) {
  const redemption = await tx.couponRedemption.findUnique({
    where: { orderId },
    include: { coupon: true },
  });
  if (!redemption) return;

  await tx.couponRedemption.delete({ where: { id: redemption.id } });
  if (redemption.coupon.usedCount > 0) {
    await tx.coupon.update({
      where: { id: redemption.couponId },
      data: { usedCount: { decrement: 1 } },
    });
  }
}

module.exports = {
  normalizeCouponCode,
  isCouponExpired,
  computeCouponDiscount,
  findCouponByCode,
  validateCouponForOrder,
  redeemCoupon,
  restoreCouponOnCancel,
};
