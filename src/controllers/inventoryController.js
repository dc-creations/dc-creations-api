const prisma = require("../config/prisma");
const { availableFromInventory } = require("../services/inventoryStockService");
const { notifyStockRestocked } = require("../services/notificationService");

/**
 * Get all inventory.
 *
 * Ensures every SKU has an inventory row so the admin Inventory page
 * can always list all SKUs, including ones created before inventory was added.
 */
const getInventories = async (req, res) => {
  try {
    // Find all SKUs with their inventory and related entities
    const skus = await prisma.sKU.findMany({
      include: {
        inventory: true,
        product: true,
        color: true,
        size: true
      },
      orderBy: {
        createdAt: "desc"
      }
    });

    // Backfill missing inventory records with quantity 0
    const missing = skus.filter((s) => !s.inventory);
    if (missing.length > 0) {
      await prisma.$transaction(
        missing.map((s) =>
          prisma.inventory.create({
            data: {
              skuId: s.skuId,
              quantity: 0,
              reservedQuantity: 0
            }
          })
        )
      );
    }

    // Now fetch inventory with full relations for the response. We pull a
    // single thumbnail per SKU so the admin Inventory page can render real
    // product images instead of placeholders.
    const inventories = await prisma.inventory.findMany({
      include: {
        sku: {
          include: {
            product: true,
            color: true,
            size: true,
            images: {
              take: 1,
              orderBy: { displayOrder: "asc" },
              select: { imageUrl: true, desktopUrl: true, mobileUrl: true }
            }
          }
        }
      },
      orderBy: {
        createdAt: "desc"
      }
    });

    res.json(inventories);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
};

/**
 * Get single inventory; create a zero-quantity record if missing.
 */
const getInventoryBySku = async (req, res) => {
  try {
    const { skuId } = req.params;

    let inventory = await prisma.inventory.findUnique({
      where: { skuId: Number(skuId) },
      include: {
        sku: {
          include: {
            product: true,
            color: true,
            size: true
          }
        }
      }
    });

    if (!inventory) {
      inventory = await prisma.inventory.create({
        data: {
          skuId: Number(skuId),
          quantity: 0,
          reservedQuantity: 0
        },
        include: {
          sku: {
            include: {
              product: true,
              color: true,
              size: true
            }
          }
        }
      });
    }

    res.json(inventory);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
};

const createInventory = async (req, res) => {
  try {
    const { skuId } = req.params;
    const { quantity } = req.body;

    const created = await prisma.inventory.create({
      data: {
        skuId: Number(skuId),
        quantity: Number(quantity),
        reservedQuantity: 0
      }
    });
    res.json(created);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
};

/**
 * Update inventory quantity; upsert a row if it does not exist yet.
 */
const updateInventory = async (req, res) => {
  try {
    const { skuId } = req.params;
    const { quantity } = req.body;
    const skuIdNum = Number(skuId);

    const existing = await prisma.inventory.findUnique({ where: { skuId: skuIdNum } });
    const prevAvailable = availableFromInventory(existing);

    const updatedInventory = await prisma.inventory.upsert({
      where: { skuId: skuIdNum },
      update: {
        quantity: Number(quantity)
      },
      create: {
        skuId: skuIdNum,
        quantity: Number(quantity),
        reservedQuantity: 0
      }
    });

    const nextAvailable = availableFromInventory(updatedInventory);
    if (prevAvailable <= 0 && nextAvailable > 0) {
      notifyStockRestocked(skuIdNum).catch(() => {});
    }

    res.json(updatedInventory);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
};

module.exports = {
  getInventories,
  getInventoryBySku,
  createInventory,
  updateInventory
};
