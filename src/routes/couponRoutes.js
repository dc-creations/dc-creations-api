const express = require("express");
const couponController = require("../controllers/couponController");
const authMiddleware = require("../middleware/authMiddleware");

const router = express.Router();

router.post("/validate", authMiddleware.optionalAuth, couponController.validate);

module.exports = router;
