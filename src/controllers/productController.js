const prisma = require("../config/prisma");
const { getAvailabilityMap } = require("../services/inventoryStockService");
const { getRelatedProductShelves } = require("../services/relatedProductsService");

/*
CREATE PRODUCT WITH MULTIPLE SKUS
*/
exports.createProduct = async (req, res) => {

  const product = req.body;

  try {

    const result = await prisma.$transaction(async (tx) => {

      const newProduct = await tx.product.create({
        data: {
          productName: product.productName,
          productDescription: product.productDescription,
          basePrice: product.basePrice,
          categoryId: product.categoryId,
          fabricId: product.fabricId,
          weaveId: product.weaveId,
          craftId: product.craftId,
          designId: product.designId,
          styleId: product.styleId,
          isCustomizable: Boolean(product.isCustomizable)
        }
      });

      return newProduct;

    });

    res.status(201).json({
      message: "Product created successfully",
      productId: result.productId
    });

  } catch (error) {

    res.status(500).json({
      error: error.message
    });

  }

};


exports.createSKUs = async (req, res) => {
  const { productId } = req.params;
  const skus = req.body;

  try {
    const createdSkus = await prisma.$transaction(async (tx) => {
      const results = [];

      for (const sku of skus) {
        const newSku = await tx.sKU.create({
          data: {
            productId: Number(productId),
            colorId: sku.colorId,
            sizeId: sku.sizeId,
            skuPrice: sku.skuPrice,
            discountPercent: sku.discountPercent,
            reorderLevel: sku.reorderLevel,
            leadTimeDays: sku.leadTimeDays,
            weightGrams: sku.weightGrams,
            skuStatus: sku.skuStatus
          }
        });

        // ensure inventory row exists for each sku
        await tx.inventory.create({
          data: {
            skuId: newSku.skuId,
            quantity: 0,
            reservedQuantity: 0
          }
        });

        results.push(newSku);
      }

      return results;
    });

    res.status(201).json({
      message: "SKUs created successfully",
      productId: Number(productId),
      skus: createdSkus
    });

  } catch (error) {
    res.status(500).json({
      error: error.message
    });
  }

}


/*
GET STOCK AVAILABILITY for SKU ids (public)
Query: skuIds=1,2,3
*/
exports.getStockAvailability = async (req, res) => {
  try {
    const raw = String(req.query.skuIds || "");
    const skuIds = raw
      .split(",")
      .map((v) => Number(v.trim()))
      .filter((v) => Number.isFinite(v) && v > 0);
    const availability = await getAvailabilityMap(skuIds);
    return res.json({ availability });
  } catch (error) {
    return res.status(500).json({ error: error.message });
  }
};

