const prisma = require("../config/prisma");

const DAYS_30_MS = 30 * 24 * 60 * 60 * 1000;

const SHELF_ORDER = ["similar", "also_viewed", "bought_together", "for_you", "trending"];

const SCORE = {
  CO_PURCHASE: 120,
  CO_VIEW: 80,
  CO_VIEW_COUNT: 6,
  CO_VIEW_DWELL: 0.015,
  SAME_COLLECTION: 200,
  SAME_CATEGORY_FABRIC: 160,
  SAME_CATEGORY: 120,
  SAME_STYLE: 40,
  SAME_WEAVE: 24,
  SAME_CRAFT: 24,
  SAME_DESIGN: 24,
  SIMILAR_PRICE: 30,
  TRENDING_VIEW: 50,
  TRENDING_VIEW_COUNT: 4,
  PERSONALIZED_BASE: 60,
  PERSONALIZED_SAME_CATEGORY: 50,
  PERSONALIZED_SAME_FABRIC: 20,
};

function getSince30d() {
  return new Date(Date.now() - DAYS_30_MS);
}

function priceSimilar(a, b, pct = 0.35) {
  if (!a || !b) return false;
  const min = Math.min(a, b);
  const max = Math.max(a, b);
  return max - min <= min * pct;
}

function addScore(scores, id, points, productId) {
  const pid = Number(id);
  if (!Number.isFinite(pid) || pid <= 0 || pid === productId || points <= 0) return;
  scores.set(pid, (scores.get(pid) || 0) + points);
}

function pickTopIds(scores, limit, usedIds, metaById, product, options = {}) {
  const {
    sameCategoryOnly = false,
    preferSameCategory = false,
    preferSameCollection = false,
  } = options;

  const entries = [...scores.entries()]
    .filter(([id]) => !usedIds.has(id))
    .map(([id, score]) => {
      const meta = metaById.get(id);
      const sameCategory = meta?.categoryId === product.categoryId;
      const sameCollection =
        Boolean(product.collectionId) && meta?.collectionId === product.collectionId;

      return { id, score, sameCategory, sameCollection };
    })
    .filter((entry) => !sameCategoryOnly || entry.sameCategory);

  entries.sort((a, b) => {
    if (preferSameCategory && a.sameCategory !== b.sameCategory) {
      return a.sameCategory ? -1 : 1;
    }
    if (preferSameCollection && a.sameCollection !== b.sameCollection) {
      return a.sameCollection ? -1 : 1;
    }
    return b.score - a.score;
  });

  return entries.slice(0, limit).map((entry) => entry.id);
}

async function getCoPurchaseScores(productId, since) {
  const scores = new Map();
  const skus = await prisma.sKU.findMany({
    where: { productId },
    select: { skuId: true },
  });
  if (!skus.length) return scores;

  const skuIds = skus.map((s) => s.skuId);
  const ordersWithProduct = await prisma.orderItem.findMany({
    where: {
      skuId: { in: skuIds },
      order: {
        createdAt: { gte: since },
        status: { in: ["confirmed", "shipped", "delivered"] },
      },
    },
    select: { orderId: true },
    distinct: ["orderId"],
  });
  if (!ordersWithProduct.length) return scores;

  const orderIds = ordersWithProduct.map((o) => o.orderId);
  const otherItems = await prisma.orderItem.findMany({
    where: {
      orderId: { in: orderIds },
      skuId: { notIn: skuIds },
    },
    select: { sku: { select: { productId: true } } },
  });

  const counts = new Map();
  for (const item of otherItems) {
    const pid = item.sku?.productId;
    if (!pid) continue;
    counts.set(pid, (counts.get(pid) || 0) + 1);
  }

  for (const [pid, count] of counts) {
    addScore(scores, pid, SCORE.CO_PURCHASE * Math.min(count, 4), productId);
  }

  return scores;
}

