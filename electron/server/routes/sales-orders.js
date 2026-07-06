const express = require('express');
const { requireModule } = require('../middleware/permissions');
const { logActivity } = require('../helpers/logger');
const { nextDocNumber } = require('../helpers/invoice-no');

const FLOW = ['draft', 'confirmed', 'processing', 'dispatched', 'delivered'];

module.exports = function salesOrdersRoutes(db) {
  const router = express.Router();

  const repOnly = (req) => req.user.role !== 'admin' && req.user.isSalesRep;

  function getOrder(id) {
    const order = db.prepare('SELECT * FROM sales_orders WHERE id = ?').get(id);
    if (!order) return null;
    order.items = db
      .prepare(
        `SELECT i.*, m.unit, m.pack_size,
                COALESCE((SELECT SUM(s.quantity) FROM stock s WHERE s.medicine_id = i.medicine_id), 0) AS available_stock
         FROM sales_order_items i JOIN medicines m ON m.id = i.medicine_id
         WHERE i.order_id = ? ORDER BY i.id`
      )
      .all(id);
    order.history = db.prepare('SELECT * FROM sales_order_history WHERE order_id = ? ORDER BY id').all(id);
    return order;
  }

  function validateItems(items) {
    if (!Array.isArray(items) || items.length === 0) return 'Add at least one medicine to the order';
    for (const it of items) {
      const med = db.prepare('SELECT id FROM medicines WHERE id = ? AND is_active = 1').get(it.medicine_id);
      if (!med) return `Medicine #${it.medicine_id} not found`;
      const qty = parseInt(it.quantity, 10);
      if (!qty || qty <= 0) return 'All quantities must be positive';
    }
    return null;
  }

  // GET /api/sales-orders?status=&rep=&city=&from=&to=&page= — reps see own orders only
  router.get('/', requireModule('sales_orders'), (req, res) => {
    try {
      const page = Math.max(1, parseInt(req.query.page, 10) || 1);
      const pageSize = Math.min(100, parseInt(req.query.pageSize, 10) || 20);
      let where = 'WHERE 1=1';
      const params = [];
      if (repOnly(req)) { where += ' AND o.created_by = ?'; params.push(req.user.username); }
      else if (req.query.rep) { where += ' AND o.created_by = ?'; params.push(req.query.rep); }
      if (req.query.status) { where += ' AND o.status = ?'; params.push(req.query.status); }
      if (req.query.city) { where += ' AND o.city LIKE ?'; params.push(`%${req.query.city}%`); }
      if (req.query.from) { where += ' AND date(o.created_at) >= ?'; params.push(req.query.from); }
      if (req.query.to) { where += ' AND date(o.created_at) <= ?'; params.push(req.query.to); }
      const total = db.prepare(`SELECT COUNT(*) AS c FROM sales_orders o ${where}`).get(...params).c;
      const rows = db
        .prepare(
          `SELECT o.*, (SELECT COUNT(*) FROM sales_order_items i WHERE i.order_id = o.id) AS item_count
           FROM sales_orders o ${where} ORDER BY o.id DESC LIMIT ? OFFSET ?`
        )
        .all(...params, pageSize, (page - 1) * pageSize);
      // Status counts for the tab strip (same rep scoping)
      let countWhere = repOnly(req) ? 'WHERE created_by = ?' : 'WHERE 1=1';
      const countParams = repOnly(req) ? [req.user.username] : [];
      const statusCounts = {};
      db.prepare(`SELECT status, COUNT(*) AS c FROM sales_orders ${countWhere} GROUP BY status`)
        .all(...countParams)
        .forEach((r) => { statusCounts[r.status] = r.c; });
      res.json({ success: true, data: { rows, total, page, pageSize, statusCounts } });
    } catch (err) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // GET /api/sales-orders/reps — distinct reps for admin filter
  router.get('/reps', requireModule('sales_orders'), (req, res) => {
    try {
      const rows = db.prepare('SELECT DISTINCT created_by FROM sales_orders ORDER BY created_by').all();
      res.json({ success: true, data: rows.map((r) => r.created_by) });
    } catch (err) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  router.get('/:id', requireModule('sales_orders'), (req, res) => {
    try {
      const order = getOrder(req.params.id);
      if (!order) return res.status(404).json({ success: false, error: 'Order not found' });
      if (repOnly(req) && order.created_by !== req.user.username) {
        return res.status(403).json({ success: false, error: 'You can only view your own orders' });
      }
      res.json({ success: true, data: order });
    } catch (err) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // POST /api/sales-orders — { customer_id?, customer_name, customer_phone, customer_address, city,
  //                            expected_delivery, notes, items, submit }
  router.post('/', requireModule('sales_orders', true), (req, res) => {
    try {
      const b = req.body || {};
      if (!b.customer_name || !String(b.customer_name).trim()) {
        return res.status(400).json({ success: false, error: 'Customer name is required' });
      }
      const itemError = validateItems(b.items);
      if (itemError) return res.status(400).json({ success: false, error: itemError });

      let total = 0;
      const lines = b.items.map((it) => {
        const med = db.prepare('SELECT * FROM medicines WHERE id = ?').get(it.medicine_id);
        const qty = parseInt(it.quantity, 10);
        const price = it.price != null && it.price !== '' ? Number(it.price) : med.trade_price;
        total += price * qty;
        return { med, qty, price };
      });
      total = Math.round(total * 100) / 100;

      const orderNo = nextDocNumber(db, { prefix: 'SO', table: 'sales_orders', column: 'order_no' });
      let orderId;
      const tx = db.transaction(() => {
        const info = db
          .prepare(
            `INSERT INTO sales_orders
               (order_no, customer_id, customer_name, customer_phone, customer_address, city, status, expected_delivery, notes, total_amount, created_by)
             VALUES (?, ?, ?, ?, ?, ?, 'draft', ?, ?, ?, ?)`
          )
          .run(orderNo, b.customer_id || null, String(b.customer_name).trim(), b.customer_phone || null,
               b.customer_address || null, b.city || null, b.expected_delivery || null, b.notes || null,
               total, req.user.username);
        orderId = info.lastInsertRowid;
        const insItem = db.prepare(
          'INSERT INTO sales_order_items (order_id, medicine_id, medicine_name, quantity, price, total) VALUES (?, ?, ?, ?, ?, ?)'
        );
        for (const { med, qty, price } of lines) {
          insItem.run(orderId, med.id, med.name, qty, price, Math.round(price * qty * 100) / 100);
        }
        db.prepare('INSERT INTO sales_order_history (order_id, status, note, changed_by) VALUES (?, ?, ?, ?)')
          .run(orderId, 'draft', b.submit ? 'Submitted for confirmation' : 'Order created as draft', req.user.username);
      });
      tx();
      logActivity(db, {
        username: req.user.username, action: 'SALES_ORDER_CREATED', module: 'sales_orders',
        recordId: orderId, recordLabel: `${orderNo} — ${b.customer_name} — ${total.toFixed(2)}`,
        newValue: { order_no: orderNo, customer: b.customer_name, total, items: b.items.length }
      });
      res.json({ success: true, data: getOrder(orderId) });
    } catch (err) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // PUT /api/sales-orders/:id — edit draft only (reps: own drafts)
  router.put('/:id', requireModule('sales_orders', true), (req, res) => {
    try {
      const order = db.prepare('SELECT * FROM sales_orders WHERE id = ?').get(req.params.id);
      if (!order) return res.status(404).json({ success: false, error: 'Order not found' });
      if (order.status !== 'draft') return res.status(400).json({ success: false, error: 'Only draft orders can be edited' });
      if (repOnly(req) && order.created_by !== req.user.username) {
        return res.status(403).json({ success: false, error: 'You can only edit your own orders' });
      }
      const b = req.body || {};
      const itemError = validateItems(b.items);
      if (itemError) return res.status(400).json({ success: false, error: itemError });
      let total = 0;
      const lines = b.items.map((it) => {
        const med = db.prepare('SELECT * FROM medicines WHERE id = ?').get(it.medicine_id);
        const qty = parseInt(it.quantity, 10);
        const price = it.price != null && it.price !== '' ? Number(it.price) : med.trade_price;
        total += price * qty;
        return { med, qty, price };
      });
      total = Math.round(total * 100) / 100;
      const tx = db.transaction(() => {
        db.prepare(
          `UPDATE sales_orders SET customer_name = ?, customer_phone = ?, customer_address = ?, city = ?,
             expected_delivery = ?, notes = ?, total_amount = ? WHERE id = ?`
        ).run(
          b.customer_name != null ? String(b.customer_name).trim() : order.customer_name,
          b.customer_phone ?? order.customer_phone, b.customer_address ?? order.customer_address,
          b.city ?? order.city, b.expected_delivery ?? order.expected_delivery, b.notes ?? order.notes,
          total, order.id
        );
        db.prepare('DELETE FROM sales_order_items WHERE order_id = ?').run(order.id);
        const insItem = db.prepare(
          'INSERT INTO sales_order_items (order_id, medicine_id, medicine_name, quantity, price, total) VALUES (?, ?, ?, ?, ?, ?)'
        );
        for (const { med, qty, price } of lines) {
          insItem.run(order.id, med.id, med.name, qty, price, Math.round(price * qty * 100) / 100);
        }
      });
      tx();
      logActivity(db, {
        username: req.user.username, action: 'SALES_ORDER_CREATED', module: 'sales_orders',
        recordId: order.id, recordLabel: `${order.order_no} updated`, oldValue: { total: order.total_amount }, newValue: { total }
      });
      res.json({ success: true, data: getOrder(order.id) });
    } catch (err) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // POST /api/sales-orders/:id/status — admin only; stock deducted at dispatched
  router.post('/:id/status', requireModule('sales_orders', true), (req, res) => {
    try {
      if (req.user.role !== 'admin') {
        return res.status(403).json({ success: false, error: 'Only admin can change order status' });
      }
      const order = db.prepare('SELECT * FROM sales_orders WHERE id = ?').get(req.params.id);
      if (!order) return res.status(404).json({ success: false, error: 'Order not found' });
      const { status, note } = req.body || {};
      if (status === 'cancelled') {
        if (['delivered', 'cancelled'].includes(order.status)) {
          return res.status(400).json({ success: false, error: `Cannot cancel a ${order.status} order` });
        }
      } else {
        const fromIdx = FLOW.indexOf(order.status);
        const toIdx = FLOW.indexOf(status);
        if (toIdx === -1 || toIdx !== fromIdx + 1) {
          return res.status(400).json({ success: false, error: `Cannot move from ${order.status} to ${status}` });
        }
      }

      const tx = db.transaction(() => {
        if (status === 'dispatched') {
          // Deduct stock FIFO — this is the point where inventory leaves the pharmacy
          const items = db.prepare('SELECT * FROM sales_order_items WHERE order_id = ?').all(order.id);
          const fifoBatches = db.prepare('SELECT * FROM stock WHERE medicine_id = ? AND quantity > 0 ORDER BY expiry_date ASC, id ASC');
          const decStock = db.prepare('UPDATE stock SET quantity = quantity - ? WHERE id = ?');
          for (const it of items) {
            const available = db.prepare('SELECT COALESCE(SUM(quantity), 0) AS q FROM stock WHERE medicine_id = ?').get(it.medicine_id).q;
            if (available < it.quantity) {
              throw new Error(`Insufficient stock for ${it.medicine_name} — only ${available} available`);
            }
            let remaining = it.quantity;
            for (const batch of fifoBatches.all(it.medicine_id)) {
              if (remaining <= 0) break;
              const take = Math.min(batch.quantity, remaining);
              decStock.run(take, batch.id);
              remaining -= take;
            }
          }
        }
        db.prepare('UPDATE sales_orders SET status = ? WHERE id = ?').run(status, order.id);
        db.prepare('INSERT INTO sales_order_history (order_id, status, note, changed_by) VALUES (?, ?, ?, ?)')
          .run(order.id, status, note || null, req.user.username);
      });
      tx();
      logActivity(db, {
        username: req.user.username, action: 'SALES_ORDER_STATUS_CHANGED', module: 'sales_orders',
        recordId: order.id, recordLabel: order.order_no,
        oldValue: { status: order.status }, newValue: { status, note: note || null }
      });
      res.json({ success: true, data: getOrder(order.id) });
    } catch (err) {
      const isStockError = /Insufficient stock/.test(err.message);
      res.status(isStockError ? 400 : 500).json({ success: false, error: err.message });
    }
  });

  return router;
};
