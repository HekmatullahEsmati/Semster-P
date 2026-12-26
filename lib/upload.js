// CV upload handling: PDF, DOC and DOCX only, 5 MB maximum.
// Files are saved with a random name in UPLOAD_DIR, which is NOT a public folder.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const multer = require('multer');

const UPLOAD_DIR = process.env.UPLOAD_DIR
  ? path.resolve(process.env.UPLOAD_DIR)
  : path.join(__dirname, '..', 'uploads');
fs.mkdirSync(UPLOAD_DIR, { recursive: true });

const ALLOWED = ['.pdf', '.doc', '.docx'];
const MAX_BYTES = 5 * 1024 * 1024;

const upload = multer({
  storage: multer.diskStorage({
    destination: UPLOAD_DIR,
    filename: (req, file, cb) =>
      cb(null, crypto.randomUUID() + path.extname(file.originalname).toLowerCase()),
  }),
  limits: { fileSize: MAX_BYTES, files: 1, fields: 10, fieldSize: 20000 },
  fileFilter: (req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    if (ALLOWED.includes(ext)) return cb(null, true);
    cb(Object.assign(new Error('Bad file type'), { code: 'BAD_FILE_TYPE' }));
  },
});

// Express middleware: reads the "cv" file field and turns upload errors into friendly 400 responses.
function uploadCv(req, res, next) {
  upload.single('cv')(req, res, (err) => {
    if (!err) return next();
    if (err.code === 'LIMIT_FILE_SIZE') return res.status(400).json({ error: 'The CV must be 5 MB or smaller.' });
    if (err.code === 'BAD_FILE_TYPE') return res.status(400).json({ error: 'Upload your CV as a PDF or Word file (.pdf, .doc or .docx).' });
    if (err.code === 'LIMIT_UNEXPECTED_FILE') return res.status(400).json({ error: 'Upload a single file in the CV field.' });
    next(err);
  });
}

// Checks the first bytes of the saved file so a renamed .exe or .html cannot pass as a CV.
async function looksLikeCv(filePath) {
  const ext = path.extname(filePath).toLowerCase();
  const fd = await fs.promises.open(filePath, 'r');
  try {
    const buf = Buffer.alloc(8);
    await fd.read(buf, 0, 8, 0);
    if (ext === '.pdf') return buf.subarray(0, 4).toString('latin1') === '%PDF';
    if (ext === '.docx') return buf[0] === 0x50 && buf[1] === 0x4b; // ZIP container "PK"
    if (ext === '.doc') return buf.equals(Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]));
    return false;
  } finally {
    await fd.close();
  }
}

const removeFile = (p) => fs.promises.unlink(p).catch(() => {});

module.exports = { UPLOAD_DIR, MAX_BYTES, uploadCv, looksLikeCv, removeFile };