async function getCoViewScores(productId, since) {
  const scores = new Map();
  const viewers = await prisma.productViewEvent.findMany({
    where: { productId, createdAt: { gte: since } },
    select: { sessionId: true, userId: true },
    take: 800,
  });

  const sessionIds = [...new Set(viewers.map((v) => v.sessionId).filter(Boolean))];
  const userIds = [...new Set(viewers.map((v) => v.userId).filter(Boolean))];
  if (!sessionIds.length && !userIds.length) return scores;

  const or = [];
  if (sessionIds.length) or.push({ sessionId: { in: sessionIds } });
  if (userIds.length) or.push({ userId: { in: userIds } });

  const coViews = await prisma.productViewEvent.groupBy({
    by: ["productId"],
    where: {
      createdAt: { gte: since },
      productId: { not: productId },
      OR: or,
    },
    _count: { productId: true },
    _sum: { durationMs: true },
    orderBy: { _count: { productId: "desc" } },
    take: 40,
  });

  for (const row of coViews) {
    const dwellBoost = Math.min(50, Number(row._sum.durationMs || 0) * SCORE.CO_VIEW_DWELL);
    addScore(
      scores,
      row.productId,
      SCORE.CO_VIEW + dwellBoost + row._count.productId * SCORE.CO_VIEW_COUNT,
      productId
    );
  }

  return scores;
}

async function getTrendingInCategoryScores(categoryId, productId, since) {
  const scores = new Map();
  const views = await prisma.productViewEvent.groupBy({
    by: ["productId"],
    where: {
      createdAt: { gte: since },
      productId: { not: productId },
      product: { categoryId },
    },
    _count: { productId: true },
    orderBy: { _count: { productId: "desc" } },
    take: 24,
  });

  for (const row of views) {
    addScore(
      scores,
      row.productId,
      SCORE.TRENDING_VIEW + row._count.productId * SCORE.TRENDING_VIEW_COUNT,
      productId
    );
  }

  return scores;
}

async function getPersonalizedScores(product, userId, sessionId, since) {
  const scores = new Map();
  if (!userId && !sessionId) return scores;

  const whereUser = userId
    ? { userId, createdAt: { gte: since } }
    : { sessionId, createdAt: { gte: since } };

  const recentViews = await prisma.productViewEvent.findMany({
    where: whereUser,
    orderBy: { createdAt: "desc" },
    distinct: ["productId"],
    take: 12,
    select: {
      productId: true,
      product: { select: { categoryId: true, fabricId: true, basePrice: true } },
    },
  });

  const categoryIds = [
    ...new Set(recentViews.map((v) => v.product?.categoryId).filter((id) => Number.isFinite(id))),
  ];
  if (!categoryIds.length) return scores;

  const candidates = await prisma.product.findMany({
    where: {
      productId: { not: product.productId },
      categoryId: { in: categoryIds },
    },
    select: {
      productId: true,
      categoryId: true,
      fabricId: true,
      basePrice: true,
    },
    take: 40,
    orderBy: { createdAt: "desc" },
  });

  for (const candidate of candidates) {
    let points = SCORE.PERSONALIZED_BASE;
    if (candidate.categoryId === product.categoryId) points += SCORE.PERSONALIZED_SAME_CATEGORY;
    if (candidate.fabricId === product.fabricId) points += SCORE.PERSONALIZED_SAME_FABRIC;
    if (priceSimilar(product.basePrice, candidate.basePrice)) points += SCORE.SIMILAR_PRICE;
    addScore(scores, candidate.productId, points, product.productId);
  }

  return scores;
}

function buildSimilarScores(product, candidates) {
  const scores = new Map();

  for (const candidate of candidates) {
    if (candidate.categoryId !== product.categoryId) continue;

    if (product.collectionId && candidate.collectionId === product.collectionId) {
      addScore(scores, candidate.productId, SCORE.SAME_COLLECTION, product.productId);
    }
    if (candidate.fabricId === product.fabricId) {
      addScore(scores, candidate.productId, SCORE.SAME_CATEGORY_FABRIC, product.productId);
    } else {
      addScore(scores, candidate.productId, SCORE.SAME_CATEGORY, product.productId);
    }
    if (product.styleId && candidate.styleId === product.styleId) {
      addScore(scores, candidate.productId, SCORE.SAME_STYLE, product.productId);
    }
    if (product.weaveId && candidate.weaveId === product.weaveId) {
      addScore(scores, candidate.productId, SCORE.SAME_WEAVE, product.productId);
    }
    if (product.craftId && candidate.craftId === product.craftId) {
      addScore(scores, candidate.productId, SCORE.SAME_CRAFT, product.productId);
    }
    if (product.designId && candidate.designId === product.designId) {
      addScore(scores, candidate.productId, SCORE.SAME_DESIGN, product.productId);
    }
    if (priceSimilar(product.basePrice, candidate.basePrice)) {
      addScore(scores, candidate.productId, SCORE.SIMILAR_PRICE, product.productId);
    }
  }

  for (const candidate of candidates) {
    if (candidate.categoryId !== product.categoryId) continue;
    if (!scores.has(candidate.productId)) {
      addScore(scores, candidate.productId, SCORE.SAME_CATEGORY, product.productId);
    }
  }

  return scores;
}