/*
GET ALL PRODUCTS WITH FILTERS
*/
exports.getProducts = async (req, res) => {

  try {

    const {
      search,
      categoryId,
      fabricId,
      styleId,
      weaveId,
      craftId,
      designId,
      colorId,
      sizeId,
      minPrice,
      maxPrice,
      campaignId,
      customizable,
      sort,
      page = 1,
      limit = 12
    } = req.query;

    const filters = {};

    if (search) {
      filters.productName = {
        contains: search,
        mode: "insensitive"
      };
    }

    const parseIds = (value) =>
      String(value)
        .split(",")
        .map((v) => Number(v))
        .filter((v) => !Number.isNaN(v));

    if (categoryId) {
      const ids = parseIds(categoryId);
      filters.categoryId = ids.length > 1 ? { in: ids } : ids[0];
    }
    if (fabricId) {
      const ids = parseIds(fabricId);
      filters.fabricId = ids.length > 1 ? { in: ids } : ids[0];
    }
    if (styleId) {
      const ids = parseIds(styleId);
      filters.styleId = ids.length > 1 ? { in: ids } : ids[0];
    }
    if (weaveId) {
      const ids = parseIds(weaveId);
      filters.weaveId = ids.length > 1 ? { in: ids } : ids[0];
    }
    if (craftId) {
      const ids = parseIds(craftId);
      filters.craftId = ids.length > 1 ? { in: ids } : ids[0];
    }
    if (designId) {
      const ids = parseIds(designId);
      filters.designId = ids.length > 1 ? { in: ids } : ids[0];
    }

    if (customizable === "1" || customizable === "true") {
      filters.isCustomizable = true;
    }

    if (minPrice || maxPrice) {
      filters.basePrice = {
        gte: minPrice ? Number(minPrice) : undefined,
        lte: maxPrice ? Number(maxPrice) : undefined
      };
    }

    const skuFilters = {};

    if (colorId) {
      const ids = parseIds(colorId);
      skuFilters.colorId = ids.length > 1 ? { in: ids } : ids[0];
    }
    if (sizeId) {
      const ids = parseIds(sizeId);
      skuFilters.sizeId = ids.length > 1 ? { in: ids } : ids[0];
    }

    const skip = (page - 1) * limit;

    let orderBy = {};

    if (sort === "price_asc") orderBy.basePrice = "asc";
    if (sort === "price_desc") orderBy.basePrice = "desc";
    if (sort === "newest") orderBy.createdAt = "desc";

    const where = {
      ...filters,
      skus: Object.keys(skuFilters).length
        ? { some: skuFilters }
        : undefined
    };

    if (campaignId) {
      const cid = Number(campaignId);
      if (!Number.isNaN(cid)) {
        const campaign = await prisma.campaign.findUnique({ where: { id: cid } });
        const criteria = campaign?.criteria || null;
        const bucket = Array.isArray(criteria?.buckets) ? criteria.buckets : [];
        if (bucket.length > 0) {
          const productIds = new Set();
          const skuIds = new Set();
          for (const b of bucket) {
            (Array.isArray(b.productIds) ? b.productIds : []).forEach((id) => {
              if (Number.isFinite(Number(id))) productIds.add(Number(id));
            });
            (Array.isArray(b.skuIds) ? b.skuIds : []).forEach((id) => {
              if (Number.isFinite(Number(id))) skuIds.add(Number(id));
            });
          }

          const orConditions = [];
          // Campaign page should show only explicitly selected products/variants.
          if (productIds.size) orConditions.push({ productId: { in: [...productIds] } });
          if (skuIds.size) orConditions.push({ skus: { some: { skuId: { in: [...skuIds] } } } });
          if (orConditions.length) {
            where.AND = [...(where.AND || []), { OR: orConditions }];
          } else {
            // If campaign exists but has no selected products/variants, return no products.
            where.AND = [...(where.AND || []), { productId: -1 }];
          }
        }
      }
    }

    const [products, total] = await Promise.all([
      prisma.product.findMany({
        where,
        include: {
          category: true,
          fabric: true,
          design: true,
          weave: true,
          craft: true,
          style: true,
          skus: {
            include: {
              color: true,
              size: true,
              images: { orderBy: { displayOrder: "asc" } },
              inventory: true
            }
          }
        },
        orderBy,
        skip: Number(skip),
        take: Number(limit)
      }),
      prisma.product.count({ where })
    ]);

    const productIds = products.map((p) => p.productId);
    let ratingMap = {};
    if (productIds.length > 0) {
      const agg = await prisma.productReview.groupBy({
        by: ["productId"],
        where: { productId: { in: productIds }, status: "APPROVED" },
        _avg: { rating: true },
        _count: { _all: true }
      });
      ratingMap = Object.fromEntries(
        agg.map((r) => [
          r.productId,
          {
            averageRating: r._count._all > 0 && r._avg.rating != null ? Math.round(r._avg.rating * 10) / 10 : null,
            reviewCount: r._count._all
          }
        ])
      );
    }

    const productsWithRating = products.map((p) => ({
      ...p,
      averageRating: ratingMap[p.productId]?.averageRating ?? null,
      reviewCount: ratingMap[p.productId]?.reviewCount ?? 0
    }));

    res.json({ data: productsWithRating, total, page: Number(page), limit: Number(limit) });

  } catch (error) {

    res.status(500).json({
      error: error.message
    });

  }

};



