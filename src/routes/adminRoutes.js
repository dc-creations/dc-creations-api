const express = require("express");
const orderController = require("../controllers/orderController");
const adminController = require("../controllers/adminController");
const reviewController = require("../controllers/reviewController");
const campaignController = require("../controllers/campaignController");
const inquiryController = require("../controllers/inquiryController");
const customizationController = require("../controllers/customizationController");
const couponController = require("../controllers/couponController");
const rbacController = require("../controllers/rbacController");
const customerController = require("../controllers/customerController");
const dashboardController = require("../controllers/dashboardController");
const adminChatController = require("../controllers/adminChatController");
const authMiddleware = require("../middleware/authMiddleware");

const router = express.Router();

router.use(authMiddleware.requireAuth, authMiddleware.requireAdmin);

router.get("/dashboard", authMiddleware.requirePermission("DASHBOARD_VIEW"), dashboardController.getStats);

router.get("/orders", authMiddleware.requirePermission("ORDERS_MANAGE"), orderController.adminList);
router.patch("/orders/:id", authMiddleware.requirePermission("ORDERS_MANAGE"), orderController.adminUpdateStatus);
router.get("/abandoned-carts", authMiddleware.requirePermission("ORDERS_MANAGE"), adminController.abandonedCarts);
router.delete("/abandoned-carts/:id", authMiddleware.requirePermission("ORDERS_MANAGE"), adminController.deleteAbandonedCart);

router.get("/customers", authMiddleware.requirePermission("ORDERS_MANAGE"), customerController.listCustomers);
router.get("/customers/:id", authMiddleware.requirePermission("ORDERS_MANAGE"), customerController.getCustomer);

router.get("/reviews", authMiddleware.requirePermission("REVIEWS_MANAGE"), reviewController.adminList);
router.patch("/reviews/:id", authMiddleware.requirePermission("REVIEWS_MANAGE"), reviewController.adminModerate);

router.get("/campaigns", authMiddleware.requirePermission("CAMPAIGNS_MANAGE"), campaignController.adminList);
router.post("/campaigns", authMiddleware.requirePermission("CAMPAIGNS_MANAGE"), campaignController.adminCreate);
router.patch("/campaigns/:id", authMiddleware.requirePermission("CAMPAIGNS_MANAGE"), campaignController.adminUpdate);
router.delete("/campaigns/:id", authMiddleware.requirePermission("CAMPAIGNS_MANAGE"), campaignController.adminDelete);

router.get("/coupons", authMiddleware.requirePermission("CAMPAIGNS_MANAGE"), couponController.adminList);
router.post("/coupons", authMiddleware.requirePermission("CAMPAIGNS_MANAGE"), couponController.adminCreate);
router.patch("/coupons/:id", authMiddleware.requirePermission("CAMPAIGNS_MANAGE"), couponController.adminUpdate);
router.delete("/coupons/:id", authMiddleware.requirePermission("CAMPAIGNS_MANAGE"), couponController.adminDelete);

router.get("/inquiries", authMiddleware.requirePermission("INQUIRIES_MANAGE"), inquiryController.adminList);
router.post("/inquiries/:id/reply", authMiddleware.requirePermission("INQUIRIES_MANAGE"), inquiryController.adminReply);
router.patch("/inquiries/:id/status", authMiddleware.requirePermission("INQUIRIES_MANAGE"), inquiryController.adminUpdateStatus);

router.get("/customizations", authMiddleware.requirePermission("CUSTOMIZATIONS_MANAGE"), customizationController.adminList);
router.post("/customizations/:id/reply", authMiddleware.requirePermission("CUSTOMIZATIONS_MANAGE"), customizationController.adminRespond);
router.patch("/customizations/:id/status", authMiddleware.requirePermission("CUSTOMIZATIONS_MANAGE"), customizationController.adminUpdateStatus);

router.get("/chat/sessions", authMiddleware.requirePermission("CHAT_MANAGE"), adminChatController.listSessions);
router.get("/chat/sessions/:id", authMiddleware.requirePermission("CHAT_MANAGE"), adminChatController.getSession);
router.post("/chat/sessions/:id/reply", authMiddleware.requirePermission("CHAT_MANAGE"), adminChatController.sendReply);
router.patch("/chat/sessions/:id/status", authMiddleware.requirePermission("CHAT_MANAGE"), adminChatController.updateStatus);
router.post("/chat/sessions/:id/call", authMiddleware.requirePermission("CHAT_MANAGE"), adminChatController.initiateCall);

router.get("/rbac/roles", authMiddleware.requireSuperadmin, rbacController.listRoles);
router.post("/rbac/roles", authMiddleware.requireSuperadmin, rbacController.createRole);
router.patch("/rbac/roles/:id", authMiddleware.requireSuperadmin, rbacController.updateRole);

router.get("/rbac/users", authMiddleware.requireSuperadmin, rbacController.listAdminUsers);
router.post("/rbac/users", authMiddleware.requireSuperadmin, rbacController.createAdminUser);
router.patch("/rbac/users/:id/role", authMiddleware.requireSuperadmin, rbacController.updateAdminUserRole);
router.patch("/rbac/users/:id/status", authMiddleware.requireSuperadmin, rbacController.updateAdminUserStatus);

module.exports = router;
