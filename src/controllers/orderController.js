const prisma = require("../config/prisma");
const otpService = require("../services/otpService");
const {
  notifyOrderPlaced,
  notifyOrderStatusUpdated,
} = require("../services/notificationService");
const {
  validateOrderStock,
  reconcileReservedForSkus,
} = require("../services/inventoryStockService");
const { evaluateBulkOrder } = require("../services/bulkOrderService");
const { buildOrderPricing } = require("../services/pricingService");
const {
  validateCouponForOrder,
  redeemCoupon,
  restoreCouponOnCancel,
  normalizeCouponCode,
} = require("../services/couponService");
const {
  ORDER_STATUSES,
  isValidStatus,
  canTransition,
  canCustomerCancel,
  canCustomerRequestReturn,
} = require("../services/orderStatusService");

function parseOptionalPhone(raw) {
  const trimmed = String(raw ?? "").trim();
  if (!trimmed) return null;
  return otpService.normalizeIndianPhone(trimmed);
}

const ORDER_INCLUDE_CUSTOMER = {
  orderItems: {
    include: {
      sku: {
        include: {
          product: true,
          color: true,
          size: true,
          images: { take: 1, orderBy: { displayOrder: "asc" } },
        },
      },
    },
  },
};

async function transitionOrderStatus(tx, orderId, nextStatus) {
  const current = await tx.order.findUnique({
    where: { id: orderId },
    include: { orderItems: { select: { skuId: true, quantity: true } } },
  });
  if (!current) throw Object.assign(new Error("Order not found"), { httpStatus: 404 });

  const previousStatus = current.status;
  if (current.status === nextStatus) {
    return { order: current, previousStatus };
  }

  if (current.status === "cancelled" && nextStatus !== "cancelled") {
    throw Object.assign(
      new Error(
        "This order was already cancelled and its stock has been restored. " +
          "Cancellations are final — place a new order if needed.",
      ),
      { httpStatus: 409 },
    );
  }

  if (!canTransition(current.status, nextStatus)) {
    const fromLabel = current.status === "pending_review" ? "pending admin review" : current.status;
    throw Object.assign(
      new Error(
        `Cannot move order from ${fromLabel} to ${nextStatus}. ` +
          (current.status === "pending_review"
            ? "Approve the bulk order first (mark as confirmed) before shipping."
            : "Follow the order pipeline in sequence."),
      ),
      { httpStatus: 409 },
    );
  }

  if (nextStatus === "cancelled") {
    for (const item of current.orderItems) {
      const inv = await tx.inventory.findUnique({ where: { skuId: item.skuId } });
      if (inv) {
        await tx.inventory.update({
          where: { skuId: item.skuId },
          data: { quantity: inv.quantity + item.quantity },
        });
      }
    }
    await restoreCouponOnCancel(tx, orderId);
  }

  const statusData = { status: nextStatus };
  if (nextStatus === "delivered") {
    statusData.deliveredAt = current.deliveredAt || new Date();
  }
  if (nextStatus === "cancelled") {
    statusData.cancelledAt = current.cancelledAt || new Date();
  }

  await tx.order.update({ where: { id: orderId }, data: statusData });
  return { order: await tx.order.findUnique({ where: { id: orderId }, include: ORDER_INCLUDE_CUSTOMER }), previousStatus };
}

/**
 * POST /orders - Create order (items + shipping + billing)
 * Body: { items: [{ skuId, quantity }], shippingAddress: {...}, billingSameAsShipping?, billingAddress?: {...} }
 */