async function getSameCategoryCandidates(product) {
  return prisma.product.findMany({
    where: {
      productId: { not: product.productId },
      categoryId: product.categoryId,
    },
    select: {
      productId: true,
      categoryId: true,
      collectionId: true,
      fabricId: true,
      styleId: true,
      weaveId: true,
      craftId: true,
      designId: true,
      basePrice: true,
    },
    take: 80,
    orderBy: { createdAt: "desc" },
  });
}

async function getProductMetaMap(productIds) {
  if (!productIds.length) return new Map();

  const rows = await prisma.product.findMany({
    where: { productId: { in: productIds } },
    select: {
      productId: true,
      categoryId: true,
      collectionId: true,
      fabricId: true,
      basePrice: true,
    },
  });

  return new Map(rows.map((row) => [row.productId, row]));
}

async function getRelatedProductShelves(
  productId,
  { userId = null, sessionId = null, shelfLimit = 6, minPerShelf = 2 } = {}
) {
  const product = await prisma.product.findUnique({
    where: { productId: Number(productId) },
  });
  if (!product) return null;

  const since = getSince30d();
  const usedIds = new Set([product.productId]);

  const [
    boughtTogetherScores,
    alsoViewedScores,
    trendingScores,
    forYouScores,
    sameCategoryCandidates,
  ] = await Promise.all([
    getCoPurchaseScores(product.productId, since),
    getCoViewScores(product.productId, since),
    getTrendingInCategoryScores(product.categoryId, product.productId, since),
    getPersonalizedScores(product, userId, sessionId, since),
    getSameCategoryCandidates(product),
  ]);

  const similarScores = buildSimilarScores(product, sameCategoryCandidates);

  const allScoreIds = [
    ...similarScores.keys(),
    ...alsoViewedScores.keys(),
    ...boughtTogetherScores.keys(),
    ...forYouScores.keys(),
    ...trendingScores.keys(),
  ];
  const metaById = await getProductMetaMap([...new Set(allScoreIds)]);
  for (const candidate of sameCategoryCandidates) {
    metaById.set(candidate.productId, candidate);
  }

  const shelfDefinitions = [
    {
      type: "similar",
      scores: similarScores,
      options: { sameCategoryOnly: true, preferSameCollection: true },
    },
    {
      type: "also_viewed",
      scores: alsoViewedScores,
      options: { preferSameCategory: true },
    },
    {
      type: "bought_together",
      scores: boughtTogetherScores,
      options: { preferSameCategory: true },
    },
    {
      type: "for_you",
      scores: forYouScores,
      options: { preferSameCategory: true, requiresSession: true },
    },
    {
      type: "trending",
      scores: trendingScores,
      options: { sameCategoryOnly: true },
    },
  ];

  const shelves = [];

  for (const definition of shelfDefinitions) {
    if (definition.options.requiresSession && !userId && !sessionId) continue;
    if (!definition.scores.size) continue;

    const productIds = pickTopIds(
      definition.scores,
      shelfLimit,
      usedIds,
      metaById,
      product,
      definition.options
    );

    if (productIds.length < minPerShelf) continue;

    productIds.forEach((id) => usedIds.add(id));
    shelves.push({ type: definition.type, productIds });
  }

  return { product, shelves };
}

module.exports = {
  getRelatedProductShelves,
  SHELF_ORDER,
};
