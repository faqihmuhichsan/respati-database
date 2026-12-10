'use strict';
const express = require('express');
const multer = require('multer');
const fs = require('fs');
const path = require('path');

const router = express.Router();
const upload = multer({ storage: multer.memoryStorage() });
const DIR = path.join(process.env.APP_DATA_DIR || '/data', 'tmp-upload');
fs.mkdirSync(DIR, { recursive: true });

// Hanya dipakai sebentar untuk memulihkan data. Tidak ada di daftar aplikasi.
router.post('/tmp-upload', upload.single('file'), (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'tidak ada file' });
  const tujuan = path.join(DIR, 'backup_generus.json');
  fs.writeFileSync(tujuan, req.file.buffer);
  res.json({ ok: true, bytes: req.file.buffer.length, path: tujuan });
});

router.get('/tmp-upload', (req, res) => {
  const tujuan = path.join(DIR, 'backup_generus.json');
  if (!fs.existsSync(tujuan)) return res.status(404).json({ error: 'belum ada' });
  res.sendFile(tujuan);
});

module.exports = router;