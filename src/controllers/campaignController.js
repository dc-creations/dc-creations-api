const prisma = require("../config/prisma");

function isActiveNow(c) {
  if (!c.active) return false;
  const now = new Date();
  if (c.startsAt && now < c.startsAt) return false;
  if (c.endsAt && now > c.endsAt) return false;
  return true;
}

// Build a URL-safe slug fragment from arbitrary text. Always lowercase, with
// non-alphanumerics collapsed to single hyphens and leading/trailing hyphens
// trimmed. The actual stored slug is `${baseSlug}-${id}` so it is unique.
function slugifyBase(text) {
  return String(text || "")
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function buildSlug(name, id) {
  const base = slugifyBase(name) || "campaign";
  return `${base}-${id}`;
}

/**
 * GET /campaigns?placement=PRIMARY_BANNER|TOP_HEADER (public)
 */
exports.publicList = async (req, res) => {
  try {
    const placement = String(req.query.placement || "").trim();
    if (!placement) return res.status(400).json({ error: "placement is required" });

    const rows = await prisma.campaign.findMany({
      where: { placement },
      orderBy: [{ sortOrder: "asc" }, { updatedAt: "desc" }],
    });

    const items = rows.filter(isActiveNow).map((c) => ({
      id: c.id,
      name: c.name,
      description: c.description,
      placement: c.placement,
      slug: c.slug,
      imageUrl: c.imageUrl,
      targetUrl: c.targetUrl,
    }));

    return res.json({ campaigns: items });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
};

/**
 * ADMIN
 * GET /admin/campaigns?placement=...
 */
exports.adminList = async (req, res) => {
  try {
    const placement = req.query.placement ? String(req.query.placement).trim() : null;
    const where = placement ? { placement } : {};
    const rows = await prisma.campaign.findMany({
      where,
      orderBy: [{ placement: "asc" }, { sortOrder: "asc" }, { updatedAt: "desc" }],
    });
    return res.json(rows);
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
};

/**
 * POST /admin/campaigns
 */
exports.adminCreate = async (req, res) => {
  try {
    const {
      name,
      description = null,
      placement,
      imageUrl = null,
      criteria = null,
      active = false,
      sortOrder = 0,
      startsAt = null,
      endsAt = null,
    } = req.body || {};

    if (!name || typeof name !== "string" || !name.trim()) {
      return res.status(400).json({ error: "name is required" });
    }
    if (!placement || typeof placement !== "string") {
      return res.status(400).json({ error: "placement is required" });
    }

    // Create first so we have an id, then derive slug + targetUrl from it.
    const row = await prisma.campaign.create({
      data: {
        name: name.trim(),
        description: description ? String(description) : null,
        placement: placement.trim(),
        imageUrl: imageUrl ? String(imageUrl) : null,
        criteria: criteria ?? null,
        active: !!active,
        sortOrder: Number(sortOrder) || 0,
        startsAt: startsAt ? new Date(startsAt) : null,
        endsAt: endsAt ? new Date(endsAt) : null,
      },
    });

    const slug = buildSlug(row.name, row.id);
    const updated = await prisma.campaign.update({
      where: { id: row.id },
      data: { slug, targetUrl: `/campaigns/${slug}` },
    });
    return res.status(201).json(updated);
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
};

/**
 * PATCH /admin/campaigns/:id
 */
exports.adminUpdate = async (req, res) => {
  try {
    const id = Number(req.params.id);
    if (Number.isNaN(id)) return res.status(400).json({ error: "Invalid id" });

    const patch = { ...req.body };
    if (patch.name != null && !String(patch.name).trim()) {
      return res.status(400).json({ error: "name cannot be empty" });
    }
    if (patch.sortOrder != null) patch.sortOrder = Number(patch.sortOrder) || 0;
    if (patch.startsAt != null) patch.startsAt = patch.startsAt ? new Date(patch.startsAt) : null;
    if (patch.endsAt != null) patch.endsAt = patch.endsAt ? new Date(patch.endsAt) : null;

    // Never trust client-supplied slug / targetUrl — always re-derive them.
    delete patch.slug;
    delete patch.targetUrl;

    const row = await prisma.campaign.update({ where: { id }, data: patch });

    // Recompute slug + targetUrl from the latest name. If the slug changed
    // (renamed campaign), update the row again so the URL reflects the new name.
    const nextSlug = buildSlug(row.name, row.id);
    if (nextSlug !== row.slug) {
      const refreshed = await prisma.campaign.update({
        where: { id: row.id },
        data: { slug: nextSlug, targetUrl: `/campaigns/${nextSlug}` },
      });
      return res.json(refreshed);
    }
    // Ensure targetUrl is consistent even if it was empty for some reason.
    if (!row.targetUrl) {
      const refreshed = await prisma.campaign.update({
        where: { id: row.id },
        data: { targetUrl: `/campaigns/${nextSlug}` },
      });
      return res.json(refreshed);
    }
    return res.json(row);
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
};

/**
 * DELETE /admin/campaigns/:id
 */
exports.adminDelete = async (req, res) => {
  try {
    const id = Number(req.params.id);
    if (Number.isNaN(id)) return res.status(400).json({ error: "Invalid id" });
    await prisma.campaign.delete({ where: { id } });
    return res.status(204).send();
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
};
