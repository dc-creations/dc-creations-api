const prisma = require("../config/prisma");

const DEFAULT_PERMISSIONS = [
  "DASHBOARD_VIEW",
  "USERS_MANAGE",
  "ROLES_MANAGE",
  "PRODUCTS_MANAGE",
  "ORDERS_MANAGE",
  "REVIEWS_MANAGE",
  "CAMPAIGNS_MANAGE",
  "INQUIRIES_MANAGE",
  "CUSTOMIZATIONS_MANAGE",
  "CHAT_MANAGE",
];

async function ensureDefaultAdminRoles() {
  await prisma.adminRole.upsert({
    where: { name: "SUPERADMIN" },
    update: { permissions: DEFAULT_PERMISSIONS, active: true },
    create: {
      name: "SUPERADMIN",
      description: "System superadmin with full access",
      permissions: DEFAULT_PERMISSIONS,
      active: true,
    },
  });
}

module.exports = { ensureDefaultAdminRoles, DEFAULT_PERMISSIONS };
