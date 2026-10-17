const prisma = require("../config/prisma");
const otpService = require("../services/otpService");

function parseOptionalPhone(raw) {
  const trimmed = String(raw ?? "").trim();
  if (!trimmed) return null;
  return otpService.normalizeIndianPhone(trimmed);
}

/**
 * GET /addresses - List addresses for the current user
 */
exports.list = async (req, res) => {
  try {
    const addresses = await prisma.address.findMany({
      where: { userId: req.userId },
      orderBy: [{ isDefault: "desc" }, { createdAt: "desc" }]
    });
    return res.json(addresses);
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
};

/**
 * POST /addresses - Create address
 */
exports.create = async (req, res) => {
  try {
    const { label, line1, line2, city, state, pincode, country, phone, isDefault } = req.body;
    if (!line1 || !city || !state || !pincode) {
      return res.status(400).json({ error: "line1, city, state and pincode are required" });
    }
    let normalizedPhone = null;
    try {
      normalizedPhone = parseOptionalPhone(phone);
    } catch (err) {
      return res.status(err.statusCode || 400).json({ error: err.message });
    }
    if (isDefault) {
      await prisma.address.updateMany({
        where: { userId: req.userId },
        data: { isDefault: false }
      });
    }
    const address = await prisma.address.create({
      data: {
        userId: req.userId,
        label: label || null,
        line1,
        line2: line2 || null,
        city,
        state,
        pincode,
        country: country || "India",
        phone: normalizedPhone,
        isDefault: !!isDefault
      }
    });
    return res.status(201).json(address);
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
};

/**
 * PUT /addresses/:id - Update address
 */
exports.update = async (req, res) => {
  try {
    const id = Number(req.params.id);
    const { label, line1, line2, city, state, pincode, country, phone, isDefault } = req.body;
    const existing = await prisma.address.findFirst({ where: { id, userId: req.userId } });
    if (!existing) return res.status(404).json({ error: "Address not found" });

    let normalizedPhone;
    if (phone !== undefined) {
      try {
        normalizedPhone = parseOptionalPhone(phone);
      } catch (err) {
        return res.status(err.statusCode || 400).json({ error: err.message });
      }
    }

    if (isDefault) {
      await prisma.address.updateMany({
        where: { userId: req.userId },
        data: { isDefault: false }
      });
    }
    const address = await prisma.address.update({
      where: { id },
      data: {
        ...(label !== undefined && { label }),
        ...(line1 !== undefined && { line1 }),
        ...(line2 !== undefined && { line2 }),
        ...(city !== undefined && { city }),
        ...(state !== undefined && { state }),
        ...(pincode !== undefined && { pincode }),
        ...(country !== undefined && { country }),
        ...(phone !== undefined && { phone: normalizedPhone }),
        ...(isDefault !== undefined && { isDefault })
      }
    });
    return res.json(address);
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
};

/**
 * DELETE /addresses/:id
 */
exports.delete = async (req, res) => {
  try {
    const id = Number(req.params.id);
    const existing = await prisma.address.findFirst({ where: { id, userId: req.userId } });
    if (!existing) return res.status(404).json({ error: "Address not found" });
    await prisma.address.delete({ where: { id } });
    return res.status(204).send();
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
};

/**
 * POST /addresses/:id/default - Set as default
 */
exports.setDefault = async (req, res) => {
  try {
    const id = Number(req.params.id);
    const existing = await prisma.address.findFirst({ where: { id, userId: req.userId } });
    if (!existing) return res.status(404).json({ error: "Address not found" });
    await prisma.address.updateMany({
      where: { userId: req.userId },
      data: { isDefault: false }
    });
    await prisma.address.update({ where: { id }, data: { isDefault: true } });
    const address = await prisma.address.findUnique({ where: { id } });
    return res.json(address);
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
}
