const express = require('express');
const { requireModule, requireAdmin } = require('../middleware/permissions');
const { logActivity } = require('../helpers/logger');
const { getCustomerBalance, postLedgerTransaction } = require('../helpers/ledger');

module.exports = function ledgerRoutes(db) {
  const router = express.Router();

  const BALANCE_SELECT = `COALESCE((SELECT SUM(CASE WHEN t.type = 'credit' THEN t.amount ELSE -t.amount END)
                                    FROM ledger_transactions t WHERE t.customer_id = c.id), 0) AS balance`;

  // GET /api/ledger/customers?q=&filter=all|credit|debit|zero&sort=name|balance
  router.get('/customers', requireModule('client_ledger'), (req, res) => {
    try {
      const q = (req.query.q || '').trim();
      const filter = req.query.filter || 'all';
      const sort = req.query.sort === 'balance' ? 'balance DESC' : 'c.name COLLATE NOCASE';
      let where = 'WHERE c.is_active = 1';
      const params = [];
      if (q) {
        where += ' AND (c.name LIKE ? OR c.phone LIKE ?)';
        params.push(`%${q}%`, `%${q}%`);
      }
      let outerWhere = '';
      if (filter === 'credit') outerWhere = 'WHERE balance > 0';
      else if (filter === 'debit') outerWhere = 'WHERE balance < 0';
      else if (filter === 'zero') outerWhere = 'WHERE balance = 0';
      const rows = db
        .prepare(
          `SELECT * FROM (
             SELECT c.id, c.name, c.phone, c.credit_limit, ${BALANCE_SELECT} FROM customers c ${where}
           ) ${outerWhere} ORDER BY ${sort === 'balance DESC' ? 'balance DESC' : 'name COLLATE NOCASE'}`
        )
        .all(...params);
      res.json({ success: true, data: rows });
    } catch (err) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // GET /api/ledger/balances — every customer with a non-zero balance
  router.get('/balances', requireModule('client_ledger'), (req, res) => {
    try {
      const rows = db
        .prepare(
          `SELECT * FROM (
             SELECT c.id, c.name, c.phone, c.credit_limit, ${BALANCE_SELECT} FROM customers c WHERE c.is_active = 1
           ) WHERE balance != 0 ORDER BY balance ASC`
        )
        .all();
      res.json({ success: true, data: rows });
    } catch (err) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // GET /api/ledger/:customerId/statement?from=&to=
  router.get('/:customerId/statement', requireModule('client_ledger'), (req, res) => {
    try {
      const customer = db
        .prepare(`SELECT c.*, ${BALANCE_SELECT} FROM customers c WHERE c.id = ? AND c.is_active = 1`)
        .get(req.params.customerId);
      if (!customer) return res.status(404).json({ success: false, error: 'Customer not found' });
      let where = 'WHERE customer_id = ?';
      const params = [customer.id];
      if (req.query.from) { where += ' AND date(created_at) >= ?'; params.push(req.query.from); }
      if (req.query.to) { where += ' AND date(created_at) <= ?'; params.push(req.query.to); }
      const rows = db.prepare(`SELECT * FROM ledger_transactions ${where} ORDER BY id ASC`).all(...params);
      const totals = rows.reduce(
        (acc, r) => {
          if (r.type === 'credit') acc.credits += r.amount;
          else acc.debits += r.amount;
          return acc;
        },
        { credits: 0, debits: 0 }
      );
      res.json({ success: true, data: { customer, rows, totals: { ...totals, net: totals.credits - totals.debits } } });
    } catch (err) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // POST /api/ledger/:customerId/credit — customer deposits money
  router.post('/:customerId/credit', requireModule('client_ledger', true), (req, res) => {
    try {
      const customer = db.prepare('SELECT * FROM customers WHERE id = ? AND is_active = 1').get(req.params.customerId);
      if (!customer) return res.status(404).json({ success: false, error: 'Customer not found' });
      const amount = Number(req.body?.amount);
      if (!amount || amount <= 0) return res.status(400).json({ success: false, error: 'Amount must be a positive number' });
      const { balanceAfter } = postLedgerTransaction(db, {
        customerId: customer.id, type: 'credit', amount,
        description: req.body.note || 'Credit added',
        paymentMethod: req.body.payment_method || 'cash',
        referenceNo: req.body.reference_no || null,
        note: req.body.note || null,
        createdBy: req.user.username
      });
      logActivity(db, {
        username: req.user.username, action: 'LEDGER_CREDIT', module: 'client_ledger',
        recordId: customer.id, recordLabel: `${customer.name} +${amount.toFixed(2)}`,
        newValue: { amount, balance_after: balanceAfter, method: req.body.payment_method || 'cash' }
      });
      res.json({ success: true, data: { balance: balanceAfter } });
    } catch (err) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // POST /api/ledger/:customerId/debit — manual debit
  router.post('/:customerId/debit', requireModule('client_ledger', true), (req, res) => {
    try {
      const customer = db.prepare('SELECT * FROM customers WHERE id = ? AND is_active = 1').get(req.params.customerId);
      if (!customer) return res.status(404).json({ success: false, error: 'Customer not found' });
      const amount = Number(req.body?.amount);
      if (!amount || amount <= 0) return res.status(400).json({ success: false, error: 'Amount must be a positive number' });
      const { balanceAfter } = postLedgerTransaction(db, {
        customerId: customer.id, type: 'debit', amount,
        description: req.body.note || 'Manual debit',
        note: req.body.note || null,
        createdBy: req.user.username
      });
      logActivity(db, {
        username: req.user.username, action: 'LEDGER_DEBIT', module: 'client_ledger',
        recordId: customer.id, recordLabel: `${customer.name} -${amount.toFixed(2)}`,
        newValue: { amount, balance_after: balanceAfter }
      });
      res.json({ success: true, data: { balance: balanceAfter } });
    } catch (err) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // PUT /api/ledger/:customerId/credit-limit — admin only
  router.put('/:customerId/credit-limit', requireAdmin, (req, res) => {
    try {
      const customer = db.prepare('SELECT * FROM customers WHERE id = ? AND is_active = 1').get(req.params.customerId);
      if (!customer) return res.status(404).json({ success: false, error: 'Customer not found' });
      const limit = Number(req.body?.credit_limit);
      if (Number.isNaN(limit) || limit < 0) {
        return res.status(400).json({ success: false, error: 'Credit limit must be zero or a positive number' });
      }
      db.prepare('UPDATE customers SET credit_limit = ? WHERE id = ?').run(limit, customer.id);
      logActivity(db, {
        username: req.user.username, action: 'CUSTOMER_UPDATED', module: 'client_ledger',
        recordId: customer.id, recordLabel: `${customer.name} credit limit`,
        oldValue: { credit_limit: customer.credit_limit }, newValue: { credit_limit: limit }
      });
      res.json({ success: true, data: null });
    } catch (err) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // GET /api/ledger/:customerId/balance — live balance for POS
  router.get('/:customerId/balance', requireModule('client_ledger'), (req, res) => {
    try {
      res.json({ success: true, data: { balance: getCustomerBalance(db, req.params.customerId) } });
    } catch (err) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  return router;
};
