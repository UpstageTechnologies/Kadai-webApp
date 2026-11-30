import { useMemo, useState } from "react";
import {
  EXPENSE_CATEGORIES,
  approveBudgetPlan,
  evaluateBudgetsVsActual,
  formatINR,
  saveBudgetPlan,
} from "../../utils/financeService";
import { hasFinancePermission } from "../../utils/authSession";
import { financeStyles, getBadgeColors } from "./financeStyles";

export default function BudgetManagement({
  db,
  shopId,
  actorContext,
  budgetsList = [],
  expensesList = [],
  terminals = [],
  onToast,
}) {
  const canManage = hasFinancePermission(actorContext, "manage_budgets");
  const canApprove = hasFinancePermission(actorContext, "approve_budgets");

  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState(null);
  const [name, setName] = useState("");
  const [periodType, setPeriodType] = useState("monthly");
  const [periodKey, setPeriodKey] = useState(() => new Date().toISOString().slice(0, 7));
  const [terminalId, setTerminalId] = useState("all");
  const [category, setCategory] = useState("All");
  const [allocatedAmount, setAllocatedAmount] = useState("");
  const [alertThreshold, setAlertThreshold] = useState("85");
  const [saving, setSaving] = useState(false);

  const evaluated = useMemo(
    () => evaluateBudgetsVsActual(budgetsList, expensesList, actorContext),
    [budgetsList, expensesList, actorContext]
  );

  const totals = useMemo(() => {
    const totalAllocated = evaluated.reduce((s, b) => s + b.allocatedAmount, 0);
    const totalActual = evaluated.reduce((s, b) => s + b.actualSpent, 0);
    const exceededCount = evaluated.filter((b) => b.isExceeded).length;
    return {
      totalAllocated,
      totalActual,
      remaining: totalAllocated - totalActual,
      exceededCount,
    };
  }, [evaluated]);

  const openModal = (b = null) => {
    setEditingId(b?.id || null);
    setName(b?.name || "");
    setPeriodType(b?.periodType || "monthly");
    setPeriodKey(b?.periodKey || new Date().toISOString().slice(0, 7));
    setTerminalId(b?.terminalId || "all");
    setCategory(b?.category || "All");
    setAllocatedAmount(b ? String(b.allocatedAmount) : "");
    setAlertThreshold(String(b?.alertThresholdPercent || 85));
    setModalOpen(true);
  };

  const handleSave = async (e) => {
    e.preventDefault();
    try {
      setSaving(true);
      const tObj = terminals.find((t) => t.id === terminalId);
      await saveBudgetPlan(
        db,
        shopId,
        {
          name: name.trim() || `${category} (${periodKey}) Budget`,
          periodType,
          periodKey: periodType === "annual" ? periodKey.slice(0, 4) : periodKey.slice(0, 7),
          terminalId,
          terminalName: terminalId === "all" ? "All Terminals" : tObj?.name || terminalId,
          category,
          allocatedAmount: Number(allocatedAmount),
          alertThresholdPercent: Number(alertThreshold || 85),
        },
        actorContext,
        editingId
      );
      setModalOpen(false);
      onToast(editingId ? "Budget updated." : "Budget created.", "success");
    } catch (err) {
      onToast(err.message, "error");
    } finally {
      setSaving(false);
    }
  };

  const handleApproval = async (budgetId, decision) => {
    try {
      await approveBudgetPlan(db, shopId, budgetId, decision, actorContext);
      onToast(`Budget ${decision === "approve" ? "approved" : "rejected"}.`, "success");
    } catch (err) {
      onToast(err.message, "error");
    }
  };

  return (
    <div style={financeStyles.pageWrap}>
      <div style={financeStyles.sectionHeader}>
        <div>
          <h2 style={financeStyles.sectionTitle}>🎯 Budget Management &amp; Overspending Alerts</h2>
          <p style={financeStyles.sectionSub}>
            Monthly &amp; Annual budgets by Terminal and Expense Category with real-time Budget vs Actual tracking
          </p>
        </div>
        {canManage && (
          <button type="button" onClick={() => openModal(null)} style={financeStyles.primaryBtn}>
            + Create Budget
          </button>
        )}
      </div>

      {/* KPIs */}
      <div style={financeStyles.kpiGrid}>
        <div style={{ ...financeStyles.kpiCard, borderTop: "3px solid #4f46e5" }}>
          <span style={financeStyles.kpiLabel}>Total Allocated Budget</span>
          <span style={financeStyles.kpiValue}>{formatINR(totals.totalAllocated)}</span>
          <span style={financeStyles.kpiSub}>{evaluated.length} active budget plan(s)</span>
        </div>
        <div style={{ ...financeStyles.kpiCard, borderTop: "3px solid #0284c7" }}>
          <span style={financeStyles.kpiLabel}>Actual Approved Spend</span>
          <span style={financeStyles.kpiValue}>{formatINR(totals.totalActual)}</span>
          <span style={financeStyles.kpiSub}>Real-time from approved expenses</span>
        </div>
        <div style={{ ...financeStyles.kpiCard, borderTop: "3px solid #16a34a" }}>
          <span style={financeStyles.kpiLabel}>Remaining Budget</span>
          <span style={{ ...financeStyles.kpiValue, color: totals.remaining < 0 ? "#dc2626" : "#15803d" }}>
            {formatINR(totals.remaining)}
          </span>
          <span style={financeStyles.kpiSub}>Available headroom</span>
        </div>
        <div style={{ ...financeStyles.kpiCard, borderTop: "3px solid #dc2626" }}>
          <span style={financeStyles.kpiLabel}>Overspending Alerts</span>
          <span style={{ ...financeStyles.kpiValue, color: totals.exceededCount > 0 ? "#dc2626" : "#15803d" }}>
            {totals.exceededCount}
          </span>
          <span style={financeStyles.kpiSub}>Budgets exceeding 100%</span>
        </div>
      </div>

      {/* Budgets Grid */}
      {evaluated.length === 0 ? (
        <div style={{ ...financeStyles.card, textAlign: "center", padding: "40px", color: "#64748b" }}>
          <div style={{ fontSize: "30px", marginBottom: "8px" }}>🎯</div>
          <div style={{ fontWeight: "800", fontSize: "15px", color: "#0f172a" }}>No Budgets Created Yet</div>
          <p style={{ fontSize: "13px", margin: "6px 0 14px" }}>
            Create monthly or annual spending limits per terminal and expense category.
          </p>
          {canManage && (
            <button type="button" onClick={() => openModal(null)} style={financeStyles.primaryBtn}>
              + Create First Budget
            </button>
          )}
        </div>
      ) : (
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(310px, 1fr))", gap: "14px" }}>
          {evaluated.map((b) => {
            const healthBadge = getBadgeColors(b.healthStatus);
            const appBadge = getBadgeColors(b.approvalStatus);
            const barColor = b.isExceeded ? "#dc2626" : b.isWarning ? "#f59e0b" : "#16a34a";

            return (
              <div key={b.id} style={financeStyles.card}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: "8px" }}>
                  <div>
                    <div style={{ fontWeight: "800", fontSize: "14.5px", color: "#0f172a" }}>{b.name}</div>
                    <div style={{ fontSize: "11.5px", color: "#64748b", marginTop: "2px" }}>
                      {String(b.periodType).toUpperCase()} ({b.periodKey}) • {b.terminalName} • {b.category}
                    </div>
                  </div>
                  <span style={{ padding: "2px 8px", borderRadius: "999px", fontSize: "10.5px", fontWeight: "700", backgroundColor: healthBadge.bg, color: healthBadge.color, textTransform: "uppercase" }}>
                    {b.isExceeded ? "Exceeded" : b.isWarning ? "Near Limit" : "On Track"}
                  </span>
                </div>

                {/* Progress */}
                <div style={{ marginTop: "14px" }}>
                  <div style={{ display: "flex", justifyContent: "space-between", fontSize: "12px", marginBottom: "5px" }}>
                    <span style={{ fontWeight: "700" }}>Actual: {formatINR(b.actualSpent)}</span>
                    <span style={{ fontWeight: "800", color: barColor }}>{b.utilizationPct}%</span>
                  </div>
                  <div style={{ height: "9px", backgroundColor: "#f1f5f9", borderRadius: "999px", overflow: "hidden" }}>
                    <div style={{ width: `${Math.min(100, b.utilizationPct)}%`, height: "100%", backgroundColor: barColor }} />
                  </div>
                  <div style={{ display: "flex", justifyContent: "space-between", fontSize: "11.5px", color: "#64748b", marginTop: "6px" }}>
                    <span>Budget: {formatINR(b.allocatedAmount)}</span>
                    <span style={{ color: b.remaining < 0 ? "#dc2626" : "#15803d", fontWeight: "700" }}>
                      Remaining: {formatINR(b.remaining)}
                    </span>
                  </div>
                </div>

                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginTop: "12px", paddingTop: "10px", borderTop: "1px solid #f1f5f9" }}>
                  <span style={{ padding: "2px 7px", borderRadius: "6px", fontSize: "10.5px", fontWeight: "700", backgroundColor: appBadge.bg, color: appBadge.color, textTransform: "uppercase" }}>
                    {String(b.approvalStatus || "approved").replace(/_/g, " ")}
                  </span>
                  <div style={{ display: "flex", gap: "6px" }}>
                    {canApprove && b.approvalStatus === "pending_approval" && (
                      <>
                        <button type="button" onClick={() => handleApproval(b.id, "approve")} style={{ ...financeStyles.successBtn, padding: "4px 8px", fontSize: "11px" }}>Approve</button>
                        <button type="button" onClick={() => handleApproval(b.id, "reject")} style={{ ...financeStyles.dangerBtn, padding: "4px 8px", fontSize: "11px" }}>Reject</button>
                      </>
                    )}
                    {canManage && (
                      <button type="button" onClick={() => openModal(b)} style={{ ...financeStyles.secondaryBtn, padding: "4px 8px", fontSize: "11px" }}>Edit</button>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Create / Edit Modal */}
      {modalOpen && (
        <div style={financeStyles.modalOverlay} onClick={() => setModalOpen(false)}>
          <div style={{ ...financeStyles.modalBox, maxWidth: "480px" }} onClick={(e) => e.stopPropagation()}>
            <h3 style={financeStyles.cardTitle}>{editingId ? "✏️ Edit Budget" : "🎯 Create Budget Plan"}</h3>
            <form onSubmit={handleSave} style={{ display: "flex", flexDirection: "column", gap: "12px", marginTop: "12px" }}>
              <div>
                <label style={financeStyles.fieldLabel}>Budget Title</label>
                <input type="text" placeholder="e.g. Monthly Kitchen & Rent Budget" value={name} onChange={(e) => setName(e.target.value)} style={financeStyles.input} />
              </div>
              <div style={financeStyles.formGrid2}>
                <div>
                  <label style={financeStyles.fieldLabel}>Period Type</label>
                  <select value={periodType} onChange={(e) => setPeriodType(e.target.value)} style={{ ...financeStyles.select, width: "100%" }}>
                    <option value="monthly">Monthly Budget</option>
                    <option value="annual">Annual Budget</option>
                  </select>
                </div>
                <div>
                  <label style={financeStyles.fieldLabel}>{periodType === "annual" ? "Year (YYYY)" : "Month (YYYY-MM)"}</label>
                  <input
                    type={periodType === "annual" ? "number" : "month"}
                    value={periodType === "annual" ? periodKey.slice(0, 4) : periodKey.slice(0, 7)}
                    onChange={(e) => setPeriodKey(e.target.value)}
                    style={financeStyles.input}
                  />
                </div>
              </div>
              <div style={financeStyles.formGrid2}>
                <div>
                  <label style={financeStyles.fieldLabel}>Terminal Scope</label>
                  <select value={terminalId} onChange={(e) => setTerminalId(e.target.value)} style={{ ...financeStyles.select, width: "100%" }}>
                    <option value="all">All Terminals</option>
                    <option value="legacy_counter">Main Counter</option>
                    {terminals.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
                  </select>
                </div>
                <div>
                  <label style={financeStyles.fieldLabel}>Expense Category</label>
                  <select value={category} onChange={(e) => setCategory(e.target.value)} style={{ ...financeStyles.select, width: "100%" }}>
                    <option value="All">All Categories</option>
                    {EXPENSE_CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
                  </select>
                </div>
              </div>
              <div style={financeStyles.formGrid2}>
                <div>
                  <label style={financeStyles.fieldLabel}>Allocated Amount (₹) *</label>
                  <input type="number" step="0.01" min="1" required value={allocatedAmount} onChange={(e) => setAllocatedAmount(e.target.value)} style={financeStyles.input} />
                </div>
                <div>
                  <label style={financeStyles.fieldLabel}>Alert Threshold (%)</label>
                  <input type="number" min="10" max="100" value={alertThreshold} onChange={(e) => setAlertThreshold(e.target.value)} style={financeStyles.input} />
                </div>
              </div>
              <div style={{ display: "flex", justifyContent: "flex-end", gap: "8px", marginTop: "6px" }}>
                <button type="button" onClick={() => setModalOpen(false)} style={financeStyles.secondaryBtn}>Cancel</button>
                <button type="submit" disabled={saving} style={financeStyles.primaryBtn}>{saving ? "Saving..." : "Save Budget"}</button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
