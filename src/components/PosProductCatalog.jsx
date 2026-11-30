export function SalesControls({ showPnlButton, statsTimeframe, onOpenPnl, onSelectTimeframe }) {
  return (
    <>
      {showPnlButton && (
        <button
          type="button"
          onClick={onOpenPnl}
          style={{
            flexShrink: 0,
            padding: "7px 12px",
            borderRadius: "10px",
            border: "1.5px solid #4338ca",
            backgroundColor: "#eef2ff",
            color: "#3730a3",
            fontSize: "12px",
            fontWeight: "800",
            cursor: "pointer",
            marginRight: "8px",
            display: "inline-flex",
            alignItems: "center",
            gap: "5px",
          }}
          title="View combined Sales & Profit/Loss across all terminals"
        >
          📊 All Terminals P&amp;L
        </button>
      )}
      <div style={{ ...styles.statsTimeframePill, flexShrink: 0 }}>
        <button
          type="button"
          onClick={() => onSelectTimeframe("today")}
          style={{
            ...styles.statsTimeframeBtn,
            backgroundColor: statsTimeframe === "today" ? "#0d9488" : "transparent",
            color: statsTimeframe === "today" ? "#ffffff" : "#64748b",
            fontWeight: statsTimeframe === "today" ? "700" : "600"
          }}
        >
          Today
        </button>
        <button
          type="button"
          onClick={() => onSelectTimeframe("all")}
          style={{
            ...styles.statsTimeframeBtn,
            backgroundColor: statsTimeframe === "all" ? "#0d9488" : "transparent",
            color: statsTimeframe === "all" ? "#ffffff" : "#64748b",
            fontWeight: statsTimeframe === "all" ? "700" : "600"
          }}
        >
          All Time
        </button>
      </div>
    </>
  );
}

export function PosProductGrid({
  products = [],
  loading = false,
  isRestaurant = false,
  activeTerminal,
  isStaff = false,
  currentBill = [],
  onAddToBill,
  onRemoveFromBill,
  onOpenFeedback,
  getProductFeedbackData,
  onOpenAddModal,
}) {
  return (
    <>
      {loading ? (
        <div style={styles.centerBox}>{isRestaurant ? "Loading menu items..." : "Loading products..."}</div>
      ) : products.length === 0 ? (
        <div style={{ ...styles.centerBox, display: "flex", flexDirection: "column", alignItems: "center", gap: "10px" }}>
          <div>
            {activeTerminal
              ? `No ${isRestaurant ? "food items" : "products"} added to "${activeTerminal.name}" yet.`
              : isRestaurant
              ? "No food items found ❌"
              : "No products found ❌"}
          </div>
          {activeTerminal && !isStaff && (
            <button
              type="button"
              onClick={() => onOpenAddModal(activeTerminal)}
              style={{
                padding: "9px 18px",
                borderRadius: "10px",
                border: "none",
                backgroundColor: "#2563eb",
                color: "#ffffff",
                fontSize: "13px",
                fontWeight: "800",
                cursor: "pointer",
              }}
            >
              + Add {isRestaurant ? "Hotel Food" : "Product"} to {activeTerminal.name}
            </button>
          )}
        </div>
      ) : (
        <div style={styles.productGrid}>
          {products.map((item) => {
            const itemName = item.itemName || item.name || "Unnamed Item";
            const priceVal = item.salesPrice || item.price || 0;
            const stock = isRestaurant
              ? (item.isAvailable !== false ? "Available" : "Unavailable")
              : (item.quantity !== undefined ? item.quantity : (item.isAvailable !== false ? "In Stock" : "Out of Stock"));
            const imageVal = item.image || item.imageUrl || "https://images.unsplash.com/photo-1546069901-ba9599a7e63c?w=400";

            const existingBillItem = currentBill.find(b => (b.id && b.id === item.id) || (b.barcode && b.barcode === item.barcode));
            const itemQtyInBill = existingBillItem ? existingBillItem.qty : 0;

            return (
              <div key={item.id} style={styles.productCard}>
                <div
                  style={{
                    ...styles.imageWrapper,
                    cursor: "pointer"
                  }}
                  onClick={() => onAddToBill({ ...item, name: itemName, price: priceVal })}
                  title={`Click image to add "${itemName}" to bill`}
                >
                  <img
                    src={imageVal}
                    alt={itemName}
                    style={styles.productImg}
                    onError={(e) => { e.target.onerror = null; e.target.src = "https://images.unsplash.com/photo-1546069901-ba9599a7e63c?w=400"; }}
                  />
                  <span style={styles.stockBadge}>{typeof stock === "number" ? `Stock: ${stock}` : stock}</span>
                  {itemQtyInBill > 0 && (
                    <span
                      key={itemQtyInBill}
                      className="animate-badge-pop"
                      style={styles.inCartBadge}
                      title={`${itemQtyInBill} in current cart`}
                    >
                      {itemQtyInBill}
                    </span>
                  )}
                </div>
                <div style={styles.productDetails}>
                  <h4 style={styles.productName} title={itemName}>{itemName}</h4>
                  <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginTop: "2px", marginBottom: "4px" }}>
                    <p style={{ ...styles.productCategory, margin: 0 }}>₹{priceVal}</p>
                    {(() => {
                      const fbData = getProductFeedbackData(item);
                      return (
                        <div
                          onClick={(e) => {
                            e.stopPropagation();
                            onOpenFeedback(item);
                          }}
                          style={{
                            display: "flex",
                            alignItems: "center",
                            gap: "3px",
                            padding: "2px 6px",
                            borderRadius: "6px",
                            backgroundColor: fbData.count > 0 ? "#fffbeb" : "#f8fafc",
                            border: "1px solid " + (fbData.count > 0 ? "#fef3c7" : "#e2e8f0"),
                            cursor: "pointer",
                            fontSize: "11px"
                          }}
                          title={fbData.count > 0 ? `Customer Rating: ${fbData.avg}★ (${fbData.count} reviews) - Click to view` : "No customer ratings yet - Click to rate"}
                        >
                          <span style={{ color: fbData.count > 0 ? "#f59e0b" : "#94a3b8", fontSize: "11px" }}>★</span>
                          <span style={{ fontWeight: "800", color: fbData.count > 0 ? "#b45309" : "#64748b" }}>
                            {fbData.count > 0 ? fbData.avg : "Rate"}
                          </span>
                          <span style={{ color: fbData.count > 0 ? "#92400e" : "#94a3b8", fontSize: "10px" }}>
                            ({fbData.count})
                          </span>
                        </div>
                      );
                    })()}
                  </div>
                  {itemQtyInBill === 0 ? (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onAddToBill({ ...item, name: itemName, price: priceVal });
                      }}
                      style={styles.addBillBtn}
                    >
                      {isRestaurant ? "+ Add to Order" : "+ Add to POS Bill"}
                    </button>
                  ) : (
                    <div style={styles.posCardQtyControl} onClick={(e) => e.stopPropagation()}>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onRemoveFromBill(item.id || item.barcode);
                        }}
                        style={styles.posCardQtyBtn}
                        title="Decrease"
                      >
                        -
                      </button>
                      <span style={styles.posCardQtyVal}>{itemQtyInBill}</span>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onAddToBill({ ...item, name: itemName, price: priceVal });
                        }}
                        style={styles.posCardQtyBtn}
                        title="Add more"
                      >
                        +
                      </button>
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </>
  );
}

