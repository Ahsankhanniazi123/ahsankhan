const path = require('path');
const fs = require('fs');
const Database = require('better-sqlite3');
const bcrypt = require('bcryptjs');

let db = null;

function resolveSchemaPath() {
  // Works from source (electron/server/db.js -> database/schema.sql) and inside asar
  return path.join(__dirname, '..', '..', 'database', 'schema.sql');
}

/**
 * Open (and on first run create + seed) the database.
 * @param {string} dataDir directory where medpos_data.db lives (userData in Electron)
 */
function initDb(dataDir) {
  if (db) return db;
  fs.mkdirSync(dataDir, { recursive: true });
  const dbPath = path.join(dataDir, 'medpos_data.db');
  db = new Database(dbPath);
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');

  // Apply the schema atomically. SQLite DDL is transactional, so wrapping the
  // whole schema in BEGIN/COMMIT means an interrupted first launch can never
  // leave a half-built database (e.g. a table created without its columns).
  const schema = fs.readFileSync(resolveSchemaPath(), 'utf8');
  db.exec('BEGIN');
  try {
    db.exec(schema);
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
  seed(db);
  ensureColumns(db);
  ensureSettings(db);
  db._dbPath = dbPath;
  return db;
}

// Columns added after v1 — ALTER TABLE only where missing, so existing databases upgrade in place.
function ensureColumns(db) {
  const salesTaxCols = {
    sales_tax_percent: 'REAL NOT NULL DEFAULT 0',
    further_tax_percent: 'REAL NOT NULL DEFAULT 0',
    awh_tax_percent: 'REAL NOT NULL DEFAULT 0',
    sales_tax_amount: 'REAL NOT NULL DEFAULT 0',
    further_tax_amount: 'REAL NOT NULL DEFAULT 0',
    awh_tax_amount: 'REAL NOT NULL DEFAULT 0',
    tax_total: 'REAL NOT NULL DEFAULT 0'
  };
  const existing = new Set(db.prepare('PRAGMA table_info(sales)').all().map((c) => c.name));
  for (const [col, def] of Object.entries(salesTaxCols)) {
    if (!existing.has(col)) db.exec(`ALTER TABLE sales ADD COLUMN ${col} ${def}`);
  }
}

// Settings added after v1 — INSERT OR IGNORE so existing installations pick them up on upgrade
function ensureSettings(db) {
  const added = {
    near_expiry_days: '60',       // batches expiring within N days count as "near expiry" at POS
    near_expiry_discount: '0',    // % auto-discount applied to near-expiry batches at POS (0 = off)
    backup_extra_dir: '',         // extra backup destination: USB drive or a cloud-synced folder
    // Invoice tax defaults (per-invoice values are still adjustable at checkout)
    default_sales_tax: '0',
    default_further_tax: '0',
    default_awh_tax: '0',
    // Bank details printed on the invoice
    bank_name: '',
    bank_account_title: '',
    bank_account_no: '',
    bank_iban: '',
    bank_branch: '',
    // Name printed on the invoice signature line (falls back to the pharmacy name)
    invoice_signatory: ''
  };
  const ins = db.prepare('INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)');
  for (const [k, v] of Object.entries(added)) ins.run(k, v);
}

function getDb() {
  if (!db) throw new Error('Database not initialised — call initDb() first');
  return db;
}

function seed(db) {
  const userCount = db.prepare('SELECT COUNT(*) AS c FROM users').get().c;
  if (userCount > 0) return; // already seeded

  const seedAll = db.transaction(() => {
    // Default admin — must change password on first login
    db.prepare(
      `INSERT INTO users (full_name, username, password_hash, role, must_change_password)
       VALUES (?, ?, ?, 'admin', 1)`
    ).run('Administrator', 'admin', bcrypt.hashSync('admin123', 10));

    // Default settings
    const setSetting = db.prepare('INSERT INTO settings (key, value) VALUES (?, ?)');
    const defaults = {
      pharmacy_name: 'My Pharmacy',
      address_line1: 'Main Bazar Road',
      address_line2: 'Lahore, Pakistan',
      cell_no: '0300-0000000',
      ntn: '',
      dsl_no: '',
      owner_name: '',
      logo_path: '',
      invoice_prefix: 'INV',
      tax_percent: '0',
      low_stock_threshold: '10',
      currency: 'PKR'
    };
    for (const [k, v] of Object.entries(defaults)) setSetting.run(k, v);

    // Default expense categories
    const cats = [
      'Staff Salaries', 'Electricity', 'Gas', 'Internet & Phone',
      'Rent', 'Medicine Purchase', 'Equipment', 'Miscellaneous'
    ];
    const insCat = db.prepare('INSERT INTO expense_categories (name, is_default) VALUES (?, 1)');
    cats.forEach((c) => insCat.run(c));

    // Sample suppliers
    const insSup = db.prepare(
      'INSERT INTO suppliers (name, contact_person, phone, email, address, ntn) VALUES (?, ?, ?, ?, ?, ?)'
    );
    insSup.run('GSK Distributors Lahore', 'Imran Ahmed', '042-35761234', 'orders@gskdist.pk', 'Ferozepur Road, Lahore', '1234567-8');
    insSup.run('Abbott Pharma Supply Co', 'Sana Malik', '021-34567890', 'sales@abbottsupply.pk', 'Shahrah-e-Faisal, Karachi', '8765432-1');

    // Sample customer
    db.prepare(
      'INSERT INTO customers (name, phone, address, credit_limit) VALUES (?, ?, ?, ?)'
    ).run('Walk-in Regular — Khan Medical Store', '0301-1234567', 'Anarkali Bazar, Lahore', 50000);

    // Sample medicines (Pakistani brands)
    const insMed = db.prepare(
      `INSERT INTO medicines
        (name, generic_name, brand, manufacturer, category, barcode, pack_size, unit, trade_price, sale_price, mrp, requires_prescription)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );
    const meds = [
      ['Panadol 500mg Tablets', 'Paracetamol', 'Panadol', 'GSK', 'Analgesic', '8964000112345', '200 tablets', 'tablet', 320, 380, 400, 0],
      ['Amoxil 500mg Capsules', 'Amoxicillin', 'Amoxil', 'GSK', 'Antibiotic', '8964000112352', '100 capsules', 'capsule', 850, 980, 1050, 1],
      ['Brufen 400mg Tablets', 'Ibuprofen', 'Brufen', 'Abbott', 'NSAID', '8964000112369', '250 tablets', 'tablet', 540, 620, 650, 0],
      ['Flagyl 400mg Tablets', 'Metronidazole', 'Flagyl', 'Sanofi', 'Antibiotic', '8964000112376', '150 tablets', 'tablet', 410, 470, 500, 1],
      ['Augmentin 625mg Tablets', 'Co-Amoxiclav', 'Augmentin', 'GSK', 'Antibiotic', '8964000112383', '6 tablets', 'tablet', 380, 425, 450, 1],
      ['Disprin Tablets', 'Aspirin', 'Disprin', 'Reckitt', 'Analgesic', '8964000112390', '100 tablets', 'tablet', 180, 210, 225, 0],
      ['Calpol Syrup 120ml', 'Paracetamol', 'Calpol', 'GSK', 'Syrup', '8964000112406', '120 ml bottle', 'bottle', 95, 115, 125, 0],
      ['Risek 20mg Capsules', 'Omeprazole', 'Risek', 'Getz Pharma', 'Antacid', '8964000112413', '14 capsules', 'capsule', 190, 225, 240, 0],
      ['Arinac Forte Tablets', 'Ibuprofen + Pseudoephedrine', 'Arinac', 'Abbott', 'Cold & Flu', '8964000112420', '100 tablets', 'tablet', 310, 360, 380, 0],
      ['Ventolin Inhaler', 'Salbutamol', 'Ventolin', 'GSK', 'Respiratory', '8964000112437', '200 doses', 'inhaler', 240, 285, 300, 1]
    ];
    meds.forEach((m) => insMed.run(...m));

    // Opening stock so POS is usable out of the box
    const insStock = db.prepare(
      'INSERT INTO stock (medicine_id, batch_no, expiry_date, quantity, purchase_price, supplier_id) VALUES (?, ?, ?, ?, ?, ?)'
    );
    const today = new Date();
    const plusMonths = (m) => {
      const d = new Date(today.getFullYear(), today.getMonth() + m, 15);
      return d.toISOString().slice(0, 10);
    };
    insStock.run(1, 'PN-2401', plusMonths(18), 120, 300, 1);
    insStock.run(2, 'AX-8812', plusMonths(12), 60, 800, 1);
    insStock.run(3, 'BF-5520', plusMonths(9), 80, 500, 2);
    insStock.run(4, 'FG-1102', plusMonths(6), 45, 380, 2);
    insStock.run(5, 'AG-7708', plusMonths(14), 90, 350, 1);
    insStock.run(6, 'DS-3301', plusMonths(24), 150, 160, 1);
    insStock.run(7, 'CP-9904', plusMonths(1), 25, 85, 1);
    insStock.run(8, 'RS-4417', plusMonths(10), 8, 170, 2);
    insStock.run(9, 'AR-6620', plusMonths(20), 70, 280, 2);
    insStock.run(10, 'VT-2209', plusMonths(16), 5, 220, 1);
  });
  seedAll();
}

module.exports = { initDb, getDb };
