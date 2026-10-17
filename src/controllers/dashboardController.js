const prisma = require("../config/prisma");

function startOfDay(d = new Date()) {
  const x = new Date(d);
  x.setHours(0, 0, 0, 0);
  return x;
}

function dayKey(d) {
  return d.toISOString().split("T")[0];
}

function shortDayLabel(isoDate) {
  return new Date(isoDate).toLocaleDateString("en-IN", { weekday: "short" });
}

exports.getStats = async (_req, res) => {
  try {
    const today = startOfDay();
    const start7 = new Date(today);
    start7.setDate(start7.getDate() - 6);
    const start30 = new Date(today);
    start30.setDate(start30.getDate() - 29);

    const notCancelled = { status: { not: "cancelled" } };

    const [
      ordersByStatus,
      revToday,
      rev7,
      rev30,
      ordersToday,
      orders7d,
      customerCount,
      productCount,
      pendingReviews,
      openInquiries,
      pendingCustomizations,
      abandonedCarts,
      recentOrders,
      chartOrders,
      inventories,
    ] = await Promise.all([
      prisma.order.groupBy({ by: ["status"], _count: { id: true } }),
      prisma.order.aggregate({
        where: { ...notCancelled, createdAt: { gte: today } },
        _sum: { total: true },
        _count: { id: true },
      }),
      prisma.order.aggregate({
        where: { ...notCancelled, createdAt: { gte: start7 } },
        _sum: { total: true },
        _count: { id: true },
      }),
      prisma.order.aggregate({
        where: { ...notCancelled, createdAt: { gte: start30 } },
        _sum: { total: true },
        _count: { id: true },
      }),
      prisma.order.count({ where: { createdAt: { gte: today } } }),
      prisma.order.count({ where: { createdAt: { gte: start7 } } }),
      prisma.user.count({ where: { role: "customer" } }),
      prisma.product.count(),
      prisma.productReview.count({ where: { status: "PENDING" } }),
      prisma.inquiry.count({ where: { status: "OPEN" } }),
      prisma.customizationRequest.count({
        where: { status: { in: ["PENDING", "IN_REVIEW"] } },
      }),
      prisma.cart.count({ where: { cartItems: { some: {} } } }),
      prisma.order.findMany({
        take: 8,
        orderBy: { createdAt: "desc" },
        include: {
          user: { select: { name: true, email: true } },
          _count: { select: { orderItems: true } },
        },
      }),
      prisma.order.findMany({
        where: { ...notCancelled, createdAt: { gte: start7 } },
        select: { createdAt: true, total: true },
      }),
      prisma.inventory.findMany({
        include: {
          sku: {
            select: {
              skuId: true,
              reorderLevel: true,
              product: { select: { productId: true, productName: true } },
              color: { select: { colorName: true } },
              size: { select: { sizeName: true } },
            },
          },
        },
      }),
    ]);

    const orderPipeline = {
      pending_review: 0,
      pending: 0,
      confirmed: 0,
      shipped: 0,
      delivered: 0,
      cancelled: 0,
    };
    let totalOrders = 0;
    for (const row of ordersByStatus) {
      const key = String(row.status || "").toLowerCase();
      if (Object.prototype.hasOwnProperty.call(orderPipeline, key)) {
        orderPipeline[key] = row._count.id;
      }
      totalOrders += row._count.id;
    }

    const revenueChart = [];
    for (let i = 0; i < 7; i++) {
      const d = new Date(start7);
      d.setDate(d.getDate() + i);
      const date = dayKey(d);
      revenueChart.push({
        date,
        label: shortDayLabel(date),
        revenue: 0,
        orders: 0,
      });
    }
    for (const o of chartOrders) {
      const key = dayKey(new Date(o.createdAt));
      const bucket = revenueChart.find((b) => b.date === key);
      if (bucket) {
        bucket.revenue += o.total || 0;
        bucket.orders += 1;
      }
    }

    let outOfStockCount = 0;
    let lowStockCount = 0;
    const lowStockAlerts = [];

    for (const inv of inventories) {
      const available = inv.quantity - (inv.reservedQuantity || 0);
      const reorder = inv.sku?.reorderLevel ?? 0;
      if (available <= 0) {
        outOfStockCount += 1;
        continue;
      }
      if (reorder > 0 && available <= reorder) {
        lowStockCount += 1;
        lowStockAlerts.push({
          skuId: inv.skuId,
          productId: inv.sku?.product?.productId ?? null,
          productName: inv.sku?.product?.productName ?? "Unknown product",
          variant: [inv.sku?.color?.colorName, inv.sku?.size?.sizeName]
            .filter(Boolean)
            .join(" · "),
          available,
          reorderLevel: reorder,
        });
      }
    }

    lowStockAlerts.sort((a, b) => a.available - b.available);
    const topLowStock = lowStockAlerts.slice(0, 6);

    const revenue30Total = rev30._sum.total ?? 0;
    const orders30Count = rev30._count.id ?? 0;

    return res.json({
      kpis: {
        revenueToday: revToday._sum.total ?? 0,
        revenue7d: rev7._sum.total ?? 0,
        revenue30d: revenue30Total,
        ordersToday,
        orders7d,
        orders30d: orders30Count,
        customers: customerCount,
        products: productCount,
        avgOrderValue30d: orders30Count > 0 ? Math.round(revenue30Total / orders30Count) : 0,
        totalOrders,
      },
      orderPipeline,
      revenueChart,
      actionQueue: {
        pendingOrders: orderPipeline.pending_review + orderPipeline.pending,
        bulkOrdersAwaitingReview: orderPipeline.pending_review,
        pendingReviews,
        openInquiries,
        pendingCustomizations,
        abandonedCarts,
        lowStockCount,
        outOfStockCount,
      },
      lowStockAlerts: topLowStock,
      recentOrders: recentOrders.map((o) => ({
        id: o.id,
        total: o.total,
        status: o.status,
        createdAt: o.createdAt,
        customerName: o.user?.name ?? "Customer",
        customerEmail: o.user?.email ?? null,
        itemCount: o._count.orderItems,
      })),
    });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
};
