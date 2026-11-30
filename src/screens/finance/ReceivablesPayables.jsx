import { useMemo, useState } from "react";
import { recordCreditPayment, fetchCustomerLedger } from "../../utils/customerCrmService";
import { hasFinancePermission } from "../../utils/authSession";
import { formatDateShort, formatINR, requestOrPaySupplierBill, generateReferenceCode } from "../../utils/financeService";
import { financeStyles, getBadgeColors } from "./financeStyles";

export default function ReceivablesPayables({
  db,
  shopId,
  actorContext,
  receivableCustomers = [],
  deduplicatedPurchases = [],
  unifiedSales = [],
  bankAccounts = [],
  onToast,
}) {
  const canCollect = hasFinancePermission(actorContext, "manage_receivables");
  const canPaySupplier = hasFinancePermission(actorContext, "manage_purchases_suppliers");
  const canApprovePay = hasFinancePermission(actorContext, "approve_supplier_payment");

  const [tab, setTab] = useState("ar"); // "ar" | "ap"
  const [search, setSearch] = useState("");

  // AR Collection Modal
  const [collectCust, setCollectCust] = useState(null);
  const [collectAmt, setCollectAmt] = useState("");
  const [collectMode, setCollectMode] = useState("CASH");
  const [collectNote, setCollectNote] = useState("");
  const [saving, setSaving] = useState(false);

  // Customer Payment History Drawer
  const [ledgerCust, setLedgerCust] = useState(null);
  const [ledgerRows, setLedgerRows] = useState([]);
  const [ledgerLoading, setLedgerLoading] = useState(false);

  // AP Quick Payment Modal
  const [payBill, setPayBill] = useState(null);
  const [payAmt, setPayAmt] = useState("");
  const [payMethod, setPayMethod] = useState("Bank Transfer");
  const [payBankId, setPayBankId] = useState("");

  const creditSalesList = useMemo(() => {
    return unifiedSales.filter((s) => s.paymentBucket === "credit" || s.paymentStatus === "CREDIT_DUE");
  }, [unifiedSales]);

  const pendingPayables = useMemo(() => {
    return deduplicatedPurchases.filter((p) => p.pendingAmount > 0.01);
  }, [deduplicatedPurchases]);

  const filteredAR = useMemo(() => {
    if (!search.trim()) return receivableCustomers;
    const q = search.trim().toLowerCase();
    return receivableCustomers.filter(
      (c) => c.name.toLowerCase().includes(q) || c.phone.toLowerCase().includes(q)
    );
  }, [receivableCustomers, search]);

  const filteredAP = useMemo(() => {
    if (!search.trim()) return pendingPayables;
    const q = search.trim().toLowerCase();
    return pendingPayables.filter(
      (p) => p.supplierName.toLowerCase().includes(q) || p.billNo.toLowerCase().includes(q)
    );
  }, [pendingPayables, search]);

  const totalAR = receivableCustomers.reduce((s, c) => s + c.outstandingAmount, 0);
  const totalAP = pendingPayables.reduce((s, p) => s + p.pendingAmount, 0);

  const handleOpenLedger = async (cust) => {
    setLedgerCust(cust);
    setLedgerLoading(true);
    try {
      const items = await fetchCustomerLedger(shopId, cust.phone, 40);
      setLedgerRows(items);
    } catch (err) {
      onToast(err.message || "Could not load customer payment history.", "error");
    } finally {
      setLedgerLoading(false);
    }
  };

  const handleCollectSubmit = async (e) => {
    e.preventDefault();
    if (!collectCust) return;
    try {
      setSaving(true);
      await recordCreditPayment({
        shopId,
        customerPhone: collectCust.phone,
        amount: Number(collectAmt),
        paymentMode: collectMode,
        staffName: actorContext?.actorName || "Finance Manager",
        note: collectNote || "Receivable collection",
      });
      setCollectCust(null);
      onToast("Customer payment collected and Khata balance updated.", "success");
    } catch (err) {
      onToast(err.message, "error");
    } finally {
      setSaving(false);
    }
  };

  const handlePaySupplierSubmit = async (e) => {
    e.preventDefault();
    if (!payBill) return;
    try {
      setSaving(true);
      await requestOrPaySupplierBill(
        db,
        shopId,
        {
          purchaseId: payBill.id,
          supplierName: payBill.supplierName,
          billNo: payBill.billNo,
          amount: Number(payAmt),
          paymentMethod: payMethod,
          bankAccountId: payMethod === "Cash" ? null : payBankId || null,
          referenceNumber: generateReferenceCode("SUPPAY"),
          directPay: canApprovePay,
        },
        actorContext
      );
      setPayBill(null);
      onToast(canApprovePay ? "Supplier payable settled." : "Payment request submitted for approval.", "success");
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
          <h2 style={financeStyles.sectionTitle}>⚖️ Accounts Receivable &amp; Payable</h2>
          <p style={financeStyles.sectionSub}>
            Customer Credit / Khata collections &amp; Supplier purchase payables integrated with CRM and Purchases
          </p>
        </div>
      </div>

      {/* KPIs */}
      <div style={financeStyles.kpiGrid}>
        <div style={{ ...financeStyles.kpiCard, borderTop: "3px solid #d97706" }}>
          <span style={financeStyles.kpiLabel}>Accounts Receivable (AR)</span>
          <span style={financeStyles.kpiValue}>{formatINR(totalAR)}</span>
          <span style={financeStyles.kpiSub}>{receivableCustomers.length} customer(s) with balance due</span>
        </div>
        <div style={{ ...financeStyles.kpiCard, borderTop: "3px solid #be123c" }}>
          <span style={financeStyles.kpiLabel}>Accounts Payable (AP)</span>
          <span style={financeStyles.kpiValue}>{formatINR(totalAP)}</span>
          <span style={financeStyles.kpiSub}>{pendingPayables.length} unpaid/partial purchase bill(s)</span>
        </div>
        <div style={{ ...financeStyles.kpiCard, borderTop: "3px solid #4f46e5" }}>
          <span style={financeStyles.kpiLabel}>Net AR - AP Position</span>
          <span style={{ ...financeStyles.kpiValue, color: totalAR - totalAP >= 0 ? "#15803d" : "#dc2626" }}>
            {formatINR(totalAR - totalAP)}
          </span>
          <span style={financeStyles.kpiSub}>Net short-term receivables vs payables</span>
        </div>
        <div style={{ ...financeStyles.kpiCard, borderTop: "3px solid #0284c7" }}>
          <span style={financeStyles.kpiLabel}>Credit Sales (Period)</span>
          <span style={financeStyles.kpiValue}>
            {formatINR(creditSalesList.reduce((s, c) => s + Number(c.totalAmount || 0), 0))}
          </span>
          <span style={financeStyles.kpiSub}>{creditSalesList.length} credit bill(s)</span>
        </div>
      </div>

      {/* Tabs & Search */}
      <div style={financeStyles.toolbar}>
        <div style={financeStyles.pillTabRow}>
          <button
            type="button"
            onClick={() => setTab("ar")}
            style={{
              ...financeStyles.pillTab,
              backgroundColor: tab === "ar" ? "#ffffff" : "transparent",
              color: tab === "ar" ? "#0f172a" : "#64748b",
            }}
          >
            📥 Accounts Receivable ({receivableCustomers.length})
          </button>
          <button
            type="button"
            onClick={() => setTab("ap")}
            style={{
              ...financeStyles.pillTab,
              backgroundColor: tab === "ap" ? "#ffffff" : "transparent",
              color: tab === "ap" ? "#0f172a" : "#64748b",
            }}
          >
            📤 Accounts Payable ({pendingPayables.length})
          </button>
        </div>

        <input
          type="text"
          placeholder={tab === "ar" ? "Search customer name or phone..." : "Search supplier or bill #..."}
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          style={{ ...financeStyles.input, width: "240px" }}
        />
      </div>

      {/* AR Table */}
      {tab === "ar" && (
        <div style={financeStyles.card}>
          <div style={financeStyles.tableWrap}>
            <table style={financeStyles.table}>
              <thead>
                <tr>
                  <th style={financeStyles.th}>Customer</th>
                  <th style={financeStyles.th}>Phone</th>
                  <th style={{ ...financeStyles.th, textAlign: "right" }}>Credit Limit</th>
                  <th style={{ ...financeStyles.th, textAlign: "right" }}>Outstanding Due</th>
                  <th style={financeStyles.th}>Last Activity</th>
                  <th style={financeStyles.th}>Collection Status</th>
                  <th style={{ ...financeStyles.th, textAlign: "right" }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {filteredAR.length === 0 ? (
                  <tr>
                    <td colSpan={7} style={{ ...financeStyles.td, textAlign: "center", padding: "36px", color: "#94a3b8" }}>
                      No pending customer receivables.
                    </td>
                  </tr>
                ) : (
                  filteredAR.map((c) => {
                    const badge = getBadgeColors(c.status);
                    return (
                      <tr key={c.id}>
                        <td style={{ ...financeStyles.td, fontWeight: "700" }}>{c.name}</td>
                        <td style={financeStyles.td}>{c.phone || "—"}</td>
                        <td style={{ ...financeStyles.td, textAlign: "right" }}>{formatINR(c.creditLimit)}</td>
                        <td style={{ ...financeStyles.td, textAlign: "right", fontWeight: "800", color: "#dc2626" }}>
                          {formatINR(c.outstandingAmount)}
                        </td>
                        <td style={financeStyles.td}>{c.lastOrderAtMs ? formatDateShort(c.lastOrderAtMs) : "—"}</td>
                        <td style={financeStyles.td}>
                          <span style={{ padding: "3px 8px", borderRadius: "999px", fontSize: "11px", fontWeight: "700", backgroundColor: badge.bg, color: badge.color, border: `1px solid ${badge.border}`, textTransform: "uppercase" }}>
                            {c.status}
                          </span>
                        </td>
                        <td style={{ ...financeStyles.td, textAlign: "right", whiteSpace: "nowrap" }}>
                          <button type="button" onClick={() => handleOpenLedger(c)} style={{ ...financeStyles.secondaryBtn, padding: "4px 8px", fontSize: "11px", marginRight: "6px" }}>
                            📜 History
                          </button>
                          {canCollect && c.phone && (
                            <button
                              type="button"
                              onClick={() => {
                                setCollectCust(c);
                                setCollectAmt(String(c.outstandingAmount));
                                setCollectMode("CASH");
                                setCollectNote("");
                              }}
                              style={{ ...financeStyles.successBtn, padding: "5px 10px", fontSize: "11.5px" }}
                            >
                              💵 Collect Payment
                            </button>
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

      {/* AP Table */}
      {tab === "ap" && (
        <div style={financeStyles.card}>
          <div style={financeStyles.tableWrap}>
            <table style={financeStyles.table}>
              <thead>
                <tr>
                  <th style={financeStyles.th}>Bill # / Date</th>
                  <th style={financeStyles.th}>Supplier</th>
                  <th style={financeStyles.th}>Due Date</th>
                  <th style={{ ...financeStyles.th, textAlign: "right" }}>Total Bill</th>
                  <th style={{ ...financeStyles.th, textAlign: "right" }}>Paid</th>
                  <th style={{ ...financeStyles.th, textAlign: "right" }}>Pending Payable</th>
                  <th style={financeStyles.th}>Status</th>
                  <th style={{ ...financeStyles.th, textAlign: "right" }}>Action</th>
                </tr>
              </thead>
              <tbody>
                {filteredAP.length === 0 ? (
                  <tr>
                    <td colSpan={8} style={{ ...financeStyles.td, textAlign: "center", padding: "36px", color: "#94a3b8" }}>
                      No pending supplier payables.
                    </td>
                  </tr>
                ) : (
                  filteredAP.map((p) => {
                    const badge = getBadgeColors(p.paymentStatus);
                    return (
                      <tr key={p.id}>
                        <td style={financeStyles.td}>
                          <div style={{ fontWeight: "700", fontFamily: "monospace" }}>{p.billNo}</div>
                          <div style={{ fontSize: "11px", color: "#64748b" }}>{formatDateShort(p.createdAtMs || p.purchaseDate)}</div>
                        </td>
                        <td style={{ ...financeStyles.td, fontWeight: "700" }}>{p.supplierName}</td>
                        <td style={financeStyles.td}>{p.dueDate ? formatDateShort(p.dueDate) : "—"}</td>
                        <td style={{ ...financeStyles.td, textAlign: "right" }}>{formatINR(p.totalAmount)}</td>
                        <td style={{ ...financeStyles.td, textAlign: "right", color: "#15803d" }}>{formatINR(p.paidAmount)}</td>
                        <td style={{ ...financeStyles.td, textAlign: "right", fontWeight: "800", color: "#dc2626" }}>{formatINR(p.pendingAmount)}</td>
                        <td style={financeStyles.td}>
                          <span style={{ padding: "3px 8px", borderRadius: "999px", fontSize: "11px", fontWeight: "700", backgroundColor: badge.bg, color: badge.color, border: `1px solid ${badge.border}`, textTransform: "uppercase" }}>
                            {p.paymentStatus}
                          </span>
                        </td>
                        <td style={{ ...financeStyles.td, textAlign: "right" }}>
                          {canPaySupplier && !p.isLegacyInvoice && (
                            <button
                              type="button"
                              onClick={() => {
                                setPayBill(p);
                                setPayAmt(String(p.pendingAmount));
                                setPayMethod("Bank Transfer");
                                setPayBankId(bankAccounts[0]?.id || "");
                              }}
                              style={{ ...financeStyles.primaryBtn, padding: "5px 10px", fontSize: "11.5px" }}
                            >
                              💳 Pay Now
                            </button>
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

      {/* Collect AR Modal */}
      {collectCust && (
        <div style={financeStyles.modalOverlay} onClick={() => setCollectCust(null)}>
          <div style={{ ...financeStyles.modalBox, maxWidth: "430px" }} onClick={(e) => e.stopPropagation()}>
            <h3 style={financeStyles.cardTitle}>💵 Collect Customer Payment</h3>
            <p style={{ fontSize: "12.5px", color: "#64748b", margin: "6px 0 14px" }}>
              {collectCust.name} ({collectCust.phone}) • Due: <strong style={{ color: "#dc2626" }}>{formatINR(collectCust.outstandingAmount)}</strong>
            </p>
            <form onSubmit={handleCollectSubmit} style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
              <div>
                <label style={financeStyles.fieldLabel}>Amount Collected (₹) *</label>
                <input type="number" step="0.01" min="0.01" max={collectCust.outstandingAmount} required value={collectAmt} onChange={(e) => setCollectAmt(e.target.value)} style={financeStyles.input} />
              </div>
              <div>
                <label style={financeStyles.fieldLabel}>Payment Mode</label>
                <select value={collectMode} onChange={(e) => setCollectMode(e.target.value)} style={{ ...financeStyles.select, width: "100%" }}>
                  <option value="CASH">Cash</option>
                  <option value="UPI">UPI</option>
                  <option value="CARD">Card</option>
                  <option value="BANK">Bank Transfer</option>
                </select>
              </div>
              <div>
                <label style={financeStyles.fieldLabel}>Reference / Note</label>
                <input type="text" value={collectNote} onChange={(e) => setCollectNote(e.target.value)} placeholder="Receipt or UPI ref..." style={financeStyles.input} />
              </div>
              <div style={{ display: "flex", justifyContent: "flex-end", gap: "8px" }}>
                <button type="button" onClick={() => setCollectCust(null)} style={financeStyles.secondaryBtn}>Cancel</button>
                <button type="submit" disabled={saving} style={financeStyles.successBtn}>{saving ? "Saving..." : "Record Collection"}</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Customer Payment History Modal */}
      {ledgerCust && (
        <div style={financeStyles.modalOverlay} onClick={() => setLedgerCust(null)}>
          <div style={{ ...financeStyles.modalBox, maxWidth: "540px" }} onClick={(e) => e.stopPropagation()}>
            <div style={financeStyles.cardHeader}>
              <h3 style={financeStyles.cardTitle}>📜 Payment History — {ledgerCust.name}</h3>
              <button type="button" onClick={() => setLedgerCust(null)} style={{ border: "none", background: "none", fontSize: "18px", cursor: "pointer" }}>✕</button>
            </div>
            {ledgerLoading ? (
              <div style={{ padding: "24px", textAlign: "center", color: "#64748b" }}>Loading ledger...</div>
            ) : ledgerRows.length === 0 ? (
              <div style={{ padding: "24px", textAlign: "center", color: "#94a3b8" }}>No ledger entries recorded.</div>
            ) : (
              <div style={{ display: "flex", flexDirection: "column", gap: "8px", maxHeight: "360px", overflowY: "auto" }}>
                {ledgerRows.map((item) => (
                  <div key={item.id} style={{ padding: "10px 12px", borderRadius: "10px", backgroundColor: "#f8fafc", border: "1px solid #e2e8f0", display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                    <div>
                      <div style={{ fontWeight: "700", fontSize: "12.5px", textTransform: "uppercase" }}>{String(item.type || "").replace(/_/g, " ")}</div>
                      <div style={{ fontSize: "11.5px", color: "#64748b" }}>{item.note || item.billNo || "—"} • {item.staffName || "Staff"}</div>
                    </div>
                    <div style={{ textAlign: "right" }}>
                      <div style={{ fontWeight: "800", color: item.type === "credit_payment" ? "#15803d" : "#0f172a" }}>
                        {formatINR(item.amount || 0)}
                      </div>
                      <div style={{ fontSize: "11px", color: "#64748b" }}>Bal: {formatINR(item.creditAfter ?? 0)}</div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Pay Supplier Modal */}
      {payBill && (
        <div style={financeStyles.modalOverlay} onClick={() => setPayBill(null)}>
          <div style={{ ...financeStyles.modalBox, maxWidth: "430px" }} onClick={(e) => e.stopPropagation()}>
            <h3 style={financeStyles.cardTitle}>💳 Settle Supplier Payable</h3>
            <p style={{ fontSize: "12.5px", color: "#64748b", margin: "6px 0 14px" }}>
              {payBill.supplierName} • Bill {payBill.billNo} • Pending: <strong>{formatINR(payBill.pendingAmount)}</strong>
            </p>
            <form onSubmit={handlePaySupplierSubmit} style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
              <div>
                <label style={financeStyles.fieldLabel}>Amount (₹) *</label>
                <input type="number" step="0.01" min="0.01" max={payBill.pendingAmount} required value={payAmt} onChange={(e) => setPayAmt(e.target.value)} style={financeStyles.input} />
              </div>
              <div>
                <label style={financeStyles.fieldLabel}>Payment Method</label>
                <select value={payMethod} onChange={(e) => setPayMethod(e.target.value)} style={{ ...financeStyles.select, width: "100%" }}>
                  <option value="Bank Transfer">Bank Transfer</option>
                  <option value="UPI">UPI</option>
                  <option value="Cash">Cash</option>
                  <option value="Cheque">Cheque</option>
                </select>
              </div>
              {payMethod !== "Cash" && bankAccounts.length > 0 && (
                <div>
                  <label style={financeStyles.fieldLabel}>Bank Account</label>
                  <select value={payBankId} onChange={(e) => setPayBankId(e.target.value)} style={{ ...financeStyles.select, width: "100%" }}>
                    {bankAccounts.map((b) => <option key={b.id} value={b.id}>{b.bankName}</option>)}
                  </select>
                </div>
              )}
              <div style={{ display: "flex", justifyContent: "flex-end", gap: "8px" }}>
                <button type="button" onClick={() => setPayBill(null)} style={financeStyles.secondaryBtn}>Cancel</button>
                <button type="submit" disabled={saving} style={financeStyles.primaryBtn}>{saving ? "Processing..." : "Confirm"}</button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
