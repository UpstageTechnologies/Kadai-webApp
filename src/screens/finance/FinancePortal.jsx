import { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { collection, doc, onSnapshot, updateDoc } from "firebase/firestore";
import { db } from "../../utils/firebase";
import {
  ROLE_IDS,
  hasFinancePermission,
  normalizeRole,
  performFullLogout,
} from "../../utils/authSession";
import {
  TIMEFRAME_OPTIONS,
  computeFinancialSnapshot,
  evaluateBudgetsVsActual,
  filterAuthorizedTerminals,
  formatDateTime,
  subscribeFinanceCollection,
} from "../../utils/financeService";
import { fetchAllShopSessions, fetchAllShopTransactions, subscribeTerminals } from "../../utils/terminalService";
import { subscribeWasteRecords } from "../../utils/wasteService";
import FinanceOverview from "./FinanceOverview";
import IncomeManagement from "./IncomeManagement";
import ExpenseManagement from "./ExpenseManagement";
import PurchaseSupplierFinance from "./PurchaseSupplierFinance";
import ReceivablesPayables from "./ReceivablesPayables";
import CashBankManagement from "./CashBankManagement";
import ProfitLossTerminal from "./ProfitLossTerminal";
import BudgetManagement from "./BudgetManagement";
import FinancialReports from "./FinancialReports";
import AuditLogsView from "./AuditLogsView";
import { financeStyles } from "./financeStyles";

const NAV_ITEMS = [
  { id: "overview", label: "Finance Dashboard", icon: "📊", perm: "view_dashboard" },
  { id: "income", label: "Income Management", icon: "💰", perm: "manage_income" },
  { id: "expenses", label: "Expense Management", icon: "🧾", perm: "submit_expense" },
  { id: "purchases", label: "Purchases & Suppliers", icon: "🚚", perm: "manage_purchases_suppliers" },
  { id: "ar_ap", label: "Receivables & Payables", icon: "⚖️", perm: "manage_receivables" },
  { id: "cash_bank", label: "Cash & Bank", icon: "🏦", perm: "manage_cash_bank" },
  { id: "pnl", label: "Profit & Loss / Terminals", icon: "📈", perm: "view_dashboard" },
  { id: "budgets", label: "Budget Management", icon: "🎯", perm: "manage_budgets" },
  { id: "reports", label: "Financial Reports", icon: "📑", perm: "manage_reports" },
  { id: "audit", label: "Audit Logs", icon: "🛡️", perm: "view_audit_logs" },
];

export default function FinancePortal({ authSession, portalMode = "finance_manager" }) {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const shopId = authSession?.uid || "";
  const actorContext = authSession?.sessionContext;
  const storeProfile = authSession?.storeProfile || {};
  const storeName =
    storeProfile?.storeName ||
    storeProfile?.shopName ||
    localStorage.getItem("store_name") ||
    "Kadai Pro Store";

  const urlTab = searchParams.get("tab") || "overview";
  const activeTab = NAV_ITEMS.some((n) => n.id === urlTab) ? urlTab : "overview";
  const highlightedEntityId = searchParams.get("id") || "";
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  // Global Dashboard Filters
  const [timeframe, setTimeframe] = useState("this_month");
  const [customStartDate, setCustomStartDate] = useState("");
  const [customEndDate, setCustomEndDate] = useState("");
  const [terminalFilter, setTerminalFilter] = useState("all");

  // Notifications & Feedback
  const [notifOpen, setNotifOpen] = useState(false);
  const [toast, setToast] = useState(null);
  const [confirmState, setConfirmState] = useState(null);
  const [loading, setLoading] = useState(() => Boolean(authSession?.uid));
  const [loadError, setLoadError] = useState("");

  const showToast = useCallback((message, type = "success") => {
    setToast({ message, type });
    setTimeout(() => setToast(null), 4200);
  }, []);

  // Raw Firestore Collections
  const [salesList, setSalesList] = useState([]);
  const [onlineOrders, setOnlineOrders] = useState([]);
  const [purchasesList, setPurchasesList] = useState([]);
  const [invoicesList, setInvoicesList] = useState([]);
  const [customersList, setCustomersList] = useState([]);
  const [wasteRecords, setWasteRecords] = useState([]);
  const [shopProducts, setShopProducts] = useState([]);
  const [recipes, setRecipes] = useState([]);
  const [terminals, setTerminals] = useState([]);
  const [terminalTxns, setTerminalTxns] = useState([]);
  const [terminalSessions, setTerminalSessions] = useState([]);

  // Finance Collections
  const [incomesList, setIncomesList] = useState([]);
  const [expensesList, setExpensesList] = useState([]);
  const [bankAccounts, setBankAccounts] = useState([]);
  const [cashBankTxns, setCashBankTxns] = useState([]);
  const [reconciliations, setReconciliations] = useState([]);
  const [supplierPayments, setSupplierPayments] = useState([]);
  const [budgetsList, setBudgetsList] = useState([]);
  const [auditLogs, setAuditLogs] = useState([]);
  const [notifications, setNotifications] = useState([]);

  const handleSelectTab = (tabId, entityId = "") => {
    setMobileMenuOpen(false);
    setSearchParams(entityId ? { tab: tabId, id: entityId } : { tab: tabId }, { replace: true });
  };

  // Subscribe to all relevant Firestore collections
  useEffect(() => {
    if (!shopId) {
      return undefined;
    }

    let gotSales = false;
    const markReady = () => {
      if (gotSales) setLoading(false);
    };

    const unsubs = [
      onSnapshot(
        collection(db, "users", shopId, "sales"),
        (snap) => {
          setSalesList(snap.docs.map((d) => ({ id: d.id, ...d.data() })));
          gotSales = true;
          markReady();
        },
        (err) => {
          setLoadError(err.message);
          setLoading(false);
        }
      ),
      onSnapshot(collection(db, "users", shopId, "local_orders"), (snap) => {
        const local = snap.docs.map((d) => ({ id: d.id, isGlobalMode: false, ...d.data() }));
        setOnlineOrders((prev) => [...prev.filter((o) => o.isGlobalMode), ...local]);
      }),
      onSnapshot(collection(db, "users", shopId, "global_orders"), (snap) => {
        const glob = snap.docs.map((d) => ({ id: d.id, isGlobalMode: true, ...d.data() }));
        setOnlineOrders((prev) => [...prev.filter((o) => !o.isGlobalMode), ...glob]);
      }),
      onSnapshot(collection(db, "users", shopId, "purchases"), (snap) => {
        setPurchasesList(snap.docs.map((d) => ({ id: d.id, ...d.data() })));
      }),
      onSnapshot(collection(db, "users", shopId, "invoices"), (snap) => {
        const loc = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
        setInvoicesList((prev) => [...prev.filter((i) => i._isGlobalInv), ...loc]);
      }),
      onSnapshot(collection(db, "users", shopId, "global_invoices"), (snap) => {
        const gl = snap.docs.map((d) => ({ id: d.id, _isGlobalInv: true, ...d.data() }));
        setInvoicesList((prev) => [...prev.filter((i) => !i._isGlobalInv), ...gl]);
      }),
      onSnapshot(collection(db, "users", shopId, "customers"), (snap) => {
        setCustomersList(snap.docs.map((d) => ({ id: d.id, ...d.data() })));
      }),
      onSnapshot(collection(db, "users", shopId, "inventory"), (snap) => {
        const inv = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
        setShopProducts((prev) => [...prev.filter((p) => p._isMenu), ...inv]);
      }),
      onSnapshot(collection(db, "users", shopId, "restaurant_menu"), (snap) => {
        const menu = snap.docs.map((d) => ({ id: d.id, _isMenu: true, ...d.data() }));
        setShopProducts((prev) => [...prev.filter((p) => !p._isMenu), ...menu]);
      }),
      onSnapshot(collection(db, "users", shopId, "recipes"), (snap) => {
        setRecipes(snap.docs.map((d) => ({ id: d.id, ...d.data() })));
      }),
      subscribeWasteRecords(db, shopId, setWasteRecords),
      subscribeTerminals(db, shopId, (terms) => {
        setTerminals(terms);
        fetchAllShopTransactions(db, shopId, terms)
          .then(setTerminalTxns)
          .catch(() => {});
        fetchAllShopSessions(db, shopId, terms)
          .then(setTerminalSessions)
          .catch(() => {});
      }),
      subscribeFinanceCollection(db, shopId, "finance_incomes", setIncomesList),
      subscribeFinanceCollection(db, shopId, "finance_expenses", setExpensesList),
      subscribeFinanceCollection(db, shopId, "finance_bank_accounts", setBankAccounts),
      subscribeFinanceCollection(db, shopId, "finance_cash_bank_txns", setCashBankTxns),
      subscribeFinanceCollection(db, shopId, "finance_cash_reconciliations", setReconciliations),
      subscribeFinanceCollection(db, shopId, "finance_supplier_payments", setSupplierPayments),
      subscribeFinanceCollection(db, shopId, "finance_budgets", setBudgetsList),
      subscribeFinanceCollection(db, shopId, "finance_audit_logs", setAuditLogs),
      subscribeFinanceCollection(db, shopId, "owner_notifications", (list) => {
        setNotifications(list.slice(0, 60));
      }),
    ];

    const fallbackTimer = setTimeout(() => setLoading(false), 2500);
    return () => {
      clearTimeout(fallbackTimer);
      unsubs.forEach((u) => {
        try {
          if (typeof u === "function") u();
        } catch (unsubErr) {
          console.warn("Unsubscribe notice:", unsubErr);
        }
      });
    };
  }, [shopId]);

  const authorizedTerminals = useMemo(
    () => filterAuthorizedTerminals(terminals, actorContext),
    [terminals, actorContext]
  );

  const snapshot = useMemo(
    () =>
      computeFinancialSnapshot({
        salesList,
        terminalTransactions: terminalTxns,
        onlineOrders,
        purchasesList,
        invoicesList,
        incomesList,
        expensesList,
        wasteRecords,
        customersList,
        bankAccounts,
        cashBankTxns,
        reconciliations,
        supplierPayments,
        terminalSessions,
        terminals,
        shopProducts,
        recipes,
        timeframe,
        startDate: customStartDate,
        endDate: customEndDate,
        terminalFilter,
        sessionContext: actorContext,
      }),
    [
      salesList,
      terminalTxns,
      onlineOrders,
      purchasesList,
      invoicesList,
      incomesList,
      expensesList,
      wasteRecords,
      customersList,
      bankAccounts,
      cashBankTxns,
      reconciliations,
      supplierPayments,
      terminalSessions,
      terminals,
      shopProducts,
      recipes,
      timeframe,
      customStartDate,
      customEndDate,
      terminalFilter,
      actorContext,
    ]
  );

  const budgetsEvaluated = useMemo(
    () => evaluateBudgetsVsActual(budgetsList, expensesList, actorContext),
    [budgetsList, expensesList, actorContext]
  );

  const visibleNavItems = useMemo(() => {
    return NAV_ITEMS.filter((item) => {
      if (!actorContext?.isStaff) return true;
      if (item.id === "overview") return hasFinancePermission(actorContext, "view_dashboard");
      return hasFinancePermission(actorContext, item.perm);
    });
  }, [actorContext]);

  const roleRelevantNotifications = useMemo(() => {
    const myRole = normalizeRole(actorContext?.role || ROLE_IDS.OWNER);
    return notifications.filter((n) => {
      if (!Array.isArray(n.targetRoles) || n.targetRoles.length === 0) {
        return myRole === ROLE_IDS.OWNER;
      }
      return n.targetRoles.includes(myRole) || myRole === ROLE_IDS.OWNER;
    });
  }, [notifications, actorContext]);

  const unreadNotifCount = roleRelevantNotifications.filter((n) => !n.read).length;

  const handleNotificationClick = async (n) => {
    setNotifOpen(false);
    if (!n.read && n.id) {
      try {
        await updateDoc(doc(db, "users", shopId, "owner_notifications", n.id), { read: true });
      } catch (notifErr) {
        console.warn("Mark notification read notice:", notifErr);
      }
    }
    const targetTab = n.targetTab || n.data?.targetTab || "overview";
    const entityId = n.entityId || n.data?.entityId || "";
    if (NAV_ITEMS.some((i) => i.id === targetTab)) {
      handleSelectTab(targetTab, entityId);
    }
  };

  const roleBadgeLabel = !actorContext?.isStaff
    ? "ADMIN / OWNER"
    : normalizeRole(actorContext?.role) === ROLE_IDS.FINANCE_MANAGER
    ? "FINANCE MANAGER"
    : portalMode === "accountant" || normalizeRole(actorContext?.role) === ROLE_IDS.ACCOUNTANT
    ? "ACCOUNTANT"
    : String(actorContext?.role || "FINANCE").toUpperCase();

  return (
    <div style={{ minHeight: "100vh", backgroundColor: "#f8fafc", display: "flex", fontFamily: "system-ui, -apple-system, sans-serif", color: "#0f172a" }}>
      {/* Desktop Sidebar */}
      <aside className="finance-desktop-sidebar" style={portalStyles.sidebar}>
        <div style={portalStyles.sidebarBrand}>
          <div style={portalStyles.brandLogo}>💼</div>
          <div>
            <div style={{ fontWeight: "800", fontSize: "14.5px", color: "#0f172a" }}>{storeName}</div>
            <div style={{ fontSize: "10.5px", fontWeight: "800", color: "#4f46e5", letterSpacing: "0.04em" }}>{roleBadgeLabel}</div>
          </div>
        </div>

        <div style={portalStyles.sidebarNav}>
          {visibleNavItems.map((item) => {
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleSelectTab(item.id)}
                style={{
                  ...portalStyles.navItem,
                  backgroundColor: active ? "#eef2ff" : "transparent",
                  color: active ? "#4338ca" : "#475569",
                  fontWeight: active ? "800" : "600",
                }}
              >
                <span style={{ fontSize: "16px" }}>{item.icon}</span>
                <span>{item.label}</span>
              </button>
            );
          })}
        </div>

        <div style={portalStyles.sidebarFooter}>
          <div style={{ fontSize: "12px", fontWeight: "700", color: "#0f172a" }}>{actorContext?.actorName}</div>
          <div style={{ fontSize: "11px", color: "#64748b", marginBottom: "10px" }}>
            ID: {actorContext?.actorId}
          </div>
          {!actorContext?.isStaff && (
            <button
              type="button"
              onClick={() => navigate("/dashboard")}
              style={{ ...financeStyles.secondaryBtn, width: "100%", justifyContent: "center", marginBottom: "8px" }}
            >
              🏪 Back to POS / Admin
            </button>
          )}
          <button
            type="button"
            onClick={performFullLogout}
            style={{ ...financeStyles.dangerBtn, width: "100%", padding: "8px 12px" }}
          >
            🚪 Logout
          </button>
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div style={financeStyles.modalOverlay} onClick={() => setMobileMenuOpen(false)}>
          <aside
            style={{
              position: "fixed",
              left: 0,
              top: 0,
              bottom: 0,
              width: "270px",
              backgroundColor: "#ffffff",
              padding: "16px",
              display: "flex",
              flexDirection: "column",
              justifyContent: "space-between",
              zIndex: 100001,
              overflowY: "auto",
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <div>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "14px" }}>
                <strong style={{ fontSize: "15px" }}>💼 {storeName}</strong>
                <button type="button" onClick={() => setMobileMenuOpen(false)} style={{ border: "none", background: "none", fontSize: "18px", cursor: "pointer" }}>✕</button>
              </div>
              <div style={{ display: "flex", flexDirection: "column", gap: "4px" }}>
                {visibleNavItems.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => handleSelectTab(item.id)}
                    style={{
                      ...portalStyles.navItem,
                      backgroundColor: activeTab === item.id ? "#eef2ff" : "transparent",
                      color: activeTab === item.id ? "#4338ca" : "#475569",
                    }}
                  >
                    <span>{item.icon}</span>
                    <span>{item.label}</span>
                  </button>
                ))}
              </div>
            </div>
            <div style={{ paddingTop: "12px", borderTop: "1px solid #e2e8f0" }}>
              {!actorContext?.isStaff && (
                <button
                  type="button"
                  onClick={() => navigate("/dashboard")}
                  style={{ ...financeStyles.secondaryBtn, width: "100%", justifyContent: "center", marginBottom: "8px" }}
                >
                  🏪 Back to POS / Admin
                </button>
              )}
              <button type="button" onClick={performFullLogout} style={{ ...financeStyles.dangerBtn, width: "100%", padding: "9px" }}>
                🚪 Logout
              </button>
            </div>
          </aside>
        </div>
      )}

      {/* Main Content */}
      <div style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column" }}>
        {/* Top Bar */}
        <header style={portalStyles.topbar}>
          <div style={{ display: "flex", alignItems: "center", gap: "10px", flexWrap: "wrap" }}>
            <button
              type="button"
              className="finance-mobile-menu-btn"
              onClick={() => setMobileMenuOpen(true)}
              style={portalStyles.mobileMenuBtn}
              aria-label="Open menu"
            >
              ☰
            </button>
            <div>
              <div style={{ fontWeight: "800", fontSize: "15px", color: "#0f172a" }}>
                {NAV_ITEMS.find((n) => n.id === activeTab)?.label || "Finance Dashboard"}
              </div>
              <div style={{ fontSize: "11px", color: "#64748b" }}>
                {roleBadgeLabel} • Real-time Firebase Financial Ledger
              </div>
            </div>
          </div>

          {/* Global Filters & Notifications */}
          <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
            <select value={timeframe} onChange={(e) => setTimeframe(e.target.value)} style={financeStyles.select}>
              {TIMEFRAME_OPTIONS.map((opt) => (
                <option key={opt.id} value={opt.id}>{opt.label}</option>
              ))}
            </select>

            {timeframe === "custom" && (
              <>
                <input type="date" value={customStartDate} onChange={(e) => setCustomStartDate(e.target.value)} style={{ ...financeStyles.input, width: "140px" }} />
                <input type="date" value={customEndDate} onChange={(e) => setCustomEndDate(e.target.value)} style={{ ...financeStyles.input, width: "140px" }} />
              </>
            )}

            <select value={terminalFilter} onChange={(e) => setTerminalFilter(e.target.value)} style={financeStyles.select}>
              <option value="all">All Terminals ({authorizedTerminals.length || 1})</option>
              <option value="legacy_counter">Main Counter</option>
              {authorizedTerminals.map((t) => (
                <option key={t.id} value={t.id}>{t.name} ({t.code})</option>
              ))}
              <option value="online_store">Online Shopping</option>
            </select>

            {/* Notification Bell */}
            <div style={{ position: "relative" }}>
              <button
                type="button"
                onClick={() => setNotifOpen(!notifOpen)}
                style={{
                  ...financeStyles.secondaryBtn,
                  backgroundColor: notifOpen ? "#eef2ff" : "#ffffff",
                  borderColor: notifOpen ? "#6366f1" : "#cbd5e1",
                }}
              >
                <span>🔔</span>
                {unreadNotifCount > 0 && (
                  <span style={{ backgroundColor: "#dc2626", color: "#fff", borderRadius: "999px", padding: "1px 6px", fontSize: "10.5px", fontWeight: "800" }}>
                    {unreadNotifCount}
                  </span>
                )}
              </button>

              {notifOpen && (
                <div style={portalStyles.notifPanel} onClick={(e) => e.stopPropagation()}>
                  <div style={{ padding: "12px 14px", borderBottom: "1px solid #e2e8f0", display: "flex", justifyContent: "space-between", alignItems: "center", backgroundColor: "#0f172a", color: "#fff" }}>
                    <strong style={{ fontSize: "13px" }}>🔔 Finance Alerts ({roleRelevantNotifications.length})</strong>
                    <button type="button" onClick={() => setNotifOpen(false)} style={{ border: "none", background: "none", color: "#94a3b8", cursor: "pointer" }}>✕</button>
                  </div>
                  <div style={{ maxHeight: "360px", overflowY: "auto", padding: "8px" }}>
                    {roleRelevantNotifications.length === 0 ? (
                      <div style={{ padding: "24px", textAlign: "center", color: "#94a3b8", fontSize: "12.5px" }}>
                        No financial alerts right now.
                      </div>
                    ) : (
                      roleRelevantNotifications.map((n) => (
                        <div
                          key={n.id}
                          onClick={() => handleNotificationClick(n)}
                          style={{
                            padding: "10px",
                            borderRadius: "9px",
                            marginBottom: "6px",
                            cursor: "pointer",
                            backgroundColor: n.read ? "#f8fafc" : "#eef2ff",
                            border: "1px solid #e2e8f0",
                          }}
                        >
                          <div style={{ display: "flex", justifyContent: "space-between", fontSize: "12px", fontWeight: "800", color: "#0f172a" }}>
                            <span>{n.title}</span>
                            {!n.read && <span style={{ color: "#4f46e5", fontSize: "10px" }}>NEW</span>}
                          </div>
                          <div style={{ fontSize: "11.5px", color: "#475569", marginTop: "3px" }}>{n.body}</div>
                          <div style={{ fontSize: "10.5px", color: "#94a3b8", marginTop: "3px" }}>{formatDateTime(n.createdAtMs || n.createdAt)}</div>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              )}
            </div>
          </div>
        </header>

        {/* Error Banner */}
        {loadError && (
          <div style={{ margin: "16px 24px 0", padding: "12px 16px", borderRadius: "10px", backgroundColor: "#fef2f2", border: "1px solid #fecaca", color: "#b91c1c", fontSize: "13px", fontWeight: "700" }}>
            ⚠️ Financial Data Sync Warning: {loadError}
          </div>
        )}

        {/* Active Module Content */}
        <main style={{ padding: "22px 24px", maxWidth: "1440px", width: "100%", margin: "0 auto", boxSizing: "border-box" }}>
          {activeTab === "overview" && (
            <FinanceOverview
              snapshot={snapshot}
              budgetsEvaluated={budgetsEvaluated}
              onNavigateTab={(t) => handleSelectTab(t)}
              loading={loading}
            />
          )}

          {activeTab === "income" && (
            <IncomeManagement
              db={db}
              shopId={shopId}
              actorContext={actorContext}
              incomesList={incomesList}
              unifiedSales={snapshot.unifiedSales}
              terminals={authorizedTerminals}
              bankAccounts={bankAccounts}
              timeframe={timeframe}
              startDate={customStartDate}
              endDate={customEndDate}
              terminalFilter={terminalFilter}
              onToast={showToast}
              onConfirm={setConfirmState}
            />
          )}

          {activeTab === "expenses" && (
            <ExpenseManagement
              db={db}
              shopId={shopId}
              actorContext={actorContext}
              expensesList={expensesList}
              suppliersList={snapshot.suppliers}
              terminals={authorizedTerminals}
              bankAccounts={bankAccounts}
              timeframe={timeframe}
              startDate={customStartDate}
              endDate={customEndDate}
              terminalFilter={terminalFilter}
              highlightedEntityId={highlightedEntityId}
              onToast={showToast}
            />
          )}

          {activeTab === "purchases" && (
            <PurchaseSupplierFinance
              db={db}
              shopId={shopId}
              actorContext={actorContext}
              deduplicatedPurchases={snapshot.deduplicatedPurchases}
              suppliers={snapshot.suppliers}
              supplierPayments={supplierPayments}
              bankAccounts={bankAccounts}
              highlightedEntityId={highlightedEntityId}
              onToast={showToast}
            />
          )}

          {activeTab === "ar_ap" && (
            <ReceivablesPayables
              db={db}
              shopId={shopId}
              actorContext={actorContext}
              receivableCustomers={snapshot.receivableCustomers}
              deduplicatedPurchases={snapshot.deduplicatedPurchases}
              unifiedSales={snapshot.unifiedSales}
              bankAccounts={bankAccounts}
              onToast={showToast}
            />
          )}

          {activeTab === "cash_bank" && (
            <CashBankManagement
              db={db}
              shopId={shopId}
              actorContext={actorContext}
              snapshot={snapshot}
              cashBankTxns={cashBankTxns}
              reconciliations={reconciliations}
              terminals={authorizedTerminals}
              highlightedEntityId={highlightedEntityId}
              onToast={showToast}
            />
          )}

          {activeTab === "pnl" && <ProfitLossTerminal snapshot={snapshot} />}

          {activeTab === "budgets" && (
            <BudgetManagement
              db={db}
              shopId={shopId}
              actorContext={actorContext}
              budgetsList={budgetsList}
              expensesList={expensesList}
              terminals={authorizedTerminals}
              onToast={showToast}
            />
          )}

          {activeTab === "reports" && (
            <FinancialReports
              storeName={storeName}
              snapshot={snapshot}
              incomesList={incomesList}
              expensesList={expensesList}
              reconciliations={reconciliations}
              budgetsEvaluated={budgetsEvaluated}
              terminals={authorizedTerminals}
              timeframe={timeframe}
              startDate={customStartDate}
              endDate={customEndDate}
              terminalFilter={terminalFilter}
            />
          )}

          {activeTab === "audit" && <AuditLogsView auditLogs={auditLogs} />}
        </main>
      </div>

      {/* Toast Notification */}
      {toast && (
        <div
          style={{
            position: "fixed",
            bottom: "24px",
            right: "24px",
            backgroundColor: toast.type === "error" ? "#b91c1c" : "#0f172a",
            color: "#ffffff",
            padding: "12px 18px",
            borderRadius: "12px",
            fontSize: "13px",
            fontWeight: "700",
            boxShadow: "0 12px 30px rgba(15, 23, 42, 0.25)",
            zIndex: 100005,
          }}
        >
          {toast.type === "error" ? "❌ " : "✅ "}
          {toast.message}
        </div>
      )}

      {/* Confirmation Dialog */}
      {confirmState && (
        <div style={financeStyles.modalOverlay} onClick={() => setConfirmState(null)}>
          <div style={{ ...financeStyles.modalBox, maxWidth: "420px" }} onClick={(e) => e.stopPropagation()}>
            <h3 style={financeStyles.cardTitle}>{confirmState.title}</h3>
            <p style={{ fontSize: "13px", color: "#475569", margin: "10px 0 18px" }}>{confirmState.message}</p>
            <div style={{ display: "flex", justifyContent: "flex-end", gap: "8px" }}>
              <button type="button" onClick={() => setConfirmState(null)} style={financeStyles.secondaryBtn}>Cancel</button>
              <button
                type="button"
                onClick={async () => {
                  const fn = confirmState.onConfirm;
                  setConfirmState(null);
                  if (fn) await fn();
                }}
                style={confirmState.danger ? financeStyles.dangerBtn : financeStyles.primaryBtn}
              >
                {confirmState.confirmLabel || "Confirm"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Responsive CSS for sidebar/mobile */}
      <style>{`
        .finance-mobile-menu-btn { display: none; }
        @media (max-width: 960px) {
          .finance-desktop-sidebar { display: none !important; }
          .finance-mobile-menu-btn { display: inline-flex !important; }
        }
      `}</style>
    </div>
  );
}

const portalStyles = {
  sidebar: {
    width: "256px",
    flexShrink: 0,
    backgroundColor: "#ffffff",
    borderRight: "1px solid #e2e8f0",
    display: "flex",
    flexDirection: "column",
    justifyContent: "space-between",
    position: "sticky",
    top: 0,
    height: "100vh",
    boxSizing: "border-box",
  },
  sidebarBrand: {
    padding: "18px 16px",
    borderBottom: "1px solid #f1f5f9",
    display: "flex",
    alignItems: "center",
    gap: "10px",
  },
  brandLogo: {
    width: "38px",
    height: "38px",
    borderRadius: "10px",
    backgroundColor: "#eef2ff",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    fontSize: "19px",
    flexShrink: 0,
  },
  sidebarNav: {
    flex: 1,
    overflowY: "auto",
    padding: "12px 10px",
    display: "flex",
    flexDirection: "column",
    gap: "3px",
  },
  navItem: {
    display: "flex",
    alignItems: "center",
    gap: "10px",
    padding: "10px 12px",
    borderRadius: "10px",
    border: "none",
    fontSize: "13px",
    cursor: "pointer",
    textAlign: "left",
    width: "100%",
  },
  sidebarFooter: {
    padding: "14px 16px",
    borderTop: "1px solid #f1f5f9",
    backgroundColor: "#f8fafc",
  },
  topbar: {
    backgroundColor: "#ffffff",
    borderBottom: "1px solid #e2e8f0",
    padding: "12px 24px",
    display: "flex",
    justifyContent: "space-between",
    alignItems: "center",
    flexWrap: "wrap",
    gap: "12px",
    position: "sticky",
    top: 0,
    zIndex: 40,
  },
  mobileMenuBtn: {
    padding: "7px 11px",
    borderRadius: "8px",
    border: "1.5px solid #cbd5e1",
    backgroundColor: "#ffffff",
    fontSize: "16px",
    fontWeight: "800",
    cursor: "pointer",
  },
  notifPanel: {
    position: "absolute",
    top: "calc(100% + 8px)",
    right: 0,
    width: "350px",
    maxWidth: "90vw",
    backgroundColor: "#ffffff",
    borderRadius: "14px",
    boxShadow: "0 18px 42px rgba(15, 23, 42, 0.2)",
    border: "1px solid #e2e8f0",
    zIndex: 1000,
    overflow: "hidden",
  },
};
