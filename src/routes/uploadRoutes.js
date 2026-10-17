const express = require("express");
const router = express.Router();
const { upload } = require("../config/multer");
const uploadController = require("../controllers/uploadController");
const authMiddleware = require("../middleware/authMiddleware");

router.post(
  "/",
  authMiddleware.requireAuth,
  authMiddleware.requireUploadAccess,
  upload.single("file"),
  uploadController.uploadImage,
);

module.exports = router;
