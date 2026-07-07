const express = require('express');
const { requireModule } = require('../middleware/permissions');
const { logActivity } = require('../helpers/logger');
const { nextDocNumber } = require('../helpers/invoice-no');

module.exports = function purchasesRoutes(db) {
  const router = express.Router();

  function getPurchaseWithItems(id) {
    const purchase = db
      .prepare(
        `SELECT p.*, s.name AS supplier_name, s.phone AS supplier_phone
         FROM purchases p JOIN suppliers s ON s.id = p.supplier_id WHERE p.id = ?`
      )
      .get(id);
    if (!purchase) return null;
    purchase.items = db
      .prepare(
        `SELECT pi.*, m.name AS medicine_name, m.unit, m.pack_size
         FROM purchase_items pi JOIN medicines m ON m.id = pi.medicine_id
         WHERE pi.purchase_id = ? ORDER BY pi.id`
      )
      .all(id);
    return purchase;
  }

  // GET /api/purchases?status=&supplier_id=&from=&to=&page=
  router.get('/', requireModule('purchases'), (req, res) => {
    try {
      const page = Math.max(1, parseInt(req.query.page, 10) || 1);
      const pageSize = Math.min(100, parseInt(req.query.pageSize, 10) || 20);
      let where = 'WHERE 1=1';
      const params = [];
      if (req.query.status) { where += ' AND p.status = ?'; params.push(req.query.status); }
      if (req.query.supplier_id) { where += ' AND p.supplier_id = ?'; params.push(req.query.supplier_id); }
      if (req.query.from) { where += ' AND date(p.created_at) >= ?'; params.push(req.query.from); }
      if (req.query.to) { where += ' AND date(p.created_at) <= ?'; params.push(req.query.to); }
      const total = db.prepare(`SELECT COUNT(*) AS c FROM purchases p ${where}`).get(...params).c;
      const rows = db
        .prepare(
          `SELECT p.*, s.name AS supplier_name,
                  (SELECT COUNT(*) FROM purchase_items pi WHERE pi.purchase_id = p.id) AS item_count
           FROM purchases p JOIN suppliers s ON s.id = p.supplier_id
           ${where} ORDER BY p.id DESC LIMIT ? OFFSET ?`
        )
        .all(...params, pageSize, (page - 1) * pageSize);
      res.json({ success: true, data: { rows, total, page, pageSize } });
    } catch (err) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // GET /api/purchases/reorder-suggestions — medicines below threshold, sized by 30-day sales velocity
  router.get('/reorder-suggestions', requireModule('purchases'), (req, res) => {
    try {
      const threshold = Number(db.prepare("SELECT value FROM settings WHERE key = 'low_stock_threshold'").get()?.value) || 10;
      const rows = db
        .prepare(
          `SELECT * FROM (
             SELECT m.id AS medicine_id, m.name, m.manufacturer, m.unit, m.trade_price,
                    COALESCE(m.low_stock_threshold, ?) AS threshold,
                    COALESCE((SELECT SUM(s.quantity) FROM stock s WHERE s.medicine_id = m.id), 0) AS stock_qty,
                    COALESCE((SELECT SUM(i.quantity) FROM sale_items i
                              JOIN sales sa ON sa.id = i.sale_id AND sa.is_deleted = 0
                              WHERE i.medicine_id = m.id AND sa.created_at >= datetime('now', 'localtime', '-30 days')), 0) AS sold_30d,
                    (SELECT s.supplier_id FROM stock s WHERE s.medicine_id = m.id AND s.supplier_id IS NOT NULL ORDER BY s.id DESC LIMIT 1) AS last_supplier_id,
                    (SELECT sp.name FROM stock s JOIN suppliers sp ON sp.id = s.supplier_id
                     WHERE s.medicine_id = m.id AND s.supplier_id IS NOT NULL ORDER BY s.id DESC LIMIT 1) AS last_supplier_name,
                    (SELECT s.purchase_price FROM stock s WHERE s.medicine_id = m.id ORDER BY s.id DESC LIMIT 1) AS last_price
             FROM medicines m WHERE m.is_active = 1
           ) WHERE stock_qty < threshold
           ORDER BY stock_qty ASC`
        )
        .all(threshold);
      // Cover ~30 days of demand plus a safety buffer of twice the threshold
      rows.forEach((r) => {
        r.suggested_qty = Math.max(1, Math.max(r.threshold * 2, r.sold_30d) - r.stock_qty);
      });
      res.json({ success: true, data: rows });
    } catch (err) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  router.get('/:id', requireModule('purchases'), (req, res) => {
    try {
      const purchase = getPurchaseWithItems(req.params.id);
      if (!purchase) return res.status(404).json({ success: false, error: 'Purchase order not found' });
      res.json({ success: true, data: purchase });
    } catch (err) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // POST /api/purchases — create PO { supplier_id, notes, items: [{medicine_id, quantity, purchase_price}] }
  router.post('/', requireModule('purchases', true), (req, res) => {
    try {
      const { supplier_id, notes, items } = req.body || {};
      const supplier = db.prepare('SELECT * FROM suppliers WHERE id = ? AND is_active = 1').get(supplier_id);
      if (!supplier) return res.status(400).json({ success: false, error: 'Select a valid supplier' });
      if (!Array.isArray(items) || items.length === 0) {
        return res.status(400).json({ success: false, error: 'Add at least one medicine to the order' });
      }
      let total = 0;
      for (const it of items) {
        const med = db.prepare('SELECT id FROM medicines WHERE id = ? AND is_active = 1').get(it.medicine_id);
        if (!med) return res.status(400).json({ success: false, error: `Medicine #${it.medicine_id} not found` });
        const qty = parseInt(it.quantity, 10);
        if (!qty || qty <= 0) return res.status(400).json({ success: false, error: 'All quantities must be positive' });
        total += (Number(it.purchase_price) || 0) * qty;
      }
      total = Math.round(total * 100) / 100;

      const poNo = nextDocNumber(db, { prefix: 'PO', table: 'purchases', column: 'po_no' });
      let purchaseId;
      const tx = db.transaction(() => {
        const info = db
          .prepare('INSERT INTO purchases (po_no, supplier_id, status, total_amount, notes, created_by) VALUES (?, ?, ?, ?, ?, ?)')
          .run(poNo, supplier.id, 'pending', total, notes || null, req.user.username);
        purchaseId = info.lastInsertRowid;
        const insItem = db.prepare(
          'INSERT INTO purchase_items (purchase_id, medicine_id, quantity, purchase_price) VALUES (?, ?, ?, ?)'
        );
        for (const it of items) {
          insItem.run(purchaseId, it.medicine_id, parseInt(it.quantity, 10), Number(it.purchase_price) || 0);
        }
      });
      tx();
      const created = getPurchaseWithItems(purchaseId);
      logActivity(db, {
        username: req.user.username, action: 'PURCHASE_CREATED', module: 'purchases',
        recordId: purchaseId, recordLabel: `${poNo} — ${supplier.name} — ${total.toFixed(2)}`,
        newValue: { po_no: poNo, supplier: supplier.name, total, items: items.length }
      });
      res.json({ success: true, data: created });
    } catch (err) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // POST /api/purchases/:id/receive — { items: [{ item_id, batch_no, expiry_date }] } → stock in
  router.post('/:id/receive', requireModule('purchases', true), (req, res) => {
    try {
      const purchase = db.prepare('SELECT * FROM purchases WHERE id = ?').get(req.params.id);
      if (!purchase) return res.status(404).json({ success: false, error: 'Purchase order not found' });
      if (purchase.status !== 'pending') {
        return res.status(400).json({ success: false, error: `Order is already ${purchase.status}` });
      }
      const poItems = db.prepare('SELECT * FROM purchase_items WHERE purchase_id = ?').all(purchase.id);
      const received = Array.isArray(req.body?.items) ? req.body.items : [];
      const byId = new Map(received.map((r) => [Number(r.item_id), r]));
      for (const it of poItems) {
        const r = byId.get(it.id);
        if (!r || !r.batch_no || !r.expiry_date) {
          return res.status(400).json({ success: false, error: 'Enter batch number and expiry date for every item' });
        }
      }
      const tx = db.transaction(() => {
        const insStock = db.prepare(
          'INSERT INTO stock (medicine_id, batch_no, expiry_date, quantity, purchase_price, supplier_id) VALUES (?, ?, ?, ?, ?, ?)'
        );
        const updItem = db.prepare('UPDATE purchase_items SET batch_no = ?, expiry_date = ? WHERE id = ?');
        for (const it of poItems) {
          const r = byId.get(it.id);
          insStock.run(it.medicine_id, String(r.batch_no).trim(), r.expiry_date, it.quantity, it.purchase_price, purchase.supplier_id);
          updItem.run(String(r.batch_no).trim(), r.expiry_date, it.id);
        }
        db.prepare("UPDATE purchases SET status = 'received', received_at = CURRENT_TIMESTAMP WHERE id = ?").run(purchase.id);
      });
      tx();
      logActivity(db, {
        username: req.user.username, action: 'PURCHASE_RECEIVED', module: 'purchases',
        recordId: purchase.id, recordLabel: purchase.po_no,
        oldValue: { status: 'pending' }, newValue: { status: 'received', items: poItems.length }
      });
      res.json({ success: true, data: getPurchaseWithItems(purchase.id) });
    } catch (err) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // POST /api/purchases/:id/cancel — pending orders only
  router.post('/:id/cancel', requireModule('purchases', true), (req, res) => {
    try {
      const purchase = db.prepare('SELECT * FROM purchases WHERE id = ?').get(req.params.id);
      if (!purchase) return res.status(404).json({ success: false, error: 'Purchase order not found' });
      if (purchase.status !== 'pending') {
        return res.status(400).json({ success: false, error: 'Only pending orders can be cancelled' });
      }
      db.prepare("UPDATE purchases SET status = 'cancelled' WHERE id = ?").run(purchase.id);
      logActivity(db, {
        username: req.user.username, action: 'PURCHASE_CREATED', module: 'purchases',
        recordId: purchase.id, recordLabel: `${purchase.po_no} cancelled`,
        oldValue: { status: 'pending' }, newValue: { status: 'cancelled' }
      });
      res.json({ success: true, data: null });
    } catch (err) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  return router;
};
