import { useMemo, useState } from "react";
import { formatDateTime } from "../../utils/financeService";
import { financeStyles, getBadgeColors } from "./financeStyles";

export default function AuditLogsView({ auditLogs = [] }) {
  const [search, setSearch] = useState("");
  const [actionFilter, setActionFilter] = useState("all");
  const [selectedLog, setSelectedLog] = useState(null);

  const filtered = useMemo(() => {
    return auditLogs.filter((l) => {
      if (actionFilter !== "all" && l.action !== actionFilter) return false;
      if (search.trim()) {
        const q = search.trim().toLowerCase();
        return (
          String(l.actorName || "").toLowerCase().includes(q) ||
          String(l.summary || "").toLowerCase().includes(q) ||
          String(l.reference || "").toLowerCase().includes(q) ||
          String(l.entityType || "").toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [auditLogs, actionFilter, search]);

  return (
    <div style={financeStyles.pageWrap}>
      <div style={financeStyles.sectionHeader}>
        <div>
          <h2 style={financeStyles.sectionTitle}>🛡️ Immutable Financial Audit Logs</h2>
          <p style={financeStyles.sectionSub}>
            Tracks every creation, edit, approval, rejection, payment, reconciliation &amp; reversal with actor &amp; value snapshots
          </p>
        </div>
      </div>

      <div style={financeStyles.toolbar}>
        <select value={actionFilter} onChange={(e) => setActionFilter(e.target.value)} style={financeStyles.select}>
          <option value="all">All Actions</option>
          <option value="create">Create</option>
          <option value="edit">Edit</option>
          <option value="approve">Approve</option>
          <option value="reject">Reject</option>
          <option value="pay">Payment</option>
          <option value="reconcile">Reconciliation</option>
          <option value="reversal">Reversal</option>
          <option value="role_permission_change">Permission Change</option>
        </select>

        <input
          type="text"
          placeholder="Search actor, ref, summary..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          style={{ ...financeStyles.input, width: "240px" }}
        />
      </div>

      <div style={financeStyles.card}>
        <div style={financeStyles.tableWrap}>
          <table style={financeStyles.table}>
            <thead>
              <tr>
                <th style={financeStyles.th}>Timestamp</th>
                <th style={financeStyles.th}>Actor &amp; Role</th>
                <th style={financeStyles.th}>Action</th>
                <th style={financeStyles.th}>Entity &amp; Ref</th>
                <th style={financeStyles.th}>Summary</th>
                <th style={{ ...financeStyles.th, textAlign: "right" }}>Details</th>
              </tr>
            </thead>
            <tbody>
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={6} style={{ ...financeStyles.td, textAlign: "center", padding: "36px", color: "#94a3b8" }}>
                    No audit log entries recorded yet.
                  </td>
                </tr>
              ) : (
                filtered.slice(0, 150).map((log) => {
                  const badge = getBadgeColors(
                    log.action === "approve" || log.action === "pay"
                      ? "approved"
                      : log.action === "reject" || log.action === "reversal"
                      ? "rejected"
                      : "pending"
                  );
                  return (
                    <tr key={log.id}>
                      <td style={{ ...financeStyles.td, whiteSpace: "nowrap", fontSize: "12px" }}>
                        {formatDateTime(log.createdAtMs || log.createdAt)}
                      </td>
                      <td style={financeStyles.td}>
                        <div style={{ fontWeight: "700" }}>{log.actorName || "Owner"}</div>
                        <div style={{ fontSize: "11px", color: "#64748b", textTransform: "uppercase" }}>{log.actorRole}</div>
                      </td>
                      <td style={financeStyles.td}>
                        <span style={{ padding: "2px 8px", borderRadius: "999px", fontSize: "10.5px", fontWeight: "700", backgroundColor: badge.bg, color: badge.color, textTransform: "uppercase" }}>
                          {log.action}
                        </span>
                      </td>
                      <td style={financeStyles.td}>
                        <div style={{ fontWeight: "700", textTransform: "capitalize" }}>{String(log.entityType || "").replace(/_/g, " ")}</div>
                        <div style={{ fontSize: "11px", color: "#64748b", fontFamily: "monospace" }}>{log.reference || log.entityId}</div>
                      </td>
                      <td style={financeStyles.td}>{log.summary}</td>
                      <td style={{ ...financeStyles.td, textAlign: "right" }}>
                        <button type="button" onClick={() => setSelectedLog(log)} style={{ ...financeStyles.secondaryBtn, padding: "4px 8px", fontSize: "11px" }}>
                          Inspect
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {selectedLog && (
        <div style={financeStyles.modalOverlay} onClick={() => setSelectedLog(null)}>
          <div style={financeStyles.modalBox} onClick={(e) => e.stopPropagation()}>
            <div style={financeStyles.cardHeader}>
              <h3 style={financeStyles.cardTitle}>🔍 Audit Snapshot — {selectedLog.reference || selectedLog.id}</h3>
              <button type="button" onClick={() => setSelectedLog(null)} style={{ border: "none", background: "none", fontSize: "18px", cursor: "pointer" }}>✕</button>
            </div>
            <div style={{ fontSize: "12.5px", color: "#334155", marginBottom: "12px" }}>
              <div><strong>Actor:</strong> {selectedLog.actorName} ({selectedLog.actorRole})</div>
              <div><strong>Time:</strong> {formatDateTime(selectedLog.createdAtMs || selectedLog.createdAt)}</div>
              <div><strong>Summary:</strong> {selectedLog.summary}</div>
            </div>
            {selectedLog.previousValues && (
              <div style={{ marginBottom: "10px" }}>
                <div style={{ fontSize: "11px", fontWeight: "800", color: "#dc2626", marginBottom: "4px" }}>PREVIOUS VALUES</div>
                <pre style={{ backgroundColor: "#fef2f2", padding: "10px", borderRadius: "8px", fontSize: "11.5px", overflowX: "auto" }}>
                  {JSON.stringify(selectedLog.previousValues, null, 2)}
                </pre>
              </div>
            )}
            {selectedLog.newValues && (
              <div>
                <div style={{ fontSize: "11px", fontWeight: "800", color: "#15803d", marginBottom: "4px" }}>NEW VALUES</div>
                <pre style={{ backgroundColor: "#f0fdf4", padding: "10px", borderRadius: "8px", fontSize: "11.5px", overflowX: "auto" }}>
                  {JSON.stringify(selectedLog.newValues, null, 2)}
                </pre>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
