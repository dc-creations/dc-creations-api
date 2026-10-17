const path = require("path");
const fs = require("fs");
let sharp;

try {
  // sharp is optional dev-time dependency – user must install it
  // npm install sharp
  // eslint-disable-next-line global-require
  sharp = require("sharp");
} catch {
  sharp = null;
}

module.exports.uploadImage = async (req, res) => {
  if (!req.file) {
    return res.status(400).json({ error: "No file uploaded" });
  }

  if (!sharp) {
    return res.status(500).json({
      error:
        "Image processing library not available. Install it with `npm install sharp` in the API project.",
    });
  }

  try {
    const baseUrl = process.env.BASE_URL || "http://localhost:5000";
    const rawFolder = String(req.query.folder || "products").toLowerCase();
    const folder = ["products", "reviews", "feedback", "customizations"].includes(rawFolder) ? rawFolder : "products";
    const uploadDir = path.join(__dirname, "..", "..", "public", "uploads", folder);

    if (!fs.existsSync(uploadDir)) {
      fs.mkdirSync(uploadDir, { recursive: true });
    }

    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
    const makeUrl = (name) => `${baseUrl}/dcc/uploads/${folder}/${name}`;

    // Reviews & feedback: store a single original file (no multi-resolution pipeline).
    if (folder === "reviews" || folder === "feedback" || folder === "customizations") {
      const rawExt = (path.extname(req.file.originalname || "") || "").toLowerCase();
      const allowedExt = [".jpg", ".jpeg", ".png", ".gif", ".webp"];
      const ext = allowedExt.includes(rawExt) ? rawExt : ".jpg";
      const filename = `original-${id}${ext}`;
      const filepath = path.join(uploadDir, filename);
      await fs.promises.writeFile(filepath, req.file.buffer);
      const url = makeUrl(filename);
      return res.json({
        url,
        desktopUrl: url,
        mobileUrl: url,
        thumbnailUrl: url,
        filename,
      });
    }

    // Products: master + responsive variants
    const masterName = `master-${id}.jpg`;
    const desktopName = `desktop-${id}.jpg`;
    const mobileName = `mobile-${id}.jpg`;
    const thumbName = `thumb-${id}.jpg`;

    const masterPath = path.join(uploadDir, masterName);
    const desktopPath = path.join(uploadDir, desktopName);
    const mobilePath = path.join(uploadDir, mobileName);
    const thumbPath = path.join(uploadDir, thumbName);

    await sharp(req.file.buffer)
      .toFormat("jpeg")
      .jpeg({ quality: 90 })
      .toFile(masterPath);

    await sharp(masterPath)
      .resize(1000, 1250, { fit: "inside", withoutEnlargement: true })
      .toFile(desktopPath);

    await sharp(masterPath)
      .resize(500, 625, { fit: "inside", withoutEnlargement: true })
      .toFile(mobilePath);

    await sharp(masterPath)
      .resize(200, 250, { fit: "cover" })
      .toFile(thumbPath);

    res.json({
      url: makeUrl(masterName),
      desktopUrl: makeUrl(desktopName),
      mobileUrl: makeUrl(mobileName),
      thumbnailUrl: makeUrl(thumbName),
      filename: masterName,
    });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
};
