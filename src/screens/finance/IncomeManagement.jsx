import { useMemo, useState } from "react";
import {
  INCOME_CATEGORIES,
  PAYMENT_METHODS,
  formatDateShort,
  formatINR,
  generateReferenceCode,
  isWithinTimeframe,
  getTimeframeBounds,
  reverseIncomeEntry,
  saveIncomeEntry,
  toIsoDateString,
  toMillis,
} from "../../utils/financeService";
import { hasFinancePermission } from "../../utils/authSession";
import { uploadFinanceReceipt } from "../../utils/financeExport";
import { financeStyles, getBadgeColors } from "./financeStyles";

export default function IncomeManagement({
  db,
  shopId,
  actorContext,
  incomesList = [],
  unifiedSales = [],
  terminals = [],
  bankAccounts = [],
  timeframe = "this_month",
  startDate = "",
  endDate = "",
  terminalFilter = "all",
  onToast,
  onConfirm,
}) {
  const canManage = hasFinancePermission(actorContext, "manage_income");
  const canDelete = hasFinancePermission(actorContext, "delete_income");

  const [viewSource, setViewSource] = useState("all"); // "all" | "manual" | "pos" | "online"
  const [search, setSearch] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("all");
  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState(null);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);

  // Form states
  const [category, setCategory] = useState(INCOME_CATEGORIES[2]);
  const [description, setDescription] = useState("");
  const [amount, setAmount] = useState("");
  const [incomeDate, setIncomeDate] = useState(() => toIsoDateString(Date.now()));
  const [paymentMethod, setPaymentMethod] = useState("Cash");
  const [bankAccountId, setBankAccountId] = useState("");
  const [referenceNumber, setReferenceNumber] = useState("");
  const [terminalId, setTerminalId] = useState("legacy_counter");
  const [receiptUrl, setReceiptUrl] = useState("");
  const [receiptName, setReceiptName] = useState("");

  const bounds = useMemo(() => getTimeframeBounds(timeframe, startDate, endDate), [timeframe, startDate, endDate]);

  const combinedRows = useMemo(() => {
    const manualRows = incomesList
      .filter((inc) => inc && inc.sourceType !== "pos_sale" && inc.sourceType !== "online_order")
      .map((inc) => ({
        id: inc.id,
        source: "manual",
        sourceLabel: "Manual Income",
        category: inc.category || "Other Income",
        description: inc.description || "Manual income entry",
        amount: Number(inc.amount || 0),
        dateMs: toMillis(inc.incomeDate || inc.createdAtMs || inc.createdAt),
        paymentMethod: inc.paymentMethod || "Cash",
        referenceNumber: inc.referenceNumber || inc.id.slice(-6).toUpperCase(),
        terminalId: inc.terminalId || "legacy_counter",
        terminalName: inc.terminalName || "Main Counter",
        receiptUrl: inc.receiptUrl || "",
        status: inc.isReversed ? "reversed" : "recorded",
        raw: inc,
      }));

    const syncedSalesRows = unifiedSales
      .filter((s) => s.status !== "cancelled" && s.status !== "refunded" && s.type !== "refund" && s.type !== "cancellation")
      .map((s) => ({
        id: `sale_${s.id}`,
        source: s.source === "online" ? "online" : "pos",
        sourceLabel: s.source === "online" ? "Shopping Order" : "POS Sale",
        category: s.source === "online" ? "Online Orders" : "POS Sales",
        description: `${s.customerName || "Customer"} (${s.items?.length || 1} item(s))`,
        amount: Number(s.totalAmount || 0),
        dateMs: s.createdAtMs,
        paymentMethod: s.paymentMethod || "Cash",
        referenceNumber: s.billNo,
        terminalId: s.terminalId || "legacy_counter",
        terminalName: s.terminalName || "Main Counter",
        receiptUrl: "",
        status: s.paymentStatus === "CREDIT_DUE" ? "pending" : "recorded",
        raw: s,
      }));

    return [...manualRows, ...syncedSalesRows]
      .filter((row) => {
        if (viewSource !== "all" && row.source !== viewSource) return false;
        if (categoryFilter !== "all" && row.category !== categoryFilter) return false;
        if (terminalFilter !== "all" && row.terminalId !== terminalFilter) return false;
        if (row.source === "manual" && !isWithinTimeframe(row.dateMs, bounds)) return false;
        if (search.trim()) {
          const q = search.trim().toLowerCase();
          return (
            row.description.toLowerCase().includes(q) ||
            row.referenceNumber.toLowerCase().includes(q) ||
            row.category.toLowerCase().includes(q) ||
            row.terminalName.toLowerCase().includes(q)
          );
        }
        return true;
      })
      .sort((a, b) => b.dateMs - a.dateMs);
  }, [incomesList, unifiedSales, viewSource, categoryFilter, terminalFilter, bounds, search]);

  const totals = useMemo(() => {
    let manual = 0;
    let pos = 0;
    let online = 0;
    for (const r of combinedRows) {
      if (r.status === "reversed") continue;
      if (r.source === "manual") manual += r.amount;
      else if (r.source === "online") online += r.amount;
      else pos += r.amount;
    }
    return { manual, pos, online, total: manual + pos + online };
  }, [combinedRows]);

  const openAddModal = () => {
    setEditingId(null);
    setCategory(INCOME_CATEGORIES[2]);
    setDescription("");
    setAmount("");
    setIncomeDate(toIsoDateString(Date.now()));
    setPaymentMethod("Cash");
    setBankAccountId(bankAccounts[0]?.id || "");
    setReferenceNumber(generateReferenceCode("INC"));
    setTerminalId(terminalFilter !== "all" ? terminalFilter : terminals[0]?.id || "legacy_counter");
    setReceiptUrl("");
    setReceiptName("");
    setModalOpen(true);
  };

  const openEditModal = (row) => {
    const raw = row.raw;
    setEditingId(row.id);
    setCategory(raw.category || "Other Income");
    setDescription(raw.description || "");
    setAmount(String(raw.amount || ""));
    setIncomeDate(raw.incomeDate || toIsoDateString(row.dateMs));
    setPaymentMethod(raw.paymentMethod || "Cash");
    setBankAccountId(raw.bankAccountId || "");
    setReferenceNumber(raw.referenceNumber || "");
    setTerminalId(raw.terminalId || "legacy_counter");
    setReceiptUrl(raw.receiptUrl || "");
    setReceiptName(raw.receiptName || "");
    setModalOpen(true);
  };

  const handleReceiptChange = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      setUploading(true);
      const res = await uploadFinanceReceipt(shopId, "incomes", file);
      setReceiptUrl(res.url);
      setReceiptName(res.name);
      onToast("Receipt attached successfully.", "success");
    } catch (err) {
      onToast(err.message, "error");
    } finally {
      setUploading(false);
    }
  };

  const handleSave = async (e) => {
    e.preventDefault();
    if (!canManage) return;
    try {
      setSaving(true);
      const termObj = terminals.find((t) => t.id === terminalId);
      await saveIncomeEntry(
        db,
        shopId,
        {
          category,
          description,
          amount: Number(amount),
          incomeDate,
          paymentMethod,
          bankAccountId: paymentMethod === "Cash" ? null : bankAccountId || null,
          referenceNumber,
          terminalId,
          terminalName: termObj?.name || (terminalId === "online_store" ? "Online Shopping" : "Main Counter"),
          receiptUrl,
          receiptName,
        },
        actorContext,
        editingId
      );
      setModalOpen(false);
      onToast(editingId ? "Income entry updated." : "Income recorded successfully.", "success");
    } catch (err) {
      onToast(err.message, "error");
    } finally {
      setSaving(false);
    }
  };

  const handleReverse = (row) => {
    onConfirm({
      title: "Reverse Income Entry",
      message: `Reverse "${row.category}" (${row.referenceNumber}) for ${formatINR(row.amount)}? Audit trail will be preserved.`,
      danger: true,
      confirmLabel: "Reverse Entry",
      onConfirm: async () => {
        try {
          await reverseIncomeEntry(db, shopId, row.id, "Authorized reversal from Income Management", actorContext);
          onToast("Income entry reversed & logged.", "success");
        } catch (err) {
          onToast(err.message, "error");
        }
      },
    });
  };

  return (
    <div style={financeStyles.pageWrap}>
      <div style={financeStyles.sectionHeader}>
        <div>
          <h2 style={financeStyles.sectionTitle}>💰 Income Management</h2>
          <p style={financeStyles.sectionSub}>
            Unified ledger of POS Sales, Shopping Orders, and Other Income (duplicate-protected)
          </p>
        </div>
        {canManage && (
          <button type="button" onClick={openAddModal} style={financeStyles.primaryBtn}>
            + Add Income
          </button>
        )}
      </div>

      {/* Summary Strip */}
      <div style={financeStyles.kpiGrid}>
        <div style={{ ...financeStyles.kpiCard, borderTop: "3px solid #4f46e5" }}>
          <span style={financeStyles.kpiLabel}>Total Combined Income</span>
          <span style={financeStyles.kpiValue}>{formatINR(totals.total)}</span>
          <span style={financeStyles.kpiSub}>{combinedRows.length} non-reversed record(s)</span>
        </div>
        <div style={{ ...financeStyles.kpiCard, borderTop: "3px solid #16a34a" }}>
          <span style={financeStyles.kpiLabel}>POS Sales (Auto-Synced)</span>
          <span style={financeStyles.kpiValue}>{formatINR(totals.pos)}</span>
          <span style={financeStyles.kpiSub}>Direct from POS counters</span>
        </div>
        <div style={{ ...financeStyles.kpiCard, borderTop: "3px solid #0284c7" }}>
          <span style={financeStyles.kpiLabel}>Online Shopping Orders</span>
          <span style={financeStyles.kpiValue}>{formatINR(totals.online)}</span>
          <span style={financeStyles.kpiSub}>Delivered / Paid shopping orders</span>
        </div>
        <div style={{ ...financeStyles.kpiCard, borderTop: "3px solid #0d9488" }}>
          <span style={financeStyles.kpiLabel}>Manual / Other Income</span>
          <span style={financeStyles.kpiValue}>{formatINR(totals.manual)}</span>
          <span style={financeStyles.kpiSub}>Services, commissions &amp; credits</span>
        </div>
      </div>

      {/* Toolbar */}
      <div style={financeStyles.toolbar}>
        <div style={financeStyles.pillTabRow}>
          {[
            { id: "all", label: "All Sources" },
            { id: "pos", label: "POS Sales" },
            { id: "online", label: "Shopping Orders" },
            { id: "manual", label: "Manual Income" },
          ].map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setViewSource(t.id)}
              style={{
                ...financeStyles.pillTab,
                backgroundColor: viewSource === t.id ? "#ffffff" : "transparent",
                color: viewSource === t.id ? "#0f172a" : "#64748b",
                boxShadow: viewSource === t.id ? "0 1px 3px rgba(0,0,0,0.08)" : "none",
              }}
            >
              {t.label}
            </button>
          ))}
        </div>

        <div style={{ display: "flex", gap: "8px", flexWrap: "wrap", alignItems: "center" }}>
          <select
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            style={financeStyles.select}
          >
            <option value="all">All Categories</option>
            {INCOME_CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
          <input
            type="text"
            placeholder="Search ref, description, terminal..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            style={{ ...financeStyles.input, width: "220px" }}
          />
        </div>
      </div>

      {/* Income History Table */}
      <div style={financeStyles.card}>
        <div style={financeStyles.tableWrap}>
          <table style={financeStyles.table}>
            <thead>
              <tr>
                <th style={financeStyles.th}>Date</th>
                <th style={financeStyles.th}>Reference</th>
                <th style={financeStyles.th}>Source</th>
                <th style={financeStyles.th}>Category &amp; Description</th>
                <th style={financeStyles.th}>Terminal</th>
                <th style={financeStyles.th}>Method</th>
                <th style={{ ...financeStyles.th, textAlign: "right" }}>Amount</th>
                <th style={financeStyles.th}>Status</th>
                <th style={{ ...financeStyles.th, textAlign: "right" }}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {combinedRows.length === 0 ? (
                <tr>
                  <td colSpan={9} style={{ ...financeStyles.td, textAlign: "center", padding: "36px", color: "#94a3b8" }}>
                    No income transactions match the current filter.
                  </td>
                </tr>
              ) : (
                combinedRows.slice(0, 120).map((row) => {
                  const badge = getBadgeColors(row.status);
                  return (
                    <tr key={row.id} style={{ opacity: row.status === "reversed" ? 0.55 : 1 }}>
                      <td style={financeStyles.td}>{formatDateShort(row.dateMs)}</td>
                      <td style={{ ...financeStyles.td, fontWeight: "700", fontFamily: "monospace" }}>{row.referenceNumber}</td>
                      <td style={financeStyles.td}>
                        <span
                          style={{
                            padding: "3px 8px",
                            borderRadius: "6px",
                            fontSize: "11px",
                            fontWeight: "700",
                            backgroundColor: row.source === "manual" ? "#f0fdfa" : row.source === "online" ? "#eff6ff" : "#eef2ff",
                            color: row.source === "manual" ? "#0f766e" : row.source === "online" ? "#1d4ed8" : "#4338ca",
                          }}
                        >
                          {row.sourceLabel}
                        </span>
                      </td>
                      <td style={financeStyles.td}>
                        <div style={{ fontWeight: "700", color: "#0f172a" }}>{row.category}</div>
                        <div style={{ fontSize: "11.5px", color: "#64748b" }}>{row.description}</div>
                      </td>
                      <td style={financeStyles.td}>{row.terminalName}</td>
                      <td style={financeStyles.td}>{row.paymentMethod}</td>
                      <td style={{ ...financeStyles.td, textAlign: "right", fontWeight: "800", color: "#15803d" }}>
                        {formatINR(row.amount)}
                      </td>
                      <td style={financeStyles.td}>
                        <span
                          style={{
                            padding: "3px 8px",
                            borderRadius: "999px",
                            fontSize: "11px",
                            fontWeight: "700",
                            backgroundColor: badge.bg,
                            color: badge.color,
                            border: `1px solid ${badge.border}`,
                            textTransform: "uppercase",
                          }}
                        >
                          {row.status}
                        </span>
                      </td>
                      <td style={{ ...financeStyles.td, textAlign: "right", whiteSpace: "nowrap" }}>
                        {row.receiptUrl && (
                          <a
                            href={row.receiptUrl}
                            target="_blank"
                            rel="noreferrer"
                            style={{ ...financeStyles.secondaryBtn, padding: "4px 8px", fontSize: "11px", textDecoration: "none", marginRight: "4px" }}
                          >
                            📎 Receipt
                          </a>
                        )}
                        {row.source === "manual" && row.status !== "reversed" && canManage && (
                          <button
                            type="button"
                            onClick={() => openEditModal(row)}
                            style={{ ...financeStyles.secondaryBtn, padding: "4px 8px", fontSize: "11px", marginRight: "4px" }}
                          >
                            ✏️ Edit
                          </button>
                        )}
                        {row.source === "manual" && row.status !== "reversed" && canDelete && (
                          <button
                            type="button"
                            onClick={() => handleReverse(row)}
                            style={{ ...financeStyles.dangerBtn, padding: "4px 8px", fontSize: "11px" }}
                          >
                            ↩️ Reverse
                          </button>
                        )}
                        {row.source !== "manual" && (
                          <span style={{ fontSize: "11px", color: "#94a3b8" }}>Synced</span>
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

      {/* Add / Edit Modal */}
      {modalOpen && (
        <div style={financeStyles.modalOverlay} onClick={() => setModalOpen(false)}>
          <div style={financeStyles.modalBox} onClick={(e) => e.stopPropagation()}>
            <div style={financeStyles.cardHeader}>
              <h3 style={financeStyles.cardTitle}>{editingId ? "✏️ Edit Income Entry" : "➕ Record New Income"}</h3>
              <button type="button" onClick={() => setModalOpen(false)} style={{ border: "none", background: "none", fontSize: "18px", cursor: "pointer" }}>
                ✕
              </button>
            </div>
            <form onSubmit={handleSave} style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
              <div style={financeStyles.formGrid2}>
                <div>
                  <label style={financeStyles.fieldLabel}>Income Category *</label>
                  <select value={category} onChange={(e) => setCategory(e.target.value)} style={{ ...financeStyles.select, width: "100%" }}>
                    {INCOME_CATEGORIES.filter((c) => c !== "POS Sales" && c !== "Online Orders").map((c) => (
                      <option key={c} value={c}>{c}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label style={financeStyles.fieldLabel}>Amount (₹) *</label>
                  <input type="number" step="0.01" min="0.01" required value={amount} onChange={(e) => setAmount(e.target.value)} style={financeStyles.input} />
                </div>
              </div>

              <div style={financeStyles.formGrid2}>
                <div>
                  <label style={financeStyles.fieldLabel}>Date *</label>
                  <input type="date" required value={incomeDate} onChange={(e) => setIncomeDate(e.target.value)} style={financeStyles.input} />
                </div>
                <div>
                  <label style={financeStyles.fieldLabel}>Reference Number *</label>
                  <input type="text" required value={referenceNumber} onChange={(e) => setReferenceNumber(e.target.value)} style={financeStyles.input} />
                </div>
              </div>

              <div style={financeStyles.formGrid2}>
                <div>
                  <label style={financeStyles.fieldLabel}>Payment Method *</label>
                  <select value={paymentMethod} onChange={(e) => setPaymentMethod(e.target.value)} style={{ ...financeStyles.select, width: "100%" }}>
                    {PAYMENT_METHODS.filter((m) => m !== "Credit").map((m) => (
                      <option key={m} value={m}>{m}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label style={financeStyles.fieldLabel}>Terminal</label>
                  <select value={terminalId} onChange={(e) => setTerminalId(e.target.value)} style={{ ...financeStyles.select, width: "100%" }}>
                    <option value="legacy_counter">Main Counter</option>
                    {terminals.map((t) => (
                      <option key={t.id} value={t.id}>{t.name} ({t.code})</option>
                    ))}
                    <option value="online_store">Online Shopping</option>
                  </select>
                </div>
              </div>

              {paymentMethod !== "Cash" && bankAccounts.length > 0 && (
                <div>
                  <label style={financeStyles.fieldLabel}>Deposit to Bank Account</label>
                  <select value={bankAccountId} onChange={(e) => setBankAccountId(e.target.value)} style={{ ...financeStyles.select, width: "100%" }}>
                    {bankAccounts.map((b) => (
                      <option key={b.id} value={b.id}>{b.bankName} ({b.accountName || `••${b.accountNumberLast4}`})</option>
                    ))}
                  </select>
                </div>
              )}

              <div>
                <label style={financeStyles.fieldLabel}>Description *</label>
                <input type="text" required placeholder="Details of income..." value={description} onChange={(e) => setDescription(e.target.value)} style={financeStyles.input} />
              </div>

              <div>
                <label style={financeStyles.fieldLabel}>Attachment / Receipt Upload</label>
                <input type="file" accept="image/*,application/pdf" onChange={handleReceiptChange} disabled={uploading} />
                {uploading && <div style={{ fontSize: "11.5px", color: "#4f46e5", marginTop: "4px" }}>Uploading receipt...</div>}
                {receiptName && <div style={{ fontSize: "11.5px", color: "#15803d", marginTop: "4px" }}>Attached: {receiptName}</div>}
              </div>

              <div style={{ display: "flex", justifyContent: "flex-end", gap: "10px", marginTop: "8px" }}>
                <button type="button" onClick={() => setModalOpen(false)} style={financeStyles.secondaryBtn}>Cancel</button>
                <button type="submit" disabled={saving || uploading} style={financeStyles.primaryBtn}>
                  {saving ? "Saving..." : editingId ? "Save Changes" : "Record Income"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