const styles = {
  statsTimeframePill: {
    display: "flex",
    backgroundColor: "#e2e8f0",
    borderRadius: "20px",
    padding: "2px",
    gap: "2px"
  },
  statsTimeframeBtn: {
    border: "none",
    padding: "4px 10px",
    borderRadius: "16px",
    fontSize: "11px",
    cursor: "pointer",
    transition: "all 0.15s ease"
  },
  posCardQtyControl: {
    display: "flex",
    justifyContent: "space-between",
    alignItems: "center",
    backgroundColor: "#fff7ed",
    border: "1.5px solid #fed7aa",
    borderRadius: "8px",
    padding: "2px 8px",
    width: "100%",
    height: "33px",
    boxSizing: "border-box"
  },
  posCardQtyBtn: {
    border: "none",
    background: "transparent",
    fontWeight: "800",
    color: "#fc8019",
    cursor: "pointer",
    fontSize: "17px",
    padding: "0 6px",
    lineHeight: "1",
    display: "flex",
    alignItems: "center",
    justifyContent: "center"
  },
  posCardQtyVal: {
    fontSize: "13px",
    fontWeight: "800",
    color: "#1e293b"
  },
  inCartBadge: {
    position: "absolute",
    top: "8px",
    right: "8px",
    backgroundColor: "#dc2626",
    color: "#ffffff",
    minWidth: "28px",
    height: "28px",
    borderRadius: "14px",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    fontSize: "13px",
    fontWeight: "800",
    boxShadow: "0 3px 8px rgba(220, 38, 38, 0.45), 0 1px 3px rgba(0, 0, 0, 0.25)",
    border: "2px solid #ffffff",
    padding: "0 4px",
    boxSizing: "border-box",
    lineHeight: "1",
    zIndex: 2,
    pointerEvents: "none",
    userSelect: "none"
  },
  productGrid: { display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(170px, 1fr))", gap: "16px", paddingBottom: "30px" },
  productCard: { backgroundColor: "#ffffff", borderRadius: "14px", overflow: "hidden", boxShadow: "0 4px 12px rgba(0,0,0,0.04)", border: "1px solid #f1f5f9", display: "flex", flexDirection: "column", transition: "transform 0.15s ease, box-shadow 0.15s ease" },
  imageWrapper: { position: "relative", height: "145px", width: "100%", backgroundColor: "#f1f5f9" },
  productImg: { width: "100%", height: "100%", objectFit: "cover" },
  stockBadge: { position: "absolute", bottom: "8px", left: "8px", backgroundColor: "rgba(0, 0, 0, 0.75)", color: "#fff", padding: "3px 8px", borderRadius: "4px", fontSize: "10px", fontWeight: "700" },
  productDetails: { padding: "12px", display: "flex", flexDirection: "column", gap: "6px", flex: 1, justifyContent: "space-between" },
  productName: { fontSize: "14px", fontWeight: "700", color: "#1e293b", margin: 0, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" },
  productCategory: { fontSize: "13px", color: "#64748b", margin: 0, fontWeight: "600" },
  addBillBtn: { width: "100%", padding: "8px 10px", backgroundColor: "#fff7ed", color: "#fc8019", border: "1px solid #fed7aa", borderRadius: "8px", fontWeight: "700", cursor: "pointer", fontSize: "12px", textAlign: "center", boxSizing: "border-box" },
  centerBox: { gridColumn: "1 / -1", textAlign: "center", padding: "40px", color: "#64748b", fontWeight: "600", fontSize: "14px" },
};
