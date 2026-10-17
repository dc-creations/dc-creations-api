const express = require("express");
const router = express.Router();

const productController = require("../controllers/productController");
const reviewController = require("../controllers/reviewController");
const authMiddleware = require("../middleware/authMiddleware");

const canManageProducts = [
  authMiddleware.requireAuth,
  authMiddleware.requireAdmin,
  authMiddleware.requirePermission("PRODUCTS_MANAGE"),
];

router.post("/create", ...canManageProducts, productController.createProduct);
router.get("/", productController.getProducts);
router.get("/stock/availability", productController.getStockAvailability);
router.get("/:productId/reviews/summary", reviewController.publicSummary);
router.get("/:productId/reviews", reviewController.publicList);
router.get("/:id/related", authMiddleware.optionalAuth, productController.getRelatedProducts);
router.get("/:id", productController.getProductById);
router.put("/update/:id", ...canManageProducts, productController.updateProduct);
router.delete("/delete/:id", ...canManageProducts, productController.deleteProduct);

router.post("/:productId/skus/create", ...canManageProducts, productController.createSKUs);
router.put("/:productId/skus/:skuId", ...canManageProducts, productController.updateSKU);
router.get("/:productId/skus/:skuId/images", ...canManageProducts, productController.getSKUImages);
router.post("/:productId/skus/:skuId/images", ...canManageProducts, productController.addSKUImage);
router.delete("/:productId/skus/:skuId/images/:imageId", ...canManageProducts, productController.deleteSKUImage);
router.delete("/:productId/images/by-url", ...canManageProducts, productController.deleteProductImagesByUrl);

module.exports = router;