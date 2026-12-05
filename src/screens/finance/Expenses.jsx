import { useMemo, useState } from "react";
import { hasFinancePermission } from "../../utils/authSession";
import { formatDateShort, formatINR, toIsoDateString, toMillis } from "../../utils/financeService";
import {
  SIMPLE_EXPENSE_CATEGORIES,
  SIMPLE_PAYMENT_METHODS,
  saveOperationalExpense,
  softDeleteOperationalExpense,
} from "../../utils/financeDashboardService";
import { uploadFinanceReceipt } from "../../utils/financeExport";
import { financeStyles } from "./financeStyles";
import { HorizontalBreakdownChart } from "./FinanceCharts";

const CATEGORY_COLORS = [
  "#4f46e5",
  "#0ea5e9",
  "#10b981",
  "#f59e0b",
  "#ef4444",
  "#8b5cf6",
  "#ec4899",
  "#14b8a6",
  "#64748b",
];

function ModalShell({ title, subtitle, onClose, children }) {
  return (
    <div style={financeStyles.modalOverlay} onClick={onClose}>
      <div style={{ ...financeStyles.modalBox, maxWidth: "640px" }} onClick={(event) => event.stopPropagation()}>
        <div style={{ display: "flex", justifyContent: "space-between", gap: "12px", marginBottom: "16px" }}>
          <div>
            <h3 style={financeStyles.cardTitle}>{title}</h3>
            {subtitle ? <p style={styles.modalSub}>{subtitle}</p> : null}
          </div>
          <button type="button" onClick={onClose} style={styles.closeBtn}>
            Close
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

export default function Expenses({
  db,
  shopId,
  actorContext,
  expensesList = [],
  terminals = [],
  bounds,
  terminalFilter = "all",
  onToast,
}) {
  const [search, setSearch] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("all");
  const [formOpen, setFormOpen] = useState(false);
  const [editingExpense, setEditingExpense] = useState(null);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [title, setTitle] = useState("");
  const [category, setCategory] = useState(SIMPLE_EXPENSE_CATEGORIES[0]);
  const [amount, setAmount] = useState("");
  const [description, setDescription] = useState("");
  const [expenseDate, setExpenseDate] = useState(() => toIsoDateString(bounds?.endMs || 0));
  const [paymentMethod, setPaymentMethod] = useState("Cash");
  const [terminalId, setTerminalId] = useState("legacy_counter");
  const [receiptUrl, setReceiptUrl] = useState("");
  const [receiptName, setReceiptName] = useState("");
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);

  const canManage = hasFinancePermission(actorContext, "submit_expense");
  const terminalOptions = terminals.length > 0
    ? terminals
    : [{ id: "legacy_counter", name: "Main Counter", code: "MAIN" }];

  const categories = useMemo(() => {
    const values = new Set(SIMPLE_EXPENSE_CATEGORIES);
    for (const expense of expensesList) {
      if (expense?.category && expense.category !== "Salary") values.add(expense.category);
    }
    return Array.from(values);
  }, [expensesList]);

  const filteredExpenses = useMemo(() => {
    const start = bounds?.startMs ?? 0;
    const end = bounds?.endMs ?? Number.MAX_SAFE_INTEGER;
    const query = search.trim().toLowerCase();
    return expensesList
      .filter((expense) => {
        if (!expense || expense.isDeleted || expense.category === "Salary") return false;
        const status = String(expense.status || "").toLowerCase();
        if (!["approved", "paid", "recorded"].includes(status)) return false;
        if (terminalFilter !== "all" && (expense.terminalId || "legacy_counter") !== terminalFilter) {
          return false;
        }
        const ms = toMillis(expense.expenseDate || expense.createdAtMs || expense.createdAt);
        if (!ms || ms < start || ms > end) return false;
        if (categoryFilter !== "all" && expense.category !== categoryFilter) return false;
        if (!query) return true;
        return [expense.title, expense.description, expense.category, expense.referenceNumber]
          .map((value) => String(value || "").toLowerCase())
          .some((value) => value.includes(query));
      })
      .sort(
        (a, b) =>
          toMillis(b.expenseDate || b.createdAtMs || b.createdAt) -
          toMillis(a.expenseDate || a.createdAtMs || a.createdAt)
      );
  }, [expensesList, bounds, terminalFilter, categoryFilter, search]);

  const summary = useMemo(() => {
    let total = 0;
    const byCategory = {};
    for (const expense of filteredExpenses) {
      const value = Number(expense.amount || 0);
      total += value;
      byCategory[expense.category || "Other Expenses"] =
        (byCategory[expense.category || "Other Expenses"] || 0) + value;
    }
    return {
      total,
      count: filteredExpenses.length,
      average: filteredExpenses.length > 0 ? total / filteredExpenses.length : 0,
      byCategory,
    };
  }, [filteredExpenses]);

  const categoryItems = Object.entries(summary.byCategory)
    .map(([label, value], index) => ({
      label,
      value,
      color: CATEGORY_COLORS[index % CATEGORY_COLORS.length],
    }))
    .sort((a, b) => b.value - a.value);

  const resetForm = () => {
    setEditingExpense(null);
    setTitle("");
    setCategory(SIMPLE_EXPENSE_CATEGORIES[0]);
    setAmount("");
    setDescription("");
    setExpenseDate(toIsoDateString(bounds?.endMs || 0));
    setPaymentMethod("Cash");
    setTerminalId(terminalFilter !== "all" ? terminalFilter : terminalOptions[0]?.id || "legacy_counter");
    setReceiptUrl("");
    setReceiptName("");
  };

  const openCreate = () => {
    resetForm();
    setFormOpen(true);
  };

  const openEdit = (expense) => {
    setEditingExpense(expense);
    setTitle(expense.title || expense.description || "");
    setCategory(expense.category || SIMPLE_EXPENSE_CATEGORIES[0]);
    setAmount(String(expense.amount || ""));
    setDescription(expense.description || "");
    setExpenseDate(expense.expenseDate || toIsoDateString(expense.createdAtMs || bounds?.endMs || 0));
    setPaymentMethod(expense.paymentMethod || "Cash");
    setTerminalId(expense.terminalId || terminalOptions[0]?.id || "legacy_counter");
    setReceiptUrl(expense.receiptUrl || "");
    setReceiptName(expense.receiptName || "");
    setFormOpen(true);
  };

  const handleUpload = async (event) => {
    const file = event.target.files?.[0];
    if (!file) return;
    try {
      setUploading(true);
      const result = await uploadFinanceReceipt(shopId, "expenses", file);
      setReceiptUrl(result.url);
      setReceiptName(result.name);
      onToast("Receipt uploaded.", "success");
    } catch (err) {
      onToast(err.message, "error");
    } finally {
      setUploading(false);
    }
  };

  const handleSave = async (event) => {
    event.preventDefault();
    const terminal = terminalOptions.find((item) => item.id === terminalId);
    try {
      setSaving(true);
      await saveOperationalExpense(
        db,
        shopId,
        {
          title,
          category,
          amount: Number(amount),
          description,
          expenseDate,
          paymentMethod,
          terminalId,
          terminalName: terminal?.name || "Main Counter",
          receiptUrl,
          receiptName,
        },
        actorContext,
        editingExpense?.id || null
      );
      setFormOpen(false);
      resetForm();
      onToast(editingExpense ? "Expense updated." : "Expense recorded.", "success");
    } catch (err) {
      onToast(err.message, "error");
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    try {
      setSaving(true);
      await softDeleteOperationalExpense(db, shopId, deleteTarget.id, actorContext);
      setDeleteTarget(null);
      onToast("Expense removed from finance reports.", "success");
    } catch (err) {
      onToast(err.message, "error");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div style={financeStyles.pageWrap}>
      <div style={financeStyles.sectionHeader}>
        <div>
          <h2 style={financeStyles.sectionTitle}>Expenses</h2>
          <p style={financeStyles.sectionSub}>
            Record operational business expenses. Salary is managed separately in Staff salary.
          </p>
        </div>
        {canManage && (
          <button type="button" onClick={openCreate} style={financeStyles.primaryBtn}>
            Add expense
          </button>
        )}
      </div>

      <div style={financeStyles.kpiGrid}>
        <div style={{ ...financeStyles.kpiCard, borderTop: "3px solid #f97316" }}>
          <span style={financeStyles.kpiLabel}>Total Expenses</span>
          <div style={financeStyles.kpiValue}>{formatINR(summary.total)}</div>
          <div style={financeStyles.kpiSub}>Selected period and terminal</div>
        </div>
        <div style={{ ...financeStyles.kpiCard, borderTop: "3px solid #0ea5e9" }}>
          <span style={financeStyles.kpiLabel}>Expense Records</span>
          <div style={financeStyles.kpiValue}>{summary.count}</div>
          <div style={financeStyles.kpiSub}>Valid recorded expenses</div>
        </div>
        <div style={{ ...financeStyles.kpiCard, borderTop: "3px solid #8b5cf6" }}>
          <span style={financeStyles.kpiLabel}>Average Expense</span>
          <div style={financeStyles.kpiValue}>{formatINR(summary.average)}</div>
          <div style={financeStyles.kpiSub}>Across filtered records</div>
        </div>
        <div style={{ ...financeStyles.kpiCard, borderTop: "3px solid #10b981" }}>
          <span style={financeStyles.kpiLabel}>Top Category</span>
          <div style={{ ...financeStyles.kpiValue, fontSize: "17px" }}>{categoryItems[0]?.label || "—"}</div>
          <div style={financeStyles.kpiSub}>
            {categoryItems[0] ? formatINR(categoryItems[0].value) : "No expenses recorded"}
          </div>
        </div>
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(320px, 1fr))", gap: "14px" }}>
        <div style={financeStyles.card}>
          <div style={financeStyles.cardHeader}>
            <div>
              <h3 style={financeStyles.cardTitle}>Category summary</h3>
              <span style={styles.cardCaption}>Selected date range and terminal</span>
            </div>
          </div>
          <HorizontalBreakdownChart items={categoryItems} emptyMessage="No expenses in this period" />
        </div>

        <div style={financeStyles.card}>
          <div style={financeStyles.cardHeader}>
            <div>
              <h3 style={financeStyles.cardTitle}>Expense list</h3>
              <span style={styles.cardCaption}>{filteredExpenses.length} records</span>
            </div>
            <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
              <input
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Search expenses"
                style={{ ...financeStyles.input, width: "190px" }}
              />
              <select
                value={categoryFilter}
                onChange={(event) => setCategoryFilter(event.target.value)}
                style={financeStyles.select}
              >
                <option value="all">All categories</option>
                {categories.map((item) => (
                  <option key={item} value={item}>
                    {item}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {filteredExpenses.length === 0 ? (
            <div style={styles.empty}>No expenses match the selected filters</div>
          ) : (
            <div style={financeStyles.tableWrap}>
              <table style={financeStyles.table}>
                <thead>
                  <tr>
                    <th style={financeStyles.th}>Expense</th>
                    <th style={financeStyles.th}>Category</th>
                    <th style={financeStyles.th}>Date</th>
                    <th style={{ ...financeStyles.th, textAlign: "right" }}>Amount</th>
                    <th style={financeStyles.th}>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredExpenses.map((expense) => (
                    <tr key={expense.id}>
                      <td style={financeStyles.td}>
                        <strong>{expense.title || expense.description || expense.category}</strong>
                        {expense.description && expense.title ? (
                          <div style={styles.tableSub}>{expense.description}</div>
                        ) : null}
                      </td>
                      <td style={financeStyles.td}>{expense.category}</td>
                      <td style={financeStyles.td}>
                        {formatDateShort(expense.expenseDate || expense.createdAtMs || expense.createdAt)}
                      </td>
                      <td style={{ ...financeStyles.td, textAlign: "right", fontWeight: 700 }}>
                        {formatINR(expense.amount)}
                      </td>
                      <td style={financeStyles.td}>
                        <div style={{ display: "flex", gap: "6px", flexWrap: "wrap" }}>
                          {expense.receiptUrl ? (
                            <a
                              href={expense.receiptUrl}
                              target="_blank"
                              rel="noreferrer"
                              style={styles.receiptLink}
                            >
                              Receipt
                            </a>
                          ) : null}
                          {canManage && (
                            <button type="button" onClick={() => openEdit(expense)} style={styles.smallBtn}>
                              Edit
                            </button>
                          )}
                          {canManage && (
                            <button
                              type="button"
                              onClick={() => setDeleteTarget(expense)}
                              style={styles.smallDangerBtn}
                            >
                              Delete
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>

      {formOpen && (
        <ModalShell
          title={editingExpense ? "Edit expense" : "Add expense"}
          subtitle="Approved expenses are included in the finance dashboard immediately."
          onClose={() => setFormOpen(false)}
        >
          <form onSubmit={handleSave}>
            <div style={financeStyles.formGrid2}>
              <div>
                <label style={financeStyles.fieldLabel}>Expense title</label>
                <input
                  value={title}
                  onChange={(event) => setTitle(event.target.value)}
                  style={financeStyles.input}
                  required
                />
              </div>
              <div>
                <label style={financeStyles.fieldLabel}>Category</label>
                <select
                  value={category}
                  onChange={(event) => setCategory(event.target.value)}
                  style={{ ...financeStyles.select, width: "100%" }}
                >
                  {categories.map((item) => (
                    <option key={item} value={item}>
                      {item}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label style={financeStyles.fieldLabel}>Amount</label>
                <input
                  type="number"
                  min="0.01"
                  step="0.01"
                  value={amount}
                  onChange={(event) => setAmount(event.target.value)}
                  style={financeStyles.input}
                  required
                />
              </div>
              <div>
                <label style={financeStyles.fieldLabel}>Expense date</label>
                <input
                  type="date"
                  value={expenseDate}
                  onChange={(event) => setExpenseDate(event.target.value)}
                  style={financeStyles.input}
                  required
                />
              </div>
              <div>
                <label style={financeStyles.fieldLabel}>Payment method</label>
                <select
                  value={paymentMethod}
                  onChange={(event) => setPaymentMethod(event.target.value)}
                  style={{ ...financeStyles.select, width: "100%" }}
                >
                  {SIMPLE_PAYMENT_METHODS.map((method) => (
                    <option key={method} value={method}>
                      {method}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label style={financeStyles.fieldLabel}>Terminal</label>
                <select
                  value={terminalId}
                  onChange={(event) => setTerminalId(event.target.value)}
                  style={{ ...financeStyles.select, width: "100%" }}
                >
                  {terminalOptions.map((terminal) => (
                    <option key={terminal.id} value={terminal.id}>
                      {terminal.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <div style={{ marginTop: "12px" }}>
              <label style={financeStyles.fieldLabel}>Description</label>
              <textarea
                value={description}
                onChange={(event) => setDescription(event.target.value)}
                rows={3}
                style={{ ...financeStyles.input, resize: "vertical" }}
              />
            </div>
            <div style={{ marginTop: "12px" }}>
              <label style={financeStyles.fieldLabel}>Receipt or bill attachment</label>
              <input type="file" accept="image/*,.pdf" onChange={handleUpload} style={financeStyles.input} />
              {uploading ? <div style={styles.uploadNote}>Uploading...</div> : null}
              {receiptName ? (
                <div style={styles.uploadNote}>
                  Attached: {receiptName}
                  {receiptUrl ? (
                    <a href={receiptUrl} target="_blank" rel="noreferrer" style={styles.inlineLink}>
                      View
                    </a>
                  ) : null}
                </div>
              ) : null}
            </div>
            <div style={{ display: "flex", justifyContent: "flex-end", gap: "8px", marginTop: "18px" }}>
              <button type="button" onClick={() => setFormOpen(false)} style={financeStyles.secondaryBtn}>
                Cancel
              </button>
              <button type="submit" disabled={saving || uploading} style={financeStyles.primaryBtn}>
                {saving ? "Saving..." : editingExpense ? "Update expense" : "Save expense"}
              </button>
            </div>
          </form>
        </ModalShell>
      )}

      {deleteTarget && (
        <div style={financeStyles.modalOverlay} onClick={() => setDeleteTarget(null)}>
          <div style={{ ...financeStyles.modalBox, maxWidth: "430px" }} onClick={(event) => event.stopPropagation()}>
            <h3 style={financeStyles.cardTitle}>Delete expense?</h3>
            <p style={{ color: "#475569", fontSize: "13px", lineHeight: 1.55 }}>
              <strong>{deleteTarget.title || deleteTarget.description || deleteTarget.category}</strong> for{" "}
              {formatINR(deleteTarget.amount)} will be removed from finance reports. The historical record is
              retained as deleted.
            </p>
            <div style={{ display: "flex", justifyContent: "flex-end", gap: "8px", marginTop: "18px" }}>
              <button type="button" onClick={() => setDeleteTarget(null)} style={financeStyles.secondaryBtn}>
                Cancel
              </button>
              <button type="button" onClick={handleDelete} disabled={saving} style={financeStyles.dangerBtn}>
                {saving ? "Deleting..." : "Delete expense"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

const styles = {
  cardCaption: {
    display: "block",
    marginTop: "3px",
    fontSize: "11.5px",
    color: "#64748b",
  },
  modalSub: {
    margin: "4px 0 0",
    color: "#64748b",
    fontSize: "12px",
  },
  closeBtn: {
    border: "none",
    background: "transparent",
    color: "#64748b",
    fontSize: "12px",
    fontWeight: 800,
    cursor: "pointer",
    padding: "4px",
  },
  tableSub: {
    marginTop: "2px",
    fontSize: "10.5px",
    color: "#94a3b8",
    fontWeight: 600,
  },
  smallBtn: {
    border: "1px solid #cbd5e1",
    backgroundColor: "#ffffff",
    color: "#334155",
    borderRadius: "8px",
    padding: "6px 9px",
    fontSize: "11.5px",
    fontWeight: 700,
    cursor: "pointer",
  },
  smallDangerBtn: {
    border: "1px solid #fecaca",
    backgroundColor: "#fef2f2",
    color: "#b91c1c",
    borderRadius: "8px",
    padding: "6px 9px",
    fontSize: "11.5px",
    fontWeight: 700,
    cursor: "pointer",
  },
  receiptLink: {
    color: "#4f46e5",
    fontSize: "11.5px",
    fontWeight: 800,
    textDecoration: "none",
    alignSelf: "center",
  },
  empty: {
    padding: "30px 16px",
    textAlign: "center",
    color: "#94a3b8",
    fontSize: "12.5px",
    border: "1px dashed #e2e8f0",
    borderRadius: "10px",
    backgroundColor: "#f8fafc",
  },
  uploadNote: {
    marginTop: "7px",
    color: "#64748b",
    fontSize: "11.5px",
  },
  inlineLink: {
    marginLeft: "8px",
    color: "#4f46e5",
    fontWeight: 800,
    textDecoration: "none",
  },
};
