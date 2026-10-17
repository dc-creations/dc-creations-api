const express = require("express");
const customizationController = require("../controllers/customizationController");
const authMiddleware = require("../middleware/authMiddleware");

const router = express.Router();

router.use(authMiddleware.requireAuth, authMiddleware.requireCustomer);
router.get("/mine", customizationController.customerListMine);
router.post("/", customizationController.customerCreate);

module.exports = router;