/*
GET SINGLE PRODUCT
*/
exports.getProductById = async (req, res) => {

  const { id } = req.params;

  try {

    const product = await prisma.product.findUnique({
      where: {
        productId: Number(id)
      },
      include: {
        category: true,
        fabric: true,
        design: true,
        weave: true,
        style: true,
        skus: {
          include: {
            color: true,
            size: true,
            images: { orderBy: { displayOrder: "asc" } },
            inventory: true
          }
        }
      }
    });

    if (!product) {
      return res.status(404).json({
        message: "Product not found"
      });
    }

    res.json(product);

  } catch (error) {

    res.status(500).json({
      error: error.message
    });

  }

};

const productListInclude = {
  category: true,
  fabric: true,
  design: true,
  weave: true,
  craft: true,
  style: true,
  skus: {
    include: {
      color: true,
      size: true,
      images: { orderBy: { displayOrder: "asc" } },
      inventory: true
    }
  }
};

async function attachProductRatings(products) {
  const productIds = products.map((p) => p.productId);
  if (!productIds.length) return products;

  const agg = await prisma.productReview.groupBy({
    by: ["productId"],
    where: { productId: { in: productIds }, status: "APPROVED" },
    _avg: { rating: true },
    _count: { _all: true }
  });
  const ratingMap = Object.fromEntries(
    agg.map((r) => [
      r.productId,
      {
        averageRating: r._count._all > 0 && r._avg.rating != null ? Math.round(r._avg.rating * 10) / 10 : null,
        reviewCount: r._count._all
      }
    ])
  );

  return products.map((p) => ({
    ...p,
    averageRating: ratingMap[p.productId]?.averageRating ?? null,
    reviewCount: ratingMap[p.productId]?.reviewCount ?? 0
  }));
}

/*
GET RELATED PRODUCT SHELVES (Myntra-style split sections)
*/
exports.getRelatedProducts = async (req, res) => {
  const productId = Number(req.params.id);
  const shelfLimit = Math.min(12, Math.max(1, Number(req.query.shelfLimit) || 6));
  const sessionId =
    typeof req.query.sessionId === "string" ? req.query.sessionId.slice(0, 80) : null;

  try {
    const result = await getRelatedProductShelves(productId, {
      userId: req.userId || null,
      sessionId,
      shelfLimit,
      minPerShelf: 2,
    });

    if (!result) {
      return res.status(404).json({ message: "Product not found" });
    }

    if (!result.shelves.length) {
      return res.json({ shelves: [] });
    }

    const allIds = [...new Set(result.shelves.flatMap((shelf) => shelf.productIds))];
    const products = await prisma.product.findMany({
      where: { productId: { in: allIds } },
      include: productListInclude,
    });

    const rated = await attachProductRatings(products);
    const byId = new Map(rated.map((p) => [p.productId, p]));

    const shelves = result.shelves
      .map((shelf) => ({
        type: shelf.type,
        products: shelf.productIds.map((id) => byId.get(id)).filter(Boolean),
      }))
      .filter((shelf) => shelf.products.length >= 2);

    return res.json({ shelves });
  } catch (error) {
    return res.status(500).json({ error: error.message });
  }
};



/*
UPDATE PRODUCT
*/
exports.updateProduct = async (req, res) => {

  const { id } = req.params;
  const product = req.body;

  try {

    const updatedProduct = await prisma.product.update({

      where: {
        productId: Number(id)
      },

      data: {
        productName: product.productName,
        productDescription: product.productDescription,
        basePrice: product.basePrice,
        fabricId: product.fabricId,
        weaveId: product.weaveId,
        craftId: product.craftId,
        designId: product.designId,
        styleId: product.styleId,
        isCustomizable: Boolean(product.isCustomizable)
      }

    });

    res.json(updatedProduct);

  } catch (error) {

    res.status(500).json({
      error: error.message
    });

  }

};



/*
DELETE PRODUCT
*/
exports.deleteProduct = async (req, res) => {

  const { id } = req.params;

  try {

    await prisma.$transaction(async (tx) => {

      await tx.sKU.deleteMany({
        where: {
          productId: Number(id)
        }
      });

      await tx.product.delete({
        where: {
          productId: Number(id)
        }
      });

    });

    res.json({
      message: "Product deleted successfully"
    });

  } catch (error) {

    res.status(500).json({
      error: error.message
    });

  }

};

