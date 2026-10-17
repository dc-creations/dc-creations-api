const express = require("express");
const {
  getInventories,
  getInventoryBySku,
  createInventory,
  updateInventory
} = require("../controllers/inventoryController");
const authMiddleware = require("../middleware/authMiddleware");

const router = express.Router();

const canManageProducts = [
  authMiddleware.requireAuth,
  authMiddleware.requireAdmin,
  authMiddleware.requirePermission("PRODUCTS_MANAGE"),
];

router.get("/", ...canManageProducts, getInventories);
router.get("/:skuId", ...canManageProducts, getInventoryBySku);
router.post("/:skuId", ...canManageProducts, createInventory);
router.put("/:skuId", ...canManageProducts, updateInventory);

module.exports = router;
