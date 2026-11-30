import { useMemo, useState } from "react";
import {
  formatDateShort,
  formatDateTime,
  formatINR,
  generateReferenceCode,
  recordCashBankTransaction,
  recordCashReconciliation,
  saveBankAccount,
  toIsoDateString,
} from "../../utils/financeService";
import { hasFinancePermission } from "../../utils/authSession";
import { financeStyles, getBadgeColors } from "./financeStyles";

export default function CashBankManagement({
  db,
  shopId,
  actorContext,
  snapshot,
  cashBankTxns = [],
  reconciliations = [],
  terminals = [],
  highlightedEntityId = "",
  onToast,
}) {
  const canManage = hasFinancePermission(actorContext, "manage_cash_bank");
  const canReconcile = hasFinancePermission(actorContext, "reconcile_cash");

  const [subTab, setSubTab] = useState("overview"); // "overview" | "ledger" | "reconciliation"
  const [bankModalOpen, setBankModalOpen] = useState(false);
  const [editingBankId, setEditingBankId] = useState(null);
  const [bankName, setBankName] = useState("");
  const [accountName, setAccountName] = useState("");
  const [accountLast4, setAccountLast4] = useState("");
  const [ifsc, setIfsc] = useState("");
  const [upiId, setUpiId] = useState("");
  const [openingBalance, setOpeningBalance] = useState("0");
  const [isPrimary, setIsPrimary] = useState(false);

  // Cash/Bank Transaction Modal
  const [txnModalOpen, setTxnModalOpen] = useState(false);
  const [txnType, setTxnType] = useState("bank_deposit");
  const [txnAmount, setTxnAmount] = useState("");
  const [txnBankId, setTxnBankId] = useState("");
  const [fromBankId, setFromBankId] = useState("");
  const [toBankId, setToBankId] = useState("");
  const [txnTerminalId, setTxnTerminalId] = useState("legacy_counter");
  const [txnRef, setTxnRef] = useState("");
  const [txnDesc, setTxnDesc] = useState("");
  const [txnDate, setTxnDate] = useState(() => toIsoDateString(Date.now()));

  // Cash Reconciliation Form
  const [recTerminalId, setRecTerminalId] = useState("all");
  const [actualCash, setActualCash] = useState("");
  const [recExplanation, setRecExplanation] = useState("");
  const [applyAdjustment, setApplyAdjustment] = useState(false);
  const [saving, setSaving] = useState(false);

  const bankAccounts = snapshot?.bankAccountsWithBalance || [];
  const cashInHand = Number(snapshot?.kpis?.cashInHand || 0);
  const totalBankBalance = Number(snapshot?.kpis?.bankBalance || 0);
  const paymentTotals = snapshot?.paymentMethodTotals || {};

  const expectedCashForTarget = useMemo(() => {
    if (recTerminalId === "all") return cashInHand;
    const termBucket = (snapshot?.byTerminal || []).find((t) => t.terminalId === recTerminalId);
    return Number(termBucket?.cashCollected || 0);
  }, [recTerminalId, cashInHand, snapshot]);

  const liveDiff = useMemo(() => {
    if (actualCash === "" || actualCash === null) return null;
    const num = Number(actualCash);
    if (!Number.isFinite(num)) return null;
    return Number((num - expectedCashForTarget).toFixed(2));
  }, [actualCash, expectedCashForTarget]);

  const openBankModal = (bank = null) => {
    setEditingBankId(bank?.id || null);
    setBankName(bank?.bankName || "");
    setAccountName(bank?.accountName || "");
    setAccountLast4(bank?.accountNumberLast4 || "");
    setIfsc(bank?.ifsc || "");
    setUpiId(bank?.upiId || "");
    setOpeningBalance(String(bank?.openingBalance ?? 0));
    setIsPrimary(Boolean(bank?.isPrimary));
    setBankModalOpen(true);
  };

  const handleSaveBank = async (e) => {
    e.preventDefault();
    try {
      setSaving(true);
      await saveBankAccount(
        db,
        shopId,
        { bankName, accountName, accountNumberLast4: accountLast4, ifsc, upiId, openingBalance, isPrimary },
        actorContext,
        editingBankId
      );
      setBankModalOpen(false);
      onToast(editingBankId ? "Bank account updated." : "Bank account added.", "success");
    } catch (err) {
      onToast(err.message, "error");
    } finally {
      setSaving(false);
    }
  };

  const openTxnModal = (type = "bank_deposit") => {
    setTxnType(type);
    setTxnAmount("");
    setTxnBankId(bankAccounts[0]?.id || "");
    setFromBankId(bankAccounts[0]?.id || "");
    setToBankId(bankAccounts[1]?.id || bankAccounts[0]?.id || "");
    setTxnTerminalId("legacy_counter");
    setTxnRef(generateReferenceCode("CBK"));
    setTxnDesc("");
    setTxnDate(toIsoDateString(Date.now()));
    setTxnModalOpen(true);
  };

  const handleSaveTxn = async (e) => {
    e.preventDefault();
    try {
      setSaving(true);
      await recordCashBankTransaction(
        db,
        shopId,
        {
          type: txnType,
          amount: Number(txnAmount),
          bankAccountId: txnBankId || null,
          fromBankAccountId: fromBankId || null,
          toBankAccountId: toBankId || null,
          terminalId: txnTerminalId,
          referenceNumber: txnRef,
          description: txnDesc,
          txnDate,
        },
        actorContext
      );
      setTxnModalOpen(false);
      onToast("Cash/Bank transaction recorded.", "success");
    } catch (err) {
      onToast(err.message, "error");
    } finally {
      setSaving(false);
    }
  };

  const handleReconcileSubmit = async (e) => {
    e.preventDefault();
    try {
      setSaving(true);
      const tName =
        recTerminalId === "all"
          ? "Consolidated Cash Drawer"
          : terminals.find((t) => t.id === recTerminalId)?.name || recTerminalId;
      await recordCashReconciliation(
        db,
        shopId,
        {
          terminalId: recTerminalId,
          terminalName: tName,
          expectedCash: expectedCashForTarget,
          actualCash: Number(actualCash),
          explanation: recExplanation,
          applyAdjustmentEntry: applyAdjustment,
        },
        actorContext
      );
      setActualCash("");
      setRecExplanation("");
      setApplyAdjustment(false);
      onToast("Cash reconciliation saved & audited.", "success");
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
          <h2 style={financeStyles.sectionTitle}>🏦 Cash, Bank &amp; Reconciliation</h2>
          <p style={financeStyles.sectionSub}>
            Live Cash in Hand, Bank Accounts, Deposits/Withdrawals, Transfers, UPI/Card inflows &amp; Cash Reconciliation
          </p>
        </div>
        {canManage && (
          <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
            <button type="button" onClick={() => openTxnModal("bank_deposit")} style={financeStyles.secondaryBtn}>
              ⇄ Cash / Bank Transfer
            </button>
            <button type="button" onClick={() => openBankModal(null)} style={financeStyles.primaryBtn}>
              + Add Bank Account
            </button>
          </div>
        )}
      </div>

      {/* KPI Cards */}
      <div style={financeStyles.kpiGrid}>
        <div style={{ ...financeStyles.kpiCard, borderTop: "3px solid #16a34a" }}>
          <span style={financeStyles.kpiLabel}>Cash in Hand</span>
          <span style={financeStyles.kpiValue}>{formatINR(cashInHand)}</span>
          <span style={financeStyles.kpiSub}>System expected physical cash</span>
        </div>
        <div style={{ ...financeStyles.kpiCard, borderTop: "3px solid #0d9488" }}>
          <span style={financeStyles.kpiLabel}>Total Bank Balance</span>
          <span style={financeStyles.kpiValue}>{formatINR(totalBankBalance)}</span>
          <span style={financeStyles.kpiSub}>{bankAccounts.length} active account(s)</span>
        </div>
        <div style={{ ...financeStyles.kpiCard, borderTop: "3px solid #4f46e5" }}>
          <span style={financeStyles.kpiLabel}>UPI Collections (Period)</span>
          <span style={financeStyles.kpiValue}>{formatINR(paymentTotals.upi || 0)}</span>
          <span style={financeStyles.kpiSub}>POS &amp; Online UPI inflows</span>
        </div>
        <div style={{ ...financeStyles.kpiCard, borderTop: "3px solid #0284c7" }}>
          <span style={financeStyles.kpiLabel}>Card Collections (Period)</span>
          <span style={financeStyles.kpiValue}>{formatINR(paymentTotals.card || 0)}</span>
          <span style={financeStyles.kpiSub}>Debit &amp; Credit card settlements</span>
        </div>
      </div>

      {/* Sub-Tabs */}
      <div style={financeStyles.pillTabRow}>
        {[
          { id: "overview", label: "🏦 Bank Accounts & Quick Actions" },
          { id: "ledger", label: `📒 Cash & Bank Ledger (${cashBankTxns.length})` },
          { id: "reconciliation", label: `🧮 Cash Reconciliation (${reconciliations.length})` },
        ].map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setSubTab(t.id)}
            style={{
              ...financeStyles.pillTab,
              backgroundColor: subTab === t.id ? "#ffffff" : "transparent",
              color: subTab === t.id ? "#0f172a" : "#64748b",
            }}
          >
            {t.label}
          </button>
        ))}
      </div>

      {subTab === "overview" && (
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(280px, 1fr))", gap: "14px" }}>
          {bankAccounts.length === 0 ? (
            <div style={{ ...financeStyles.card, textAlign: "center", padding: "36px" }}>
              <div style={{ fontSize: "28px", marginBottom: "8px" }}>🏦</div>
              <div style={{ fontWeight: "800", fontSize: "15px" }}>No Bank Accounts Configured</div>
              <p style={{ fontSize: "13px", color: "#64748b", margin: "6px 0 14px" }}>
                Add your primary business bank account to track UPI, Card, and Bank transfers automatically.
              </p>
              {canManage && (
                <button type="button" onClick={() => openBankModal(null)} style={financeStyles.primaryBtn}>
                  + Add Primary Bank Account
                </button>
              )}
            </div>
          ) : (
            bankAccounts.map((b) => (
              <div key={b.id} style={financeStyles.card}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start" }}>
                  <div>
                    <div style={{ fontWeight: "800", fontSize: "15px", color: "#0f172a" }}>
                      {b.bankName} {b.isPrimary && <span style={{ fontSize: "10px", backgroundColor: "#dcfce7", color: "#15803d", padding: "2px 6px", borderRadius: "6px" }}>PRIMARY</span>}
                    </div>
                    <div style={{ fontSize: "12px", color: "#64748b", marginTop: "2px" }}>
                      {b.accountName || "Business Account"} {b.accountNumberLast4 ? `••${b.accountNumberLast4}` : ""}
                    </div>
                  </div>
                  {canManage && (
                    <button type="button" onClick={() => openBankModal(b)} style={{ ...financeStyles.secondaryBtn, padding: "4px 8px", fontSize: "11px" }}>
                      Edit
                    </button>
                  )}
                </div>
                <div style={{ fontSize: "22px", fontWeight: "900", color: "#0d9488", marginTop: "12px" }}>
                  {formatINR(b.currentBalance)}
                </div>
                <div style={{ fontSize: "11.5px", color: "#64748b", marginTop: "4px" }}>
                  Opening: {formatINR(b.openingBalance)} {b.upiId ? `• UPI: ${b.upiId}` : ""}
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {subTab === "ledger" && (
        <div style={financeStyles.card}>
          <div style={financeStyles.tableWrap}>
            <table style={financeStyles.table}>
              <thead>
                <tr>
                  <th style={financeStyles.th}>Date / Ref</th>
                  <th style={financeStyles.th}>Type</th>
                  <th style={financeStyles.th}>Description</th>
                  <th style={financeStyles.th}>Recorded By</th>
                  <th style={{ ...financeStyles.th, textAlign: "right" }}>Amount</th>
                </tr>
              </thead>
              <tbody>
                {cashBankTxns.length === 0 ? (
                  <tr>
                    <td colSpan={5} style={{ ...financeStyles.td, textAlign: "center", padding: "36px", color: "#94a3b8" }}>
                      No manual cash/bank movements recorded yet.
                    </td>
                  </tr>
                ) : (
                  cashBankTxns.map((t) => (
                    <tr key={t.id}>
                      <td style={financeStyles.td}>
                        <div style={{ fontWeight: "700" }}>{formatDateShort(t.txnDate || t.createdAtMs)}</div>
                        <div style={{ fontSize: "11px", color: "#64748b", fontFamily: "monospace" }}>{t.referenceNumber}</div>
                      </td>
                      <td style={{ ...financeStyles.td, fontWeight: "700", textTransform: "uppercase", fontSize: "11.5px" }}>
                        {String(t.type || "").replace(/_/g, " ")}
                      </td>
                      <td style={financeStyles.td}>{t.description || "—"}</td>
                      <td style={financeStyles.td}>{t.createdByName || "Owner"}</td>
                      <td style={{ ...financeStyles.td, textAlign: "right", fontWeight: "800" }}>
                        {formatINR(t.signedAmount ?? t.amount)}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {subTab === "reconciliation" && (
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(320px, 1fr))", gap: "16px" }}>
          {canReconcile && (
            <div style={financeStyles.card}>
              <h3 style={{ ...financeStyles.cardTitle, marginBottom: "12px" }}>🧮 Perform Cash Reconciliation</h3>
              <form onSubmit={handleReconcileSubmit} style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
                <div>
                  <label style={financeStyles.fieldLabel}>Cash Scope / Terminal</label>
                  <select value={recTerminalId} onChange={(e) => setRecTerminalId(e.target.value)} style={{ ...financeStyles.select, width: "100%" }}>
                    <option value="all">Consolidated Cash in Hand ({formatINR(cashInHand)})</option>
                    {terminals.map((t) => (
                      <option key={t.id} value={t.id}>{t.name} ({t.code})</option>
                    ))}
                  </select>
                </div>

                <div style={{ padding: "12px", borderRadius: "10px", backgroundColor: "#f8fafc", border: "1px solid #e2e8f0" }}>
                  <div style={{ fontSize: "11.5px", color: "#64748b", fontWeight: "700" }}>SYSTEM EXPECTED CASH</div>
                  <div style={{ fontSize: "20px", fontWeight: "900", color: "#0f172a" }}>{formatINR(expectedCashForTarget)}</div>
                </div>

                <div>
                  <label style={financeStyles.fieldLabel}>Actual Physical Cash Counted (₹) *</label>
                  <input
                    type="number"
                    step="0.01"
                    required
                    value={actualCash}
                    onChange={(e) => setActualCash(e.target.value)}
                    placeholder="Enter counted cash amount"
                    style={financeStyles.input}
                  />
                </div>

                {liveDiff !== null && (
                  <div
                    style={{
                      padding: "10px 12px",
                      borderRadius: "10px",
                      backgroundColor: Math.abs(liveDiff) < 0.01 ? "#dcfce7" : "#fef2f2",
                      color: Math.abs(liveDiff) < 0.01 ? "#15803d" : "#b91c1c",
                      fontWeight: "800",
                      fontSize: "13px",
                    }}
                  >
                    Difference: {formatINR(liveDiff)}{" "}
                    {Math.abs(liveDiff) < 0.01 ? "(Exact Match ✓)" : liveDiff > 0 ? "(Cash Excess)" : "(Cash Shortage)"}
                  </div>
                )}

                <div>
                  <label style={financeStyles.fieldLabel}>
                    Explanation / Remarks {liveDiff !== null && Math.abs(liveDiff) >= 0.01 ? "*" : "(Optional)"}
                  </label>
                  <textarea
                    rows={2}
                    required={liveDiff !== null && Math.abs(liveDiff) >= 0.01}
                    value={recExplanation}
                    onChange={(e) => setRecExplanation(e.target.value)}
                    placeholder="Explain any shortage/excess..."
                    style={financeStyles.input}
                  />
                </div>

                {liveDiff !== null && Math.abs(liveDiff) >= 0.01 && canManage && (
                  <label style={{ display: "flex", alignItems: "center", gap: "8px", fontSize: "12px", fontWeight: "700", color: "#334155" }}>
                    <input type="checkbox" checked={applyAdjustment} onChange={(e) => setApplyAdjustment(e.target.checked)} />
                    Post explicit audit-logged cash adjustment entry ({formatINR(liveDiff)})
                  </label>
                )}

                <button type="submit" disabled={saving} style={financeStyles.primaryBtn}>
                  {saving ? "Saving..." : "Submit Cash Reconciliation"}
                </button>
              </form>
            </div>
          )}

          <div style={financeStyles.card}>
            <h3 style={{ ...financeStyles.cardTitle, marginBottom: "12px" }}>📋 Reconciliation History</h3>
            {reconciliations.length === 0 ? (
              <div style={{ padding: "28px", textAlign: "center", color: "#94a3b8" }}>No cash reconciliations recorded yet.</div>
            ) : (
              <div style={{ display: "flex", flexDirection: "column", gap: "10px", maxHeight: "440px", overflowY: "auto" }}>
                {reconciliations.map((r) => {
                  const badge = getBadgeColors(r.resolutionStatus);
                  const isHighlighted = highlightedEntityId && highlightedEntityId === r.id;
                  return (
                    <div
                      key={r.id}
                      style={{
                        padding: "12px",
                        borderRadius: "10px",
                        border: isHighlighted ? "2px solid #f59e0b" : "1px solid #e2e8f0",
                        backgroundColor: isHighlighted ? "#fffbeb" : "#f8fafc",
                      }}
                    >
                      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                        <strong style={{ fontSize: "13px" }}>{r.terminalName} ({r.referenceNumber})</strong>
                        <span style={{ padding: "2px 8px", borderRadius: "999px", fontSize: "10.5px", fontWeight: "700", backgroundColor: badge.bg, color: badge.color, textTransform: "uppercase" }}>
                          {String(r.resolutionStatus || "").replace(/_/g, " ")}
                        </span>
                      </div>
                      <div style={{ display: "flex", gap: "14px", fontSize: "12px", marginTop: "6px", flexWrap: "wrap" }}>
                        <span>Expected: <strong>{formatINR(r.expectedCash)}</strong></span>
                        <span>Actual: <strong>{formatINR(r.actualCash)}</strong></span>
                        <span style={{ color: Math.abs(r.difference) < 0.01 ? "#15803d" : "#dc2626", fontWeight: "800" }}>
                          Diff: {formatINR(r.difference)}
                        </span>
                      </div>
                      <div style={{ fontSize: "11.5px", color: "#475569", marginTop: "4px" }}>"{r.explanation}"</div>
                      <div style={{ fontSize: "11px", color: "#94a3b8", marginTop: "3px" }}>
                        By {r.reconciledByName} • {formatDateTime(r.createdAtMs || r.createdAt)}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Bank Account Modal */}
      {bankModalOpen && (
        <div style={financeStyles.modalOverlay} onClick={() => setBankModalOpen(false)}>
          <div style={{ ...financeStyles.modalBox, maxWidth: "460px" }} onClick={(e) => e.stopPropagation()}>
            <h3 style={financeStyles.cardTitle}>{editingBankId ? "✏️ Edit Bank Account" : "🏦 Add Bank Account"}</h3>
            <form onSubmit={handleSaveBank} style={{ display: "flex", flexDirection: "column", gap: "12px", marginTop: "12px" }}>
              <div>
                <label style={financeStyles.fieldLabel}>Bank Name *</label>
                <input type="text" required placeholder="e.g. HDFC Bank" value={bankName} onChange={(e) => setBankName(e.target.value)} style={financeStyles.input} />
              </div>
              <div style={financeStyles.formGrid2}>
                <div>
                  <label style={financeStyles.fieldLabel}>Account Holder / Label</label>
                  <input type="text" placeholder="Current A/C" value={accountName} onChange={(e) => setAccountName(e.target.value)} style={financeStyles.input} />
                </div>
                <div>
                  <label style={financeStyles.fieldLabel}>Last 4 Digits</label>
                  <input type="text" maxLength={4} placeholder="4321" value={accountLast4} onChange={(e) => setAccountLast4(e.target.value)} style={financeStyles.input} />
                </div>
              </div>
              <div style={financeStyles.formGrid2}>
                <div>
                  <label style={financeStyles.fieldLabel}>IFSC Code</label>
                  <input type="text" value={ifsc} onChange={(e) => setIfsc(e.target.value)} style={financeStyles.input} />
                </div>
                <div>
                  <label style={financeStyles.fieldLabel}>Linked UPI ID</label>
                  <input type="text" value={upiId} onChange={(e) => setUpiId(e.target.value)} style={financeStyles.input} />
                </div>
              </div>
              <div>
                <label style={financeStyles.fieldLabel}>Opening Balance (₹)</label>
                <input type="number" step="0.01" value={openingBalance} onChange={(e) => setOpeningBalance(e.target.value)} style={financeStyles.input} />
              </div>
              <label style={{ display: "flex", alignItems: "center", gap: "8px", fontSize: "12.5px", fontWeight: "700" }}>
                <input type="checkbox" checked={isPrimary} onChange={(e) => setIsPrimary(e.target.checked)} />
                Primary Settlement Account (receives POS UPI/Card settlements)
              </label>
              <div style={{ display: "flex", justifyContent: "flex-end", gap: "8px" }}>
                <button type="button" onClick={() => setBankModalOpen(false)} style={financeStyles.secondaryBtn}>Cancel</button>
                <button type="submit" disabled={saving} style={financeStyles.primaryBtn}>{saving ? "Saving..." : "Save Bank Account"}</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Cash/Bank Transaction Modal */}
      {txnModalOpen && (
        <div style={financeStyles.modalOverlay} onClick={() => setTxnModalOpen(false)}>
          <div style={{ ...financeStyles.modalBox, maxWidth: "460px" }} onClick={(e) => e.stopPropagation()}>
            <h3 style={financeStyles.cardTitle}>⇄ Record Cash / Bank Movement</h3>
            <form onSubmit={handleSaveTxn} style={{ display: "flex", flexDirection: "column", gap: "12px", marginTop: "12px" }}>
              <div>
                <label style={financeStyles.fieldLabel}>Transaction Type</label>
                <select value={txnType} onChange={(e) => setTxnType(e.target.value)} style={{ ...financeStyles.select, width: "100%" }}>
                  <option value="bank_deposit">Bank Deposit (Cash → Bank)</option>
                  <option value="bank_withdrawal">Bank Withdrawal (Bank → Cash)</option>
                  <option value="cash_in">Cash In (Opening / Capital Injection)</option>
                  <option value="cash_out">Cash Out (Owner Drawing / Safe Drop)</option>
                  <option value="bank_transfer">Bank-to-Bank Transfer</option>
                </select>
              </div>
              <div style={financeStyles.formGrid2}>
                <div>
                  <label style={financeStyles.fieldLabel}>Amount (₹) *</label>
                  <input type="number" step="0.01" min="0.01" required value={txnAmount} onChange={(e) => setTxnAmount(e.target.value)} style={financeStyles.input} />
                </div>
                <div>
                  <label style={financeStyles.fieldLabel}>Date *</label>
                  <input type="date" required value={txnDate} onChange={(e) => setTxnDate(e.target.value)} style={financeStyles.input} />
                </div>
              </div>
              {(txnType === "bank_deposit" || txnType === "bank_withdrawal") && (
                <div>
                  <label style={financeStyles.fieldLabel}>Bank Account</label>
                  <select value={txnBankId} onChange={(e) => setTxnBankId(e.target.value)} style={{ ...financeStyles.select, width: "100%" }}>
                    {bankAccounts.map((b) => <option key={b.id} value={b.id}>{b.bankName}</option>)}
                  </select>
                </div>
              )}
              {txnType === "bank_transfer" && (
                <div style={financeStyles.formGrid2}>
                  <div>
                    <label style={financeStyles.fieldLabel}>From Bank</label>
                    <select value={fromBankId} onChange={(e) => setFromBankId(e.target.value)} style={{ ...financeStyles.select, width: "100%" }}>
                      {bankAccounts.map((b) => <option key={b.id} value={b.id}>{b.bankName}</option>)}
                    </select>
                  </div>
                  <div>
                    <label style={financeStyles.fieldLabel}>To Bank</label>
                    <select value={toBankId} onChange={(e) => setToBankId(e.target.value)} style={{ ...financeStyles.select, width: "100%" }}>
                      {bankAccounts.map((b) => <option key={b.id} value={b.id}>{b.bankName}</option>)}
                    </select>
                  </div>
                </div>
              )}
              <div>
                <label style={financeStyles.fieldLabel}>Reference</label>
                <input type="text" value={txnRef} onChange={(e) => setTxnRef(e.target.value)} style={financeStyles.input} />
              </div>
              <div>
                <label style={financeStyles.fieldLabel}>Description *</label>
                <input type="text" required placeholder="Details..." value={txnDesc} onChange={(e) => setTxnDesc(e.target.value)} style={financeStyles.input} />
              </div>
              <div style={{ display: "flex", justifyContent: "flex-end", gap: "8px" }}>
                <button type="button" onClick={() => setTxnModalOpen(false)} style={financeStyles.secondaryBtn}>Cancel</button>
                <button type="submit" disabled={saving} style={financeStyles.primaryBtn}>{saving ? "Saving..." : "Record Movement"}</button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
