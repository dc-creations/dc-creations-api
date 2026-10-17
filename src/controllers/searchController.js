const prisma = require("../config/prisma");

const DAYS_30_MS = 30 * 24 * 60 * 60 * 1000;

function normQuery(q) {
  return String(q || "")
    .trim()
    .replace(/\s+/g, " ")
    .slice(0, 80);
}

function getSince30d() {
  return new Date(Date.now() - DAYS_30_MS);
}

/**
 * POST /search/events
 * body: { type: "search" | "suggestion" | "product_click", query, productId?, sessionId? }
 * Auth optional (req.userId if token).
 */
exports.logEvent = async (req, res) => {
  try {
    const type = String(req.body?.type || "");
    const sessionId = typeof req.body?.sessionId === "string" ? req.body.sessionId.slice(0, 80) : null;
    const userId = req.userId || null;
    const query = normQuery(req.body?.query);
    const productId = req.body?.productId != null ? Number(req.body.productId) : null;

    if (!query) return res.status(400).json({ error: "query required" });
    if (!sessionId && !userId) return res.status(400).json({ error: "sessionId required for guests" });
    if (productId != null && Number.isNaN(productId)) return res.status(400).json({ error: "Invalid productId" });

    // We store everything in SearchEvent; productId is optional.
    await prisma.searchEvent.create({
      data: {
        userId,
        sessionId,
        query,
        productId,
      },
    });

    return res.status(204).send();
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
};

/**
 * POST /search/view
 * body: { productId, durationMs, sessionId? }
 * Auth optional.
 */
exports.logView = async (req, res) => {
  try {
    const sessionId = typeof req.body?.sessionId === "string" ? req.body.sessionId.slice(0, 80) : null;
    const userId = req.userId || null;
    const productId = Number(req.body?.productId);
    const durationMs = Math.max(0, Math.min(10 * 60 * 1000, Number(req.body?.durationMs) || 0)); // cap at 10min

    if (!productId || Number.isNaN(productId)) return res.status(400).json({ error: "productId required" });
    if (!sessionId && !userId) return res.status(400).json({ error: "sessionId required for guests" });
    if (durationMs < 1000) return res.status(204).send(); // ignore tiny pings

    await prisma.productViewEvent.create({
      data: { userId, sessionId, productId, durationMs: Math.round(durationMs) },
    });
    return res.status(204).send();
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
};

/**
 * GET /search/popular  -> top 6 queries from last 30 days
 */
exports.popular = async (req, res) => {
  try {
    const since = getSince30d();
    const rows = await prisma.searchEvent.groupBy({
      by: ["query"],
      where: { createdAt: { gte: since } },
      _count: { query: true },
      orderBy: { _count: { query: "desc" } },
      take: 6,
    });
    return res.json({
      popular: rows.map((r) => ({ query: r.query, count: r._count.query })),
    });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
};

/**
 * GET /search/suggest?q=...  -> product + query suggestions
 */
exports.suggest = async (req, res) => {
  try {
    const q = normQuery(req.query.q);
    if (!q) return res.json({ queries: [], products: [] });

    // Query suggestions from SearchEvent history (last 30d)
    const since = getSince30d();
    const queryRows = await prisma.searchEvent.groupBy({
      by: ["query"],
      where: { createdAt: { gte: since }, query: { startsWith: q, mode: "insensitive" } },
      _count: { query: true },
      orderBy: { _count: { query: "desc" } },
      take: 6,
    });

    // Product suggestions by name
    const products = await prisma.product.findMany({
      where: { productName: { contains: q, mode: "insensitive" } },
      select: { productId: true, productName: true, basePrice: true },
      take: 6,
      orderBy: { productName: "asc" },
    });

    return res.json({
      queries: queryRows.map((r) => ({ query: r.query })),
      products: products.map((p) => ({
        productId: p.productId,
        productName: p.productName,
        basePrice: p.basePrice,
      })),
    });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
};

/**
 * GET /search/recommended?sessionId=...  -> top 3 products
 * Balanced score: dwell time (ms) + search clicks (SearchEvent.productId occurrences)
 */
exports.recommended = async (req, res) => {
  try {
    const since = getSince30d();
    const sessionId = typeof req.query.sessionId === "string" ? req.query.sessionId.slice(0, 80) : null;
    const userId = req.userId || null;
    if (!userId && !sessionId) return res.json({ products: [] });

    const whereUser = userId ? { userId, createdAt: { gte: since } } : { sessionId, createdAt: { gte: since } };

    const [viewAgg, clickAgg] = await Promise.all([
      prisma.productViewEvent.groupBy({
        by: ["productId"],
        where: whereUser,
        _sum: { durationMs: true },
        orderBy: { _sum: { durationMs: "desc" } },
        take: 20,
      }),
      prisma.searchEvent.groupBy({
        by: ["productId"],
        where: { ...whereUser, productId: { not: null } },
        _count: { productId: true },
        orderBy: { _count: { productId: "desc" } },
        take: 20,
      }),
    ]);

    // Combine scores
    const score = new Map();
    for (const v of viewAgg) {
      score.set(v.productId, (score.get(v.productId) || 0) + Number(v._sum.durationMs || 0));
    }
    for (const c of clickAgg) {
      if (c.productId == null) continue;
      // each click worth 20s
      score.set(c.productId, (score.get(c.productId) || 0) + c._count.productId * 20000);
    }

    const topIds = [...score.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 3)
      .map(([id]) => id);

    if (topIds.length === 0) return res.json({ products: [] });

    const products = await prisma.product.findMany({
      where: { productId: { in: topIds } },
      select: { productId: true, productName: true, basePrice: true, skus: { select: { images: { take: 1, orderBy: { displayOrder: "asc" } } } } },
    });

    const byId = new Map(products.map((p) => [p.productId, p]));
    const ordered = topIds
      .map((id) => byId.get(id))
      .filter(Boolean)
      .map((p) => ({
        productId: p.productId,
        productName: p.productName,
        basePrice: p.basePrice,
        imageUrl: p.skus?.[0]?.images?.[0]?.desktopUrl || p.skus?.[0]?.images?.[0]?.imageUrl || p.skus?.[0]?.images?.[0]?.mobileUrl || null,
      }));

    return res.json({ products: ordered });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
};

