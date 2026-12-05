import { useMemo, useState } from "react";
import { hasFinancePermission } from "../../utils/authSession";
import { formatDateShort, formatINR, toIsoDateString } from "../../utils/financeService";
import {
  SALARY_STATUS,
  formatSalaryMonth,
  getSalaryMonthKey,
} from "../../utils/financeDashboardService";
import {
  buildSalaryRows,
  getSalaryDocId,
  getSalaryRecordTotals,
  recordStaffSalaryPayment,
  saveStaffSalaryConfig,
} from "../../utils/staffSalaryService";
import { financeStyles, getBadgeColors } from "./financeStyles";

function StatusBadge({ status }) {
  const value = status === SALARY_STATUS.PARTIALLY_PAID ? "partial" : status;
  const colors = getBadgeColors(value);
  const label =
    status === SALARY_STATUS.PAID
      ? "Paid"
      : status === SALARY_STATUS.PARTIALLY_PAID
      ? "Partially paid"
      : "Pending";
  return (
    <span
      style={{
        display: "inline-flex",
        borderRadius: "999px",
        border: `1px solid ${colors.border}`,
        backgroundColor: colors.bg,
        color: colors.color,
        padding: "3px 8px",
        fontSize: "10.5px",
        fontWeight: 800,
      }}
    >
      {label}
    </span>
  );
}

