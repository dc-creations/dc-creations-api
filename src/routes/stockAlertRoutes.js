const express = require("express");
const stockAlertController = require("../controllers/stockAlertController");
const authMiddleware = require("../middleware/authMiddleware");

const router = express.Router();
router.use(authMiddleware.requireAuth, authMiddleware.requireCustomer);
router.get("/status", stockAlertController.status);
router.post("/", stockAlertController.subscribe);
router.delete("/:skuId", stockAlertController.unsubscribe);

module.exports = router;
