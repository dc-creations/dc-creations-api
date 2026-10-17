const prisma = require("../config/prisma");

const DELIVERED = (s) => String(s || "").toLowerCase() === "delivered";

/**
 * GET /products/:productId/reviews/summary (public)
 */
exports.publicSummary = async (req, res) => {
  try {
    const productId = Number(req.params.productId);
    if (Number.isNaN(productId)) return res.status(400).json({ error: "Invalid product" });

    const agg = await prisma.productReview.aggregate({
      where: { productId, status: "APPROVED" },
      _avg: { rating: true },
      _count: { _all: true },
    });

    const averageRating =
      agg._count._all > 0 && agg._avg.rating != null ? Math.round(agg._avg.rating * 10) / 10 : null;

    return res.json({
      averageRating,
      reviewCount: agg._count._all,
    });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
};

/**
 * GET /products/:productId/reviews (public) — approved only
 */
exports.publicList = async (req, res) => {
  try {
    const productId = Number(req.params.productId);
    if (Number.isNaN(productId)) return res.status(400).json({ error: "Invalid product" });

    const page = Math.max(1, Number(req.query.page) || 1);
    const limit = Math.min(50, Math.max(1, Number(req.query.limit) || 10));
    const skip = (page - 1) * limit;

    const [total, reviews] = await Promise.all([
      prisma.productReview.count({ where: { productId, status: "APPROVED" } }),
      prisma.productReview.findMany({
        where: { productId, status: "APPROVED" },
        orderBy: { createdAt: "desc" },
        skip,
        take: limit,
        include: {
          user: { select: { id: true, name: true } },
          order: { select: { shippingCity: true, shippingState: true } },
          images: { orderBy: { sortOrder: "asc" } },
        },
      }),
    ]);

    return res.json({
      reviews: reviews.map((r) => ({
        id: r.id,
        rating: r.rating,
        comment: r.comment,
        createdAt: r.createdAt,
        authorName: r.anonymous ? "Unknown User" : (r.user.name || "Verified buyer"),
        deliveredLocation:  r.anonymous ? null : r.order?.shippingCity
          ? `${r.order.shippingCity}${r.order.shippingState ? `, ${r.order.shippingState}` : ""}`
          : null,
        images: r.images.map((i) => i.imageUrl),
      })),
      total,
      page,
      limit,
    });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
};

/**
 * GET /reviews/eligible/:productId — orders user can review from
 */
exports.eligibleOrders = async (req, res) => {
  try {
    const productId = Number(req.params.productId);
    if (Number.isNaN(productId)) return res.status(400).json({ error: "Invalid product" });
    const userId = req.userId;

    const orders = await prisma.order.findMany({
      where: {
        userId,
        orderItems: { some: { sku: { productId } } },
      },
      orderBy: { createdAt: "desc" },
      include: {
        orderItems: { include: { sku: { select: { productId: true } } } },
      },
    });

    const eligible = [];
    for (const order of orders) {
      if (!DELIVERED(order.status)) continue;
      const hasProduct = order.orderItems.some((oi) => oi.sku.productId === productId);
      if (!hasProduct) continue;

      const existing = await prisma.productReview.findUnique({
        where: {
          userId_productId_orderId: { userId, productId, orderId: order.id },
        },
      });

      if (!existing || existing.status === "REJECTED") {
        eligible.push({
          orderId: order.id,
          createdAt: order.createdAt,
          hasPendingResubmit: existing?.status === "REJECTED",
        });
      }
    }

    return res.json({ eligibleOrders: eligible });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
};

/**
 * POST /reviews
 * body: { productId, orderId, rating, comment?, imageUrls?: string[] }
 */
exports.create = async (req, res) => {
  try {
    const userId = req.userId;
    const productId = Number(req.body.productId);
    const orderId = Number(req.body.orderId);
    const rating = Number(req.body.rating);
    const comment = typeof req.body.comment === "string" ? req.body.comment.trim() : "";
    const anonymous = Boolean(req.body.anonymous);
    let imageUrls = Array.isArray(req.body.imageUrls) ? req.body.imageUrls : [];

    if (Number.isNaN(productId) || Number.isNaN(orderId)) {
      return res.status(400).json({ error: "productId and orderId required" });
    }
    if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
      return res.status(400).json({ error: "rating must be 1–5" });
    }
    if (comment.length > 5000) {
      return res.status(400).json({ error: "Comment too long" });
    }
    imageUrls = imageUrls.filter((u) => typeof u === "string" && u.length > 0).slice(0, 10);

    const order = await prisma.order.findFirst({
      where: { id: orderId, userId },
      include: {
        orderItems: { include: { sku: { select: { productId: true } } } },
      },
    });

    if (!order || !DELIVERED(order.status)) {
      return res.status(403).json({ error: "Order not found or not delivered yet" });
    }

    const hasProduct = order.orderItems.some((oi) => oi.sku.productId === productId);
    if (!hasProduct) {
      return res.status(400).json({ error: "This product was not in that order" });
    }

    const existing = await prisma.productReview.findUnique({
      where: { userId_productId_orderId: { userId, productId, orderId } },
    });

    if (existing?.status === "PENDING") {
      return res.status(409).json({ error: "Review already submitted and awaiting approval" });
    }
    if (existing?.status === "APPROVED") {
      return res.status(409).json({ error: "You already reviewed this purchase" });
    }

    const data = {
      userId,
      productId,
      orderId,
      rating,
      comment: comment || null,
      anonymous,
      status: "PENDING",
    };

    let review;
    if (existing?.status === "REJECTED") {
      await prisma.productReviewImage.deleteMany({ where: { reviewId: existing.id } });
      review = await prisma.productReview.update({
        where: { id: existing.id },
        data: {
          rating,
          comment: comment || null,
          anonymous,
          status: "PENDING",
          images: {
            create: imageUrls.map((imageUrl, i) => ({ imageUrl, sortOrder: i })),
          },
        },
        include: { images: true },
      });
    } else {
      review = await prisma.productReview.create({
        data: {
          ...data,
          images: {
            create: imageUrls.map((imageUrl, i) => ({ imageUrl, sortOrder: i })),
          },
        },
        include: { images: true },
      });
    }

    return res.status(201).json({
      message: "Review submitted for moderation",
      reviewId: review.id,
      status: review.status,
    });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
};

/**
 * GET /admin/reviews
 */
exports.adminList = async (req, res) => {
  try {
    const status = req.query.status;
    const where = {};
    if (status && ["PENDING", "APPROVED", "REJECTED"].includes(String(status).toUpperCase())) {
      where.status = String(status).toUpperCase();
    }

    const reviews = await prisma.productReview.findMany({
      where,
      orderBy: { createdAt: "desc" },
      include: {
        user: { select: { id: true, name: true, email: true } },
        product: { select: { productId: true, productName: true } },
        images: { orderBy: { sortOrder: "asc" } },
      },
    });

    return res.json(
      reviews.map((r) => ({
        id: String(r.id),
        user: r.user.name,
        userEmail: r.user.email,
        product: r.product.productName,
        productId: r.product.productId,
        rating: r.rating,
        comment: r.comment || "",
        anonymous: r.anonymous,
        date: r.createdAt.toISOString().slice(0, 10),
        status: r.status === "PENDING" ? "Pending" : r.status === "APPROVED" ? "Approved" : "Rejected",
        images: r.images.map((i) => i.imageUrl),
      }))
    );
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
};

/**
 * PATCH /admin/reviews/:id  { status: "APPROVED" | "REJECTED" }
 */
exports.adminModerate = async (req, res) => {
  try {
    const id = Number(req.params.id);
    const status = String(req.body.status || "").toUpperCase();
    if (!["APPROVED", "REJECTED"].includes(status)) {
      return res.status(400).json({ error: "status must be APPROVED or REJECTED" });
    }

    const existing = await prisma.productReview.findUnique({ where: { id } });
    if (!existing) return res.status(404).json({ error: "Review not found" });
    if (existing.status === "APPROVED" && status === "REJECTED") {
      return res.status(409).json({ error: "Approved reviews cannot be rejected" });
    }

    const review = await prisma.productReview.update({
      where: { id },
      data: { status },
      include: {
        user: { select: { name: true, email: true } },
        product: { select: { productName: true } },
        images: true,
      },
    });

    return res.json({
      id: String(review.id),
      user: review.user.name,
      product: review.product.productName,
      rating: review.rating,
      comment: review.comment || "",
      anonymous: review.anonymous,
      status: review.status === "APPROVED" ? "Approved" : "Rejected",
      images: review.images.map((i) => i.imageUrl),
    });
  } catch (err) {
    if (err.code === "P2025") return res.status(404).json({ error: "Review not found" });
    return res.status(500).json({ error: err.message });
  }
};