function ModalShell({ title, subtitle, onClose, children }) {
  return (
    <div style={financeStyles.modalOverlay} onClick={onClose}>
      <div style={{ ...financeStyles.modalBox, maxWidth: "620px" }} onClick={(event) => event.stopPropagation()}>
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

export default function StaffSalary({
  db,
  shopId,
  actorContext,
  staffList = [],
  salaryRecords = [],
  terminals = [],
  onToast,
}) {
  const [salaryMonth, setSalaryMonth] = useState(() => getSalaryMonthKey());
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [configModal, setConfigModal] = useState(null);
  const [configSalary, setConfigSalary] = useState("");
  const [configTerminal, setConfigTerminal] = useState("legacy_counter");
  const [paymentModal, setPaymentModal] = useState(null);
  const [paymentAmount, setPaymentAmount] = useState("");
  const [paymentDate, setPaymentDate] = useState(() => toIsoDateString(Date.now()));
  const [paymentMethod, setPaymentMethod] = useState("Bank Transfer");
  const [paymentTerminal, setPaymentTerminal] = useState("legacy_counter");
  const [paymentNote, setPaymentNote] = useState("");
  const [historyModal, setHistoryModal] = useState(null);
  const [saving, setSaving] = useState(false);

  const canManageSalary =
    hasFinancePermission(actorContext, "record_expense_payment") ||
    hasFinancePermission(actorContext, "manage_income");

  const terminalOptions = useMemo(() => {
    if (terminals.length > 0) return terminals;
    return [{ id: "legacy_counter", name: "Main Counter", code: "MAIN" }];
  }, [terminals]);

  const rows = useMemo(
    () => buildSalaryRows(staffList, salaryRecords, salaryMonth),
    [staffList, salaryRecords, salaryMonth]
  );

  const filteredRows = useMemo(() => {
    const query = search.trim().toLowerCase();
    return rows.filter((row) => {
      if (statusFilter !== "all" && row.status !== statusFilter) return false;
      if (!query) return true;
      return [row.name, row.staffId, row.role, row.mobile]
        .map((value) => String(value || "").toLowerCase())
        .some((value) => value.includes(query));
    });
  }, [rows, search, statusFilter]);

  const summary = useMemo(() => {
    return rows.reduce(
      (acc, row) => {
        acc.monthly += row.monthlySalary;
        acc.paid += row.amountPaid;
        acc.pending += row.pendingAmount;
        acc.employees += 1;
        if (row.status === SALARY_STATUS.PAID) acc.paidEmployees += 1;
        if (row.pendingAmount > 0) acc.pendingEmployees += 1;
        return acc;
      },
      { monthly: 0, paid: 0, pending: 0, employees: 0, paidEmployees: 0, pendingEmployees: 0 }
    );
  }, [rows]);

  const staffHistory = useMemo(() => {
    if (!historyModal) return [];
    return salaryRecords
      .filter((record) => String(record.staffId || "") === String(historyModal.staffId || ""))
      .sort((a, b) => String(b.salaryMonth || "").localeCompare(String(a.salaryMonth || "")));
  }, [historyModal, salaryRecords]);

  const openConfigModal = (row) => {
    setConfigModal(row);
    setConfigSalary(String(row.monthlySalary || ""));
    setConfigTerminal(row.terminalId || terminalOptions[0]?.id || "legacy_counter");
  };

  const openPaymentModal = (row) => {
    setPaymentModal(row);
    setPaymentAmount(row.pendingAmount > 0 ? String(row.pendingAmount) : "");
    setPaymentDate(toIsoDateString(Date.now()));
    setPaymentMethod("Bank Transfer");
    setPaymentTerminal(row.terminalId || terminalOptions[0]?.id || "legacy_counter");
    setPaymentNote("");
  };

  const handleSaveConfig = async (event) => {
    event.preventDefault();
    if (!configModal) return;
    const monthlySalary = Number(configSalary);
    if (!Number.isFinite(monthlySalary) || monthlySalary <= 0) {
      onToast("Enter a valid monthly salary.", "error");
      return;
    }
    const terminal = terminalOptions.find((item) => item.id === configTerminal);
    try {
      setSaving(true);
      await saveStaffSalaryConfig(
        db,
        shopId,
        {
          staffId: configModal.staffId,
          staffName: configModal.name || configModal.staffId,
          role: configModal.role || "",
          salaryMonth,
          monthlySalary,
          terminalId: configTerminal,
          terminalName: terminal?.name || "Main Counter",
        },
        actorContext
      );
      setConfigModal(null);
      onToast("Salary configured.", "success");
    } catch (err) {
      onToast(err.message, "error");
    } finally {
      setSaving(false);
    }
  };

  const handleRecordPayment = async (event) => {
    event.preventDefault();
    if (!paymentModal) return;
    const terminal = terminalOptions.find((item) => item.id === paymentTerminal);
    try {
      setSaving(true);
      await recordStaffSalaryPayment(
        db,
        shopId,
        paymentModal.salaryRecordId || getSalaryDocId(paymentModal.staffId, salaryMonth),
        {
          amount: Number(paymentAmount),
          paymentDate,
          paymentMethod,
          terminalId: paymentTerminal,
          terminalName: terminal?.name || "Main Counter",
          note: paymentNote,
        },
        actorContext
      );
      setPaymentModal(null);
      onToast("Salary payment recorded.", "success");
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
          <h2 style={financeStyles.sectionTitle}>Staff salary</h2>
          <p style={financeStyles.sectionSub}>
            Configure monthly salary and record payments against existing staff accounts.
          </p>
        </div>
        <div style={{ display: "flex", gap: "8px", alignItems: "center", flexWrap: "wrap" }}>
          <label style={styles.monthLabel}>
            Salary month
            <input
              type="month"
              value={salaryMonth}
              onChange={(event) => setSalaryMonth(event.target.value || getSalaryMonthKey())}
              style={{ ...financeStyles.input, width: "170px" }}
            />
          </label>
        </div>
      </div>

      <div style={financeStyles.kpiGrid}>
        <div style={{ ...financeStyles.kpiCard, borderTop: "3px solid #8b5cf6" }}>
          <span style={financeStyles.kpiLabel}>Monthly Salary</span>
          <div style={financeStyles.kpiValue}>{formatINR(summary.monthly)}</div>
          <div style={financeStyles.kpiSub}>{summary.employees} active staff</div>
        </div>
        <div style={{ ...financeStyles.kpiCard, borderTop: "3px solid #10b981" }}>
          <span style={financeStyles.kpiLabel}>Paid</span>
          <div style={{ ...financeStyles.kpiValue, color: "#047857" }}>{formatINR(summary.paid)}</div>
          <div style={financeStyles.kpiSub}>{summary.paidEmployees} fully paid</div>
        </div>
        <div style={{ ...financeStyles.kpiCard, borderTop: "3px solid #f59e0b" }}>
          <span style={financeStyles.kpiLabel}>Pending</span>
          <div style={{ ...financeStyles.kpiValue, color: "#b45309" }}>{formatINR(summary.pending)}</div>
          <div style={financeStyles.kpiSub}>{summary.pendingEmployees} staff pending</div>
        </div>
        <div style={{ ...financeStyles.kpiCard, borderTop: "3px solid #0ea5e9" }}>
          <span style={financeStyles.kpiLabel}>Payment Progress</span>
          <div style={financeStyles.kpiValue}>
            {summary.monthly > 0 ? `${Math.min(100, Math.round((summary.paid / summary.monthly) * 100))}%` : "0%"}
          </div>
          <div style={financeStyles.kpiSub}>{formatSalaryMonth(salaryMonth)}</div>
        </div>
      </div>

      <div style={financeStyles.card}>
        <div style={financeStyles.cardHeader}>
          <div>
            <h3 style={financeStyles.cardTitle}>Salary register</h3>
            <span style={styles.cardCaption}>{formatSalaryMonth(salaryMonth)}</span>
          </div>
          <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
            <input
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Search employee or staff ID"
              style={{ ...financeStyles.input, width: "230px" }}
            />
            <select
              value={statusFilter}
              onChange={(event) => setStatusFilter(event.target.value)}
              style={financeStyles.select}
            >
              <option value="all">All statuses</option>
              <option value={SALARY_STATUS.PAID}>Paid</option>
              <option value={SALARY_STATUS.PARTIALLY_PAID}>Partially paid</option>
              <option value={SALARY_STATUS.PENDING}>Pending</option>
            </select>
          </div>
        </div>

        {filteredRows.length === 0 ? (
          <div style={styles.empty}>No staff records match the selected filters</div>
        ) : (
          <div style={financeStyles.tableWrap}>
            <table style={financeStyles.table}>
              <thead>
                <tr>
                  <th style={financeStyles.th}>Employee</th>
                  <th style={financeStyles.th}>Designation</th>
                  <th style={{ ...financeStyles.th, textAlign: "right" }}>Monthly Salary</th>
                  <th style={{ ...financeStyles.th, textAlign: "right" }}>Paid</th>
                  <th style={{ ...financeStyles.th, textAlign: "right" }}>Pending</th>
                  <th style={financeStyles.th}>Status</th>
                  <th style={financeStyles.th}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {filteredRows.map((row) => (
                  <tr key={row.staffId}>
                    <td style={financeStyles.td}>
                      <strong>{row.name || row.staffId}</strong>
                      <div style={styles.tableSub}>{row.staffId}</div>
                    </td>
                    <td style={financeStyles.td}>
                      {String(row.role || "Staff").replace(/_/g, " ")}
                    </td>
                    <td style={{ ...financeStyles.td, textAlign: "right", fontWeight: 700 }}>
                      {row.monthlySalary > 0 ? formatINR(row.monthlySalary) : "Not configured"}
                    </td>
                    <td style={{ ...financeStyles.td, textAlign: "right" }}>{formatINR(row.amountPaid)}</td>
                    <td style={{ ...financeStyles.td, textAlign: "right" }}>{formatINR(row.pendingAmount)}</td>
                    <td style={financeStyles.td}>
                      <StatusBadge status={row.status} />
                    </td>
                    <td style={financeStyles.td}>
                      <div style={{ display: "flex", gap: "6px", flexWrap: "wrap" }}>
                        {canManageSalary && (
                          <button type="button" onClick={() => openConfigModal(row)} style={styles.smallBtn}>
                            {row.hasConfig ? "Edit salary" : "Configure"}
                          </button>
                        )}
                        {canManageSalary && (
                          <button
                            type="button"
                            onClick={() => openPaymentModal(row)}
                            disabled={!row.hasConfig || row.pendingAmount <= 0}
                            style={{
                              ...styles.smallPrimaryBtn,
                              opacity: !row.hasConfig || row.pendingAmount <= 0 ? 0.45 : 1,
                              cursor: !row.hasConfig || row.pendingAmount <= 0 ? "not-allowed" : "pointer",
                            }}
                          >
                            Pay
                          </button>
                        )}
                        <button type="button" onClick={() => setHistoryModal(row)} style={styles.smallBtn}>
                          History
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {configModal && (
        <ModalShell
          title="Configure salary"
          subtitle={`${configModal.name || configModal.staffId} • ${formatSalaryMonth(salaryMonth)}`}
          onClose={() => setConfigModal(null)}
        >
          <form onSubmit={handleSaveConfig}>
            <div style={financeStyles.formGrid2}>
              <div>
                <label style={financeStyles.fieldLabel}>Monthly salary</label>
                <input
                  type="number"
                  min="1"
                  step="0.01"
                  value={configSalary}
                  onChange={(event) => setConfigSalary(event.target.value)}
                  style={financeStyles.input}
                  required
                />
              </div>
              <div>
                <label style={financeStyles.fieldLabel}>Terminal</label>
                <select
                  value={configTerminal}
                  onChange={(event) => setConfigTerminal(event.target.value)}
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
            <div style={{ display: "flex", justifyContent: "flex-end", gap: "8px", marginTop: "18px" }}>
              <button type="button" onClick={() => setConfigModal(null)} style={financeStyles.secondaryBtn}>
                Cancel
              </button>
              <button type="submit" disabled={saving} style={financeStyles.primaryBtn}>
                {saving ? "Saving..." : "Save salary"}
              </button>
            </div>
          </form>
        </ModalShell>
      )}

      {paymentModal && (
        <ModalShell
          title="Record salary payment"
          subtitle={`${paymentModal.name || paymentModal.staffId} • pending ${formatINR(paymentModal.pendingAmount)}`}
          onClose={() => setPaymentModal(null)}
        >
          <form onSubmit={handleRecordPayment}>
            <div style={financeStyles.formGrid2}>
              <div>
                <label style={financeStyles.fieldLabel}>Amount</label>
                <input
                  type="number"
                  min="0.01"
                  max={paymentModal.pendingAmount}
                  step="0.01"
                  value={paymentAmount}
                  onChange={(event) => setPaymentAmount(event.target.value)}
                  style={financeStyles.input}
                  required
                />
              </div>
              <div>
                <label style={financeStyles.fieldLabel}>Payment date</label>
                <input
                  type="date"
                  value={paymentDate}
                  onChange={(event) => setPaymentDate(event.target.value)}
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
                  {["Cash", "UPI", "Card", "Bank Transfer", "Cheque"].map((method) => (
                    <option key={method} value={method}>
                      {method}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label style={financeStyles.fieldLabel}>Terminal</label>
                <select
                  value={paymentTerminal}
                  onChange={(event) => setPaymentTerminal(event.target.value)}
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
              <label style={financeStyles.fieldLabel}>Note</label>
              <input
                value={paymentNote}
                onChange={(event) => setPaymentNote(event.target.value)}
                placeholder="Optional payment note"
                style={financeStyles.input}
              />
            </div>
            <div style={{ display: "flex", justifyContent: "flex-end", gap: "8px", marginTop: "18px" }}>
              <button type="button" onClick={() => setPaymentModal(null)} style={financeStyles.secondaryBtn}>
                Cancel
              </button>
              <button type="submit" disabled={saving} style={financeStyles.primaryBtn}>
                {saving ? "Recording..." : "Record payment"}
              </button>
            </div>
          </form>
        </ModalShell>
      )}

      {historyModal && (
        <ModalShell
          title="Salary history"
          subtitle={`${historyModal.name || historyModal.staffId} • ${historyModal.staffId}`}
          onClose={() => setHistoryModal(null)}
        >
          {staffHistory.length === 0 ? (
            <div style={styles.empty}>No salary history recorded yet</div>
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
              {staffHistory.map((record) => {
                const totals = getSalaryRecordTotals(record);
                return (
                  <div key={record.id} style={styles.historyCard}>
                    <div style={{ display: "flex", justifyContent: "space-between", gap: "12px", flexWrap: "wrap" }}>
                      <strong>{formatSalaryMonth(record.salaryMonth)}</strong>
                      <StatusBadge status={totals.status} />
                    </div>
                    <div style={styles.historyMeta}>
                      Salary {formatINR(totals.monthlySalary)} • Paid {formatINR(totals.amountPaid)} • Pending{" "}
                      {formatINR(totals.pendingAmount)}
                    </div>
                    {(record.payments || []).length > 0 ? (
                      <div style={{ marginTop: "8px", display: "flex", flexDirection: "column", gap: "5px" }}>
                        {record.payments.map((payment) => (
                          <div key={payment.id} style={styles.paymentRow}>
                            <span>{formatDateShort(payment.paymentDate || payment.paidAtMs)}</span>
                            <span>{payment.paymentMethod || "Bank Transfer"}</span>
                            <strong>{formatINR(payment.amount)}</strong>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <div style={styles.historyMeta}>No payments recorded</div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </ModalShell>
      )}
    </div>
  );
}

const styles = {
  monthLabel: {
    display: "flex",
    flexDirection: "column",
    gap: "4px",
    fontSize: "11px",
    fontWeight: 800,
    color: "#64748b",
    textTransform: "uppercase",
    letterSpacing: "0.04em",
  },
  cardCaption: {
    display: "block",
    marginTop: "3px",
    fontSize: "11.5px",
    color: "#64748b",
  },
  tableSub: {
    marginTop: "2px",
    fontSize: "10.5px",
    color: "#94a3b8",
    fontWeight: 600,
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
  smallPrimaryBtn: {
    border: "none",
    backgroundColor: "#4f46e5",
    color: "#ffffff",
    borderRadius: "8px",
    padding: "6px 10px",
    fontSize: "11.5px",
    fontWeight: 800,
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
  historyCard: {
    border: "1px solid #e2e8f0",
    borderRadius: "11px",
    padding: "12px",
    backgroundColor: "#f8fafc",
  },
  historyMeta: {
    marginTop: "5px",
    color: "#64748b",
    fontSize: "11.5px",
  },
  paymentRow: {
    display: "grid",
    gridTemplateColumns: "1fr 1fr auto",
    gap: "8px",
    padding: "6px 8px",
    borderRadius: "8px",
    backgroundColor: "#ffffff",
    border: "1px solid #e2e8f0",
    fontSize: "11.5px",
    color: "#475569",
  },
};
