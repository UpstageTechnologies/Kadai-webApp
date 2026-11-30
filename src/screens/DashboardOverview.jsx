import PosTerminalBar from "../components/PosTerminalBar";
import { PosProductGrid, SalesControls } from "../components/PosProductCatalog";

const salesIcon = (
  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#ffffff" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
    <path d="M6 3h12M6 8h12M6 13l8.5 8M6 13h3a4.5 4.5 0 0 0 0-9" />
  </svg>
);

const ordersIcon = (
  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#ffffff" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
    <rect x="5" y="4" width="14" height="16" rx="2" />
    <path d="M9 4a2 2 0 0 1 4 0" />
    <path d="M9 12l2 2 4-4" />
  </svg>
);

const customersIcon = (
  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#ffffff" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
    <circle cx="9" cy="7" r="4" />
    <path d="M22 21v-2a4 4 0 0 0-3-3.87" />
    <path d="M16 3.13a4 4 0 0 1 0 7.75" />
  </svg>
);

const averageOrderIcon = (
  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#ffffff" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M6 2L3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4z" />
    <line x1="3" y1="6" x2="21" y2="6" />
    <path d="M16 10a4 4 0 0 1-8 0" />
  </svg>
);

function StatCard({ icon, title, hint, value, growth }) {
  return (
    <div style={styles.statCard}>
      <div style={styles.statCardHeader}>
        <div style={{ display: "flex", alignItems: "center", gap: "7px", minWidth: 0 }}>
          <div style={styles.statCardIconCircle}>{icon}</div>
          <span style={styles.statCardTitle}>{title}</span>
        </div>
        <span style={styles.statCardThreeDots} title={hint}>⋮</span>
      </div>
      <div style={styles.statCardValue}>{value}</div>
      <div style={styles.statCardSubtext}>
        <span style={styles.statCardArrowUp}>↑</span> {growth}
      </div>
    </div>
  );
}

export default function DashboardOverview({
  shopId,
  storeName,
  isStaff,
  staffId,
  staffName,
  floors = [],
  terminals = [],
  terminalsLoaded = false,
  activeTerminal,
  activeSession,
  onSelectTerminal,
  onSessionOpened,
  onSessionClosed,
  onOpenTerminalManagement,
  statTotalSalesText,
  statOrdersText,
  statCustomersText,
  statAvgOrderText,
  statSalesGrowth,
  statOrdersGrowth,
  statCustomersGrowth,
  statAvgGrowth,
  showPnlButton,
  statsTimeframe,
  onOpenPnl,
  onSelectTimeframe,
  products = [],
  loading = false,
  isRestaurant = false,
  currentBill = [],
  onAddToBill,
  onRemoveFromBill,
  onOpenFeedback,
  getProductFeedbackData,
  onOpenAddModal,
}) {
  return (
    <div style={styles.page}>
      <div style={styles.pageHeader}>
        <div>
          <h2 style={styles.pageTitle}>Dashboard</h2>
          <p style={styles.pageSubtitle}>Terminal session and live sales overview</p>
        </div>
      </div>

      <div style={styles.terminalHost}>
        <PosTerminalBar
          shopId={shopId}
          storeName={storeName}
          isStaff={isStaff}
          staffId={staffId}
          staffName={staffName}
          floors={floors}
          terminals={terminals}
          terminalsLoaded={terminalsLoaded}
          activeTerminal={activeTerminal}
          activeSession={activeSession}
          onSelectTerminal={onSelectTerminal}
          onSessionOpened={onSessionOpened}
          onSessionClosed={onSessionClosed}
          onOpenTerminalManagement={onOpenTerminalManagement}
        />
      </div>

      <div style={styles.statsSection}>
        <div style={styles.cardsGrid}>
          <StatCard
            icon={salesIcon}
            title="Total Sales"
            hint="Total revenue from sales"
            value={statTotalSalesText}
            growth={statSalesGrowth}
          />
          <StatCard
            icon={ordersIcon}
            title="Orders"
            hint="Total number of orders"
            value={statOrdersText}
            growth={statOrdersGrowth}
          />
          <StatCard
            icon={customersIcon}
            title="Customers"
            hint="Total unique customers"
            value={statCustomersText}
            growth={statCustomersGrowth}
          />
          <StatCard
            icon={averageOrderIcon}
            title="Avg. Order Value"
            hint="Average sale value per order"
            value={statAvgOrderText}
            growth={statAvgGrowth}
          />
        </div>
      </div>

      <div style={styles.controlsRow}>
        <SalesControls
          showPnlButton={showPnlButton}
          statsTimeframe={statsTimeframe}
          onOpenPnl={onOpenPnl}
          onSelectTimeframe={onSelectTimeframe}
        />
      </div>

      <div style={styles.productSection}>
        <PosProductGrid
          products={products}
          loading={loading}
          isRestaurant={isRestaurant}
          activeTerminal={activeTerminal}
          isStaff={isStaff}
          currentBill={currentBill}
          onAddToBill={onAddToBill}
          onRemoveFromBill={onRemoveFromBill}
          onOpenFeedback={onOpenFeedback}
          getProductFeedbackData={getProductFeedbackData}
          onOpenAddModal={onOpenAddModal}
        />
      </div>
    </div>
  );
}

