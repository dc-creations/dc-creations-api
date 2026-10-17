const prisma = require("../config/prisma");
const { buildOrderPricing } = require("../services/pricingService");
const {
  normalizeCouponCode,
  isCouponExpired,
  validateCouponForOrder,
} = require("../services/couponService");
const { evaluateBulkOrder } = require("../services/bulkOrderService");

function mapCoupon(row) {
  return {
    id: row.id,
    name: row.name,
    code: row.code,
    type: row.type,
    value: row.value,
    minOrder: row.minOrder,
    usageLimit: row.usageLimit,
    usedCount: row.usedCount,
    expiry: row.expiry ? row.expiry.toISOString().slice(0, 10) : "",
    active: row.active,
    oncePerUser: row.oncePerUser,
    excludeBulkOrders: row.excludeBulkOrders,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function parseCouponPayload(body, partial = false) {
  const data = {};
  if (!partial || body.name != null) data.name = String(body.name || "").trim();
  if (!partial || body.code != null) data.code = normalizeCouponCode(body.code);
  if (!partial || body.type != null) data.type = String(body.type || "").trim().toLowerCase();
  if (!partial || body.value != null) data.value = Number(body.value);
  if (!partial || body.minOrder != null) data.minOrder = Number(body.minOrder ?? 0);
  if (!partial || body.usageLimit != null) {
    const raw = body.usageLimit;
    data.usageLimit = raw === "" || raw == null ? null : Number(raw);
  }
  if (!partial || body.expiry != null) {
    const expiry = String(body.expiry || "").trim();
    data.expiry = expiry ? new Date(`${expiry}T23:59:59.999Z`) : null;
  }
  if (!partial || body.active != null) data.active = !!body.active;
  if (!partial || body.oncePerUser != null) data.oncePerUser = body.oncePerUser !== false;
  if (!partial || body.excludeBulkOrders != null) data.excludeBulkOrders = body.excludeBulkOrders !== false;
  return data;
}

function validateCouponShape(data, partial = false) {
  if (!partial || data.name != null) {
    if (!data.name) return "name is required";
  }
  if (!partial || data.code != null) {
    if (!data.code) return "code is required";
  }
  if (!partial || data.type != null) {
    if (!["percentage", "flat"].includes(data.type)) return 'type must be "percentage" or "flat"';
  }
  if (!partial || data.value != null) {
    if (!Number.isFinite(data.value) || data.value <= 0) return "value must be greater than 0";
    if (data.type === "percentage" && data.value > 100) return "percentage value cannot exceed 100";
  }
  if (!partial || data.minOrder != null) {
    if (!Number.isFinite(data.minOrder) || data.minOrder < 0) return "minOrder must be 0 or greater";
  }
  if (data.usageLimit != null && (!Number.isFinite(data.usageLimit) || data.usageLimit < 1)) {
    return "usageLimit must be at least 1 when provided";
  }
  return null;
}

/**
 * POST /coupons/validate
 * Body: { code, items: [{ skuId, quantity }] }
 */
exports.validate = async (req, res) => {
  try {
    const code = req.body?.code;
    const items = req.body?.items;
    if (!items || !Array.isArray(items) || items.length === 0) {
      return res.status(400).json({ error: "At least one item is required" });
    }

    const result = await prisma.$transaction(async (tx) => {
      const pricing = await buildOrderPricing(tx, items);
      const bulk = evaluateBulkOrder({ total: pricing.subtotal, items: pricing.orderItems });
      const validation = await validateCouponForOrder(tx, {
        code,
        userId: req.userId ?? null,
        subtotal: pricing.subtotal,
        isBulkOrder: bulk.isBulk,
      });

      if (!validation.valid) {
        return {
          valid: false,
          message: validation.message,
          subtotal: pricing.subtotal,
          skuDiscountTotal: pricing.skuDiscountTotal,
        };
      }

      const total = Math.max(0, pricing.subtotal - validation.discountAmount);
      return {
        valid: true,
        message: validation.message,
        code: validation.code,
        type: validation.type,
        value: validation.value,
        subtotal: pricing.subtotal,
        skuDiscountTotal: pricing.skuDiscountTotal,
        discountAmount: validation.discountAmount,
        total,
      };
    });

    return res.json(result);
  } catch (err) {
    if (err?.httpStatus) return res.status(err.httpStatus).json({ error: err.message });
    return res.status(500).json({ error: err.message });
  }
};

function couponSetupHint(err) {
  if (err?.message?.includes("findMany") && !prisma.coupon) {
    return "Coupon module is not loaded. Run `npx prisma generate` in dccreations-api and restart the API.";
  }
  if (err?.code === "P2021" || /relation.*Coupon.*does not exist/i.test(err?.message || "")) {
    return "Coupon tables are missing. Run `node scripts/ensureCouponTables.js` in dccreations-api, then restart the API.";
  }
  return err?.message || "Coupon request failed";
}

exports.adminList = async (req, res) => {
  try {
    if (!prisma.coupon) {
      return res.status(503).json({
        error: "Coupon module is not loaded. Run `npx prisma generate` in dccreations-api and restart the API.",
      });
    }
    const rows = await prisma.coupon.findMany({ orderBy: [{ active: "desc" }, { updatedAt: "desc" }] });
    return res.json(rows.map(mapCoupon));
  } catch (err) {
    return res.status(500).json({ error: couponSetupHint(err) });
  }
};

exports.adminCreate = async (req, res) => {
  try {
    const data = parseCouponPayload(req.body);
    const err = validateCouponShape(data);
    if (err) return res.status(400).json({ error: err });

    const row = await prisma.coupon.create({ data });
    return res.status(201).json(mapCoupon(row));
  } catch (err) {
    if (err?.code === "P2002") return res.status(409).json({ error: "Coupon code already exists" });
    return res.status(500).json({ error: err.message });
  }
};

exports.adminUpdate = async (req, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isFinite(id)) return res.status(400).json({ error: "Invalid coupon id" });

    const existing = await prisma.coupon.findUnique({ where: { id } });
    if (!existing) return res.status(404).json({ error: "Coupon not found" });

    const data = parseCouponPayload(req.body, true);
    const merged = {
      name: data.name ?? existing.name,
      code: data.code ?? existing.code,
      type: data.type ?? existing.type,
      value: data.value ?? existing.value,
      minOrder: data.minOrder ?? existing.minOrder,
      usageLimit: data.usageLimit !== undefined ? data.usageLimit : existing.usageLimit,
      expiry: data.expiry !== undefined ? data.expiry : existing.expiry,
      active: data.active ?? existing.active,
      oncePerUser: data.oncePerUser ?? existing.oncePerUser,
      excludeBulkOrders: data.excludeBulkOrders ?? existing.excludeBulkOrders,
    };

    const err = validateCouponShape(merged);
    if (err) return res.status(400).json({ error: err });
    if (merged.expiry && isCouponExpired({ expiry: merged.expiry }) && merged.active) {
      merged.active = false;
    }

    const row = await prisma.coupon.update({ where: { id }, data: merged });
    return res.json(mapCoupon(row));
  } catch (err) {
    if (err?.code === "P2002") return res.status(409).json({ error: "Coupon code already exists" });
    return res.status(500).json({ error: err.message });
  }
};

exports.adminDelete = async (req, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isFinite(id)) return res.status(400).json({ error: "Invalid coupon id" });

    const redemptionCount = await prisma.couponRedemption.count({ where: { couponId: id } });
    if (redemptionCount > 0) {
      return res.status(409).json({ error: "Cannot delete a coupon that has already been redeemed" });
    }

    await prisma.coupon.delete({ where: { id } });
    return res.status(204).send();
  } catch (err) {
    if (err?.code === "P2025") return res.status(404).json({ error: "Coupon not found" });
    return res.status(500).json({ error: err.message });
  }
};
