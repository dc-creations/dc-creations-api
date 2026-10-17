const jwt = require("jsonwebtoken");
const prisma = require("../config/prisma");
const JWT_SECRET = process.env.JWT_SECRET || "dc-creations-secret-change-in-production";

/**
 * Attach req.userId (and optionally req.role) if valid Bearer token present.
 * Does not reject unauthenticated requests; use requireAuth for that.
 */
exports.optionalAuth = (req, res, next) => {
  const auth = req.headers.authorization;
  if (!auth || !auth.startsWith("Bearer ")) return next();
  const token = auth.slice(7);
  try {
    const decoded = jwt.verify(token, JWT_SECRET);
    req.userId = decoded.userId;
    req.role = decoded.role;
    return next();
  } catch {
    return next();
  }
};

/**
 * Require authenticated customer (or admin). Responds 401 if no valid token.
 */
exports.requireAuth = (req, res, next) => {
  const auth = req.headers.authorization;
  if (!auth || !auth.startsWith("Bearer ")) {
    return res.status(401).json({ error: "Authentication required" });
  }
  const token = auth.slice(7);
  try {
    const decoded = jwt.verify(token, JWT_SECRET);
    req.userId = decoded.userId;
    req.role = decoded.role;
    return next();
  } catch {
    return res.status(401).json({ error: "Invalid or expired token" });
  }
};

exports.requireAdmin = (req, res, next) => {
  if (req.role !== "admin" && req.role !== "superadmin") {
    return res.status(403).json({ error: "Admin access required" });
  }
  next();
};

exports.requireCustomer = (req, res, next) => {
  if (req.role !== "customer") {
    return res.status(403).json({ error: "Customer account required" });
  }
  return next();
};

exports.requireUploadAccess = (req, res, next) => {
  const rawFolder = String(req.query.folder || "products").toLowerCase();
  const folder = ["products", "reviews", "feedback", "customizations"].includes(rawFolder)
    ? rawFolder
    : "products";

  if (folder === "products") {
    return exports.requireAdmin(req, res, () =>
      exports.requirePermission("PRODUCTS_MANAGE")(req, res, next),
    );
  }

  if (req.role !== "customer") {
    return res.status(403).json({ error: "Customer account required" });
  }
  return next();
};

exports.requireSuperadmin = (req, res, next) => {
  if (req.role !== "superadmin") {
    return res.status(403).json({ error: "Superadmin access required" });
  }
  next();
};

exports.requirePermission = (permission) => async (req, res, next) => {
  try {
    if (req.role === "superadmin") return next();
    if (req.role !== "admin") return res.status(403).json({ error: "Admin access required" });

    const user = await prisma.user.findUnique({
      where: { id: req.userId },
      include: { roleRef: true },
    });
    if (!user || !user.roleRef?.active) return res.status(403).json({ error: "Role is inactive or missing" });
    if (!Array.isArray(user.roleRef.permissions) || !user.roleRef.permissions.includes(permission)) {
      return res.status(403).json({ error: "Permission denied" });
    }
    return next();
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
};