const styles = {
  page: {
    width: "100%",
    maxWidth: "1400px",
    margin: "0 auto",
    padding: "18px 20px 28px",
    boxSizing: "border-box",
    display: "flex",
    flexDirection: "column",
    gap: "18px",
  },
  pageHeader: {
    display: "flex",
    alignItems: "flex-end",
    justifyContent: "space-between",
    gap: "12px",
    flexWrap: "wrap",
  },
  pageTitle: {
    margin: 0,
    fontSize: "clamp(20px, 2vw, 24px)",
    fontWeight: "800",
    color: "#0f172a",
    letterSpacing: "-0.4px",
  },
  pageSubtitle: {
    margin: "4px 0 0",
    fontSize: "12.5px",
    color: "#64748b",
    fontWeight: "500",
  },
  terminalHost: {
    width: "100%",
    boxSizing: "border-box",
    overflow: "hidden",
  },
  statsSection: {
    width: "100%",
    boxSizing: "border-box",
  },
  controlsRow: {
    width: "100%",
    display: "flex",
    justifyContent: "flex-end",
    alignItems: "center",
    flexWrap: "wrap",
    gap: "8px",
    boxSizing: "border-box",
  },
  productSection: {
    width: "100%",
    boxSizing: "border-box",
  },
  cardsGrid: {
    display: "grid",
    gridTemplateColumns: "repeat(auto-fit, minmax(190px, 1fr))",
    gap: "12px",
    width: "100%",
    boxSizing: "border-box",
  },
  statCard: {
    backgroundColor: "#ffffff",
    border: "1px solid #e2e8f0",
    borderRadius: "12px",
    padding: "14px 16px",
    boxShadow: "0 1px 3px rgba(0, 0, 0, 0.04), 0 1px 2px rgba(0, 0, 0, 0.02)",
    display: "flex",
    flexDirection: "column",
    boxSizing: "border-box",
    minWidth: 0,
  },
  statCardHeader: {
    display: "flex",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: "8px",
  },
  statCardIconCircle: {
    width: "28px",
    height: "28px",
    borderRadius: "50%",
    backgroundColor: "#0d9488",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    flexShrink: 0,
  },
  statCardTitle: {
    fontSize: "11.5px",
    fontWeight: "600",
    color: "#64748b",
    whiteSpace: "nowrap",
    overflow: "hidden",
    textOverflow: "ellipsis",
  },
  statCardThreeDots: {
    fontSize: "14px",
    color: "#94a3b8",
    cursor: "pointer",
    fontWeight: "800",
    lineHeight: 1,
    padding: "0 2px",
  },
  statCardValue: {
    fontSize: "20px",
    fontWeight: "800",
    color: "#0f172a",
    margin: "0 0 5px 0",
    letterSpacing: "-0.4px",
    whiteSpace: "nowrap",
    overflow: "hidden",
    textOverflow: "ellipsis",
  },
  statCardSubtext: {
    fontSize: "10px",
    fontWeight: "600",
    color: "#10b981",
    display: "flex",
    alignItems: "center",
    gap: "3px",
    whiteSpace: "nowrap",
    overflow: "hidden",
    textOverflow: "ellipsis",
  },
  statCardArrowUp: {
    fontSize: "10.5px",
    fontWeight: "800",
  },
};