exports.create = async (req, res) => {
  try {
    const { items, shippingAddress, billingSameAsShipping = true, billingAddress } = req.body;
    if (!items || !Array.isArray(items) || items.length === 0) {
      return res.status(400).json({ error: "At least one item is required" });
    }
    if (!shippingAddress || !shippingAddress.line1 || !shippingAddress.city || !shippingAddress.state || !shippingAddress.pincode) {
      return res.status(400).json({ error: "Valid shipping address (line1, city, state, pincode) is required" });
    }

    let shippingPhone = null;
    let billingPhone = null;
    try {
      shippingPhone = parseOptionalPhone(shippingAddress.phone);
      if (!billingSameAsShipping && billingAddress?.phone) {
        billingPhone = parseOptionalPhone(billingAddress.phone);
      }
    } catch (err) {
      return res.status(err.statusCode || 400).json({ error: err.message });
    }

    const shipping = {
      line1: shippingAddress.line1,
      line2: shippingAddress.line2 || null,
      city: shippingAddress.city,
      state: shippingAddress.state,
      pincode: shippingAddress.pincode,
      country: shippingAddress.country || "India",
      phone: shippingPhone,
    };

    let billing = null;
    if (billingSameAsShipping) {
      billing = { ...shipping };
    } else if (billingAddress && billingAddress.line1 && billingAddress.city && billingAddress.state && billingAddress.pincode) {
      billing = {
        line1: billingAddress.line1,
        line2: billingAddress.line2 || null,
        city: billingAddress.city,
        state: billingAddress.state,
        pincode: billingAddress.pincode,
        country: billingAddress.country || "India",
        phone: billingPhone,
      };
    } else {
      billing = { ...shipping };
    }

    const couponCode = normalizeCouponCode(req.body?.couponCode);
    const hasCoupon = !!couponCode;

    const result = await prisma.$transaction(async (tx) => {
      await validateOrderStock(tx, req.userId, items);

      const pricing = await buildOrderPricing(tx, items);
      const { orderItems, subtotal } = pricing;

      const bulk = evaluateBulkOrder({ total: subtotal, items: orderItems });
      const initialStatus = bulk.isBulk ? "pending_review" : "confirmed";

      let discountAmount = 0;
      let couponId = null;
      let appliedCouponCode = null;
      let appliedCoupon = null;

      if (hasCoupon) {
        const validation = await validateCouponForOrder(tx, {
          code: couponCode,
          userId: req.userId,
          subtotal,
          isBulkOrder: bulk.isBulk,
        });
        if (!validation.valid) {
          throw Object.assign(new Error(validation.message), { httpStatus: 400 });
        }
        discountAmount = validation.discountAmount;
        couponId = validation.coupon.id;
        appliedCouponCode = validation.coupon.code;
        appliedCoupon = validation.coupon;
      }

      const total = Math.max(0, subtotal - discountAmount);

      const order = await tx.order.create({
        data: {
          userId: req.userId,
          subtotal,
          discountAmount,
          couponCode: appliedCouponCode,
          couponId,
          total,
          status: initialStatus,
          isBulkOrder: bulk.isBulk,
          bulkReason: bulk.isBulk ? bulk.reason : null,
          shippingLine1: shipping.line1,
          shippingLine2: shipping.line2,
          shippingCity: shipping.city,
          shippingState: shipping.state,
          shippingPincode: shipping.pincode,
          shippingCountry: shipping.country,
          shippingPhone: shipping.phone,
          billingSameAsShipping: !!billingSameAsShipping,
          billingLine1: billing.line1,
          billingLine2: billing.line2,
          billingCity: billing.city,
          billingState: billing.state,
          billingPincode: billing.pincode,
          billingCountry: billing.country,
          billingPhone: billing.phone
        }
      });

      for (const oi of orderItems) {
        await tx.orderItem.create({
          data: { orderId: order.id, skuId: oi.skuId, quantity: oi.quantity, unitPrice: oi.unitPrice }
        });
      }

      if (appliedCoupon) {
        await redeemCoupon(tx, {
          coupon: appliedCoupon,
          userId: req.userId,
          orderId: order.id,
          amount: discountAmount,
        });
      }

      // Deduct inventory: quantity and reservedQuantity
      for (const oi of orderItems) {
        const inv = await tx.inventory.findUnique({ where: { skuId: oi.skuId } });
        if (inv) {
          const newQty = Math.max(0, inv.quantity - oi.quantity);
          const newRes = Math.max(0, (inv.reservedQuantity || 0) - oi.quantity);
          await tx.inventory.update({
            where: { skuId: oi.skuId },
            data: { quantity: newQty, reservedQuantity: newRes }
          });
        }
      }

      // Remove only ordered lines from the user's cart (keep unselected items).
      const userCart = await tx.cart.findFirst({ where: { userId: req.userId } });
      if (userCart) {
        const orderedSkuIds = orderItems.map((oi) => oi.skuId);
        await tx.cartItem.deleteMany({
          where: { cartId: userCart.id, skuId: { in: orderedSkuIds } },
        });
        await reconcileReservedForSkus(tx, orderedSkuIds);
        await tx.cart.update({
          where: { id: userCart.id },
          data: { updatedAt: new Date() },
        });
      }

      return tx.order.findUnique({
        where: { id: order.id },
        include: { orderItems: { include: { sku: { include: { product: true, color: true, size: true } } } } }
      });
    });

    notifyOrderPlaced(result).catch(() => {});

    return res.status(201).json(result);
  } catch (err) {
    const message = err.message || "Order failed";
    if (err?.httpStatus) return res.status(err.httpStatus).json({ error: message });
    if (/out of stock|available/i.test(message)) {
      return res.status(400).json({ error: message });
    }
    return res.status(500).json({ error: message });
  }
};

/**
 * GET /orders - List orders for current user
 */
