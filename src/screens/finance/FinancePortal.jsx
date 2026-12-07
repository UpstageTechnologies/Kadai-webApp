import { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { collection, onSnapshot } from "firebase/firestore";
import { db } from "../../utils/firebase";
import {
  ROLE_IDS,
  normalizeRole,
  performFullLogout,
} from "../../utils/authSession";
import {
  TIMEFRAME_OPTIONS,
  filterAuthorizedTerminals,
  formatDateShort,
  subscribeFinanceCollection,
} from "../../utils/financeService";
import { computeFinanceDashboard } from "../../utils/financeDashboardService";
import { fetchAllShopTransactions, subscribeTerminals } from "../../utils/terminalService";
import { subscribeWasteRecords } from "../../utils/wasteService";
import FinanceDashboard from "./FinanceDashboard";
import SalesOverview from "./SalesOverview";
import StaffSalary from "./StaffSalary";
import Expenses from "./Expenses";
import StaffManagement from "../StaffManagement";
import WasteManagement from "../WasteManagement";
import { financeStyles } from "./financeStyles";

const NAV_ITEMS = [
  { id: "overview", label: "Finance Dashboard", title: "Finance Dashboard" },
  { id: "sales", label: "Sales Overview", title: "Sales Overview" },
  { id: "profit_loss", label: "Profit & Loss", title: "Profit & Loss" },
  { id: "waste", label: "Waste Loss", title: "Waste Loss" },
  { id: "expenses", label: "Expenses", title: "Expenses" },
  { id: "attendance", label: "Staff Attendance", title: "Staff Attendance" },
  { id: "salary", label: "Staff Salary", title: "Staff Salary" },
];

export default function FinancePortal({ authSession }) {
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
  const activeTab = NAV_ITEMS.some((item) => item.id === urlTab) ? urlTab : "overview";
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [timeframe, setTimeframe] = useState("this_month");
  const [customStartDate, setCustomStartDate] = useState("");
  const [customEndDate, setCustomEndDate] = useState("");
  const [terminalFilter, setTerminalFilter] = useState("all");
  const [toast, setToast] = useState(null);
  const [loading, setLoading] = useState(() => Boolean(authSession?.uid));
  const [loadError, setLoadError] = useState("");

  const [salesList, setSalesList] = useState([]);
  const [onlineOrders, setOnlineOrders] = useState([]);
  const [shopProducts, setShopProducts] = useState([]);
  const [recipes, setRecipes] = useState([]);
  const [terminals, setTerminals] = useState([]);
  const [terminalTxns, setTerminalTxns] = useState([]);
  const [expensesList, setExpensesList] = useState([]);
  const [salaryRecords, setSalaryRecords] = useState([]);
  const [wasteRecords, setWasteRecords] = useState([]);
  const [staffList, setStaffList] = useState([]);
  const isRestaurant =
    String(storeProfile?.shopType || storeProfile?.shop_type || localStorage.getItem("shop_type") || "")
      .trim()
      .toLowerCase() === "restaurant";

  const showToast = useCallback((message, type = "success") => {
    setToast({ message, type });
    setTimeout(() => setToast(null), 4000);
  }, []);

  const handleSelectTab = (tabId) => {
    setMobileMenuOpen(false);
    setSearchParams({ tab: tabId }, { replace: true });
  };

  useEffect(() => {
    if (!shopId) return undefined;

    let gotSales = false;
    const markReady = () => {
      if (gotSales) setLoading(false);
    };

    const unsubs = [
      onSnapshot(
        collection(db, "users", shopId, "sales"),
        (snap) => {
          setSalesList(snap.docs.map((docSnap) => ({ id: docSnap.id, ...docSnap.data() })));
          gotSales = true;
          markReady();
        },
        (err) => {
          setLoadError(err.message);
          setLoading(false);
        }
      ),
      onSnapshot(
        collection(db, "users", shopId, "local_orders"),
        (snap) => {
          const local = snap.docs.map((docSnap) => ({
            id: docSnap.id,
            isGlobalMode: false,
            ...docSnap.data(),
          }));
          setOnlineOrders((previous) => [...previous.filter((order) => order.isGlobalMode), ...local]);
        },
        () => {}
      ),
      onSnapshot(
        collection(db, "users", shopId, "global_orders"),
        (snap) => {
          const global = snap.docs.map((docSnap) => ({
            id: docSnap.id,
            isGlobalMode: true,
            ...docSnap.data(),
          }));
          setOnlineOrders((previous) => [...previous.filter((order) => !order.isGlobalMode), ...global]);
        },
        () => {}
      ),
      onSnapshot(
        collection(db, "users", shopId, "inventory"),
        (snap) => {
          const inventory = snap.docs.map((docSnap) => ({
            id: docSnap.id,
            isMenu: false,
            ...docSnap.data(),
          }));
          setShopProducts((previous) => [...previous.filter((item) => item.isMenu), ...inventory]);
        },
        () => {}
      ),
      onSnapshot(
        collection(db, "users", shopId, "restaurant_menu"),
        (snap) => {
          const menu = snap.docs.map((docSnap) => ({
            id: docSnap.id,
            isMenu: true,
            ...docSnap.data(),
          }));
          setShopProducts((previous) => [...previous.filter((item) => !item.isMenu), ...menu]);
        },
        () => {}
      ),
      onSnapshot(
        collection(db, "users", shopId, "recipes"),
        (snap) => {
          setRecipes(snap.docs.map((docSnap) => ({ id: docSnap.id, ...docSnap.data() })));
        },
        () => {}
      ),
      onSnapshot(
        collection(db, "users", shopId, "staffs"),
        (snap) => {
          setStaffList(snap.docs.map((docSnap) => ({ id: docSnap.id, ...docSnap.data() })));
        },
        () => {}
      ),
      subscribeFinanceCollection(db, shopId, "finance_expenses", setExpensesList),
      subscribeFinanceCollection(db, shopId, "finance_staff_salaries", setSalaryRecords),
      subscribeWasteRecords(db, shopId, setWasteRecords, () => {}),
      subscribeTerminals(db, shopId, (list) => {
        setTerminals(list);
        fetchAllShopTransactions(db, shopId, list)
          .then(setTerminalTxns)
          .catch(() => {});
      }),
    ];

    const fallbackTimer = setTimeout(() => setLoading(false), 2500);
    return () => {
      clearTimeout(fallbackTimer);
      unsubs.forEach((unsubscribe) => {
        try {
          if (typeof unsubscribe === "function") unsubscribe();
        } catch (err) {
          console.warn("Finance unsubscribe notice:", err);
        }
      });
    };
  }, [shopId]);

  const authorizedTerminals = useMemo(
    () => filterAuthorizedTerminals(terminals, actorContext),
    [terminals, actorContext]
  );

  const analytics = useMemo(
    () =>
      computeFinanceDashboard({
        salesList,
        terminalTransactions: terminalTxns,
        onlineOrders,
        terminals,
        shopProducts,
        recipes,
        expensesList,
        salaryRecords,
        wasteRecords,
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
      terminals,
      shopProducts,
      recipes,
      expensesList,
      salaryRecords,
      wasteRecords,
      timeframe,
      customStartDate,
      customEndDate,
      terminalFilter,
      actorContext,
    ]
  );

  const activeNav = NAV_ITEMS.find((item) => item.id === activeTab) || NAV_ITEMS[0];
  const roleBadgeLabel = !actorContext?.isStaff
    ? "ADMIN / OWNER"
    : normalizeRole(actorContext?.role) === ROLE_IDS.FINANCE_MANAGER
    ? "FINANCE MANAGER"
    : String(actorContext?.role || "FINANCE").toUpperCase();

  return (
    <div style={styles.appShell}>
      <aside className="finance-desktop-sidebar" style={styles.sidebar}>
        <div style={styles.brand}>
          <div style={styles.brandMark}>F</div>
          <div>
            <div style={styles.brandName}>{storeName}</div>
            <div style={styles.brandRole}>{roleBadgeLabel}</div>
          </div>
        </div>

        <nav style={styles.sidebarNav}>
          {NAV_ITEMS.map((item) => {
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleSelectTab(item.id)}
                style={{
                  ...styles.navItem,
                  backgroundColor: active ? "#eef2ff" : "transparent",
                  color: active ? "#4338ca" : "#475569",
                  fontWeight: active ? 800 : 600,
                }}
              >
                <span
                  style={{
                    ...styles.navDot,
                    backgroundColor: active ? "#4f46e5" : "#cbd5e1",
                  }}
                />
                {item.label}
              </button>
            );
          })}
        </nav>

        <div style={styles.sidebarFooter}>
          <div style={styles.userName}>{actorContext?.actorName || "Finance User"}</div>
          <div style={styles.userMeta}>ID: {actorContext?.actorId || "—"}</div>
          {!actorContext?.isStaff && (
            <button
              type="button"
              onClick={() => navigate("/dashboard")}
              style={{ ...financeStyles.secondaryBtn, width: "100%", justifyContent: "center", marginBottom: "8px" }}
            >
              Back to POS
            </button>
          )}
          <button
            type="button"
            onClick={performFullLogout}
            style={{ ...financeStyles.dangerBtn, width: "100%", padding: "8px 12px" }}
          >
            Logout
          </button>
        </div>
      </aside>

      {mobileMenuOpen && (
        <div style={financeStyles.modalOverlay} onClick={() => setMobileMenuOpen(false)}>
          <aside style={styles.mobileDrawer} onClick={(event) => event.stopPropagation()}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <strong>{storeName}</strong>
              <button type="button" onClick={() => setMobileMenuOpen(false)} style={styles.closeBtn}>
                Close
              </button>
            </div>
            <div style={{ display: "flex", flexDirection: "column", gap: "4px", marginTop: "16px" }}>
              {NAV_ITEMS.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handleSelectTab(item.id)}
                  style={{
                    ...styles.navItem,
                    backgroundColor: activeTab === item.id ? "#eef2ff" : "transparent",
                    color: activeTab === item.id ? "#4338ca" : "#475569",
                  }}
                >
                  <span
                    style={{
                      ...styles.navDot,
                      backgroundColor: activeTab === item.id ? "#4f46e5" : "#cbd5e1",
                    }}
                  />
                  {item.label}
                </button>
              ))}
            </div>
            <div style={{ marginTop: "auto", borderTop: "1px solid #e2e8f0", paddingTop: "12px" }}>
              {!actorContext?.isStaff && (
                <button
                  type="button"
                  onClick={() => navigate("/dashboard")}
                  style={{ ...financeStyles.secondaryBtn, width: "100%", justifyContent: "center", marginBottom: "8px" }}
                >
                  Back to POS
                </button>
              )}
              <button
                type="button"
                onClick={performFullLogout}
                style={{ ...financeStyles.dangerBtn, width: "100%", padding: "9px" }}
              >
                Logout
              </button>
            </div>
          </aside>
        </div>
      )}

      <div style={styles.main}>
        <header style={styles.topbar}>
          <div style={{ display: "flex", alignItems: "center", gap: "10px", flexWrap: "wrap" }}>
            <button
              type="button"
              className="finance-mobile-menu-btn"
              onClick={() => setMobileMenuOpen(true)}
              style={styles.mobileMenuBtn}
              aria-label="Open menu"
            >
              Menu
            </button>
            <div>
              <div style={styles.pageTitle}>{activeNav.title}</div>
              <div style={styles.pageSub}>
                {formatDateShort(analytics.bounds.startMs)} to {formatDateShort(analytics.bounds.endMs)}
              </div>
            </div>
          </div>

          {activeTab !== "attendance" && (
          <div style={styles.filterRow}>
            <select value={timeframe} onChange={(event) => setTimeframe(event.target.value)} style={financeStyles.select}>
              {TIMEFRAME_OPTIONS.map((option) => (
                <option key={option.id} value={option.id}>
                  {option.label}
                </option>
              ))}
            </select>
            {timeframe === "custom" && (
              <>
                <input
                  type="date"
                  value={customStartDate}
                  onChange={(event) => setCustomStartDate(event.target.value)}
                  style={{ ...financeStyles.input, width: "138px" }}
                />
                <input
                  type="date"
                  value={customEndDate}
                  onChange={(event) => setCustomEndDate(event.target.value)}
                  style={{ ...financeStyles.input, width: "138px" }}
                />
              </>
            )}
            <select
              value={terminalFilter}
              onChange={(event) => setTerminalFilter(event.target.value)}
              style={financeStyles.select}
            >
              <option value="all">All terminals</option>
              <option value="legacy_counter">Main Counter</option>
              {authorizedTerminals.map((terminal) => (
                <option key={terminal.id} value={terminal.id}>
                  {terminal.name} ({terminal.code})
                </option>
              ))}
              <option value="online_store">Online Shopping</option>
            </select>
          </div>
          )}
        </header>

        {loadError && (
          <div style={styles.errorBanner}>Data sync warning: {loadError}</div>
        )}

        <main style={styles.content}>
          {activeTab === "overview" && (
            <FinanceDashboard
              analytics={analytics}
              loading={loading}
              onNavigate={handleSelectTab}
            />
          )}
          {activeTab === "sales" && <SalesOverview analytics={analytics} />}
          {activeTab === "profit_loss" && (
            <WasteManagement
              viewMode="profit_loss"
              onNavigateTab={(tab) => handleSelectTab(tab)}
              userProfile={{ name: actorContext?.actorName || "Finance Manager", storeName }}
              isRestaurant={isRestaurant}
              terminalsList={authorizedTerminals}
            />
          )}
          {activeTab === "waste" && (
            <WasteManagement
              viewMode="waste"
              onNavigateTab={(tab) => handleSelectTab(tab)}
              userProfile={{ name: actorContext?.actorName || "Finance Manager", storeName }}
              isRestaurant={isRestaurant}
              terminalsList={authorizedTerminals}
            />
          )}
          {activeTab === "attendance" && <StaffManagement attendanceOnly={true} />}
          {activeTab === "salary" && (
            <StaffSalary
              db={db}
              shopId={shopId}
              actorContext={actorContext}
              staffList={staffList}
              salaryRecords={salaryRecords}
              terminals={authorizedTerminals}
              onToast={showToast}
            />
          )}
          {activeTab === "expenses" && (
            <Expenses
              db={db}
              shopId={shopId}
              actorContext={actorContext}
              expensesList={expensesList}
              terminals={authorizedTerminals}
              bounds={analytics.bounds}
              terminalFilter={terminalFilter}
              onToast={showToast}
            />
          )}
        </main>
      </div>

      {toast && (
        <div
          style={{
            ...styles.toast,
            backgroundColor: toast.type === "error" ? "#b91c1c" : "#0f172a",
          }}
        >
          {toast.message}
        </div>
      )}

      <style>{`
        .finance-mobile-menu-btn { display: none; }
        @media (max-width: 960px) {
          .finance-desktop-sidebar { display: none !important; }
          .finance-mobile-menu-btn { display: inline-flex !important; }
        }
        @media (max-width: 720px) {
          header { align-items: flex-start !important; }
        }
      `}</style>
    </div>
  );
}

