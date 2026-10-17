const express = require("express");
const baseController = require("../controllers/lookupController");
const authMiddleware = require("../middleware/authMiddleware");

const lookupRoutes = (model, idField) => {

  const router = express.Router();

  const canManageProducts = [
    authMiddleware.requireAuth,
    authMiddleware.requireAdmin,
    authMiddleware.requirePermission("PRODUCTS_MANAGE"),
  ];

  router.get("/", baseController.getAll(model));
  router.get("/:id", baseController.getById(model, idField));
  router.post("/", ...canManageProducts, baseController.create(model));
  router.put("/:id", ...canManageProducts, baseController.update(model, idField));
  router.delete("/:id", ...canManageProducts, baseController.remove(model, idField));

  return router;

};

module.exports = lookupRoutes;