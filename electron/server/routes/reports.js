const express = require('express');
const { requireModule } = require('../middleware/permissions');

module.exports = function reportsRoutes(db) {
  const router = express.Router();

  // GET /api/reports/daily-sales?date=
  router.get('/daily-sales', requireModule('reports'), (req, res) => {
    try {
      const date = req.query.date || new Date().toISOString().slice(0, 10);
      const rows = db
        .prepare(
          `SELECT s.*, (SELECT COUNT(*) FROM sale_items i WHERE i.sale_id = s.id) AS item_count
           FROM sales s WHERE s.is_deleted = 0 AND date(s.created_at) = ? ORDER BY s.id`
        )
        .all(date);
      const summary = db
        .prepare(
          `SELECT COUNT(*) AS count, COALESCE(SUM(gross_amount), 0) AS gross,
                  COALESCE(SUM(discount_amount), 0) AS discount, COALESCE(SUM(net_amount), 0) AS net
           FROM sales WHERE is_deleted = 0 AND date(created_at) = ?`
        )
        .get(date);
      const byMethod = db
        .prepare(
          `SELECT payment_method, COUNT(*) AS count, COALESCE(SUM(net_amount), 0) AS total
           FROM sales WHERE is_deleted = 0 AND date(created_at) = ? GROUP BY payment_method`
        )
        .all(date);
      res.json({ success: true, data: { date, rows, summary, byMethod } });
    } catch (err) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // GET /api/reports/monthly-sales?month=YYYY-MM
  router.get('/monthly-sales', requireModule('reports'), (req, res) => {
    try {
      const month = req.query.month || new Date().toISOString().slice(0, 7);
      const byDay = db
        .prepare(
          `SELECT date(created_at) AS day, COUNT(*) AS count,
                  COALESCE(SUM(gross_amount), 0) AS gross, COALESCE(SUM(discount_amount), 0) AS discount,
                  COALESCE(SUM(net_amount), 0) AS net
           FROM sales WHERE is_deleted = 0 AND strftime('%Y-%m', created_at) = ?
           GROUP BY day ORDER BY day`
        )
        .all(month);
      const summary = byDay.reduce(
        (a, d) => ({ count: a.count + d.count, gross: a.gross + d.gross, discount: a.discount + d.discount, net: a.net + d.net }),
        { count: 0, gross: 0, discount: 0, net: 0 }
      );
      res.json({ success: true, data: { month, byDay, summary } });
    } catch (err) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // GET /api/reports/best-sellers?from=&to=
  router.get('/best-sellers', requireModule('reports'), (req, res) => {
    try {
      const from = req.query.from || '1970-01-01';
      const to = req.query.to || '2999-12-31';
      const rows = db
        .prepare(
          `SELECT i.medicine_id, i.medicine_name, m.manufacturer, m.unit,
                  SUM(i.quantity) AS total_qty, SUM(i.total) AS total_value
           FROM sale_items i
           JOIN sales s ON s.id = i.sale_id AND s.is_deleted = 0
           LEFT JOIN medicines m ON m.id = i.medicine_id
           WHERE date(s.created_at) >= ? AND date(s.created_at) <= ?
           GROUP BY i.medicine_id ORDER BY total_qty DESC LIMIT 10`
        )
        .all(from, to);
      res.json({ success: true, data: rows });
    } catch (err) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // GET /api/reports/stock-valuation
  router.get('/stock-valuation', requireModule('reports'), (req, res) => {
    try {
      const rows = db
        .prepare(
          `SELECT m.id, m.name, m.manufacturer, m.unit,
                  COALESCE(SUM(s.quantity), 0) AS qty,
                  COALESCE(SUM(s.quantity * s.purchase_price), 0) AS value
           FROM medicines m
           JOIN stock s ON s.medicine_id = m.id AND s.quantity > 0
           WHERE m.is_active = 1
           GROUP BY m.id ORDER BY value DESC`
        )
        .all();
      const totalValue = rows.reduce((a, r) => a + r.value, 0);
      res.json({ success: true, data: { rows, totalValue } });
    } catch (err) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // GET /api/reports/expiry?from=&to=
  router.get('/expiry', requireModule('reports'), (req, res) => {
    try {
      const from = req.query.from || new Date().toISOString().slice(0, 10);
      const defaultTo = new Date();
      defaultTo.setMonth(defaultTo.getMonth() + 6);
      const to = req.query.to || defaultTo.toISOString().slice(0, 10);
      const rows = db
        .prepare(
          `SELECT s.batch_no, s.expiry_date, s.quantity, s.purchase_price,
                  m.name AS medicine_name, m.manufacturer, sp.name AS supplier_name
           FROM stock s
           JOIN medicines m ON m.id = s.medicine_id
           LEFT JOIN suppliers sp ON sp.id = s.supplier_id
           WHERE s.quantity > 0 AND s.expiry_date >= ? AND s.expiry_date <= ?
           ORDER BY s.expiry_date`
        )
        .all(from, to);
      res.json({ success: true, data: { from, to, rows } });
    } catch (err) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // GET /api/reports/profit?from=&to= — true profit per medicine (batch cost basis, returns deducted)
  router.get('/profit', requireModule('reports'), (req, res) => {
    try {
      const from = req.query.from || '1970-01-01';
      const to = req.query.to || '2999-12-31';
      const sold = db
        .prepare(
          `SELECT i.medicine_id, i.medicine_name, m.manufacturer,
                  SUM(i.quantity) AS qty, SUM(i.total) AS revenue,
                  SUM(i.quantity * COALESCE(st.purchase_price, 0)) AS cost
           FROM sale_items i
           JOIN sales s ON s.id = i.sale_id AND s.is_deleted = 0
           LEFT JOIN stock st ON st.id = i.stock_id
           LEFT JOIN medicines m ON m.id = i.medicine_id
           WHERE date(s.created_at) >= ? AND date(s.created_at) <= ?
           GROUP BY i.medicine_id`
        )
        .all(from, to);
      const returned = db
        .prepare(
          `SELECT ri.medicine_id, SUM(ri.quantity) AS qty, SUM(ri.total) AS refund,
                  SUM(ri.quantity * COALESCE(st.purchase_price, 0)) AS cost_back
           FROM sale_return_items ri
           JOIN sale_returns r ON r.id = ri.return_id
           LEFT JOIN stock st ON st.id = ri.stock_id
           WHERE date(r.created_at) >= ? AND date(r.created_at) <= ?
           GROUP BY ri.medicine_id`
        )
        .all(from, to);
      const retMap = new Map(returned.map((r) => [r.medicine_id, r]));
      const rows = sold
        .map((s) => {
          const r = retMap.get(s.medicine_id) || { qty: 0, refund: 0, cost_back: 0 };
          const revenue = Math.round((s.revenue - r.refund) * 100) / 100;
          const cost = Math.round((s.cost - r.cost_back) * 100) / 100;
          const profit = Math.round((revenue - cost) * 100) / 100;
          return {
            medicine_id: s.medicine_id, medicine_name: s.medicine_name, manufacturer: s.manufacturer,
            qty: s.qty - r.qty, revenue, cost, profit,
            margin: revenue > 0 ? Math.round((profit / revenue) * 1000) / 10 : 0
          };
        })
        .filter((r) => r.qty > 0 || r.revenue !== 0)
        .sort((a, b) => b.profit - a.profit);
      const totals = rows.reduce(
        (a, r) => ({ revenue: a.revenue + r.revenue, cost: a.cost + r.cost, profit: a.profit + r.profit }),
        { revenue: 0, cost: 0, profit: 0 }
      );
      totals.margin = totals.revenue > 0 ? Math.round((totals.profit / totals.revenue) * 1000) / 10 : 0;
      res.json({ success: true, data: { from, to, rows, totals } });
    } catch (err) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // GET /api/reports/dead-stock?days=60 — stocked medicines with no sales in N days
  router.get('/dead-stock', requireModule('reports'), (req, res) => {
    try {
      const days = Math.max(7, parseInt(req.query.days, 10) || 60);
      const rows = db
        .prepare(
          `SELECT * FROM (
             SELECT m.id, m.name, m.manufacturer, m.unit,
                    COALESCE((SELECT SUM(s.quantity) FROM stock s WHERE s.medicine_id = m.id), 0) AS stock_qty,
                    COALESCE((SELECT SUM(s.quantity * s.purchase_price) FROM stock s WHERE s.medicine_id = m.id), 0) AS stock_value,
                    (SELECT MAX(sa.created_at) FROM sale_items i
                     JOIN sales sa ON sa.id = i.sale_id AND sa.is_deleted = 0
                     WHERE i.medicine_id = m.id) AS last_sold
             FROM medicines m WHERE m.is_active = 1
           ) WHERE stock_qty > 0
             AND (last_sold IS NULL OR last_sold < datetime('now', 'localtime', ?))
           ORDER BY stock_value DESC`
        )
        .all(`-${days} days`);
      const totalValue = rows.reduce((a, r) => a + r.stock_value, 0);
      res.json({ success: true, data: { days, rows, totalValue } });
    } catch (err) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // GET /api/reports/supplier-purchases?supplier_id=&from=&to=
  router.get('/supplier-purchases', requireModule('reports'), (req, res) => {
    try {
      let where = 'WHERE 1=1';
      const params = [];
      if (req.query.supplier_id) { where += ' AND p.supplier_id = ?'; params.push(req.query.supplier_id); }
      if (req.query.from) { where += ' AND date(p.created_at) >= ?'; params.push(req.query.from); }
      if (req.query.to) { where += ' AND date(p.created_at) <= ?'; params.push(req.query.to); }
      const rows = db
        .prepare(
          `SELECT p.*, s.name AS supplier_name,
                  (SELECT COUNT(*) FROM purchase_items pi WHERE pi.purchase_id = p.id) AS item_count
           FROM purchases p JOIN suppliers s ON s.id = p.supplier_id ${where} ORDER BY p.id DESC`
        )
        .all(...params);
      const summary = rows.reduce(
        (a, r) => {
          a.count += 1;
          a.total += r.total_amount;
          if (r.status === 'received') a.received += r.total_amount;
          return a;
        },
        { count: 0, total: 0, received: 0 }
      );
      res.json({ success: true, data: { rows, summary } });
    } catch (err) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  return router;
};
