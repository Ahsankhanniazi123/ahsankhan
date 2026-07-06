/**
 * Ledger conventions:
 *  - balance > 0  => customer has money with us (CR, green)
 *  - balance < 0  => customer owes us (DR, red)
 *  - 'credit' transactions increase balance, 'debit' transactions decrease it.
 */
function getCustomerBalance(db, customerId) {
  const row = db
    .prepare(
      `SELECT COALESCE(SUM(CASE WHEN type = 'credit' THEN amount ELSE -amount END), 0) AS balance
       FROM ledger_transactions WHERE customer_id = ?`
    )
    .get(customerId);
  return row.balance || 0;
}

function postLedgerTransaction(db, { customerId, type, amount, description, paymentMethod, referenceNo, note, saleId, createdBy }) {
  const balance = getCustomerBalance(db, customerId);
  const balanceAfter = type === 'credit' ? balance + amount : balance - amount;
  const info = db
    .prepare(
      `INSERT INTO ledger_transactions
         (customer_id, type, amount, description, payment_method, reference_no, note, balance_after, sale_id, created_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(customerId, type, amount, description || null, paymentMethod || null, referenceNo || null, note || null, balanceAfter, saleId || null, createdBy || null);
  return { id: info.lastInsertRowid, balanceAfter };
}

module.exports = { getCustomerBalance, postLedgerTransaction };
