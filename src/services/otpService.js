const crypto = require("crypto");
const bcrypt = require("bcrypt");
const prisma = require("../config/prisma");
const twilioService = require("./twilioService");
const twilioConfig = require("../config/twilio");

const OTP_LENGTH = 6;
const OTP_TTL_MS = 5 * 60 * 1000;
const OTP_RESEND_COOLDOWN_MS = 30 * 1000;
const MAX_VERIFY_ATTEMPTS = 5;

function envFlag(name, fallback = false) {
  const value = process.env[name];
  if (value == null || value === "") return fallback;
  return ["1", "true", "yes", "on"].includes(String(value).toLowerCase());
}

function isDevMode() {
  return envFlag("OTP_DEV_MODE") || process.env.NODE_ENV !== "production";
}

function normalizeIndianPhone(raw) {
  const digits = String(raw || "").replace(/\D/g, "");
  let mobile = digits;
  if (mobile.startsWith("91") && mobile.length === 12) {
    mobile = mobile.slice(2);
  }
  if (mobile.length !== 10 || !/^[6-9]\d{9}$/.test(mobile)) {
    const err = new Error("Enter a valid 10-digit Indian mobile number");
    err.statusCode = 400;
    throw err;
  }
  return mobile;
}

function toE164Indian(phone10) {
  return `+91${phone10}`;
}

function generateOtpCode() {
  return String(crypto.randomInt(0, 10 ** OTP_LENGTH)).padStart(OTP_LENGTH, "0");
}

async function getLatestOtp(phone) {
  return prisma.phoneOtp.findFirst({
    where: { phone },
    orderBy: { createdAt: "desc" },
  });
}

async function sendOtp(rawPhone) {
  const phone = normalizeIndianPhone(rawPhone);
  const latest = await getLatestOtp(phone);
  if (latest && Date.now() - latest.createdAt.getTime() < OTP_RESEND_COOLDOWN_MS) {
    const retryAfterSec = Math.ceil(
      (OTP_RESEND_COOLDOWN_MS - (Date.now() - latest.createdAt.getTime())) / 1000,
    );
    const err = new Error(`Please wait ${retryAfterSec}s before requesting another OTP`);
    err.statusCode = 429;
    err.retryAfterSec = retryAfterSec;
    throw err;
  }

  const code = generateOtpCode();
  const codeHash = await bcrypt.hash(code, 10);
  const expiresAt = new Date(Date.now() + OTP_TTL_MS);

  await prisma.phoneOtp.deleteMany({ where: { phone } });
  await prisma.phoneOtp.create({
    data: { phone, codeHash, expiresAt },
  });

  const message = `Your DC Creations login OTP is ${code}. Valid for 5 minutes. Do not share it with anyone.`;
  let smsResult = { ok: false, skipped: true };

  if (twilioConfig.isSmsEnabled()) {
    smsResult = await twilioService.sendSms({ to: toE164Indian(phone), body: message });
  }

  if (!smsResult.ok) {
    console.log(`[otp] SMS ${smsResult.skipped ? "skipped" : "failed"} for ${phone}. OTP=${code}`);
  }

  const response = {
    message: smsResult.ok
      ? "OTP sent to your mobile number"
      : isDevMode()
        ? "OTP generated (SMS not configured — use dev code below)"
        : "Could not send OTP. Please try again later.",
    phone,
    expiresInSec: Math.floor(OTP_TTL_MS / 1000),
    resendInSec: Math.floor(OTP_RESEND_COOLDOWN_MS / 1000),
    smsSent: Boolean(smsResult.ok),
  };

  if (isDevMode() && !smsResult.ok) {
    response.devOtp = code;
  }

  return response;
}

async function verifyOtp(rawPhone, rawCode) {
  const phone = normalizeIndianPhone(rawPhone);
  const code = String(rawCode || "").trim();
  if (!/^\d{6}$/.test(code)) {
    const err = new Error("Enter the 6-digit OTP");
    err.statusCode = 400;
    throw err;
  }

  const record = await getLatestOtp(phone);
  if (!record || record.expiresAt.getTime() < Date.now()) {
    const err = new Error("OTP expired. Request a new one.");
    err.statusCode = 401;
    throw err;
  }

  if (record.attempts >= MAX_VERIFY_ATTEMPTS) {
    const err = new Error("Too many attempts. Request a new OTP.");
    err.statusCode = 429;
    throw err;
  }

  const valid = await bcrypt.compare(code, record.codeHash);
  if (!valid) {
    await prisma.phoneOtp.update({
      where: { id: record.id },
      data: { attempts: { increment: 1 } },
    });
    const err = new Error("Invalid OTP");
    err.statusCode = 401;
    throw err;
  }

  await prisma.phoneOtp.deleteMany({ where: { phone } });
  return phone;
}

module.exports = {
  normalizeIndianPhone,
  toE164Indian,
  sendOtp,
  verifyOtp,
  isDevMode,
};
