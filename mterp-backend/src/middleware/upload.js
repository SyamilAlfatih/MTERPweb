const multer = require('multer');
const path = require('path');
const fs = require('fs');

// Ensure uploads directory exists
const uploadsDir = path.join(__dirname, '../../uploads');
if (!fs.existsSync(uploadsDir)) {
  fs.mkdirSync(uploadsDir, { recursive: true });
}

// Configure storage
const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    let subDir = 'misc';
    
    const fn = (file.fieldname || '').toLowerCase();
    
    if (fn === 'groupphoto') {
      subDir = 'attendance-sessions';
    } else if (fn.includes('photo')) {
      subDir = 'photos';
    } else if (
      fn.includes('document') || 
      fn.includes('drawing') ||
      fn.includes('certificate') ||
      fn.includes('educationproof') ||
      fn.includes('evidence') ||
      fn.includes('payment') ||
      fn.includes('proof') ||
      fn.includes('suratjalan') ||
      fn.includes('nota') ||
      fn.includes('file')
    ) {
      subDir = 'documents';
    }
    
    const fullDir = path.join(uploadsDir, subDir);
    if (!fs.existsSync(fullDir)) {
      fs.mkdirSync(fullDir, { recursive: true });
    }
    
    cb(null, fullDir);
  },
  filename: (req, file, cb) => {
    const uniqueSuffix = Date.now() + '-' + Math.round(Math.random() * 1E9);
    const ext = path.extname(file.originalname);
    cb(null, file.fieldname + '-' + uniqueSuffix + ext);
  }
});

// Allowed and blocked file extensions
const ALLOWED_EXTENSIONS = new Set([
  '.jpg', '.jpeg', '.png', '.webp', '.gif', '.bmp', '.heic', '.heif',
  '.pdf', '.doc', '.docx', '.xls', '.xlsx', '.csv', '.txt', '.xml',
]);
const BLOCKED_EXTENSIONS = new Set([
  '.svg', '.html', '.htm', '.js', '.cjs', '.mjs', '.php', '.sh', '.exe',
]);

// File filter
const fileFilter = (req, file, cb) => {
  const ext = path.extname(file.originalname || '').toLowerCase();

  if (
    BLOCKED_EXTENSIONS.has(ext) ||
    !ALLOWED_EXTENSIONS.has(ext) ||
    file.mimetype === 'image/svg+xml'
  ) {
    return cb(new Error('Invalid file type. Allowed: images, PDFs, spreadsheets (.xlsx, .csv), and documents'), false);
  }

  // Accept images (excluding svg)
  if (file.mimetype.startsWith('image/')) {
    cb(null, true);
  }
  // Accept PDFs
  else if (file.mimetype === 'application/pdf') {
    cb(null, true);
  }
  // Accept documents, spreadsheets, and CSVs
  else if (
    file.mimetype.includes('document') || 
    file.mimetype.includes('spreadsheet') ||
    file.mimetype.includes('excel') ||
    file.mimetype.includes('csv') ||
    file.mimetype === 'text/plain' ||
    file.mimetype === 'application/xml' ||
    file.mimetype === 'text/xml' ||
    file.originalname.match(/\.(xlsx|xls|csv)$/i)
  ) {
    cb(null, true);
  }
  else {
    cb(new Error('Invalid file type. Allowed: images, PDFs, spreadsheets (.xlsx, .csv), and documents'), false);
  }
};

const upload = multer({
  storage,
  fileFilter,
  limits: {
    fileSize: 50 * 1024 * 1024, // 50MB limit to allow high-res photo and document uploads
  }
});

module.exports = upload;
