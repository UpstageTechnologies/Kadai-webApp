import { useMemo, useState } from "react";
import {
  PAYMENT_METHODS,
  SUPPLIER_PAYMENT_STATUS,
  approveAndExecuteSupplierPayment,
  formatDateShort,
  formatINR,
  generateReferenceCode,
  requestOrPaySupplierBill,
} from "../../utils/financeService";
import { hasFinancePermission } from "../../utils/authSession";
import { financeStyles, getBadgeColors } from "./financeStyles";

export default function PurchaseSupplierFinance({
  db,
  shopId,
  actorContext,
  deduplicatedPurchases = [],
  suppliers = [],
  supplierPayments = [],
  bankAccounts = [],
  highlightedEntityId = "",
  onToast,
}) {
  const canManage = hasFinancePermission(actorContext, "manage_purchases_suppliers");
  const canApprove = hasFinancePermission(actorContext, "approve_supplier_payment");

  const [subTab, setSubTab] = useState("invoices"); // "invoices" | "suppliers" | "approvals"
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");

  // Payment Modal
  const [payModalBill, setPayModalBill] = useState(null);
  const [payAmount, setPayAmount] = useState("");
  const [payMethod, setPayMethod] = useState("Bank Transfer");
  const [payBankId, setPayBankId] = useState("");
  const [payRef, setPayRef] = useState("");
  const [payNotes, setPayNotes] = useState("");
  const [directPay, setDirectPay] = useState(true);
  const [saving, setSaving] = useState(false);

  const summary = useMemo(() => {
    let totalPurchase = 0;
    let totalPaid = 0;
    let totalPending = 0;
    for (const p of deduplicatedPurchases) {
      totalPurchase += p.totalAmount;
      totalPaid += p.paidAmount;
      totalPending += p.pendingAmount;
    }
    const pendingApprovals = supplierPayments.filter((sp) => sp.status === SUPPLIER_PAYMENT_STATUS.PENDING_APPROVAL).length;
    return { totalPurchase, totalPaid, totalPending, pendingApprovals };
  }, [deduplicatedPurchases, supplierPayments]);

  const filteredPurchases = useMemo(() => {
    return deduplicatedPurchases.filter((p) => {
      if (statusFilter !== "all" && p.paymentStatus !== statusFilter) return false;
      if (search.trim()) {
        const q = search.trim().toLowerCase();
        return (
          p.billNo.toLowerCase().includes(q) ||
          p.supplierName.toLowerCase().includes(q) ||
          p.itemName.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [deduplicatedPurchases, statusFilter, search]);

  const filteredSuppliers = useMemo(() => {
    if (!search.trim()) return suppliers;
    const q = search.trim().toLowerCase();
    return suppliers.filter((s) => s.supplierName.toLowerCase().includes(q));
  }, [suppliers, search]);

  const openPayModal = (bill) => {
    setPayModalBill(bill);
    setPayAmount(String(bill.pendingAmount || ""));
    setPayMethod("Bank Transfer");
    setPayBankId(bankAccounts[0]?.id || "");
    setPayRef(generateReferenceCode("SUPPAY"));
    setPayNotes("");
    setDirectPay(canApprove);
  };

  const handleSubmitPayment = async (e) => {
    e.preventDefault();
    if (!payModalBill) return;
    try {
      setSaving(true);
      await requestOrPaySupplierBill(
        db,
        shopId,
        {
          purchaseId: payModalBill.id,
          supplierName: payModalBill.supplierName,
          billNo: payModalBill.billNo,
          amount: Number(payAmount),
          paymentMethod: payMethod,
          bankAccountId: payMethod === "Cash" ? null : payBankId || null,
          referenceNumber: payRef,
          notes: payNotes,
          directPay,
        },
        actorContext
      );
      setPayModalBill(null);
      onToast(
        directPay && canApprove
          ? "Supplier payment recorded & purchase balance updated."
          : "Supplier payment submitted for Finance Manager approval.",
        "success"
      );
    } catch (err) {
      onToast(err.message, "error");
    } finally {
      setSaving(false);
    }
  };

  const handleApproveReject = async (paymentId, decision) => {
    try {
      setSaving(true);
      await approveAndExecuteSupplierPayment(db, shopId, paymentId, decision, actorContext);
      onToast(`Supplier payment ${decision === "approve" ? "approved & recorded" : "rejected"}.`, "success");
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
          <h2 style={financeStyles.sectionTitle}>🚚 Purchase &amp; Supplier Finance</h2>
          <p style={financeStyles.sectionSub}>
            Integrated with Store Purchases (deduplicated against invoices), partial payments, due dates &amp; approval queue
          </p>
        </div>
      </div>

      {/* KPIs */}
      <div style={financeStyles.kpiGrid}>
        <div style={{ ...financeStyles.kpiCard, borderTop: "3px solid #4f46e5" }}>
          <span style={financeStyles.kpiLabel}>Total Purchase Amount</span>
          <span style={financeStyles.kpiValue}>{formatINR(summary.totalPurchase)}</span>
          <span style={financeStyles.kpiSub}>{deduplicatedPurchases.length} unique purchase invoice(s)</span>
        </div>
        <div style={{ ...financeStyles.kpiCard, borderTop: "3px solid #16a34a" }}>
          <span style={financeStyles.kpiLabel}>Paid Purchase Amount</span>
          <span style={financeStyles.kpiValue}>{formatINR(summary.totalPaid)}</span>
          <span style={financeStyles.kpiSub}>Settled across suppliers</span>
        </div>
        <div style={{ ...financeStyles.kpiCard, borderTop: "3px solid #dc2626" }}>
          <span style={financeStyles.kpiLabel}>Pending Supplier Payments</span>
          <span style={financeStyles.kpiValue}>{formatINR(summary.totalPending)}</span>
          <span style={financeStyles.kpiSub}>Accounts Payable balance</span>
        </div>
        <div style={{ ...financeStyles.kpiCard, borderTop: "3px solid #f59e0b" }}>
          <span style={financeStyles.kpiLabel}>Payment Approval Queue</span>
          <span style={financeStyles.kpiValue}>{summary.pendingApprovals}</span>
          <span style={financeStyles.kpiSub}>Awaiting Finance Manager review</span>
        </div>
      </div>

      {/* Toolbar */}
      <div style={financeStyles.toolbar}>
        <div style={financeStyles.pillTabRow}>
          {[
            { id: "invoices", label: "Purchase Invoices" },
            { id: "suppliers", label: `Suppliers (${suppliers.length})` },
            { id: "approvals", label: `Payment History & Approvals (${supplierPayments.length})` },
          ].map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setSubTab(t.id)}
              style={{
                ...financeStyles.pillTab,
                backgroundColor: subTab === t.id ? "#ffffff" : "transparent",
                color: subTab === t.id ? "#0f172a" : "#64748b",
                boxShadow: subTab === t.id ? "0 1px 3px rgba(0,0,0,0.08)" : "none",
              }}
            >
              {t.label}
            </button>
          ))}
        </div>

        <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
          {subTab === "invoices" && (
            <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} style={financeStyles.select}>
              <option value="all">All Statuses</option>
              <option value="pending">Pending</option>
              <option value="partial">Partial</option>
              <option value="paid">Paid</option>
            </select>
          )}
          <input
            type="text"
            placeholder="Search supplier, bill #, item..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            style={{ ...financeStyles.input, width: "220px" }}
          />
        </div>
      </div>

      {/* Purchase Invoices */}
      {subTab === "invoices" && (
        <div style={financeStyles.card}>
          <div style={financeStyles.tableWrap}>
            <table style={financeStyles.table}>
              <thead>
                <tr>
                  <th style={financeStyles.th}>Date / Bill #</th>
                  <th style={financeStyles.th}>Supplier</th>
                  <th style={financeStyles.th}>Item &amp; Qty</th>
                  <th style={financeStyles.th}>Due Date</th>
                  <th style={{ ...financeStyles.th, textAlign: "right" }}>Total</th>
                  <th style={{ ...financeStyles.th, textAlign: "right" }}>Paid</th>
                  <th style={{ ...financeStyles.th, textAlign: "right" }}>Pending</th>
                  <th style={financeStyles.th}>Status</th>
                  <th style={{ ...financeStyles.th, textAlign: "right" }}>Action</th>
                </tr>
              </thead>
              <tbody>
                {filteredPurchases.length === 0 ? (
                  <tr>
                    <td colSpan={9} style={{ ...financeStyles.td, textAlign: "center", padding: "36px", color: "#94a3b8" }}>
                      No purchase invoices match this filter.
                    </td>
                  </tr>
                ) : (
                  filteredPurchases.map((p) => {
                    const badge = getBadgeColors(p.paymentStatus);
                    return (
                      <tr key={p.id}>
                        <td style={financeStyles.td}>
                          <div style={{ fontWeight: "700" }}>{formatDateShort(p.createdAtMs || p.purchaseDate)}</div>
                          <div style={{ fontSize: "11px", color: "#64748b", fontFamily: "monospace" }}>{p.billNo}</div>
                        </td>
                        <td style={{ ...financeStyles.td, fontWeight: "700" }}>{p.supplierName}</td>
                        <td style={financeStyles.td}>
                          <div>{p.itemName}</div>
                          <div style={{ fontSize: "11px", color: "#64748b" }}>{p.qty} {p.unit} • {p.terminalName}</div>
                        </td>
                        <td style={financeStyles.td}>{p.dueDate ? formatDateShort(p.dueDate) : "—"}</td>
                        <td style={{ ...financeStyles.td, textAlign: "right", fontWeight: "700" }}>{formatINR(p.totalAmount)}</td>
                        <td style={{ ...financeStyles.td, textAlign: "right", color: "#15803d", fontWeight: "700" }}>{formatINR(p.paidAmount)}</td>
                        <td style={{ ...financeStyles.td, textAlign: "right", color: p.pendingAmount > 0 ? "#dc2626" : "#64748b", fontWeight: "800" }}>
                          {formatINR(p.pendingAmount)}
                        </td>
                        <td style={financeStyles.td}>
                          <span style={{ padding: "3px 8px", borderRadius: "999px", fontSize: "11px", fontWeight: "700", backgroundColor: badge.bg, color: badge.color, border: `1px solid ${badge.border}`, textTransform: "uppercase" }}>
                            {p.paymentStatus}
                          </span>
                        </td>
                        <td style={{ ...financeStyles.td, textAlign: "right" }}>
                          {p.pendingAmount > 0.01 && canManage && !p.isLegacyInvoice ? (
                            <button type="button" onClick={() => openPayModal(p)} style={{ ...financeStyles.primaryBtn, padding: "5px 10px", fontSize: "11.5px" }}>
                              💳 Pay / Partial
                            </button>
                          ) : (
                            <span style={{ fontSize: "11px", color: "#94a3b8" }}>
                              {p.isLegacyInvoice ? "Legacy" : "Settled"}
                            </span>
                          )}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Suppliers Summary */}
      {subTab === "suppliers" && (
        <div style={financeStyles.card}>
          <div style={financeStyles.tableWrap}>
            <table style={financeStyles.table}>
              <thead>
                <tr>
                  <th style={financeStyles.th}>Supplier Name</th>
                  <th style={{ ...financeStyles.th, textAlign: "right" }}>Bills</th>
                  <th style={{ ...financeStyles.th, textAlign: "right" }}>Total Purchased</th>
                  <th style={{ ...financeStyles.th, textAlign: "right" }}>Total Paid</th>
                  <th style={{ ...financeStyles.th, textAlign: "right" }}>Outstanding Balance</th>
                  <th style={financeStyles.th}>Nearest Due Date</th>
                </tr>
              </thead>
              <tbody>
                {filteredSuppliers.length === 0 ? (
                  <tr>
                    <td colSpan={6} style={{ ...financeStyles.td, textAlign: "center", padding: "36px", color: "#94a3b8" }}>
                      No supplier records found.
                    </td>
                  </tr>
                ) : (
                  filteredSuppliers.map((s) => (
                    <tr key={s.supplierId}>
                      <td style={{ ...financeStyles.td, fontWeight: "700" }}>{s.supplierName}</td>
                      <td style={{ ...financeStyles.td, textAlign: "right" }}>{s.billCount}</td>
                      <td style={{ ...financeStyles.td, textAlign: "right" }}>{formatINR(s.totalPurchased)}</td>
                      <td style={{ ...financeStyles.td, textAlign: "right", color: "#15803d", fontWeight: "700" }}>{formatINR(s.totalPaid)}</td>
                      <td style={{ ...financeStyles.td, textAlign: "right", color: s.outstandingBalance > 0 ? "#dc2626" : "#15803d", fontWeight: "800" }}>
                        {formatINR(s.outstandingBalance)}
                      </td>
                      <td style={financeStyles.td}>{s.nearestDueDate ? formatDateShort(s.nearestDueDate) : "—"}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Supplier Payment History & Approvals */}
      {subTab === "approvals" && (
        <div style={financeStyles.card}>
          <div style={financeStyles.tableWrap}>
            <table style={financeStyles.table}>
              <thead>
                <tr>
                  <th style={financeStyles.th}>Date / Ref</th>
                  <th style={financeStyles.th}>Supplier / Bill #</th>
                  <th style={financeStyles.th}>Method</th>
                  <th style={{ ...financeStyles.th, textAlign: "right" }}>Amount</th>
                  <th style={financeStyles.th}>Requested / Approved By</th>
                  <th style={financeStyles.th}>Status</th>
                  <th style={{ ...financeStyles.th, textAlign: "right" }}>Action</th>
                </tr>
              </thead>
              <tbody>
                {supplierPayments.length === 0 ? (
                  <tr>
                    <td colSpan={7} style={{ ...financeStyles.td, textAlign: "center", padding: "36px", color: "#94a3b8" }}>
                      No supplier payments recorded yet.
                    </td>
                  </tr>
                ) : (
                  supplierPayments.map((sp) => {
                    const badge = getBadgeColors(sp.status);
                    const isHighlighted = highlightedEntityId && highlightedEntityId === sp.id;
                    return (
                      <tr key={sp.id} style={{ backgroundColor: isHighlighted ? "#fffbeb" : "transparent" }}>
                        <td style={financeStyles.td}>
                          <div style={{ fontWeight: "700" }}>{formatDateShort(sp.createdAtMs || sp.createdAt)}</div>
                          <div style={{ fontSize: "11px", color: "#64748b", fontFamily: "monospace" }}>{sp.referenceNumber}</div>
                        </td>
                        <td style={financeStyles.td}>
                          <div style={{ fontWeight: "700" }}>{sp.supplierName}</div>
                          <div style={{ fontSize: "11px", color: "#64748b" }}>Bill: {sp.billNo || "—"}</div>
                        </td>
                        <td style={financeStyles.td}>{sp.paymentMethod}</td>
                        <td style={{ ...financeStyles.td, textAlign: "right", fontWeight: "800" }}>{formatINR(sp.amount)}</td>
                        <td style={financeStyles.td}>
                          <div>Req: {sp.requestedByName || "—"}</div>
                          {sp.approvedByName && <div style={{ fontSize: "11px", color: "#64748b" }}>App: {sp.approvedByName}</div>}
                        </td>
                        <td style={financeStyles.td}>
                          <span style={{ padding: "3px 8px", borderRadius: "999px", fontSize: "11px", fontWeight: "700", backgroundColor: badge.bg, color: badge.color, border: `1px solid ${badge.border}`, textTransform: "uppercase" }}>
                            {String(sp.status || "").replace(/_/g, " ")}
                          </span>
                        </td>
                        <td style={{ ...financeStyles.td, textAlign: "right" }}>
                          {sp.status === SUPPLIER_PAYMENT_STATUS.PENDING_APPROVAL && canApprove ? (
                            <div style={{ display: "inline-flex", gap: "6px" }}>
                              <button type="button" disabled={saving} onClick={() => handleApproveReject(sp.id, "approve")} style={financeStyles.successBtn}>
                                ✓ Approve &amp; Pay
                              </button>
                              <button type="button" disabled={saving} onClick={() => handleApproveReject(sp.id, "reject")} style={financeStyles.dangerBtn}>
                                ✕ Reject
                              </button>
                            </div>
                          ) : (
                            <span style={{ fontSize: "11px", color: "#94a3b8" }}>—</span>
                          )}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Supplier Partial/Full Payment Modal */}
      {payModalBill && (
        <div style={financeStyles.modalOverlay} onClick={() => setPayModalBill(null)}>
          <div style={{ ...financeStyles.modalBox, maxWidth: "460px" }} onClick={(e) => e.stopPropagation()}>
            <h3 style={financeStyles.cardTitle}>💳 Supplier Payment — {payModalBill.billNo}</h3>
            <p style={{ fontSize: "12.5px", color: "#64748b", margin: "6px 0 14px" }}>
              Supplier: <strong>{payModalBill.supplierName}</strong> • Pending: <strong style={{ color: "#dc2626" }}>{formatINR(payModalBill.pendingAmount)}</strong>
            </p>
            <form onSubmit={handleSubmitPayment} style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
              <div>
                <label style={financeStyles.fieldLabel}>Payment Amount (₹) *</label>
                <input
                  type="number"
                  step="0.01"
                  min="0.01"
                  max={payModalBill.pendingAmount}
                  required
                  value={payAmount}
                  onChange={(e) => setPayAmount(e.target.value)}
                  style={financeStyles.input}
                />
              </div>
              <div style={financeStyles.formGrid2}>
                <div>
                  <label style={financeStyles.fieldLabel}>Method</label>
                  <select value={payMethod} onChange={(e) => setPayMethod(e.target.value)} style={{ ...financeStyles.select, width: "100%" }}>
                    {PAYMENT_METHODS.filter((m) => m !== "Credit").map((m) => <option key={m} value={m}>{m}</option>)}
                  </select>
                </div>
                <div>
                  <label style={financeStyles.fieldLabel}>Reference / UTR</label>
                  <input type="text" value={payRef} onChange={(e) => setPayRef(e.target.value)} style={financeStyles.input} />
                </div>
              </div>
              {payMethod !== "Cash" && bankAccounts.length > 0 && (
                <div>
                  <label style={financeStyles.fieldLabel}>Bank Account</label>
                  <select value={payBankId} onChange={(e) => setPayBankId(e.target.value)} style={{ ...financeStyles.select, width: "100%" }}>
                    {bankAccounts.map((b) => <option key={b.id} value={b.id}>{b.bankName}</option>)}
                  </select>
                </div>
              )}
              <div>
                <label style={financeStyles.fieldLabel}>Notes</label>
                <input type="text" value={payNotes} onChange={(e) => setPayNotes(e.target.value)} placeholder="Partial settlement / NEFT note..." style={financeStyles.input} />
              </div>
              {canApprove && (
                <label style={{ display: "flex", alignItems: "center", gap: "8px", fontSize: "12.5px", fontWeight: "700" }}>
                  <input type="checkbox" checked={directPay} onChange={(e) => setDirectPay(e.target.checked)} />
                  Approve &amp; execute payment immediately
                </label>
              )}
              <div style={{ display: "flex", justifyContent: "flex-end", gap: "8px", marginTop: "6px" }}>
                <button type="button" onClick={() => setPayModalBill(null)} style={financeStyles.secondaryBtn}>Cancel</button>
                <button type="submit" disabled={saving} style={financeStyles.primaryBtn}>
                  {saving ? "Processing..." : directPay && canApprove ? "Record Payment" : "Submit for Approval"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