/*
UPDATE SINGLE SKU
*/
exports.updateSKU = async (req, res) => {
  const { productId, skuId } = req.params;
  const body = req.body;

  try {
    const sku = await prisma.sKU.findFirst({
      where: { skuId: Number(skuId), productId: Number(productId) }
    });
    if (!sku) {
      return res.status(404).json({ message: "SKU not found" });
    }

    const updated = await prisma.sKU.update({
      where: { skuId: Number(skuId) },
      data: {
        skuPrice: body.skuPrice != null ? Number(body.skuPrice) : undefined,
        discountPercent: body.discountPercent != null ? Number(body.discountPercent) : undefined,
        reorderLevel: body.reorderLevel != null ? Number(body.reorderLevel) : undefined,
        leadTimeDays: body.leadTimeDays != null ? Number(body.leadTimeDays) : undefined,
        weightGrams: body.weightGrams != null ? Number(body.weightGrams) : undefined,
        skuStatus: body.skuStatus || undefined
      }
    });
    res.json(updated);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
};

/*
ADD IMAGE TO SKU
*/
exports.addSKUImage = async (req, res) => {
  const { productId, skuId } = req.params;
  const { imageUrl, desktopUrl, mobileUrl, thumbnailUrl, imageAlt, displayOrder, imageScope } = req.body;

  try {
    const sku = await prisma.sKU.findFirst({
      where: { skuId: Number(skuId), productId: Number(productId) }
    });
    if (!sku) {
      return res.status(404).json({ message: "SKU not found" });
    }

    const scope = imageScope === "SIZE" ? "SIZE" : "COLOR";

    const image = await prisma.sKUImage.create({
      data: {
        skuId: Number(skuId),
        imageUrl: imageUrl || thumbnailUrl || "",
        imageAlt: imageAlt || null,
        mobileUrl: mobileUrl || null,
        desktopUrl: desktopUrl || null,
        imageScope: scope,
        displayOrder: displayOrder != null ? Number(displayOrder) : 1
      }
    });
    res.status(201).json(image);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
};

/*
GET SKU IMAGES
*/
exports.getSKUImages = async (req, res) => {
  const { productId, skuId } = req.params;

  try {
    const sku = await prisma.sKU.findFirst({
      where: { skuId: Number(skuId), productId: Number(productId) }
    });
    if (!sku) {
      return res.status(404).json({ message: "SKU not found" });
    }

    const images = await prisma.sKUImage.findMany({
      where: { skuId: Number(skuId) },
      orderBy: { displayOrder: "asc" }
    });
    res.json(images);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
};

/*
DELETE SKU IMAGE
*/
exports.deleteSKUImage = async (req, res) => {
  const { productId, skuId, imageId } = req.params;

  try {
    const sku = await prisma.sKU.findFirst({
      where: { skuId: Number(skuId), productId: Number(productId) }
    });
    if (!sku) {
      return res.status(404).json({ message: "SKU not found" });
    }

    await prisma.sKUImage.deleteMany({
      where: { imageId: Number(imageId), skuId: Number(skuId) }
    });
    res.json({ message: "Image deleted" });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
};

/*
DELETE ALL SKU IMAGES WITH GIVEN URL FOR A PRODUCT (e.g. when removing from "per color" uploader)
*/
exports.deleteProductImagesByUrl = async (req, res) => {
  const { productId } = req.params;
  const { url } = req.query;
  if (!url) return res.status(400).json({ error: "url query required" });

  try {
    const skus = await prisma.sKU.findMany({ where: { productId: Number(productId) }, select: { skuId: true } });
    const skuIds = skus.map((s) => s.skuId);
    await prisma.sKUImage.deleteMany({
      where: { skuId: { in: skuIds }, imageUrl: decodeURIComponent(String(url)) }
    });
    res.json({ message: "Images deleted" });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
};