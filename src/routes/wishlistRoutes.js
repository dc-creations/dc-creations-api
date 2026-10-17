const express = require("express");
const wishlistController = require("../controllers/wishlistController");
const authMiddleware = require("../middleware/authMiddleware");

const router = express.Router();
router.use(authMiddleware.requireAuth, authMiddleware.requireCustomer);
router.get("/", wishlistController.list);
router.post("/", wishlistController.add);
router.delete("/:skuId", wishlistController.remove);

module.exports = router;
