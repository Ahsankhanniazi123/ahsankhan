const express = require('express');
const { requireModule } = require('../middleware/permissions');
const { logActivity } = require('../helpers/logger');

module.exports = function dayCloseRoutes(db) {
  const router = express.Router();

  // Cash movements for one business day, all from SQLite aggregates
  function computeDay(date) {
    const cashSales = db
      .prepare("SELECT COALESCE(SUM(net_amount), 0) AS v FROM sales WHERE is_deleted = 0 AND payment_method = 'cash' AND date(created_at) = ?")
      .get(date).v;
    const cashRefunds = db
      .prepare("SELECT COALESCE(SUM(total_amount), 0) AS v FROM sale_returns WHERE refund_method = 'cash' AND date(created_at) = ?")
      .get(date).v;
    const cashExpenses = db
      .prepare("SELECT COALESCE(SUM(amount), 0) AS v FROM expenses WHERE is_deleted = 0 AND payment_method = 'cash' AND expense_date = ?")
      .get(date).v;
    // Customers paying down their ledger in cash counts as cash in the drawer
    const ledgerCashIn = db
      .prepare("SELECT COALESCE(SUM(amount), 0) AS v FROM ledger_transactions WHERE type = 'credit' AND payment_method = 'cash' AND sale_id IS NULL AND date(created_at) = ?")
      .get(date).v;
    const saleCount = db
      .prepare('SELECT COUNT(*) AS c FROM sales WHERE is_deleted = 0 AND date(created_at) = ?')
      .get(date).c;
    const byMethod = db
      .prepare('SELECT payment_method, COUNT(*) AS count, COALESCE(SUM(net_amount), 0) AS total FROM sales WHERE is_deleted = 0 AND date(created_at) = ? GROUP BY payment_method')
      .all(date);
    return { cashSales, cashRefunds, cashExpenses, ledgerCashIn, saleCount, byMethod };
  }

  // GET /api/day-close/summary?date=
  router.get('/summary', requireModule('pos'), (req, res) => {
    try {
      const date = req.query.date || new Date().toISOString().slice(0, 10);
      const existing = db.prepare('SELECT * FROM day_closes WHERE close_date = ?').get(date);
      res.json({ success: true, data: { date, ...computeDay(date), existing: existing || null } });
    } catch (err) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // GET /api/day-close?page= — close history
  router.get('/', requireModule('pos'), (req, res) => {
    try {
      const page = Math.max(1, parseInt(req.query.page, 10) || 1);
      const pageSize = Math.min(100, parseInt(req.query.pageSize, 10) || 20);
      const total = db.prepare('SELECT COUNT(*) AS c FROM day_closes').get().c;
      const rows = db.prepare('SELECT * FROM day_closes ORDER BY close_date DESC LIMIT ? OFFSET ?').all(pageSize, (page - 1) * pageSize);
      res.json({ success: true, data: { rows, total, page, pageSize } });
    } catch (err) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // POST /api/day-close — { date, opening_float, counted_cash, notes }
  router.post('/', requireModule('pos', true), (req, res) => {
    try {
      const b = req.body || {};
      const date = b.date || new Date().toISOString().slice(0, 10);
      if (db.prepare('SELECT id FROM day_closes WHERE close_date = ?').get(date)) {
        return res.status(400).json({ success: false, error: `${date} is already closed` });
      }
      const openingFloat = Number(b.opening_float) || 0;
      const countedCash = Number(b.counted_cash);
      if (Number.isNaN(countedCash) || countedCash < 0) {
        return res.status(400).json({ success: false, error: 'Enter the counted cash amount' });
      }
      const m = computeDay(date);
      const expected = Math.round((openingFloat + m.cashSales + m.ledgerCashIn - m.cashRefunds - m.cashExpenses) * 100) / 100;
      const difference = Math.round((countedCash - expected) * 100) / 100;
      const info = db
        .prepare(
          `INSERT INTO day_closes
             (close_date, opening_float, cash_sales, cash_refunds, cash_expenses, ledger_cash_in, expected_cash, counted_cash, difference, notes, closed_by)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(date, openingFloat, m.cashSales, m.cashRefunds, m.cashExpenses, m.ledgerCashIn, expected, countedCash, difference, b.notes || null, req.user.username);
      const created = db.prepare('SELECT * FROM day_closes WHERE id = ?').get(info.lastInsertRowid);
      logActivity(db, {
        username: req.user.username, action: 'DAY_CLOSED', module: 'pos',
        recordId: created.id, recordLabel: `${date} — expected ${expected.toFixed(2)}, counted ${countedCash.toFixed(2)}, diff ${difference.toFixed(2)}`,
        newValue: created
      });
      res.json({ success: true, data: created });
    } catch (err) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  return router;
};
