const bcrypt = require("bcrypt");
const prisma = require("../config/prisma");

exports.listRoles = async (_req, res) => {
  try {
    const roles = await prisma.adminRole.findMany({ orderBy: { createdAt: "desc" } });
    return res.json(roles);
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
};

exports.createRole = async (req, res) => {
  try {
    const name = String(req.body.name || "").trim().toUpperCase();
    const description = req.body.description ? String(req.body.description).trim() : null;
    const permissions = Array.isArray(req.body.permissions) ? req.body.permissions.map(String) : [];
    if (!name) return res.status(400).json({ error: "Role name is required" });
    const role = await prisma.adminRole.create({
      data: { name, description, permissions, active: true },
    });
    return res.status(201).json(role);
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
};

exports.updateRole = async (req, res) => {
  try {
    const id = Number(req.params.id);
    const patch = {};
    if (req.body.name) patch.name = String(req.body.name).trim().toUpperCase();
    if (req.body.description !== undefined) patch.description = req.body.description ? String(req.body.description).trim() : null;
    if (req.body.permissions !== undefined) patch.permissions = Array.isArray(req.body.permissions) ? req.body.permissions.map(String) : [];
    if (req.body.active !== undefined) patch.active = Boolean(req.body.active);
    const role = await prisma.adminRole.update({ where: { id }, data: patch });
    return res.json(role);
  } catch (err) {
    if (err.code === "P2025") return res.status(404).json({ error: "Role not found" });
    return res.status(500).json({ error: err.message });
  }
};

exports.listAdminUsers = async (_req, res) => {
  try {
    const users = await prisma.user.findMany({
      where: { role: { in: ["admin", "superadmin"] } },
      orderBy: { createdAt: "desc" },
      include: { roleRef: true },
    });
    return res.json(users.map((u) => {
      const roleActive = u.role === "superadmin" ? true : Boolean(u.roleRef?.active);
      return {
        id: u.id,
        name: u.name,
        email: u.email,
        role: u.role,
        roleId: u.roleId,
        roleName: u.roleRef?.name ?? null,
        // Per-user disable flag.
        disabled: Boolean(u.disabled),
        // Whether the user's role is currently active.
        roleActive,
        // Effective: can sign in only when not disabled and the role is active.
        active: !u.disabled && roleActive,
        createdAt: u.createdAt,
      };
    }));
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
};

exports.createAdminUser = async (req, res) => {
  try {
    const name = String(req.body.name || "").trim();
    const email = String(req.body.email || "").trim().toLowerCase();
    const roleId = Number(req.body.roleId);
    const tempPassword = String(req.body.tempPassword || "123456");
    if (!name || !email || Number.isNaN(roleId)) {
      return res.status(400).json({ error: "name, email and roleId are required" });
    }
    const role = await prisma.adminRole.findUnique({ where: { id: roleId } });
    if (!role) return res.status(400).json({ error: "Invalid role" });
    if (!role.active) return res.status(400).json({ error: "Selected role is inactive" });
    const hashed = await bcrypt.hash(tempPassword, 10);
    const user = await prisma.user.create({
      data: {
        name,
        email,
        password: hashed,
        role: "admin",
        roleId,
      },
      include: { roleRef: true },
    });

    // Email integration pending; simulate trigger for now.
    console.log(`[MAIL_SIMULATION] Admin onboarding sent to ${email}.`);

    return res.status(201).json({
      id: user.id,
      name: user.name,
      email: user.email,
      role: user.role,
      roleId: user.roleId,
      roleName: user.roleRef?.name ?? null,
      emailTriggered: true,
    });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
};

exports.updateAdminUserRole = async (req, res) => {
  try {
    const id = Number(req.params.id);
    const roleId = Number(req.body.roleId);
    if (Number.isNaN(id) || Number.isNaN(roleId)) return res.status(400).json({ error: "Invalid params" });
    const target = await prisma.user.findUnique({ where: { id } });
    if (!target) return res.status(404).json({ error: "User not found" });
    if (target.role === "superadmin") return res.status(400).json({ error: "Cannot modify superadmin role mapping" });
    const role = await prisma.adminRole.findUnique({ where: { id: roleId } });
    if (!role || !role.active) return res.status(400).json({ error: "Invalid or inactive role" });
    const user = await prisma.user.update({
      where: { id },
      data: { role: "admin", roleId },
      include: { roleRef: true },
    });
    return res.json({
      id: user.id,
      roleId: user.roleId,
      roleName: user.roleRef?.name ?? null,
    });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
};

/**
 * PATCH /admin/rbac/users/:id/status
 * Body: { disabled: boolean }
 * Toggle whether an admin user can sign in. Cannot disable superadmin
 * accounts or yourself (to avoid accidental lock-out).
 */
exports.updateAdminUserStatus = async (req, res) => {
  try {
    const id = Number(req.params.id);
    if (Number.isNaN(id)) return res.status(400).json({ error: "Invalid user id" });
    if (typeof req.body.disabled !== "boolean") {
      return res.status(400).json({ error: "'disabled' must be true or false" });
    }
    const target = await prisma.user.findUnique({ where: { id } });
    if (!target) return res.status(404).json({ error: "User not found" });
    if (target.role !== "admin" && target.role !== "superadmin") {
      return res.status(400).json({ error: "Only admin users can be disabled" });
    }
    if (target.role === "superadmin") {
      return res.status(400).json({ error: "Cannot disable a superadmin" });
    }
    if (req.userId && Number(req.userId) === id) {
      return res.status(400).json({ error: "You cannot disable your own account" });
    }
    const user = await prisma.user.update({
      where: { id },
      data: { disabled: req.body.disabled },
      include: { roleRef: true },
    });
    const roleActive = Boolean(user.roleRef?.active);
    return res.json({
      id: user.id,
      disabled: user.disabled,
      roleActive,
      active: !user.disabled && roleActive,
    });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
};
