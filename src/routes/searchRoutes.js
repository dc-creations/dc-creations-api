const express = require("express");
const router = express.Router();
const auth = require("../middleware/authMiddleware");
const searchController = require("../controllers/searchController");

router.get("/popular", searchController.popular);
router.get("/suggest", searchController.suggest);
router.get("/recommended", auth.optionalAuth, searchController.recommended);

router.post("/events", auth.optionalAuth, searchController.logEvent);
router.post("/view", auth.optionalAuth, searchController.logView);

module.exports = router;

