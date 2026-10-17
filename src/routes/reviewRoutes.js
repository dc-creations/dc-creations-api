const express = require("express");
const router = express.Router();
const authMiddleware = require("../middleware/authMiddleware");
const reviewController = require("../controllers/reviewController");

router.use(authMiddleware.requireAuth, authMiddleware.requireCustomer);
router.get("/eligible/:productId", reviewController.eligibleOrders);
router.post("/", reviewController.create);

module.exports = router;
