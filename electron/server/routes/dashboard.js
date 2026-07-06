const express = require('express');

// Dashboard is visible to every authenticated user; all numbers come from SQLite aggregates.
module.exports = function dashboardRoutes(db) {
  const router = express.Router();

  router.get('/overview', (req, res) => {
    try {
      const revenue = db
        .prepare(
          `SELECT
             COALESCE(SUM(CASE WHEN date(created_at) = date('now', 'localtime') THEN net_amount END), 0) AS today,
             COALESCE(SUM(CASE WHEN date(created_at) = date('now', 'localtime', '-1 day') THEN net_amount END), 0) AS yesterday,
             COALESCE(SUM(CASE WHEN strftime('%Y-%m', created_at) = strftime('%Y-%m', 'now', 'localtime') THEN net_amount END), 0) AS month
           FROM sales WHERE is_deleted = 0`
        )
        .get();

      const monthExpenses = db
        .prepare(
          `SELECT COALESCE(SUM(amount), 0) AS total FROM expenses
           WHERE is_deleted = 0 AND strftime('%Y-%m', expense_date) = strftime('%Y-%m', 'now', 'localtime')`
        )
        .get().total;

      const threshold = Number(db.prepare("SELECT value FROM settings WHERE key = 'low_stock_threshold'").get()?.value) || 10;

      const stockCounts = db
        .prepare(
          `SELECT
             SUM(CASE WHEN qty <= 0 THEN 1 ELSE 0 END) AS out_of_stock,
             SUM(CASE WHEN qty > 0 AND qty < threshold THEN 1 ELSE 0 END) AS low_stock
           FROM (
             SELECT COALESCE(m.low_stock_threshold, ?) AS threshold,
                    COALESCE((SELECT SUM(s.quantity) FROM stock s WHERE s.medicine_id = m.id), 0) AS qty
             FROM medicines m WHERE m.is_active = 1
           )`
        )
        .get(threshold);

      const pendingOrders = db
        .prepare("SELECT COUNT(*) AS c FROM sales_orders WHERE status IN ('draft', 'confirmed', 'processing')")
        .get().c;

      const attendance = db
        .prepare(
          `SELECT
             (SELECT COUNT(*) FROM workers WHERE status = 'active') AS total_workers,
             (SELECT COUNT(*) FROM attendance a JOIN workers w ON w.id = a.worker_id
              WHERE a.att_date = date('now', 'localtime') AND a.status IN ('present', 'half_day') AND w.status = 'active') AS present`
        )
        .get();

      const weeklySales = db
        .prepare(
          `SELECT date(created_at) AS day, COALESCE(SUM(net_amount), 0) AS total, COUNT(*) AS count
           FROM sales
           WHERE is_deleted = 0 AND date(created_at) >= date('now', 'localtime', '-6 days')
           GROUP BY day`
        )
        .all();

      const paymentBreakdown = db
        .prepare(
          `SELECT payment_method, COALESCE(SUM(net_amount), 0) AS total, COUNT(*) AS count
           FROM sales
           WHERE is_deleted = 0 AND strftime('%Y-%m', created_at) = strftime('%Y-%m', 'now', 'localtime')
           GROUP BY payment_method`
        )
        .all();

      const topMedicines = db
        .prepare(
          `SELECT i.medicine_name AS name, SUM(i.quantity) AS qty
           FROM sale_items i JOIN sales s ON s.id = i.sale_id AND s.is_deleted = 0
           WHERE strftime('%Y-%m', s.created_at) = strftime('%Y-%m', 'now', 'localtime')
           GROUP BY i.medicine_id ORDER BY qty DESC LIMIT 5`
        )
        .all();

      const alertLists = {
        outOfStock: db
          .prepare(
            `SELECT m.id, m.name FROM medicines m WHERE m.is_active = 1
             AND COALESCE((SELECT SUM(s.quantity) FROM stock s WHERE s.medicine_id = m.id), 0) <= 0
             ORDER BY m.name LIMIT 10`
          )
          .all(),
        lowStock: db
          .prepare(
            `SELECT * FROM (
               SELECT m.id, m.name, COALESCE(m.low_stock_threshold, ?) AS threshold,
                      COALESCE((SELECT SUM(s.quantity) FROM stock s WHERE s.medicine_id = m.id), 0) AS qty
               FROM medicines m WHERE m.is_active = 1
             ) WHERE qty > 0 AND qty < threshold ORDER BY qty ASC LIMIT 10`
          )
          .all(threshold),
        expiring7: db
          .prepare(
            `SELECT s.id, s.batch_no, s.expiry_date, s.quantity, m.name
             FROM stock s JOIN medicines m ON m.id = s.medicine_id
             WHERE s.quantity > 0 AND s.expiry_date >= date('now', 'localtime')
               AND s.expiry_date <= date('now', 'localtime', '+7 days')
             ORDER BY s.expiry_date LIMIT 10`
          )
          .all(),
        expiring30: db
          .prepare(
            `SELECT s.id, s.batch_no, s.expiry_date, s.quantity, m.name
             FROM stock s JOIN medicines m ON m.id = s.medicine_id
             WHERE s.quantity > 0 AND s.expiry_date > date('now', 'localtime', '+7 days')
               AND s.expiry_date <= date('now', 'localtime', '+30 days')
             ORDER BY s.expiry_date LIMIT 10`
          )
          .all()
      };

      const balances = db
        .prepare(
          `SELECT * FROM (
             SELECT c.id, c.name,
                    COALESCE((SELECT SUM(CASE WHEN t.type = 'credit' THEN t.amount ELSE -t.amount END)
                              FROM ledger_transactions t WHERE t.customer_id = c.id), 0) AS balance
             FROM customers c WHERE c.is_active = 1
           ) WHERE balance != 0`
        )
        .all();
      const topCredit = balances.filter((b) => b.balance > 0).sort((a, b) => b.balance - a.balance).slice(0, 5);
      const topDebt = balances.filter((b) => b.balance < 0).sort((a, b) => a.balance - b.balance).slice(0, 5);

      const recentSales = db
        .prepare('SELECT id, invoice_no, customer_name, net_amount, payment_method, created_at FROM sales WHERE is_deleted = 0 ORDER BY id DESC LIMIT 5')
        .all();

      const orderPipeline = {};
      db.prepare('SELECT status, COUNT(*) AS c FROM sales_orders GROUP BY status').all()
        .forEach((r) => { orderPipeline[r.status] = r.c; });

      const activityFeed = db
        .prepare('SELECT id, username, action, module, record_label, created_at FROM activity_logs ORDER BY id DESC LIMIT 8')
        .all();

      res.json({
        success: true,
        data: {
          kpis: {
            todayRevenue: revenue.today,
            yesterdayRevenue: revenue.yesterday,
            trendPercent: revenue.yesterday > 0
              ? Math.round(((revenue.today - revenue.yesterday) / revenue.yesterday) * 1000) / 10
              : null,
            monthSales: revenue.month,
            monthExpenses,
            netProfit: Math.round((revenue.month - monthExpenses) * 100) / 100,
            lowStockCount: (stockCounts.low_stock || 0) + (stockCounts.out_of_stock || 0),
            outOfStockCount: stockCounts.out_of_stock || 0,
            pendingOrders,
            attendance
          },
          weeklySales,
          paymentBreakdown,
          topMedicines,
          alerts: alertLists,
          balances: { topCredit, topDebt },
          recentSales,
          orderPipeline,
          activityFeed
        }
      });
    } catch (err) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // GET /api/dashboard/notifications — bell dropdown content + badge count
  router.get('/notifications', (req, res) => {
    try {
      const threshold = Number(db.prepare("SELECT value FROM settings WHERE key = 'low_stock_threshold'").get()?.value) || 10;
      const lowStock = db
        .prepare(
          `SELECT * FROM (
             SELECT m.id, m.name, COALESCE(m.low_stock_threshold, ?) AS threshold,
                    COALESCE((SELECT SUM(s.quantity) FROM stock s WHERE s.medicine_id = m.id), 0) AS qty
             FROM medicines m WHERE m.is_active = 1
           ) WHERE qty < threshold ORDER BY qty ASC LIMIT 15`
        )
        .all(threshold);
      const expiring = db
        .prepare(
          `SELECT s.id, s.batch_no, s.expiry_date, s.quantity, m.name
           FROM stock s JOIN medicines m ON m.id = s.medicine_id
           WHERE s.quantity > 0 AND s.expiry_date >= date('now', 'localtime')
             AND s.expiry_date <= date('now', 'localtime', '+30 days')
           ORDER BY s.expiry_date LIMIT 15`
        )
        .all();
      const pendingOrders = db
        .prepare(
          `SELECT id, order_no, customer_name, status, total_amount FROM sales_orders
           WHERE status IN ('draft', 'confirmed', 'processing') ORDER BY id DESC LIMIT 15`
        )
        .all();
      res.json({
        success: true,
        data: {
          count: lowStock.length + expiring.length + pendingOrders.length,
          lowStock, expiring, pendingOrders
        }
      });
    } catch (err) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  return router;
};
