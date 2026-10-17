const express = require("express");
const inquiryController = require("../controllers/inquiryController");
const authMiddleware = require("../middleware/authMiddleware");

const router = express.Router();

router.use(authMiddleware.requireAuth, authMiddleware.requireCustomer);
router.get("/mine", inquiryController.customerListMine);
router.post("/", inquiryController.customerCreate);

module.exports = router;
