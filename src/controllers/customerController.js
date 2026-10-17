const prisma = require("../config/prisma");

exports.listCustomers = async (_req, res) => {
  try {
    const customers = await prisma.user.findMany({
      where: { role: "customer" },
      orderBy: { createdAt: "desc" },
      select: {
        id: true,
        name: true,
        email: true,
        createdAt: true,
        _count: { select: { orders: true } },
      },
    });

    const orderStats = await prisma.order.groupBy({
      by: ["userId"],
      where: { status: { not: "cancelled" } },
      _sum: { total: true },
      _max: { createdAt: true },
    });

    const statsByUserId = new Map(orderStats.map((s) => [s.userId, s]));

    const rows = customers.map((c) => {
      const stats = statsByUserId.get(c.id);
      return {
        id: c.id,
        name: c.name,
        email: c.email,
        createdAt: c.createdAt,
        orderCount: c._count.orders,
        totalSpent: stats?._sum?.total ?? 0,
        lastOrderAt: stats?._max?.createdAt ?? null,
      };
    });

    return res.json(rows);
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
};

exports.getCustomer = async (req, res) => {
  try {
    const id = Number(req.params.id);
    if (Number.isNaN(id)) return res.status(400).json({ error: "Invalid customer id" });

    const user = await prisma.user.findFirst({
      where: { id, role: "customer" },
      select: {
        id: true,
        name: true,
        email: true,
        createdAt: true,
        _count: {
          select: {
            orders: true,
            inquiries: true,
            customizationRequests: true,
            wishlists: true,
          },
        },
        orders: {
          orderBy: { createdAt: "desc" },
          take: 15,
          select: {
            id: true,
            total: true,
            status: true,
            createdAt: true,
            shippingCity: true,
            shippingState: true,
            orderItems: {
              select: {
                quantity: true,
                sku: {
                  select: {
                    product: { select: { productName: true } },
                  },
                },
              },
            },
          },
        },
      },
    });

    if (!user) return res.status(404).json({ error: "Customer not found" });

    const spendAgg = await prisma.order.aggregate({
      where: { userId: id, status: { not: "cancelled" } },
      _sum: { total: true },
    });

    return res.json({
      id: user.id,
      name: user.name,
      email: user.email,
      createdAt: user.createdAt,
      orderCount: user._count.orders,
      inquiryCount: user._count.inquiries,
      customizationCount: user._count.customizationRequests,
      wishlistCount: user._count.wishlists,
      totalSpent: spendAgg._sum.total ?? 0,
      recentOrders: user.orders.map((o) => ({
        id: o.id,
        total: o.total,
        status: o.status,
        createdAt: o.createdAt,
        shippingCity: o.shippingCity,
        shippingState: o.shippingState,
        itemCount: o.orderItems.reduce((sum, i) => sum + i.quantity, 0),
        itemSummary: o.orderItems
          .slice(0, 2)
          .map((i) => i.sku?.product?.productName)
          .filter(Boolean)
          .join(", "),
      })),
    });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
};
