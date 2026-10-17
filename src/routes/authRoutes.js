const express = require("express");
const authController = require("../controllers/authController");
const authMiddleware = require("../middleware/authMiddleware");

const router = express.Router();
router.post("/register", authController.register);
router.post("/login", authController.login);
router.post("/otp/send", authController.sendOtp);
router.post("/otp/verify", authController.verifyOtp);
router.post("/google", authController.googleLogin);
router.post("/admin/login", authController.adminLogin);
router.post("/admin/reset-password/request", authController.adminResetPasswordRequest);
router.post("/admin/reset-password/confirm", authController.adminResetPasswordConfirm);
router.get("/me", authMiddleware.requireAuth, authController.me);
router.patch("/me", authMiddleware.requireAuth, authMiddleware.requireCustomer, authController.updateMe);
router.post("/me/link-phone", authMiddleware.requireAuth, authMiddleware.requireCustomer, authController.linkPhone);
router.post(
  "/change-password",
  authMiddleware.requireAuth,
  authMiddleware.requireCustomer,
  authController.changePassword,
);

module.exports = router;
