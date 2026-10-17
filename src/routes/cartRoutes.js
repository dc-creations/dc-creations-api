const express = require("express");
const cartController = require("../controllers/cartController");
const authMiddleware = require("../middleware/authMiddleware");

const router = express.Router();
router.use(authMiddleware.requireAuth, authMiddleware.requireCustomer);
router.get("/", cartController.getCart);
router.post("/sync", cartController.syncCart);

module.exports = router;