exports.list = async (req, res) => {
  try {
    const orders = await prisma.order.findMany({
      where: { userId: req.userId },
      orderBy: { createdAt: "desc" },
      include: ORDER_INCLUDE_CUSTOMER,
    });
    return res.json(orders);
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
};

const ADMIN_ORDER_INCLUDE = {
  user: { select: { id: true, name: true, email: true } },
  orderItems: {
    include: {
      sku: {
        include: {
          product: true,
          color: true,
          size: true,
          // Single thumbnail per item is enough for the admin list/drawer.
          images: { take: 1, select: { imageUrl: true, desktopUrl: true, mobileUrl: true } },
        },
      },
    },
  },
};

/**
 * GET /admin/orders - List all orders (admin)
 */
exports.adminList = async (req, res) => {
  try {
    const orders = await prisma.order.findMany({
      orderBy: { createdAt: "desc" },
      include: ADMIN_ORDER_INCLUDE,
    });
    return res.json(orders);
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
};

/**
 * PATCH /admin/orders/:id - Update order status (admin)
 *
 * Transition rules:
 *   - Only ORDER_STATUSES are accepted.
 *   - Transition to "cancelled" restocks inventory (idempotent: only fires
 *     when we're moving *to* cancelled from a different status).
 *   - Transition OUT of "cancelled" is not allowed. Cancellations are one-way.
 */
exports.adminUpdateStatus = async (req, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isFinite(id)) return res.status(400).json({ error: "Invalid order id" });
    const nextStatus = String(req.body?.status || "").trim().toLowerCase();
    if (!isValidStatus(nextStatus)) {
      return res
        .status(400)
        .json({ error: `status must be one of: ${ORDER_STATUSES.join(", ")}` });
    }

    const order = await prisma.$transaction(async (tx) => {
      const result = await transitionOrderStatus(tx, id, nextStatus);
      return {
        order: await tx.order.findUnique({ where: { id }, include: ADMIN_ORDER_INCLUDE }),
        previousStatus: result.previousStatus,
      };
    });

    notifyOrderStatusUpdated(order.order, order.previousStatus).catch(() => {});

    return res.json(order.order);
  } catch (err) {
    if (err?.httpStatus) return res.status(err.httpStatus).json({ error: err.message });
    return res.status(500).json({ error: err.message });
  }
};

/**
 * POST /orders/:id/cancel - Customer cancels own order (not allowed after delivery).
 */
exports.customerCancel = async (req, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isFinite(id)) return res.status(400).json({ error: "Invalid order id" });

    const order = await prisma.$transaction(async (tx) => {
      const current = await tx.order.findFirst({
        where: { id, userId: req.userId },
        include: { orderItems: { select: { skuId: true, quantity: true } } },
      });
      if (!current) throw Object.assign(new Error("Order not found"), { httpStatus: 404 });

      if (!canCustomerCancel(current.status)) {
        throw Object.assign(
          new Error(
            current.status === "delivered"
              ? "Delivered orders cannot be cancelled. You may request a return or exchange instead."
              : "This order can no longer be cancelled.",
          ),
          { httpStatus: 409 },
        );
      }

      return transitionOrderStatus(tx, id, "cancelled");
    });

    notifyOrderStatusUpdated(order.order, order.previousStatus).catch(() => {});

    return res.json(order.order);
  } catch (err) {
    if (err?.httpStatus) return res.status(err.httpStatus).json({ error: err.message });
    return res.status(500).json({ error: err.message });
  }
};

/**
 * POST /orders/:id/return-request - Customer requests return or exchange within return window.
 * Body: { type: "return" | "exchange", reason?: string }
 */
exports.customerReturnRequest = async (req, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isFinite(id)) return res.status(400).json({ error: "Invalid order id" });

    const type = String(req.body?.type || "").trim().toLowerCase();
    if (!["return", "exchange"].includes(type)) {
      return res.status(400).json({ error: 'type must be "return" or "exchange"' });
    }

    const reason = String(req.body?.reason || "").trim().slice(0, 500) || null;

    const order = await prisma.order.findFirst({
      where: { id, userId: req.userId },
      include: ORDER_INCLUDE_CUSTOMER,
    });
    if (!order) return res.status(404).json({ error: "Order not found" });

    if (!canCustomerRequestReturn(order)) {
      const status = String(order.returnStatus || "").toLowerCase();
      if (status === "requested" || status === "approved") {
        return res.status(409).json({ error: "A return or exchange request is already in progress for this order." });
      }
      return res.status(409).json({
        error:
          order.status !== "delivered"
            ? "Return or exchange is only available after delivery."
            : "The return window for this order has closed.",
      });
    }

    const updated = await prisma.order.update({
      where: { id },
      data: {
        returnType: type,
        returnReason: reason,
        returnRequestedAt: new Date(),
        returnStatus: "requested",
      },
      include: ORDER_INCLUDE_CUSTOMER,
    });

    return res.json(updated);
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
};