const styles = {
  appShell: {
    minHeight: "100vh",
    display: "flex",
    backgroundColor: "#f8fafc",
    color: "#0f172a",
    fontFamily: "system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif",
  },
  sidebar: {
    width: "248px",
    flexShrink: 0,
    backgroundColor: "#ffffff",
    borderRight: "1px solid #e2e8f0",
    display: "flex",
    flexDirection: "column",
    position: "sticky",
    top: 0,
    height: "100vh",
  },
  brand: {
    padding: "18px 16px",
    borderBottom: "1px solid #f1f5f9",
    display: "flex",
    alignItems: "center",
    gap: "10px",
  },
  brandMark: {
    width: "38px",
    height: "38px",
    borderRadius: "11px",
    backgroundColor: "#0f172a",
    color: "#ffffff",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    fontSize: "17px",
    fontWeight: 900,
    letterSpacing: "-0.03em",
  },
  brandName: {
    fontSize: "14px",
    fontWeight: 800,
    color: "#0f172a",
    maxWidth: "170px",
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
  },
  brandRole: {
    marginTop: "2px",
    fontSize: "10px",
    fontWeight: 800,
    color: "#4f46e5",
    letterSpacing: "0.05em",
  },
  sidebarNav: {
    flex: 1,
    padding: "12px 10px",
    display: "flex",
    flexDirection: "column",
    gap: "3px",
  },
  navItem: {
    display: "flex",
    alignItems: "center",
    gap: "9px",
    width: "100%",
    padding: "10px 12px",
    border: "none",
    borderRadius: "9px",
    fontSize: "13px",
    cursor: "pointer",
    textAlign: "left",
  },
  navDot: {
    width: "7px",
    height: "7px",
    borderRadius: "999px",
    flexShrink: 0,
  },
  sidebarFooter: {
    padding: "14px 16px",
    borderTop: "1px solid #f1f5f9",
    backgroundColor: "#f8fafc",
  },
  userName: {
    color: "#0f172a",
    fontSize: "12px",
    fontWeight: 800,
  },
  userMeta: {
    margin: "3px 0 10px",
    color: "#64748b",
    fontSize: "11px",
  },
  mobileDrawer: {
    position: "fixed",
    inset: "0 auto 0 0",
    width: "270px",
    padding: "16px",
    backgroundColor: "#ffffff",
    zIndex: 100001,
    display: "flex",
    flexDirection: "column",
    overflowY: "auto",
  },
  closeBtn: {
    border: "none",
    background: "transparent",
    color: "#64748b",
    fontSize: "12px",
    fontWeight: 800,
    cursor: "pointer",
  },
  main: {
    flex: 1,
    minWidth: 0,
    display: "flex",
    flexDirection: "column",
  },
  topbar: {
    position: "sticky",
    top: 0,
    zIndex: 40,
    backgroundColor: "#ffffff",
    borderBottom: "1px solid #e2e8f0",
    padding: "12px 24px",
    display: "flex",
    justifyContent: "space-between",
    alignItems: "center",
    gap: "12px",
    flexWrap: "wrap",
  },
  pageTitle: {
    color: "#0f172a",
    fontSize: "15px",
    fontWeight: 800,
  },
  pageSub: {
    marginTop: "2px",
    color: "#64748b",
    fontSize: "11px",
  },
  filterRow: {
    display: "flex",
    alignItems: "center",
    gap: "8px",
    flexWrap: "wrap",
  },
  mobileMenuBtn: {
    padding: "7px 11px",
    borderRadius: "8px",
    border: "1.5px solid #cbd5e1",
    backgroundColor: "#ffffff",
    color: "#334155",
    fontSize: "12px",
    fontWeight: 800,
    cursor: "pointer",
  },
  content: {
    width: "100%",
    maxWidth: "1440px",
    margin: "0 auto",
    padding: "22px 24px",
    boxSizing: "border-box",
  },
  errorBanner: {
    margin: "14px 24px 0",
    border: "1px solid #fecaca",
    backgroundColor: "#fef2f2",
    color: "#b91c1c",
    borderRadius: "10px",
    padding: "11px 14px",
    fontSize: "12.5px",
    fontWeight: 700,
  },
  toast: {
    position: "fixed",
    right: "24px",
    bottom: "24px",
    color: "#ffffff",
    padding: "12px 16px",
    borderRadius: "10px",
    fontSize: "12.5px",
    fontWeight: 700,
    zIndex: 100005,
    boxShadow: "0 12px 30px rgba(15, 23, 42, 0.22)",
  },
};
