const express = require("express");
const addressController = require("../controllers/addressController");
const authMiddleware = require("../middleware/authMiddleware");

const router = express.Router();
router.use(authMiddleware.requireAuth, authMiddleware.requireCustomer);
router.get("/", addressController.list);
router.post("/", addressController.create);
router.put("/:id", addressController.update);
router.delete("/:id", addressController.delete);
router.post("/:id/default", addressController.setDefault);

module.exports = router;
