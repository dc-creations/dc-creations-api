const multer = require("multer");

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    const allowed = /image\/(jpeg|jpg|png|gif|webp)/i.test(file.mimetype);
    if (allowed) cb(null, true);
    else cb(new Error("Only image files are allowed"));
  }
});

module.exports = { upload };
