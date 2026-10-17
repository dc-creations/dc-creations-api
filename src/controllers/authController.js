const prisma = require("../config/prisma");
const bcrypt = require("bcrypt");
const jwt = require("jsonwebtoken");
const crypto = require("crypto");
const otpService = require("../services/otpService");
const googleAuthService = require("../services/googleAuthService");

const JWT_SECRET = process.env.JWT_SECRET || "dc-creations-secret-change-in-production";

function issueCustomerToken(user) {
  return jwt.sign({ userId: user.id, role: user.role }, JWT_SECRET, { expiresIn: "30d" });
}

function publicCustomerUser(user) {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    phone: user.phone,
    role: user.role,
  };
}

/**
 * POST /auth/register - Customer registration
 */
exports.register = async (req, res) => {
  try {
    const { name, email, password } = req.body;
    if (!name || !email || !password) {
      return res.status(400).json({ error: "Name, email and password are required" });
    }
    const existing = await prisma.user.findUnique({ where: { email } });
    if (existing) {
      return res.status(400).json({ error: "Email already registered" });
    }
    const hashed = await bcrypt.hash(password, 10);
    const user = await prisma.user.create({
      data: { name, email, password: hashed, role: "customer" },
      select: { id: true, name: true, email: true, role: true }
    });
    const token = jwt.sign({ userId: user.id, role: user.role }, JWT_SECRET, { expiresIn: "7d" });
    return res.status(201).json({ user: publicCustomerUser(user), token });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
};

/**
 * POST /auth/login - Customer login
 */
exports.login = async (req, res) => {
  try {
    const { email, password } = req.body;
    if (!email || !password) {
      return res.status(400).json({ error: "Email and password are required" });
    }
    const user = await prisma.user.findUnique({ where: { email } });
    if (!user || user.role !== "customer") {
      return res.status(401).json({ error: "Invalid email or password" });
    }
    if (!user.password) {
      const hint = user.googleId
        ? "This account uses Google sign-in."
        : user.phone
          ? "This account uses mobile OTP login."
          : "This account does not use a password.";
      return res.status(401).json({ error: `${hint} Try another sign-in method.` });
    }
    const valid = await bcrypt.compare(password, user.password);
    if (!valid) {
      return res.status(401).json({ error: "Invalid email or password" });
    }
    const token = jwt.sign({ userId: user.id, role: user.role }, JWT_SECRET, { expiresIn: "7d" });
    return res.json({
      user: publicCustomerUser(user),
      token
    });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
};

/**
 * POST /auth/otp/send - Send login OTP to mobile (SMS via Twilio)
 */
exports.sendOtp = async (req, res) => {
  try {
    const result = await otpService.sendOtp(req.body.phone);
    return res.json(result);
  } catch (err) {
    const body = { error: err.message };
    if (err.retryAfterSec) body.retryAfterSec = err.retryAfterSec;
    return res.status(err.statusCode || 500).json(body);
  }
};

/**
 * POST /auth/otp/verify - Verify OTP and sign in / auto-register customer
 */
exports.verifyOtp = async (req, res) => {
  try {
    const phone = await otpService.verifyOtp(req.body.phone, req.body.otp);
    const nameInput = String(req.body.name || "").trim();

    let isNewUser = false;
    let user = await prisma.user.findUnique({ where: { phone } });
    if (user && user.role !== "customer") {
      return res.status(403).json({ error: "This mobile number is linked to an admin account." });
    }

    if (!user) {
      isNewUser = true;
      user = await prisma.user.create({
        data: {
          phone,
          name: nameInput || `Customer ${phone.slice(-4)}`,
          role: "customer",
        },
      });
    } else if (nameInput && nameInput !== user.name && user.name.startsWith("Customer ")) {
      user = await prisma.user.update({
        where: { id: user.id },
        data: { name: nameInput },
      });
    }

    const token = issueCustomerToken(user);
    return res.json({ user: publicCustomerUser(user), token, isNewUser });
  } catch (err) {
    return res.status(err.statusCode || 500).json({ error: err.message });
  }
};

/**
 * POST /auth/google - Sign in / sign up with Google ID token
 */
exports.googleLogin = async (req, res) => {
  try {
    const credential = String(req.body.credential || req.body.idToken || "").trim();
    if (!credential) {
      return res.status(400).json({ error: "Google credential is required" });
    }

    const profile = await googleAuthService.verifyGoogleIdToken(credential);
    if (!profile.emailVerified || !profile.email) {
      return res.status(401).json({ error: "Google account email must be verified" });
    }

    let isNewUser = false;
    let user = await prisma.user.findFirst({
      where: {
        OR: [{ googleId: profile.googleId }, { email: profile.email }],
      },
    });

    if (user && user.role !== "customer") {
      return res.status(403).json({ error: "This Google account is linked to an admin login." });
    }

    if (!user) {
      isNewUser = true;
      user = await prisma.user.create({
        data: {
          googleId: profile.googleId,
          email: profile.email,
          name: profile.name || profile.email.split("@")[0] || "Customer",
          role: "customer",
        },
      });
    } else {
      const updates = {};
      if (!user.googleId) updates.googleId = profile.googleId;
      if (!user.email) updates.email = profile.email;
      if (profile.name && (!user.name || user.name.startsWith("Customer "))) {
        updates.name = profile.name;
      }
      if (Object.keys(updates).length) {
        user = await prisma.user.update({ where: { id: user.id }, data: updates });
      }
    }

    const token = issueCustomerToken(user);
    return res.json({ user: publicCustomerUser(user), token, isNewUser });
  } catch (err) {
    return res.status(err.statusCode || 500).json({ error: err.message });
  }
};

/**
 * POST /auth/admin/login - Admin/superadmin login
 */
exports.adminLogin = async (req, res) => {
  try {
    const { email, password } = req.body;
    if (!email || !password) {
      return res.status(400).json({ error: "Email and password are required" });
    }
    const user = await prisma.user.findUnique({
      where: { email },
      include: { roleRef: true },
    });
    if (!user || (user.role !== "admin" && user.role !== "superadmin")) {
      return res.status(401).json({ error: "Invalid email or password" });
    }
    if (!user.password) {
      return res.status(401).json({ error: "Invalid email or password" });
    }
    const valid = await bcrypt.compare(password, user.password);
    if (!valid) return res.status(401).json({ error: "Invalid email or password" });
    if (user.disabled) {
      return res.status(403).json({ error: "This account has been disabled. Contact a superadmin." });
    }
    if (user.role === "admin" && (!user.roleRef || !user.roleRef.active)) {
      return res.status(403).json({ error: "Role is inactive or missing" });
    }
    const permissions = user.role === "superadmin" ? ["*"] : (user.roleRef?.permissions ?? []);
    const token = jwt.sign({ userId: user.id, role: user.role }, JWT_SECRET, { expiresIn: "7d" });
    return res.json({
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        role: user.role,
        roleId: user.roleId,
        permissions,
      },
      token,
    });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
};

/**
 * POST /auth/admin/reset-password/request
 */
exports.adminResetPasswordRequest = async (req, res) => {
  try {
    const email = String(req.body.email || "").trim().toLowerCase();
    if (!email) return res.status(400).json({ error: "Email is required" });
    const user = await prisma.user.findUnique({ where: { email } });
    if (!user || (user.role !== "admin" && user.role !== "superadmin")) {
      return res.json({ message: "If the account exists, reset instructions were sent." });
    }

    const token = crypto.randomBytes(24).toString("hex");
    const expiresAt = new Date(Date.now() + 1000 * 60 * 30);
    await prisma.user.update({
      where: { id: user.id },
      data: { resetToken: token, resetTokenExpiresAt: expiresAt },
    });

    // Email not integrated yet: simulate trigger.
    console.log(`[MAIL_SIMULATION] Reset password token for ${email}: ${token}`);
    return res.json({
      message: "Reset request accepted. Email trigger simulated.",
      emailTriggered: true,
      devResetToken: token,
    });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
};

/**
 * POST /auth/admin/reset-password/confirm
 */
exports.adminResetPasswordConfirm = async (req, res) => {
  try {
    const token = String(req.body.token || "");
    const password = String(req.body.password || "");
    if (!token || !password || password.length < 6) {
      return res.status(400).json({ error: "Valid token and password (min 6 chars) required" });
    }

    const user = await prisma.user.findFirst({
      where: {
        resetToken: token,
        resetTokenExpiresAt: { gt: new Date() },
      },
    });
    if (!user) return res.status(400).json({ error: "Invalid or expired token" });

    const hashed = await bcrypt.hash(password, 10);
    await prisma.user.update({
      where: { id: user.id },
      data: { password: hashed, resetToken: null, resetTokenExpiresAt: null },
    });
    return res.json({ message: "Password reset successful" });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
};

/**
 * GET /auth/me - Current user (requires Authorization header)
 */
exports.me = async (req, res) => {
  try {
    const user = await prisma.user.findUnique({
      where: { id: req.userId },
      select: { id: true, name: true, email: true, phone: true, role: true, password: true }
    });
    if (!user) return res.status(404).json({ error: "User not found" });
    return res.json({ ...publicCustomerUser(user), hasPassword: Boolean(user.password) });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
};

/**
 * PATCH /auth/me - update current user's profile
 */
exports.updateMe = async (req, res) => {
  try {
    const name = String(req.body.name || "").trim();
    if (!name) return res.status(400).json({ error: "Name is required" });
    const user = await prisma.user.update({
      where: { id: req.userId },
      data: { name },
      select: { id: true, name: true, email: true, phone: true, role: true },
    });
    return res.json(publicCustomerUser(user));
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
};

/**
 * POST /auth/me/link-phone - Verify OTP and attach mobile to signed-in account
 */
exports.linkPhone = async (req, res) => {
  try {
    const phone = await otpService.verifyOtp(req.body.phone, req.body.otp);
    const user = await prisma.user.findUnique({ where: { id: req.userId } });
    if (!user || user.role !== "customer") {
      return res.status(404).json({ error: "User not found" });
    }
    if (user.phone && user.phone !== phone) {
      return res.status(409).json({ error: "Your account already has a different mobile number." });
    }
    if (user.phone === phone) {
      return res.json({ user: publicCustomerUser(user), message: "Mobile number already linked" });
    }

    const existing = await prisma.user.findUnique({ where: { phone } });
    if (existing && existing.id !== user.id) {
      return res.status(409).json({ error: "This mobile number is already linked to another account." });
    }

    const updated = await prisma.user.update({
      where: { id: user.id },
      data: { phone },
      select: { id: true, name: true, email: true, phone: true, role: true },
    });
    return res.json({ user: publicCustomerUser(updated), message: "Mobile number added successfully" });
  } catch (err) {
    return res.status(err.statusCode || 500).json({ error: err.message });
  }
};

/**
 * POST /auth/change-password - change current user's password
 */
exports.changePassword = async (req, res) => {
  try {
    const currentPassword = String(req.body.currentPassword || "");
    const newPassword = String(req.body.newPassword || "");
    if (!currentPassword || !newPassword || newPassword.length < 6) {
      return res.status(400).json({ error: "Current password and new password (min 6) are required" });
    }
    const user = await prisma.user.findUnique({ where: { id: req.userId } });
    if (!user) return res.status(404).json({ error: "User not found" });
    if (!user.password) {
      return res.status(400).json({ error: "Your account uses mobile OTP login and has no password to change." });
    }
    const ok = await bcrypt.compare(currentPassword, user.password);
    if (!ok) return res.status(400).json({ error: "Current password is incorrect" });
    const hashed = await bcrypt.hash(newPassword, 10);
    await prisma.user.update({ where: { id: req.userId }, data: { password: hashed } });
    return res.json({ message: "Password changed successfully" });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
};
