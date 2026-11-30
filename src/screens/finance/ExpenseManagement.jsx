import { useMemo, useState } from "react";
import {
  EXPENSE_CATEGORIES,
  EXPENSE_STATUS,
  PAYMENT_METHODS,
  formatDateShort,
  formatDateTime,
  formatINR,
  generateReferenceCode,
  getTimeframeBounds,
  isWithinTimeframe,
  recordExpensePayment,
  reviewExpenseRequest,
  submitExpenseRequest,
  toIsoDateString,
  toMillis,
} from "../../utils/financeService";
import { canApproveExpenseRecord, hasFinancePermission } from "../../utils/authSession";
import { uploadFinanceReceipt } from "../../utils/financeExport";
import { financeStyles, getBadgeColors } from "./financeStyles";

export default function ExpenseManagement({
  db,
  shopId,
  actorContext,
  expensesList = [],
  suppliersList = [],
  terminals = [],
  bankAccounts = [],
  timeframe = "this_month",
  startDate = "",
  endDate = "",
  terminalFilter = "all",
  highlightedEntityId = "",
  onToast,
}) {
  const canSubmit = hasFinancePermission(actorContext, "submit_expense");
  const canPay = hasFinancePermission(actorContext, "record_expense_payment");

  const [statusFilter, setStatusFilter] = useState("all");
  const [categoryFilter, setCategoryFilter] = useState("all");
  const [search, setSearch] = useState("");

  // Add Expense Modal
  const [addOpen, setAddOpen] = useState(false);
  const [category, setCategory] = useState(EXPENSE_CATEGORIES[0]);
  const [description, setDescription] = useState("");
  const [amount, setAmount] = useState("");
  const [expenseDate, setExpenseDate] = useState(() => toIsoDateString(Date.now()));
  const [paymentMethod, setPaymentMethod] = useState("Cash");
  const [bankAccountId, setBankAccountId] = useState("");
  const [vendorName, setVendorName] = useState("");
  const [terminalId, setTerminalId] = useState("legacy_counter");
  const [referenceNumber, setReferenceNumber] = useState("");
  const [receiptUrl, setReceiptUrl] = useState("");
  const [receiptName, setReceiptName] = useState("");
  const [autoApproveOwner, setAutoApproveOwner] = useState(false);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);

  // Review / Pay / History Modals
  const [reviewModalExp, setReviewModalExp] = useState(null);
  const [reviewNote, setReviewNote] = useState("");
  const [payModalExp, setPayModalExp] = useState(null);
  const [payMethod, setPayMethod] = useState("Cash");
  const [payBankId, setPayBankId] = useState("");
  const [payRef, setPayRef] = useState("");
  const [historyExp, setHistoryExp] = useState(null);

  const bounds = useMemo(() => getTimeframeBounds(timeframe, startDate, endDate), [timeframe, startDate, endDate]);

  const filteredExpenses = useMemo(() => {
    return expensesList
      .filter((exp) => {
        if (!exp || exp.status === EXPENSE_STATUS.REVERSED) return false;
        if (terminalFilter !== "all" && (exp.terminalId || "legacy_counter") !== terminalFilter) return false;
        const ms = toMillis(exp.expenseDate || exp.createdAtMs || exp.createdAt);
        if (!isWithinTimeframe(ms, bounds)) return false;
        if (statusFilter !== "all" && exp.status !== statusFilter) return false;
        if (categoryFilter !== "all" && exp.category !== categoryFilter) return false;
        if (search.trim()) {
          const q = search.trim().toLowerCase();
          return (
            String(exp.description || "").toLowerCase().includes(q) ||
            String(exp.vendorName || "").toLowerCase().includes(q) ||
            String(exp.category || "").toLowerCase().includes(q) ||
            String(exp.referenceNumber || "").toLowerCase().includes(q)
          );
        }
        return true;
      })
      .sort((a, b) => toMillis(b.expenseDate || b.createdAtMs || b.createdAt) - toMillis(a.expenseDate || a.createdAtMs || a.createdAt));
  }, [expensesList, terminalFilter, bounds, statusFilter, categoryFilter, search]);

  const summary = useMemo(() => {
    let pending = 0;
    let approved = 0;
    let paid = 0;
    let rejected = 0;
    for (const e of filteredExpenses) {
      const amt = Number(e.amount || 0);
      if (e.status === EXPENSE_STATUS.PENDING_APPROVAL) pending += amt;
      else if (e.status === EXPENSE_STATUS.APPROVED) approved += amt;
      else if (e.status === EXPENSE_STATUS.PAID) paid += amt;
      else if (e.status === EXPENSE_STATUS.REJECTED) rejected += amt;
    }
    return { pending, approved, paid, rejected, includedInReports: approved + paid };
  }, [filteredExpenses]);

  const openCreateModal = () => {
    setCategory(EXPENSE_CATEGORIES[0]);
    setDescription("");
    setAmount("");
    setExpenseDate(toIsoDateString(Date.now()));
    setPaymentMethod("Cash");
    setBankAccountId(bankAccounts[0]?.id || "");
    setVendorName("");
    setTerminalId(terminalFilter !== "all" ? terminalFilter : terminals[0]?.id || "legacy_counter");
    setReferenceNumber(generateReferenceCode("EXP"));
    setReceiptUrl("");
    setReceiptName("");
    setAutoApproveOwner(!actorContext?.isStaff);
    setAddOpen(true);
  };

  const handleUploadReceipt = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      setUploading(true);
      const res = await uploadFinanceReceipt(shopId, "expenses", file);
      setReceiptUrl(res.url);
      setReceiptName(res.name);
      onToast("Invoice / Receipt uploaded.", "success");
    } catch (err) {
      onToast(err.message, "error");
    } finally {
      setUploading(false);
    }
  };

  const handleSubmitExpense = async (e) => {
    e.preventDefault();
    try {
      setSaving(true);
      const termObj = terminals.find((t) => t.id === terminalId);
      await submitExpenseRequest(
        db,
        shopId,
        {
          category,
          description,
          amount: Number(amount),
          expenseDate,
          paymentMethod,
          bankAccountId: paymentMethod === "Cash" ? null : bankAccountId || null,
          vendorName,
          terminalId,
          terminalName: termObj?.name || "Main Counter",
          referenceNumber,
          receiptUrl,
          receiptName,
          autoApprove: !actorContext?.isStaff && autoApproveOwner,
        },
        actorContext
      );
      setAddOpen(false);
      onToast(
        !actorContext?.isStaff && autoApproveOwner
          ? "Expense recorded & approved."
          : "Expense request submitted for Finance Manager review.",
        "success"
      );
    } catch (err) {
      onToast(err.message, "error");
    } finally {
      setSaving(false);
    }
  };

  const handleReviewDecision = async (decision) => {
    if (!reviewModalExp) return;
    try {
      setSaving(true);
      await reviewExpenseRequest(db, shopId, reviewModalExp.id, decision, reviewNote, actorContext);
      setReviewModalExp(null);
      setReviewNote("");
      onToast(`Expense ${decision === "approve" ? "approved" : "rejected"}.`, "success");
    } catch (err) {
      onToast(err.message, "error");
    } finally {
      setSaving(false);
    }
  };

  const handlePaySubmit = async (e) => {
    e.preventDefault();
    if (!payModalExp) return;
    try {
      setSaving(true);
      await recordExpensePayment(
        db,
        shopId,
        payModalExp.id,
        {
          paymentMethod: payMethod,
          bankAccountId: payMethod === "Cash" ? null : payBankId || null,
          paymentReference: payRef,
        },
        actorContext
      );
      setPayModalExp(null);
      onToast("Expense payment recorded and financial ledger updated.", "success");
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
          <h2 style={financeStyles.sectionTitle}>🧾 Expense Management &amp; Approval Workflow</h2>
          <p style={financeStyles.sectionSub}>
            Request → Finance Manager Review → Approve/Reject → Payment Recording (unapproved expenses are excluded from reports)
          </p>
        </div>
        {canSubmit && (
          <button type="button" onClick={openCreateModal} style={financeStyles.primaryBtn}>
            + Add Expense Request
          </button>
        )}
      </div>

      {/* Summary Cards */}
      <div style={financeStyles.kpiGrid}>
        <div style={{ ...financeStyles.kpiCard, borderTop: "3px solid #f59e0b" }}>
          <span style={financeStyles.kpiLabel}>Pending Approval (Excluded)</span>
          <span style={financeStyles.kpiValue}>{formatINR(summary.pending)}</span>
          <span style={financeStyles.kpiSub}>Not included in P&amp;L until approved</span>
        </div>
        <div style={{ ...financeStyles.kpiCard, borderTop: "3px solid #0284c7" }}>
          <span style={financeStyles.kpiLabel}>Approved (Awaiting Payment)</span>
          <span style={financeStyles.kpiValue}>{formatINR(summary.approved)}</span>
          <span style={financeStyles.kpiSub}>Ready for Accountant payment</span>
        </div>
        <div style={{ ...financeStyles.kpiCard, borderTop: "3px solid #16a34a" }}>
          <span style={financeStyles.kpiLabel}>Paid Expenses</span>
          <span style={financeStyles.kpiValue}>{formatINR(summary.paid)}</span>
          <span style={financeStyles.kpiSub}>Settled &amp; deducted from Cash/Bank</span>
        </div>
        <div style={{ ...financeStyles.kpiCard, borderTop: "3px solid #4f46e5" }}>
          <span style={financeStyles.kpiLabel}>Total Approved in Reports</span>
          <span style={financeStyles.kpiValue}>{formatINR(summary.includedInReports)}</span>
          <span style={financeStyles.kpiSub}>Approved + Paid operating expenses</span>
        </div>
      </div>

      {/* Filters */}
      <div style={financeStyles.toolbar}>
        <div style={financeStyles.pillTabRow}>
          {[
            { id: "all", label: "All" },
            { id: EXPENSE_STATUS.PENDING_APPROVAL, label: "Pending Approval" },
            { id: EXPENSE_STATUS.APPROVED, label: "Approved" },
            { id: EXPENSE_STATUS.PAID, label: "Paid" },
            { id: EXPENSE_STATUS.REJECTED, label: "Rejected" },
          ].map((s) => (
            <button
              key={s.id}
              type="button"
              onClick={() => setStatusFilter(s.id)}
              style={{
                ...financeStyles.pillTab,
                backgroundColor: statusFilter === s.id ? "#ffffff" : "transparent",
                color: statusFilter === s.id ? "#0f172a" : "#64748b",
                boxShadow: statusFilter === s.id ? "0 1px 3px rgba(0,0,0,0.08)" : "none",
              }}
            >
              {s.label}
            </button>
          ))}
        </div>

        <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
          <select value={categoryFilter} onChange={(e) => setCategoryFilter(e.target.value)} style={financeStyles.select}>
            <option value="all">All Categories</option>
            {EXPENSE_CATEGORIES.map((c) => (
              <option key={c} value={c}>{c}</option>
            ))}
          </select>
          <input
            type="text"
            placeholder="Search vendor, ref, description..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            style={{ ...financeStyles.input, width: "220px" }}
          />
        </div>
      </div>

      {/* Expense Table */}
      <div style={financeStyles.card}>
        <div style={financeStyles.tableWrap}>
          <table style={financeStyles.table}>
            <thead>
              <tr>
                <th style={financeStyles.th}>Date / Ref</th>
                <th style={financeStyles.th}>Category &amp; Description</th>
                <th style={financeStyles.th}>Vendor / Terminal</th>
                <th style={financeStyles.th}>Requested By</th>
                <th style={{ ...financeStyles.th, textAlign: "right" }}>Amount</th>
                <th style={financeStyles.th}>Status</th>
                <th style={{ ...financeStyles.th, textAlign: "right" }}>Workflow Actions</th>
              </tr>
            </thead>
            <tbody>
              {filteredExpenses.length === 0 ? (
                <tr>
                  <td colSpan={7} style={{ ...financeStyles.td, textAlign: "center", padding: "36px", color: "#94a3b8" }}>
                    No expense records found for this filter.
                  </td>
                </tr>
              ) : (
                filteredExpenses.map((exp) => {
                  const badge = getBadgeColors(exp.status);
                  const approveCheck = canApproveExpenseRecord(actorContext, exp);
                  const isHighlighted = highlightedEntityId && highlightedEntityId === exp.id;
                  return (
                    <tr
                      key={exp.id}
                      style={{
                        backgroundColor: isHighlighted ? "#fffbeb" : "transparent",
                      }}
                    >
                      <td style={financeStyles.td}>
                        <div style={{ fontWeight: "700" }}>{formatDateShort(exp.expenseDate || exp.createdAtMs)}</div>
                        <div style={{ fontSize: "11px", color: "#64748b", fontFamily: "monospace" }}>
                          {exp.referenceNumber || exp.id.slice(-6).toUpperCase()}
                        </div>
                      </td>
                      <td style={financeStyles.td}>
                        <div style={{ fontWeight: "700", color: "#0f172a" }}>{exp.category}</div>
                        <div style={{ fontSize: "12px", color: "#475569" }}>{exp.description || "—"}</div>
                      </td>
                      <td style={financeStyles.td}>
                        <div style={{ fontWeight: "600" }}>{exp.vendorName || "—"}</div>
                        <div style={{ fontSize: "11px", color: "#64748b" }}>{exp.terminalName || "Main Counter"} • {exp.paymentMethod}</div>
                      </td>
                      <td style={financeStyles.td}>
                        <div style={{ fontWeight: "600" }}>{exp.requestedByName || "Staff"}</div>
                        <div style={{ fontSize: "11px", color: "#64748b", textTransform: "uppercase" }}>{exp.requestedByRole || ""}</div>
                      </td>
                      <td style={{ ...financeStyles.td, textAlign: "right", fontWeight: "800", color: "#0f172a" }}>
                        {formatINR(exp.amount)}
                      </td>
                      <td style={financeStyles.td}>
                        <span
                          style={{
                            padding: "3px 9px",
                            borderRadius: "999px",
                            fontSize: "11px",
                            fontWeight: "700",
                            backgroundColor: badge.bg,
                            color: badge.color,
                            border: `1px solid ${badge.border}`,
                            textTransform: "uppercase",
                          }}
                        >
                          {String(exp.status || "").replace(/_/g, " ")}
                        </span>
                      </td>
                      <td style={{ ...financeStyles.td, textAlign: "right", whiteSpace: "nowrap" }}>
                        <div style={{ display: "inline-flex", gap: "5px", alignItems: "center" }}>
                          {exp.receiptUrl && (
                            <a
                              href={exp.receiptUrl}
                              target="_blank"
                              rel="noreferrer"
                              style={{ ...financeStyles.secondaryBtn, padding: "4px 8px", fontSize: "11px", textDecoration: "none" }}
                            >
                              📎 Bill
                            </a>
                          )}
                          <button
                            type="button"
                            onClick={() => setHistoryExp(exp)}
                            style={{ ...financeStyles.secondaryBtn, padding: "4px 8px", fontSize: "11px" }}
                          >
                            🕒 Log
                          </button>
                          {exp.status === EXPENSE_STATUS.PENDING_APPROVAL && (
                            <button
                              type="button"
                              onClick={() => {
                                if (!approveCheck.allowed) {
                                  onToast(approveCheck.reason, "error");
                                  return;
                                }
                                setReviewModalExp(exp);
                                setReviewNote("");
                              }}
                              style={{
                                ...financeStyles.primaryBtn,
                                padding: "5px 10px",
                                fontSize: "11px",
                                opacity: approveCheck.allowed ? 1 : 0.5,
                              }}
                              title={approveCheck.allowed ? "Review & Approve/Reject" : approveCheck.reason}
                            >
                              ✓ Review
                            </button>
                          )}
                          {exp.status === EXPENSE_STATUS.APPROVED && canPay && (
                            <button
                              type="button"
                              onClick={() => {
                                setPayModalExp(exp);
                                setPayMethod(exp.paymentMethod || "Cash");
                                setPayBankId(exp.bankAccountId || bankAccounts[0]?.id || "");
                                setPayRef(generateReferenceCode("PAY"));
                              }}
                              style={{ ...financeStyles.successBtn, padding: "5px 10px", fontSize: "11px" }}
                            >
                              💵 Record Payment
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Add Expense Modal */}
      {addOpen && (
        <div style={financeStyles.modalOverlay} onClick={() => setAddOpen(false)}>
          <div style={financeStyles.modalBox} onClick={(e) => e.stopPropagation()}>
            <div style={financeStyles.cardHeader}>
              <h3 style={financeStyles.cardTitle}>➕ Submit Expense Request</h3>
              <button type="button" onClick={() => setAddOpen(false)} style={{ border: "none", background: "none", fontSize: "18px", cursor: "pointer" }}>✕</button>
            </div>
            <form onSubmit={handleSubmitExpense} style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
              <div style={financeStyles.formGrid2}>
                <div>
                  <label style={financeStyles.fieldLabel}>Expense Category *</label>
                  <select value={category} onChange={(e) => setCategory(e.target.value)} style={{ ...financeStyles.select, width: "100%" }}>
                    {EXPENSE_CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
                  </select>
                </div>
                <div>
                  <label style={financeStyles.fieldLabel}>Amount (₹) *</label>
                  <input type="number" step="0.01" min="0.01" required value={amount} onChange={(e) => setAmount(e.target.value)} style={financeStyles.input} />
                </div>
              </div>

              <div style={financeStyles.formGrid2}>
                <div>
                  <label style={financeStyles.fieldLabel}>Expense Date *</label>
                  <input type="date" required value={expenseDate} onChange={(e) => setExpenseDate(e.target.value)} style={financeStyles.input} />
                </div>
                <div>
                  <label style={financeStyles.fieldLabel}>Reference Number</label>
                  <input type="text" value={referenceNumber} onChange={(e) => setReferenceNumber(e.target.value)} style={financeStyles.input} />
                </div>
              </div>

              <div style={financeStyles.formGrid2}>
                <div>
                  <label style={financeStyles.fieldLabel}>Vendor / Supplier</label>
                  <input
                    type="text"
                    list="finance-vendors-list"
                    placeholder="Vendor or Payee name"
                    value={vendorName}
                    onChange={(e) => setVendorName(e.target.value)}
                    style={financeStyles.input}
                  />
                  <datalist id="finance-vendors-list">
                    {suppliersList.map((s) => <option key={s.supplierId} value={s.supplierName} />)}
                  </datalist>
                </div>
                <div>
                  <label style={financeStyles.fieldLabel}>Terminal</label>
                  <select value={terminalId} onChange={(e) => setTerminalId(e.target.value)} style={{ ...financeStyles.select, width: "100%" }}>
                    <option value="legacy_counter">Main Counter</option>
                    {terminals.map((t) => <option key={t.id} value={t.id}>{t.name} ({t.code})</option>)}
                  </select>
                </div>
              </div>

              <div style={financeStyles.formGrid2}>
                <div>
                  <label style={financeStyles.fieldLabel}>Preferred Payment Method</label>
                  <select value={paymentMethod} onChange={(e) => setPaymentMethod(e.target.value)} style={{ ...financeStyles.select, width: "100%" }}>
                    {PAYMENT_METHODS.filter((m) => m !== "Credit").map((m) => <option key={m} value={m}>{m}</option>)}
                  </select>
                </div>
                {paymentMethod !== "Cash" && bankAccounts.length > 0 && (
                  <div>
                    <label style={financeStyles.fieldLabel}>Bank Account</label>
                    <select value={bankAccountId} onChange={(e) => setBankAccountId(e.target.value)} style={{ ...financeStyles.select, width: "100%" }}>
                      {bankAccounts.map((b) => <option key={b.id} value={b.id}>{b.bankName}</option>)}
                    </select>
                  </div>
                )}
              </div>

              <div>
                <label style={financeStyles.fieldLabel}>Expense Description *</label>
                <input type="text" required placeholder="Purpose / bill details..." value={description} onChange={(e) => setDescription(e.target.value)} style={financeStyles.input} />
              </div>

              <div>
                <label style={financeStyles.fieldLabel}>Invoice / Receipt Upload</label>
                <input type="file" accept="image/*,application/pdf" onChange={handleUploadReceipt} disabled={uploading} />
                {receiptName && <div style={{ fontSize: "11.5px", color: "#15803d", marginTop: "4px" }}>Attached: {receiptName}</div>}
              </div>

              {!actorContext?.isStaff && (
                <label style={{ display: "flex", alignItems: "center", gap: "8px", fontSize: "12.5px", fontWeight: "700", color: "#334155" }}>
                  <input type="checkbox" checked={autoApproveOwner} onChange={(e) => setAutoApproveOwner(e.target.checked)} />
                  Approve immediately as Store Owner
                </label>
              )}

              <div style={{ display: "flex", justifyContent: "flex-end", gap: "10px", marginTop: "8px" }}>
                <button type="button" onClick={() => setAddOpen(false)} style={financeStyles.secondaryBtn}>Cancel</button>
                <button type="submit" disabled={saving || uploading} style={financeStyles.primaryBtn}>
                  {saving ? "Submitting..." : "Submit Expense"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Review Expense Modal */}
      {reviewModalExp && (
        <div style={financeStyles.modalOverlay} onClick={() => setReviewModalExp(null)}>
          <div style={{ ...financeStyles.modalBox, maxWidth: "460px" }} onClick={(e) => e.stopPropagation()}>
            <h3 style={financeStyles.cardTitle}>🔍 Review Expense Request</h3>
            <div style={{ margin: "12px 0", padding: "12px", backgroundColor: "#f8fafc", borderRadius: "10px", border: "1px solid #e2e8f0" }}>
              <div style={{ fontWeight: "800", fontSize: "16px", color: "#0f172a" }}>{formatINR(reviewModalExp.amount)}</div>
              <div style={{ fontSize: "13px", fontWeight: "700", marginTop: "4px" }}>{reviewModalExp.category} • {reviewModalExp.referenceNumber}</div>
              <div style={{ fontSize: "12px", color: "#475569", marginTop: "4px" }}>{reviewModalExp.description}</div>
              <div style={{ fontSize: "11.5px", color: "#64748b", marginTop: "4px" }}>
                Requested by: <strong>{reviewModalExp.requestedByName}</strong> ({reviewModalExp.requestedByRole})
              </div>
            </div>
            <label style={financeStyles.fieldLabel}>Review Note / Remarks</label>
            <textarea
              rows={3}
              value={reviewNote}
              onChange={(e) => setReviewNote(e.target.value)}
              placeholder="Optional approval note or rejection reason..."
              style={financeStyles.input}
            />
            <div style={{ display: "flex", justifyContent: "flex-end", gap: "8px", marginTop: "14px" }}>
              <button type="button" onClick={() => setReviewModalExp(null)} style={financeStyles.secondaryBtn}>Cancel</button>
              <button type="button" disabled={saving} onClick={() => handleReviewDecision("reject")} style={financeStyles.dangerBtn}>
                ✕ Reject
              </button>
              <button type="button" disabled={saving} onClick={() => handleReviewDecision("approve")} style={financeStyles.successBtn}>
                ✓ Approve
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Record Payment Modal */}
      {payModalExp && (
        <div style={financeStyles.modalOverlay} onClick={() => setPayModalExp(null)}>
          <div style={{ ...financeStyles.modalBox, maxWidth: "440px" }} onClick={(e) => e.stopPropagation()}>
            <h3 style={financeStyles.cardTitle}>💵 Record Expense Payment</h3>
            <p style={{ fontSize: "12.5px", color: "#64748b", margin: "6px 0 14px" }}>
              Settling approved expense <strong>{payModalExp.referenceNumber}</strong> for <strong>{formatINR(payModalExp.amount)}</strong>
            </p>
            <form onSubmit={handlePaySubmit} style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
              <div>
                <label style={financeStyles.fieldLabel}>Payment Method</label>
                <select value={payMethod} onChange={(e) => setPayMethod(e.target.value)} style={{ ...financeStyles.select, width: "100%" }}>
                  {PAYMENT_METHODS.filter((m) => m !== "Credit").map((m) => <option key={m} value={m}>{m}</option>)}
                </select>
              </div>
              {payMethod !== "Cash" && bankAccounts.length > 0 && (
                <div>
                  <label style={financeStyles.fieldLabel}>Paid From Bank Account</label>
                  <select value={payBankId} onChange={(e) => setPayBankId(e.target.value)} style={{ ...financeStyles.select, width: "100%" }}>
                    {bankAccounts.map((b) => <option key={b.id} value={b.id}>{b.bankName}</option>)}
                  </select>
                </div>
              )}
              <div>
                <label style={financeStyles.fieldLabel}>Payment Reference / UTR</label>
                <input type="text" value={payRef} onChange={(e) => setPayRef(e.target.value)} style={financeStyles.input} />
              </div>
              <div style={{ display: "flex", justifyContent: "flex-end", gap: "8px", marginTop: "6px" }}>
                <button type="button" onClick={() => setPayModalExp(null)} style={financeStyles.secondaryBtn}>Cancel</button>
                <button type="submit" disabled={saving} style={financeStyles.successBtn}>
                  {saving ? "Recording..." : "Confirm Payment"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Approval History Modal */}
      {historyExp && (
        <div style={financeStyles.modalOverlay} onClick={() => setHistoryExp(null)}>
          <div style={{ ...financeStyles.modalBox, maxWidth: "480px" }} onClick={(e) => e.stopPropagation()}>
            <div style={financeStyles.cardHeader}>
              <h3 style={financeStyles.cardTitle}>🕒 Approval Timeline — {historyExp.referenceNumber}</h3>
              <button type="button" onClick={() => setHistoryExp(null)} style={{ border: "none", background: "none", fontSize: "18px", cursor: "pointer" }}>✕</button>
            </div>
            <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
              {(historyExp.approvalHistory || []).map((step, i) => (
                <div key={i} style={{ padding: "10px 12px", borderRadius: "10px", backgroundColor: "#f8fafc", border: "1px solid #e2e8f0" }}>
                  <div style={{ display: "flex", justifyContent: "space-between", fontSize: "12px", fontWeight: "800", color: "#0f172a" }}>
                    <span style={{ textTransform: "uppercase" }}>{step.action}</span>
                    <span style={{ color: "#64748b", fontWeight: "600" }}>{formatDateTime(step.timestampMs)}</span>
                  </div>
                  <div style={{ fontSize: "12px", color: "#334155", marginTop: "3px" }}>
                    By: <strong>{step.actorName}</strong> ({step.actorRole})
                  </div>
                  {step.note && <div style={{ fontSize: "11.5px", color: "#64748b", marginTop: "2px" }}>{step.note}</div>}
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
