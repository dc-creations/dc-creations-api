const express = require("express");
const orderController = require("../controllers/orderController");
const authMiddleware = require("../middleware/authMiddleware");

const router = express.Router();
router.use(authMiddleware.requireAuth, authMiddleware.requireCustomer);
router.get("/", orderController.list);
router.post("/", orderController.create);
router.post("/:id/cancel", orderController.customerCancel);
router.post("/:id/return-request", orderController.customerReturnRequest);

module.exports = router;
