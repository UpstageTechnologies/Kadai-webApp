import { useCallback, useEffect, useMemo, useState } from "react";
import { collection, onSnapshot } from "firebase/firestore";
import { auth, db } from "../utils/firebase";
import {
  formatCurrency,
  formatDateTime,
  subscribeFloors,
  subscribeTerminalSessions,
  subscribeTerminals,
} from "../utils/terminalService";
import {
  CASH_MOVEMENT_TYPES,
  COUNTER_STATUSES,
  COUNTER_TYPES,
  SHIFT_SLOTS,
  buildCounterLiveMetrics,
  closeCounterShift,
  deleteCounter,
  fetchAllCounterMovements,
  generateUniqueCounterCode,
  getCounterTypeMeta,
  openCounterShift,
  recordCounterCashMovement,
  saveCounter,
  seedCountersFromTerminals,
  subscribeCounters,
  toggleCounterStatus,
} from "../utils/counterShiftService";

export default function CounterManagement({
  userProfile = {},
  floorsList: propFloors,
  terminalsList: propTerminals,
  onOpenShiftHandover,
  onBack,
}) {
  const shopId = auth.currentUser?.uid || localStorage.getItem("uid") || "";
  const storeName = userProfile?.storeName || userProfile?.shopName || "Kadai Pro Store";
  const isStaff = localStorage.getItem("is_staff") === "true";
  const actorId = isStaff ? localStorage.getItem("staff_id") || "STAFF" : "OWNER";
  const actorName = isStaff
    ? localStorage.getItem("staff_name") || "Staff"
    : userProfile?.name || "Store Owner";

  const [counters, setCounters] = useState([]);
  const [terminals, setTerminals] = useState(propTerminals || []);
  const [floors, setFloors] = useState(propFloors || []);
  const [staffList, setStaffList] = useState([]);
  const [openTerminalSessionsMap, setOpenTerminalSessionsMap] = useState({});
  const [allMovements, setAllMovements] = useState([]);
  const [loading, setLoading] = useState(() => Boolean(shopId));

  // Navigation & Filters
  const [subTab, setSubTab] = useState("counters"); // "counters" | "movements"
  const [searchQuery, setSearchQuery] = useState("");
  const [filterType, setFilterType] = useState("all");
  const [filterStatus, setFilterStatus] = useState("all");
  const [filterFloorId, setFilterFloorId] = useState("all");
  const [movementCounterFilter, setMovementCounterFilter] = useState("all");
  const [movementTypeFilter, setMovementTypeFilter] = useState("all");

  // Toast
  const [toast, setToast] = useState(null);
  const showToast = useCallback((message, type = "success") => {
    setToast({ message, type });
    setTimeout(() => setToast(null), 4000);
  }, []);

  // Add / Edit Counter Modal
  const [counterModalOpen, setCounterModalOpen] = useState(false);
  const [editingCounter, setEditingCounter] = useState(null);
  const [formName, setFormName] = useState("");
  const [formCode, setFormCode] = useState("");
  const [formType, setFormType] = useState("billing");
  const [formFloorId, setFormFloorId] = useState("");
  const [formTerminalId, setFormTerminalId] = useState("");
  const [formDefaultFloat, setFormDefaultFloat] = useState("1000");
  const [formCashLimit, setFormCashLimit] = useState("15000");
  const [formPrinterLabel, setFormPrinterLabel] = useState("");
  const [formNotes, setFormNotes] = useState("");
  const [formStatus, setFormStatus] = useState(COUNTER_STATUSES.ACTIVE);
  const [formStaffIds, setFormStaffIds] = useState([]);
  const [savingCounter, setSavingCounter] = useState(false);

  // Open Shift Modal
  const [openShiftTarget, setOpenShiftTarget] = useState(null);
  const [openFloatInput, setOpenFloatInput] = useState("1000");
  const [openShiftSlot, setOpenShiftSlot] = useState("Morning Shift");
  const [openShiftStaffId, setOpenShiftStaffId] = useState(actorId);
  const [openShiftNotes, setOpenShiftNotes] = useState("");
  const [submittingAction, setSubmittingAction] = useState(false);

  // Close Shift Modal
  const [closeShiftTarget, setCloseShiftTarget] = useState(null);
  const [closeActualCash, setCloseActualCash] = useState("");
  const [closeNotes, setCloseNotes] = useState("");

  // Cash Movement Modal (Cash In / Safe Drop / Petty Cash)
  const [movementTarget, setMovementTarget] = useState(null);
  const [movementType, setMovementType] = useState(CASH_MOVEMENT_TYPES.CASH_DROP);
  const [movementAmount, setMovementAmount] = useState("");
  const [movementReason, setMovementReason] = useState("");

  // Drawer History Modal
  const [historyCounter, setHistoryCounter] = useState(null);

  // Confirm Delete Modal
  const [deleteTarget, setDeleteTarget] = useState(null);

  // Subscriptions
  useEffect(() => {
    if (!shopId) return undefined;
    const unsubCounters = subscribeCounters(
      db,
      shopId,
      (list) => {
        setCounters(list);
        setLoading(false);
      },
      () => setLoading(false)
    );
    const unsubFloors = subscribeFloors(db, shopId, setFloors, () => {});
    const unsubTerminals = subscribeTerminals(db, shopId, setTerminals, () => {});
    const unsubStaff = onSnapshot(
      collection(db, "users", shopId, "staffs"),
      (snap) => {
        const list = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
        setStaffList(list.filter((s) => s.status !== "inactive" && s.isActive !== false));
      },
      () => {}
    );

    return () => {
      unsubCounters();
      unsubFloors();
      unsubTerminals();
      unsubStaff();
    };
  }, [shopId]);

  // Subscribe to open terminal sessions for terminals linked to counters
  useEffect(() => {
    if (!shopId || terminals.length === 0) return undefined;
    const unsubs = terminals
      .filter((t) => t.sessionStatus === "open" && t.currentSessionId)
      .map((term) =>
        subscribeTerminalSessions(
          db,
          shopId,
          term.id,
          (sessList) => {
            const active = sessList.find((s) => s.id === term.currentSessionId) || null;
            setOpenTerminalSessionsMap((prev) => ({
              ...prev,
              [term.id]: active,
            }));
          },
          () => {}
        )
      );

    return () => {
      unsubs.forEach((u) => u());
    };
  }, [shopId, terminals]);

  const refreshMovements = useCallback(
    async (targetCounters) => {
      const list = targetCounters || counters;
      if (!shopId || list.length === 0) {
        setAllMovements([]);
        return;
      }
      try {
        const movs = await fetchAllCounterMovements(db, shopId, list);
        setAllMovements(movs);
      } catch (err) {
        console.warn("Could not fetch counter cash movements:", err);
      }
    },
    [shopId, counters]
  );

  useEffect(() => {
    if (counters.length === 0) return undefined;
    let active = true;
    fetchAllCounterMovements(db, shopId, counters)
      .then((movs) => {
        if (active) setAllMovements(movs);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [shopId, counters]);

  const counterMetricsMap = useMemo(() => {
    const map = {};
    for (const counter of counters) {
      const linkedTerminal = counter.terminalId
        ? terminals.find((t) => t.id === counter.terminalId) || null
        : null;
      const terminalSession = linkedTerminal
        ? openTerminalSessionsMap[linkedTerminal.id] || null
        : null;
      const counterMovements = allMovements.filter((m) => m.counterId === counter.id);
      map[counter.id] = buildCounterLiveMetrics({
        counter,
        linkedTerminal,
        terminalSession,
        counterMovements,
      });
    }
    return map;
  }, [counters, terminals, openTerminalSessionsMap, allMovements]);

  const kpiStats = useMemo(() => {
    let openCount = 0;
    let totalCashInDrawers = 0;
    let totalActiveSales = 0;
    let cashAlerts = 0;
    let activeCounters = 0;

    for (const c of counters) {
      if (c.status === COUNTER_STATUSES.ACTIVE) activeCounters += 1;
      const m = counterMetricsMap[c.id];
      if (m?.isShiftOpen) {
        openCount += 1;
        totalCashInDrawers += Number(m.expectedCashInDrawer || 0);
        totalActiveSales += Number(m.totalSales || 0);
        if (m.isCashLimitExceeded) cashAlerts += 1;
      }
    }

    return {
      totalCounters: counters.length,
      activeCounters,
      openCount,
      totalCashInDrawers,
      totalActiveSales,
      cashAlerts,
    };
  }, [counters, counterMetricsMap]);

  const filteredCounters = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return counters.filter((c) => {
      if (filterType !== "all" && c.counterType !== filterType) return false;
      if (filterStatus === "open" && !counterMetricsMap[c.id]?.isShiftOpen) return false;
      if (filterStatus === "closed" && counterMetricsMap[c.id]?.isShiftOpen) return false;
      if (
        filterStatus === "active" &&
        c.status !== COUNTER_STATUSES.ACTIVE
      ) {
        return false;
      }
      if (
        filterStatus === "inactive" &&
        c.status === COUNTER_STATUSES.ACTIVE
      ) {
        return false;
      }
      if (filterFloorId !== "all" && c.floorId !== filterFloorId) return false;
      if (q) {
        const hay = `${c.name} ${c.code} ${c.floorName} ${c.terminalName} ${c.activeStaffName || ""}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [counters, filterType, filterStatus, filterFloorId, searchQuery, counterMetricsMap]);

  const filteredMovements = useMemo(() => {
    return allMovements.filter((m) => {
      if (movementCounterFilter !== "all" && m.counterId !== movementCounterFilter) return false;
      if (movementTypeFilter !== "all" && m.type !== movementTypeFilter) return false;
      return true;
    });
  }, [allMovements, movementCounterFilter, movementTypeFilter]);

  const unlinkedTerminalsCount = useMemo(() => {
    const linkedIds = new Set(counters.map((c) => c.terminalId).filter(Boolean));
    return terminals.filter((t) => !linkedIds.has(t.id)).length;
  }, [counters, terminals]);

  // Handlers
  const openAddCounterModal = () => {
    setEditingCounter(null);
    setFormName("");
    setFormCode(generateUniqueCounterCode(counters));
    setFormType("billing");
    setFormFloorId(floors[0]?.id || "");
    setFormTerminalId("");
    setFormDefaultFloat("1000");
    setFormCashLimit("15000");
    setFormPrinterLabel("");
    setFormNotes("");
    setFormStatus(COUNTER_STATUSES.ACTIVE);
    setFormStaffIds([]);
    setCounterModalOpen(true);
  };

  const openEditCounterModal = (counter) => {
    setEditingCounter(counter);
    setFormName(counter.name || "");
    setFormCode(counter.code || "");
    setFormType(counter.counterType || "billing");
    setFormFloorId(counter.floorId || "");
    setFormTerminalId(counter.terminalId || "");
    setFormDefaultFloat(String(counter.defaultOpeningFloat ?? 1000));
    setFormCashLimit(String(counter.cashLimitAlert ?? 15000));
    setFormPrinterLabel(counter.printerLabel || "");
    setFormNotes(counter.notes || "");
    setFormStatus(counter.status || COUNTER_STATUSES.ACTIVE);
    setFormStaffIds(Array.isArray(counter.assignedStaffIds) ? counter.assignedStaffIds : []);
    setCounterModalOpen(true);
  };

  const handleSaveCounter = async (e) => {
    e.preventDefault();
    setSavingCounter(true);
    try {
      const floorObj = floors.find((f) => f.id === formFloorId) || null;
      const termObj = terminals.find((t) => t.id === formTerminalId) || null;
      const assignedStaff = staffList
        .filter((s) => formStaffIds.includes(s.id))
        .map((s) => ({
          staffId: s.id,
          name: s.name || s.staffName || "Staff",
          role: s.role || "cashier",
        }));

      await saveCounter(
        db,
        shopId,
        {
          name: formName,
          code: formCode,
          counterType: formType,
          floorId: floorObj?.id || termObj?.floorId || "",
          floorName: floorObj?.name || termObj?.floorName || "Main Floor",
          terminalId: termObj?.id || "",
          terminalName: termObj?.name || "",
          terminalCode: termObj?.code || "",
          defaultOpeningFloat: Number(formDefaultFloat || 0),
          cashLimitAlert: Number(formCashLimit || 0),
          printerLabel: formPrinterLabel,
          notes: formNotes,
          status: formStatus,
          assignedStaff,
        },
        counters,
        editingCounter?.id || null
      );
      setCounterModalOpen(false);
      showToast(editingCounter ? "Counter updated successfully!" : "New counter created!");
    } catch (err) {
      showToast(err.message || "Could not save counter.", "error");
    } finally {
      setSavingCounter(false);
    }
  };

  const handleSeedFromTerminals = async () => {
    try {
      const created = await seedCountersFromTerminals(db, shopId, terminals, counters);
      if (created === 0) {
        showToast("All terminals are already linked to counters.");
      } else {
        showToast(`Imported ${created} counter(s) from POS terminals!`);
      }
    } catch (err) {
      showToast(err.message || "Failed to import counters.", "error");
    }
  };

  const handleToggleStatus = async (counter) => {
    try {
      const next = await toggleCounterStatus(db, shopId, counter);
      showToast(`Counter "${counter.name}" marked ${next}.`);
    } catch (err) {
      showToast(err.message || "Failed to change counter status.", "error");
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    try {
      await deleteCounter(db, shopId, deleteTarget);
      showToast(`Counter "${deleteTarget.name}" deleted.`);
      setDeleteTarget(null);
    } catch (err) {
      showToast(err.message || "Failed to delete counter.", "error");
    }
  };

  const handleOpenShiftSubmit = async (e) => {
    e.preventDefault();
    if (!openShiftTarget) return;
    setSubmittingAction(true);
    try {
      const chosenStaff = staffList.find((s) => s.id === openShiftStaffId);
      const chosenStaffId = chosenStaff ? chosenStaff.id : actorId;
      const chosenStaffName = chosenStaff
        ? chosenStaff.name || chosenStaff.staffName
        : actorName;

      await openCounterShift(db, {
        shopId,
        counterId: openShiftTarget.id,
        staffId: chosenStaffId,
        staffName: chosenStaffName,
        openingFloat: Number(openFloatInput || 0),
        shiftLabel: openShiftSlot,
        notes: openShiftNotes,
      });
      setOpenShiftTarget(null);
      setOpenShiftNotes("");
      await refreshMovements();
      showToast(`Shift opened on ${openShiftTarget.name}!`);
    } catch (err) {
      showToast(err.message || "Failed to open counter shift.", "error");
    } finally {
      setSubmittingAction(false);
    }
  };

  const handleCloseShiftSubmit = async (e) => {
    e.preventDefault();
    if (!closeShiftTarget) return;
    setSubmittingAction(true);
    try {
      await closeCounterShift(db, {
        shopId,
        counterId: closeShiftTarget.id,
        staffId: actorId,
        staffName: actorName,
        actualClosingCash: Number(closeActualCash || 0),
        closingNotes: closeNotes,
      });
      setCloseShiftTarget(null);
      setCloseNotes("");
      await refreshMovements();
      showToast(`Counter "${closeShiftTarget.name}" closed cleanly.`);
    } catch (err) {
      showToast(err.message || "Failed to close counter.", "error");
    } finally {
      setSubmittingAction(false);
    }
  };

  const handleCashMovementSubmit = async (e) => {
    e.preventDefault();
    if (!movementTarget) return;
    setSubmittingAction(true);
    try {
      const metrics = counterMetricsMap[movementTarget.id];
      await recordCounterCashMovement(db, {
        shopId,
        counterId: movementTarget.id,
        counterName: movementTarget.name,
        type: movementType,
        amount: Number(movementAmount),
        reason: movementReason,
        staffId: actorId,
        staffName: actorName,
        shiftId: metrics?.activeShiftId || movementTarget.currentShiftId || null,
        currentExpectedCash: metrics?.expectedCashInDrawer ?? movementTarget.currentCashInDrawer ?? 0,
      });
      setMovementTarget(null);
      setMovementAmount("");
      setMovementReason("");
      await refreshMovements();
      showToast("Cash drawer movement recorded!");
    } catch (err) {
      showToast(err.message || "Failed to record movement.", "error");
    } finally {
      setSubmittingAction(false);
    }
  };

  const movementBadgeMeta = (type) => {
    if (type === CASH_MOVEMENT_TYPES.OPENING_FLOAT) {
      return { label: "Opening Float", bg: "#eef2ff", color: "#4338ca", sign: "+" };
    }
    if (type === CASH_MOVEMENT_TYPES.CASH_IN) {
      return { label: "Cash Float In", bg: "#dcfce7", color: "#15803d", sign: "+" };
    }
    if (type === CASH_MOVEMENT_TYPES.CASH_DROP) {
      return { label: "Safe Cash Drop", bg: "#e0f2fe", color: "#0369a1", sign: "-" };
    }
    if (type === CASH_MOVEMENT_TYPES.PETTY_CASH) {
      return { label: "Petty Cash Out", bg: "#fee2e2", color: "#dc2626", sign: "-" };
    }
    return { label: "Closing Count", bg: "#f1f5f9", color: "#334155", sign: "" };
  };

  return (
    <div style={styles.page}>
      {toast && (
        <div
          style={{
            ...styles.toast,
            backgroundColor: toast.type === "error" ? "#dc2626" : "#0f172a",
          }}
        >
          <span>{toast.type === "error" ? "⚠️" : "✅"}</span>
          <span>{toast.message}</span>
        </div>
      )}

      {/* HEADER */}
      <div style={styles.header}>
        <div style={{ display: "flex", alignItems: "center", gap: "12px", flexWrap: "wrap" }}>
          {onBack && (
            <button type="button" onClick={onBack} style={styles.backBtn}>
              ← Back to POS
            </button>
          )}
          <div>
            <div style={{ display: "flex", alignItems: "center", gap: "10px", flexWrap: "wrap" }}>
              <span style={{ fontSize: "24px" }}>🧾</span>
              <h1 style={styles.title}>Counter Management</h1>
              <span style={styles.storeBadge}>{storeName}</span>
            </div>
            <p style={styles.subtitle}>
              Manage physical billing, parcel &amp; pickup counters, live cash drawers, float top-ups, safe drops &amp; assigned cashiers
            </p>
          </div>
        </div>

        <div style={styles.headerActions}>
          {unlinkedTerminalsCount > 0 && (
            <button type="button" onClick={handleSeedFromTerminals} style={styles.secondaryBtn}>
              ⚡ Import from Terminals ({unlinkedTerminalsCount})
            </button>
          )}
          {onOpenShiftHandover && (
            <button
              type="button"
              onClick={() => onOpenShiftHandover(null)}
              style={styles.handoverHeaderBtn}
            >
              🔄 Shift Handover
            </button>
          )}
          <button type="button" onClick={openAddCounterModal} style={styles.primaryBtn}>
            + Add Counter
          </button>
        </div>
      </div>

      {/* KPI CARDS */}
      <div style={styles.kpiGrid}>
        <div style={styles.kpiCard}>
          <div style={styles.kpiTop}>
            <span style={styles.kpiLabel}>Total Counters</span>
            <span style={{ ...styles.kpiIcon, backgroundColor: "#eef2ff", color: "#4338ca" }}>🧾</span>
          </div>
          <div style={styles.kpiValue}>{kpiStats.totalCounters}</div>
          <div style={styles.kpiSub}>{kpiStats.activeCounters} Active configured</div>
        </div>

        <div style={styles.kpiCard}>
          <div style={styles.kpiTop}>
            <span style={styles.kpiLabel}>Open Counters</span>
            <span style={{ ...styles.kpiIcon, backgroundColor: "#dcfce7", color: "#15803d" }}>🟢</span>
          </div>
          <div style={{ ...styles.kpiValue, color: "#15803d" }}>{kpiStats.openCount}</div>
          <div style={styles.kpiSub}>Currently manned &amp; active</div>
        </div>

        <div style={styles.kpiCard}>
          <div style={styles.kpiTop}>
            <span style={styles.kpiLabel}>Expected Cash in Drawers</span>
            <span style={{ ...styles.kpiIcon, backgroundColor: "#fff7ed", color: "#ea580c" }}>💵</span>
          </div>
          <div style={{ ...styles.kpiValue, color: "#ea580c", fontSize: "21px" }}>
            {formatCurrency(kpiStats.totalCashInDrawers)}
          </div>
          <div style={styles.kpiSub}>Across all open counters</div>
        </div>

        <div style={styles.kpiCard}>
          <div style={styles.kpiTop}>
            <span style={styles.kpiLabel}>Live Shift Sales</span>
            <span style={{ ...styles.kpiIcon, backgroundColor: "#ecfdf5", color: "#059669" }}>💰</span>
          </div>
          <div style={{ ...styles.kpiValue, color: "#059669", fontSize: "21px" }}>
            {formatCurrency(kpiStats.totalActiveSales)}
          </div>
          <div style={styles.kpiSub}>Linked open terminal sessions</div>
        </div>

        <div style={styles.kpiCard}>
          <div style={styles.kpiTop}>
            <span style={styles.kpiLabel}>Cash Limit Alerts</span>
            <span
              style={{
                ...styles.kpiIcon,
                backgroundColor: kpiStats.cashAlerts > 0 ? "#fee2e2" : "#f1f5f9",
                color: kpiStats.cashAlerts > 0 ? "#dc2626" : "#64748b",
              }}
            >
              🔔
            </span>
          </div>
          <div
            style={{
              ...styles.kpiValue,
              color: kpiStats.cashAlerts > 0 ? "#dc2626" : "#0f172a",
            }}
          >
            {kpiStats.cashAlerts}
          </div>
          <div style={styles.kpiSub}>
            {kpiStats.cashAlerts > 0 ? "Safe drop recommended" : "All drawers within limit"}
          </div>
        </div>
      </div>

      {/* SUB-TABS */}
      <div style={styles.subTabRow}>
        <button
          type="button"
          onClick={() => setSubTab("counters")}
          style={{
            ...styles.subTabBtn,
            ...(subTab === "counters" ? styles.subTabBtnActive : {}),
          }}
        >
          🧾 Counters &amp; Live Drawers ({counters.length})
        </button>
        <button
          type="button"
          onClick={() => setSubTab("movements")}
          style={{
            ...styles.subTabBtn,
            ...(subTab === "movements" ? styles.subTabBtnActive : {}),
          }}
        >
          💸 Cash Drawer Movements ({allMovements.length})
        </button>
      </div>

      {/* TAB 1: COUNTERS */}
      {subTab === "counters" && (
        <>
          <div style={styles.filterBar}>
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search counter name, code, cashier, floor..."
              style={styles.searchInput}
            />
            <select
              value={filterType}
              onChange={(e) => setFilterType(e.target.value)}
              style={styles.select}
            >
              <option value="all">All Counter Types</option>
              {COUNTER_TYPES.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.icon} {t.label}
                </option>
              ))}
            </select>
            <select
              value={filterStatus}
              onChange={(e) => setFilterStatus(e.target.value)}
              style={styles.select}
            >
              <option value="all">All Statuses</option>
              <option value="open">Open Shift Only</option>
              <option value="closed">Closed Shift Only</option>
              <option value="active">Active Counters</option>
              <option value="inactive">Inactive / Maintenance</option>
            </select>
            {floors.length > 0 && (
              <select
                value={filterFloorId}
                onChange={(e) => setFilterFloorId(e.target.value)}
                style={styles.select}
              >
                <option value="all">All Floors</option>
                {floors.map((f) => (
                  <option key={f.id} value={f.id}>
                    🏢 {f.name}
                  </option>
                ))}
              </select>
            )}
          </div>

          {loading ? (
            <div style={styles.emptyCard}>Loading counters...</div>
          ) : filteredCounters.length === 0 ? (
            <div style={styles.emptyCard}>
              <div style={{ fontSize: "38px", marginBottom: "8px" }}>🧾</div>
              <h3 style={{ margin: "0 0 6px 0", color: "#0f172a" }}>
                {counters.length === 0 ? "No Counters Configured Yet" : "No Matching Counters"}
              </h3>
              <p style={{ margin: "0 0 16px 0", color: "#64748b", fontSize: "13.5px" }}>
                {counters.length === 0
                  ? "Create billing, parcel, pickup, or beverage counters to track cash drawers, floats, safe drops, and shift handovers."
                  : "Try clearing or adjusting your search filters."}
              </p>
              {counters.length === 0 && (
                <div style={{ display: "flex", gap: "10px", justifyContent: "center", flexWrap: "wrap" }}>
                  <button type="button" onClick={openAddCounterModal} style={styles.primaryBtn}>
                    + Create First Counter
                  </button>
                  {unlinkedTerminalsCount > 0 && (
                    <button type="button" onClick={handleSeedFromTerminals} style={styles.secondaryBtn}>
                      ⚡ Import from Existing Terminals ({unlinkedTerminalsCount})
                    </button>
                  )}
                </div>
              )}
            </div>
          ) : (
            <div style={styles.counterGrid}>
              {filteredCounters.map((counter) => {
                const typeMeta = getCounterTypeMeta(counter.counterType);
                const metrics = counterMetricsMap[counter.id];
                const isOpen = Boolean(metrics?.isShiftOpen);
                const isActive = counter.status === COUNTER_STATUSES.ACTIVE;
                const assignedList = Array.isArray(counter.assignedStaff) ? counter.assignedStaff : [];

                return (
                  <div
                    key={counter.id}
                    style={{
                      ...styles.counterCard,
                      borderColor: metrics?.isCashLimitExceeded
                        ? "#fca5a5"
                        : isOpen
                        ? "#86efac"
                        : "#e2e8f0",
                    }}
                  >
                    {/* Card Header */}
                    <div style={styles.cardTop}>
                      <div>
                        <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
                          <span style={{ fontSize: "18px" }}>{typeMeta.icon}</span>
                          <h3 style={styles.cardTitle}>{counter.name}</h3>
                          <span style={styles.codeBadge}>{counter.code}</span>
                        </div>
                        <div style={styles.cardMetaLine}>
                          <span>{typeMeta.label}</span>
                          {counter.floorName && <span>• 🏢 {counter.floorName}</span>}
                          {counter.terminalName && <span>• 🖥️ {counter.terminalName}</span>}
                        </div>
                      </div>

                      <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-end", gap: "4px" }}>
                        <span
                          style={{
                            ...styles.statusPill,
                            backgroundColor: isOpen
                              ? "#dcfce7"
                              : isActive
                              ? "#f1f5f9"
                              : "#fee2e2",
                            color: isOpen ? "#15803d" : isActive ? "#475569" : "#dc2626",
                          }}
                        >
                          {isOpen
                            ? "● SHIFT OPEN"
                            : counter.status === COUNTER_STATUSES.MAINTENANCE
                            ? "🛠️ MAINTENANCE"
                            : isActive
                            ? "CLOSED"
                            : "INACTIVE"}
                        </span>
                        {metrics?.isCashLimitExceeded && (
                          <span style={styles.alertPill}>
                            ⚠️ Cash Limit Alert (&gt;{formatCurrency(counter.cashLimitAlert)})
                          </span>
                        )}
                      </div>
                    </div>

                    {/* Live Drawer & Shift Metrics */}
                    <div style={styles.metricsBox}>
                      {isOpen ? (
                        <>
                          <div style={styles.metricRow}>
                            <span>Active Cashier</span>
                            <strong>👤 {metrics.activeStaffName || "Staff"}</strong>
                          </div>
                          <div style={styles.metricRow}>
                            <span>Opened At</span>
                            <span>{formatDateTime(metrics.openedAtMs)}</span>
                          </div>
                          <div style={styles.metricRow}>
                            <span>Opening Float</span>
                            <span>{formatCurrency(metrics.openingFloat)}</span>
                          </div>
                          {metrics.sourceMode === "terminal_session" && (
                            <div style={styles.metricRow}>
                              <span>Session Sales ({metrics.billsCount} bills)</span>
                              <strong style={{ color: "#059669" }}>
                                {formatCurrency(metrics.totalSales)} (Cash: {formatCurrency(metrics.cashSales)})
                              </strong>
                            </div>
                          )}
                          {(metrics.totalCashIn > 0 || metrics.totalCashDrops > 0 || metrics.totalPettyCashOut > 0) && (
                            <div style={styles.metricRow}>
                              <span>Drawer Adjustments</span>
                              <span style={{ fontSize: "12px" }}>
                                +{formatCurrency(metrics.totalCashIn)} / -{formatCurrency(metrics.totalCashDrops + metrics.totalPettyCashOut)}
                              </span>
                            </div>
                          )}
                          <div style={{ ...styles.metricRow, borderTop: "1px dashed #cbd5e1", paddingTop: "6px", marginTop: "4px" }}>
                            <span style={{ fontWeight: "800", color: "#0f172a" }}>Expected Cash in Drawer</span>
                            <strong style={{ fontSize: "15px", color: metrics.isCashLimitExceeded ? "#dc2626" : "#0f172a" }}>
                              {formatCurrency(metrics.expectedCashInDrawer)}
                            </strong>
                          </div>
                        </>
                      ) : (
                        <>
                          <div style={styles.metricRow}>
                            <span>Default Opening Float</span>
                            <strong>{formatCurrency(counter.defaultOpeningFloat || 0)}</strong>
                          </div>
                          <div style={styles.metricRow}>
                            <span>Cash Alert Limit</span>
                            <span>
                              {counter.cashLimitAlert > 0 ? formatCurrency(counter.cashLimitAlert) : "No limit"}
                            </span>
                          </div>
                          {counter.lastHandoverAtMs && (
                            <div style={styles.metricRow}>
                              <span>Last Handover</span>
                              <span>{formatDateTime(counter.lastHandoverAtMs)}</span>
                            </div>
                          )}
                        </>
                      )}
                    </div>

                    {/* Assigned Staff & Printer Tag */}
                    <div style={styles.staffStrip}>
                      <span style={{ fontSize: "11.5px", color: "#64748b", fontWeight: "700" }}>
                        Assigned Cashiers:
                      </span>
                      {assignedList.length === 0 ? (
                        <span style={{ fontSize: "11.5px", color: "#94a3b8" }}>Any authorized staff</span>
                      ) : (
                        <div style={{ display: "flex", flexWrap: "wrap", gap: "4px" }}>
                          {assignedList.map((s) => (
                            <span key={s.staffId} style={styles.staffChip}>
                              {s.name}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>

                    {/* Action Buttons */}
                    <div style={styles.cardActions}>
                      {!isOpen && isActive && (
                        <button
                          type="button"
                          onClick={() => {
                            setOpenShiftTarget(counter);
                            setOpenFloatInput(String(counter.defaultOpeningFloat ?? 1000));
                            setOpenShiftSlot("Morning Shift");
                            setOpenShiftStaffId(assignedList[0]?.staffId || actorId);
                            setOpenShiftNotes("");
                          }}
                          style={styles.actionPrimaryBtn}
                        >
                          ▶ Open Shift
                        </button>
                      )}

                      {isOpen && (
                        <>
                          <button
                            type="button"
                            onClick={() => {
                              setMovementTarget(counter);
                              setMovementType(CASH_MOVEMENT_TYPES.CASH_DROP);
                              setMovementAmount("");
                              setMovementReason("");
                            }}
                            style={styles.actionInfoBtn}
                          >
                            💵 Cash In / Drop
                          </button>
                          {onOpenShiftHandover && (
                            <button
                              type="button"
                              onClick={() => onOpenShiftHandover(counter)}
                              style={styles.actionHandoverBtn}
                            >
                              🔄 Handover Shift
                            </button>
                          )}
                          {metrics?.sourceMode !== "terminal_session" && (
                            <button
                              type="button"
                              onClick={() => {
                                setCloseShiftTarget(counter);
                                setCloseActualCash(String(metrics?.expectedCashInDrawer ?? 0));
                                setCloseNotes("");
                              }}
                              style={styles.actionDangerBtn}
                            >
                              🔒 Close Shift
                            </button>
                          )}
                        </>
                      )}

                      <button
                        type="button"
                        onClick={() => setHistoryCounter(counter)}
                        style={styles.actionGhostBtn}
                      >
                        📜 Drawer Log
                      </button>
                      <button
                        type="button"
                        onClick={() => openEditCounterModal(counter)}
                        style={styles.actionGhostBtn}
                      >
                        ✏️ Edit
                      </button>
                      <button
                        type="button"
                        onClick={() => handleToggleStatus(counter)}
                        style={styles.actionGhostBtn}
                      >
                        {isActive ? "⏸️ Disable" : "▶️ Enable"}
                      </button>
                      {!isOpen && (
                        <button
                          type="button"
                          onClick={() => setDeleteTarget(counter)}
                          style={{ ...styles.actionGhostBtn, color: "#dc2626", borderColor: "#fecaca" }}
                        >
                          🗑️
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </>
      )}

      {/* TAB 2: CASH DRAWER MOVEMENTS LOG */}
      {subTab === "movements" && (
        <div style={styles.sectionCard}>
          <div style={styles.sectionHeader}>
            <div>
              <h3 style={styles.sectionTitle}>💸 Counter Cash Drawer Audit Log</h3>
              <p style={styles.sectionSub}>
                Track every opening float, float top-up, safe drop, petty cash payout, and closing count
              </p>
            </div>
            <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
              <select
                value={movementCounterFilter}
                onChange={(e) => setMovementCounterFilter(e.target.value)}
                style={styles.select}
              >
                <option value="all">All Counters</option>
                {counters.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} ({c.code})
                  </option>
                ))}
              </select>
              <select
                value={movementTypeFilter}
                onChange={(e) => setMovementTypeFilter(e.target.value)}
                style={styles.select}
              >
                <option value="all">All Movement Types</option>
                <option value={CASH_MOVEMENT_TYPES.OPENING_FLOAT}>Opening Float</option>
                <option value={CASH_MOVEMENT_TYPES.CASH_IN}>Cash Float In (+)</option>
                <option value={CASH_MOVEMENT_TYPES.CASH_DROP}>Safe Cash Drop (-)</option>
                <option value={CASH_MOVEMENT_TYPES.PETTY_CASH}>Petty Cash Payout (-)</option>
                <option value={CASH_MOVEMENT_TYPES.CLOSING_COUNT}>Closing Count</option>
              </select>
            </div>
          </div>

          {filteredMovements.length === 0 ? (
            <div style={styles.emptyInline}>No cash drawer movements recorded yet.</div>
          ) : (
            <div style={styles.tableWrap}>
              <table style={styles.table}>
                <thead>
                  <tr>
                    <th style={styles.th}>Time</th>
                    <th style={styles.th}>Counter</th>
                    <th style={styles.th}>Type</th>
                    <th style={styles.th}>Amount</th>
                    <th style={styles.th}>Reason / Remarks</th>
                    <th style={styles.th}>Staff</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredMovements.map((mov) => {
                    const meta = movementBadgeMeta(mov.type);
                    return (
                      <tr key={mov.id}>
                        <td style={styles.td}>{formatDateTime(mov.createdAt || mov.createdAtMs)}</td>
                        <td style={styles.td}>
                          <strong>{mov.counterName || "Counter"}</strong>
                        </td>
                        <td style={styles.td}>
                          <span
                            style={{
                              ...styles.statusPill,
                              backgroundColor: meta.bg,
                              color: meta.color,
                            }}
                          >
                            {meta.label}
                          </span>
                        </td>
                        <td style={{ ...styles.td, fontWeight: "800", color: meta.color }}>
                          {meta.sign}
                          {formatCurrency(mov.amount)}
                        </td>
                        <td style={styles.td}>{mov.reason || "—"}</td>
                        <td style={styles.td}>{mov.staffName || "Staff"}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* ADD / EDIT COUNTER MODAL */}
      {counterModalOpen && (
        <div style={styles.modalOverlay} onClick={() => setCounterModalOpen(false)}>
          <div style={styles.modalBox} onClick={(e) => e.stopPropagation()}>
            <div style={styles.modalHeader}>
              <h3 style={styles.modalTitle}>
                {editingCounter ? `Edit Counter: ${editingCounter.name}` : "Add New Counter"}
              </h3>
              <button type="button" onClick={() => setCounterModalOpen(false)} style={styles.closeBtn}>
                ✕
              </button>
            </div>

            <form onSubmit={handleSaveCounter} style={styles.modalBody}>
              <div style={styles.formGrid2}>
                <div style={styles.field}>
                  <label style={styles.label}>Counter Name *</label>
                  <input
                    type="text"
                    required
                    value={formName}
                    onChange={(e) => setFormName(e.target.value)}
                    placeholder="e.g. Main Billing Counter 1"
                    style={styles.input}
                  />
                </div>
                <div style={styles.field}>
                  <label style={styles.label}>Counter Code *</label>
                  <input
                    type="text"
                    required
                    value={formCode}
                    onChange={(e) => setFormCode(e.target.value.toUpperCase())}
                    placeholder="CNT-01"
                    style={styles.input}
                  />
                </div>
              </div>

              <div style={styles.formGrid2}>
                <div style={styles.field}>
                  <label style={styles.label}>Counter Type</label>
                  <select
                    value={formType}
                    onChange={(e) => setFormType(e.target.value)}
                    style={styles.input}
                  >
                    {COUNTER_TYPES.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.icon} {t.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div style={styles.field}>
                  <label style={styles.label}>Status</label>
                  <select
                    value={formStatus}
                    onChange={(e) => setFormStatus(e.target.value)}
                    style={styles.input}
                  >
                    <option value={COUNTER_STATUSES.ACTIVE}>Active</option>
                    <option value={COUNTER_STATUSES.INACTIVE}>Inactive</option>
                    <option value={COUNTER_STATUSES.MAINTENANCE}>Maintenance</option>
                  </select>
                </div>
              </div>

              <div style={styles.formGrid2}>
                <div style={styles.field}>
                  <label style={styles.label}>Floor / Zone</label>
                  <select
                    value={formFloorId}
                    onChange={(e) => setFormFloorId(e.target.value)}
                    style={styles.input}
                  >
                    <option value="">Main Floor / Unassigned</option>
                    {floors.map((f) => (
                      <option key={f.id} value={f.id}>
                        {f.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div style={styles.field}>
                  <label style={styles.label}>Linked POS Terminal (Optional)</label>
                  <select
                    value={formTerminalId}
                    onChange={(e) => setFormTerminalId(e.target.value)}
                    style={styles.input}
                  >
                    <option value="">Standalone Counter (No Terminal Link)</option>
                    {terminals.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.name} ({t.code})
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div style={styles.formGrid2}>
                <div style={styles.field}>
                  <label style={styles.label}>Default Opening Float (₹)</label>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={formDefaultFloat}
                    onChange={(e) => setFormDefaultFloat(e.target.value)}
                    style={styles.input}
                  />
                </div>
                <div style={styles.field}>
                  <label style={styles.label}>Cash Drawer Safe Alert Limit (₹)</label>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={formCashLimit}
                    onChange={(e) => setFormCashLimit(e.target.value)}
                    style={styles.input}
                  />
                </div>
              </div>

              <div style={styles.field}>
                <label style={styles.label}>Printer / Receipt Tag (Optional)</label>
                <input
                  type="text"
                  value={formPrinterLabel}
                  onChange={(e) => setFormPrinterLabel(e.target.value)}
                  placeholder="e.g. Epson 80mm Front Desk"
                  style={styles.input}
                />
              </div>

              <div style={styles.field}>
                <label style={styles.label}>Assign Cashiers / Counter Staff</label>
                {staffList.length === 0 ? (
                  <div style={{ fontSize: "12px", color: "#64748b" }}>
                    No active staff accounts found. Add staff in Staff &amp; Attendance first.
                  </div>
                ) : (
                  <div style={styles.staffCheckGrid}>
                    {staffList.map((st) => {
                      const checked = formStaffIds.includes(st.id);
                      return (
                        <label key={st.id} style={styles.staffCheckItem}>
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() =>
                              setFormStaffIds((prev) =>
                                prev.includes(st.id)
                                  ? prev.filter((id) => id !== st.id)
                                  : [...prev, st.id]
                              )
                            }
                          />
                          <span>
                            {st.name || st.staffName} ({st.role || "staff"})
                          </span>
                        </label>
                      );
                    })}
                  </div>
                )}
              </div>

              <div style={styles.field}>
                <label style={styles.label}>Notes (Optional)</label>
                <input
                  type="text"
                  value={formNotes}
                  onChange={(e) => setFormNotes(e.target.value)}
                  placeholder="Any instructions for this counter..."
                  style={styles.input}
                />
              </div>

              <div style={styles.modalFooter}>
                <button
                  type="button"
                  onClick={() => setCounterModalOpen(false)}
                  style={styles.cancelBtn}
                  disabled={savingCounter}
                >
                  Cancel
                </button>
                <button type="submit" style={styles.primaryBtn} disabled={savingCounter}>
                  {savingCounter
                    ? "Saving..."
                    : editingCounter
                    ? "Save Changes"
                    : "Create Counter"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* OPEN COUNTER SHIFT MODAL */}
      {openShiftTarget && (
        <div style={styles.modalOverlay} onClick={() => setOpenShiftTarget(null)}>
          <div style={{ ...styles.modalBox, maxWidth: "460px" }} onClick={(e) => e.stopPropagation()}>
            <div style={styles.modalHeader}>
              <h3 style={styles.modalTitle}>▶ Open Shift — {openShiftTarget.name}</h3>
              <button type="button" onClick={() => setOpenShiftTarget(null)} style={styles.closeBtn}>
                ✕
              </button>
            </div>
            <form onSubmit={handleOpenShiftSubmit} style={styles.modalBody}>
              <div style={styles.field}>
                <label style={styles.label}>Shift Slot</label>
                <select
                  value={openShiftSlot}
                  onChange={(e) => setOpenShiftSlot(e.target.value)}
                  style={styles.input}
                >
                  {SHIFT_SLOTS.map((slot) => (
                    <option key={slot} value={slot}>
                      {slot}
                    </option>
                  ))}
                </select>
              </div>

              <div style={styles.field}>
                <label style={styles.label}>Cashier / Staff on Duty</label>
                <select
                  value={openShiftStaffId}
                  onChange={(e) => setOpenShiftStaffId(e.target.value)}
                  style={styles.input}
                >
                  <option value={actorId}>{actorName} (Current User)</option>
                  {staffList.map((st) => (
                    <option key={st.id} value={st.id}>
                      {st.name || st.staffName} ({st.role || "staff"})
                    </option>
                  ))}
                </select>
              </div>

              <div style={styles.field}>
                <label style={styles.label}>Opening Cash Float (₹) *</label>
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  required
                  value={openFloatInput}
                  onChange={(e) => setOpenFloatInput(e.target.value)}
                  style={styles.input}
                />
              </div>

              <div style={styles.field}>
                <label style={styles.label}>Opening Remarks (Optional)</label>
                <input
                  type="text"
                  value={openShiftNotes}
                  onChange={(e) => setOpenShiftNotes(e.target.value)}
                  placeholder="e.g. Verified ₹1,000 change float"
                  style={styles.input}
                />
              </div>

              <div style={styles.modalFooter}>
                <button
                  type="button"
                  onClick={() => setOpenShiftTarget(null)}
                  style={styles.cancelBtn}
                  disabled={submittingAction}
                >
                  Cancel
                </button>
                <button type="submit" style={styles.primaryBtn} disabled={submittingAction}>
                  {submittingAction ? "Opening..." : "Open Counter Shift"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* CASH MOVEMENT MODAL */}
      {movementTarget && (
        <div style={styles.modalOverlay} onClick={() => setMovementTarget(null)}>
          <div style={{ ...styles.modalBox, maxWidth: "460px" }} onClick={(e) => e.stopPropagation()}>
            <div style={styles.modalHeader}>
              <h3 style={styles.modalTitle}>💵 Cash Drawer Movement — {movementTarget.name}</h3>
              <button type="button" onClick={() => setMovementTarget(null)} style={styles.closeBtn}>
                ✕
              </button>
            </div>
            <form onSubmit={handleCashMovementSubmit} style={styles.modalBody}>
              <div style={styles.infoBanner}>
                Current Expected Cash in Drawer:{" "}
                <strong>
                  {formatCurrency(counterMetricsMap[movementTarget.id]?.expectedCashInDrawer ?? 0)}
                </strong>
              </div>

              <div style={styles.field}>
                <label style={styles.label}>Movement Type</label>
                <select
                  value={movementType}
                  onChange={(e) => setMovementType(e.target.value)}
                  style={styles.input}
                >
                  <option value={CASH_MOVEMENT_TYPES.CASH_DROP}>
                    🏦 Safe Cash Drop (Remove excess cash to safe)
                  </option>
                  <option value={CASH_MOVEMENT_TYPES.CASH_IN}>
                    ➕ Cash Float Top-Up (Add change to drawer)
                  </option>
                  <option value={CASH_MOVEMENT_TYPES.PETTY_CASH}>
                    🧾 Petty Cash Payout (Small store expense)
                  </option>
                </select>
              </div>

              <div style={styles.field}>
                <label style={styles.label}>Amount (₹) *</label>
                <input
                  type="number"
                  min="1"
                  step="0.01"
                  required
                  value={movementAmount}
                  onChange={(e) => setMovementAmount(e.target.value)}
                  placeholder="Enter amount"
                  style={styles.input}
                  autoFocus
                />
              </div>

              <div style={styles.field}>
                <label style={styles.label}>Reason / Voucher Note *</label>
                <input
                  type="text"
                  required
                  value={movementReason}
                  onChange={(e) => setMovementReason(e.target.value)}
                  placeholder="e.g. Safe drop to manager / Bought ice & milk"
                  style={styles.input}
                />
              </div>

              <div style={styles.modalFooter}>
                <button
                  type="button"
                  onClick={() => setMovementTarget(null)}
                  style={styles.cancelBtn}
                  disabled={submittingAction}
                >
                  Cancel
                </button>
                <button type="submit" style={styles.primaryBtn} disabled={submittingAction}>
                  {submittingAction ? "Saving..." : "Record Movement"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* CLOSE COUNTER SHIFT MODAL */}
      {closeShiftTarget && (
        <div style={styles.modalOverlay} onClick={() => setCloseShiftTarget(null)}>
          <div style={{ ...styles.modalBox, maxWidth: "460px" }} onClick={(e) => e.stopPropagation()}>
            <div style={styles.modalHeader}>
              <h3 style={styles.modalTitle}>🔒 Close Counter Shift — {closeShiftTarget.name}</h3>
              <button type="button" onClick={() => setCloseShiftTarget(null)} style={styles.closeBtn}>
                ✕
              </button>
            </div>
            <form onSubmit={handleCloseShiftSubmit} style={styles.modalBody}>
              <div style={styles.infoBanner}>
                Expected Cash in Drawer:{" "}
                <strong>
                  {formatCurrency(counterMetricsMap[closeShiftTarget.id]?.expectedCashInDrawer ?? 0)}
                </strong>
              </div>
              <div style={styles.field}>
                <label style={styles.label}>Actual Closing Cash Counted (₹) *</label>
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  required
                  value={closeActualCash}
                  onChange={(e) => setCloseActualCash(e.target.value)}
                  style={styles.input}
                />
              </div>
              <div style={styles.field}>
                <label style={styles.label}>Closing Notes (Optional)</label>
                <textarea
                  rows={2}
                  value={closeNotes}
                  onChange={(e) => setCloseNotes(e.target.value)}
                  placeholder="End of shift remarks..."
                  style={{ ...styles.input, resize: "vertical" }}
                />
              </div>
              <div style={styles.modalFooter}>
                <button
                  type="button"
                  onClick={() => setCloseShiftTarget(null)}
                  style={styles.cancelBtn}
                  disabled={submittingAction}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  style={{ ...styles.primaryBtn, backgroundColor: "#dc2626" }}
                  disabled={submittingAction}
                >
                  {submittingAction ? "Closing..." : "Close Counter Shift"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* DRAWER LOG MODAL FOR SINGLE COUNTER */}
      {historyCounter && (
        <div style={styles.modalOverlay} onClick={() => setHistoryCounter(null)}>
          <div style={{ ...styles.modalBox, maxWidth: "680px" }} onClick={(e) => e.stopPropagation()}>
            <div style={styles.modalHeader}>
              <h3 style={styles.modalTitle}>
                📜 Drawer Log — {historyCounter.name} ({historyCounter.code})
              </h3>
              <button type="button" onClick={() => setHistoryCounter(null)} style={styles.closeBtn}>
                ✕
              </button>
            </div>
            <div style={styles.modalBody}>
              {allMovements.filter((m) => m.counterId === historyCounter.id).length === 0 ? (
                <div style={styles.emptyInline}>No cash drawer movements logged for this counter.</div>
              ) : (
                <div style={styles.tableWrap}>
                  <table style={styles.table}>
                    <thead>
                      <tr>
                        <th style={styles.th}>Time</th>
                        <th style={styles.th}>Type</th>
                        <th style={styles.th}>Amount</th>
                        <th style={styles.th}>Reason</th>
                        <th style={styles.th}>Staff</th>
                      </tr>
                    </thead>
                    <tbody>
                      {allMovements
                        .filter((m) => m.counterId === historyCounter.id)
                        .map((mov) => {
                          const meta = movementBadgeMeta(mov.type);
                          return (
                            <tr key={mov.id}>
                              <td style={styles.td}>{formatDateTime(mov.createdAt || mov.createdAtMs)}</td>
                              <td style={styles.td}>
                                <span
                                  style={{
                                    ...styles.statusPill,
                                    backgroundColor: meta.bg,
                                    color: meta.color,
                                  }}
                                >
                                  {meta.label}
                                </span>
                              </td>
                              <td style={{ ...styles.td, fontWeight: "800", color: meta.color }}>
                                {meta.sign}
                                {formatCurrency(mov.amount)}
                              </td>
                              <td style={styles.td}>{mov.reason || "—"}</td>
                              <td style={styles.td}>{mov.staffName || "Staff"}</td>
                            </tr>
                          );
                        })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* DELETE CONFIRM MODAL */}
      {deleteTarget && (
        <div style={styles.modalOverlay} onClick={() => setDeleteTarget(null)}>
          <div style={{ ...styles.modalBox, maxWidth: "420px" }} onClick={(e) => e.stopPropagation()}>
            <div style={styles.modalHeader}>
              <h3 style={styles.modalTitle}>Delete Counter?</h3>
              <button type="button" onClick={() => setDeleteTarget(null)} style={styles.closeBtn}>
                ✕
              </button>
            </div>
            <div style={styles.modalBody}>
              <p style={{ margin: "0 0 16px 0", fontSize: "13.5px", color: "#475569" }}>
                Are you sure you want to delete <strong>{deleteTarget.name}</strong> ({deleteTarget.code})?
              </p>
              <div style={styles.modalFooter}>
                <button type="button" onClick={() => setDeleteTarget(null)} style={styles.cancelBtn}>
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleConfirmDelete}
                  style={{ ...styles.primaryBtn, backgroundColor: "#dc2626" }}
                >
                  Delete Counter
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

const styles = {
  page: { padding: "20px 24px 40px", maxWidth: "1380px", margin: "0 auto", fontFamily: "system-ui, -apple-system, sans-serif", color: "#0f172a" },
  toast: { position: "fixed", bottom: "24px", right: "24px", color: "#fff", padding: "12px 18px", borderRadius: "12px", fontWeight: "700", fontSize: "13px", display: "flex", alignItems: "center", gap: "8px", boxShadow: "0 12px 30px rgba(0,0,0,0.22)", zIndex: 11000 },
  header: { display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: "16px", flexWrap: "wrap", marginBottom: "20px" },
  backBtn: { padding: "8px 14px", borderRadius: "10px", border: "1px solid #cbd5e1", backgroundColor: "#fff", color: "#334155", fontWeight: "700", fontSize: "13px", cursor: "pointer" },
  title: { margin: 0, fontSize: "23px", fontWeight: "900", color: "#0f172a" },
  storeBadge: { fontSize: "12px", fontWeight: "800", padding: "4px 10px", borderRadius: "999px", backgroundColor: "#eef2ff", color: "#4338ca" },
  subtitle: { margin: "4px 0 0 0", fontSize: "13px", color: "#64748b" },
  headerActions: { display: "flex", gap: "10px", flexWrap: "wrap", alignItems: "center" },
  primaryBtn: { padding: "10px 16px", borderRadius: "10px", border: "none", backgroundColor: "#4f46e5", color: "#fff", fontWeight: "800", fontSize: "13px", cursor: "pointer" },
  secondaryBtn: { padding: "10px 14px", borderRadius: "10px", border: "1px solid #cbd5e1", backgroundColor: "#fff", color: "#0f172a", fontWeight: "700", fontSize: "13px", cursor: "pointer" },
  handoverHeaderBtn: { padding: "10px 14px", borderRadius: "10px", border: "1px solid #fed7aa", backgroundColor: "#fff7ed", color: "#c2410c", fontWeight: "800", fontSize: "13px", cursor: "pointer" },
  kpiGrid: { display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(210px, 1fr))", gap: "14px", marginBottom: "20px" },
  kpiCard: { backgroundColor: "#fff", border: "1px solid #e2e8f0", borderRadius: "14px", padding: "14px 16px", boxShadow: "0 2px 8px rgba(15,23,42,0.03)" },
  kpiTop: { display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "6px" },
  kpiLabel: { fontSize: "12px", fontWeight: "700", color: "#64748b" },
  kpiIcon: { width: "30px", height: "30px", borderRadius: "9px", display: "flex", alignItems: "center", justifyContent: "center", fontSize: "15px" },
  kpiValue: { fontSize: "24px", fontWeight: "900", color: "#0f172a" },
  kpiSub: { fontSize: "11.5px", color: "#64748b", marginTop: "2px" },
  subTabRow: { display: "flex", gap: "8px", flexWrap: "wrap", marginBottom: "16px", borderBottom: "1px solid #e2e8f0", paddingBottom: "10px" },
  subTabBtn: { padding: "9px 15px", borderRadius: "10px", border: "1px solid transparent", backgroundColor: "#f8fafc", color: "#475569", fontWeight: "700", fontSize: "13px", cursor: "pointer" },
  subTabBtnActive: { backgroundColor: "#eef2ff", color: "#4338ca", borderColor: "#c7d2fe", fontWeight: "800" },
  filterBar: { display: "flex", gap: "10px", flexWrap: "wrap", marginBottom: "16px" },
  searchInput: { flex: "1 1 240px", padding: "9px 12px", borderRadius: "10px", border: "1px solid #cbd5e1", fontSize: "13px", outline: "none" },
  select: { padding: "9px 12px", borderRadius: "10px", border: "1px solid #cbd5e1", backgroundColor: "#fff", fontSize: "13px", fontWeight: "600", color: "#0f172a" },
  counterGrid: { display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(360px, 1fr))", gap: "16px" },
  counterCard: { backgroundColor: "#fff", border: "1.5px solid #e2e8f0", borderRadius: "16px", padding: "16px", display: "flex", flexDirection: "column", gap: "12px", boxShadow: "0 4px 12px rgba(15,23,42,0.04)" },
  cardTop: { display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: "10px" },
  cardTitle: { margin: 0, fontSize: "16px", fontWeight: "800", color: "#0f172a" },
  codeBadge: { fontSize: "11px", fontWeight: "800", padding: "2px 8px", borderRadius: "6px", backgroundColor: "#f1f5f9", color: "#334155" },
  cardMetaLine: { fontSize: "12px", color: "#64748b", marginTop: "4px", display: "flex", gap: "6px", flexWrap: "wrap" },
  statusPill: { fontSize: "11px", fontWeight: "800", padding: "3px 9px", borderRadius: "999px", whiteSpace: "nowrap" },
  alertPill: { fontSize: "10.5px", fontWeight: "800", padding: "2px 8px", borderRadius: "999px", backgroundColor: "#fee2e2", color: "#dc2626" },
  metricsBox: { backgroundColor: "#f8fafc", border: "1px solid #e2e8f0", borderRadius: "12px", padding: "10px 12px", display: "flex", flexDirection: "column", gap: "5px" },
  metricRow: { display: "flex", justifyContent: "space-between", alignItems: "center", fontSize: "12.5px", color: "#475569", gap: "8px" },
  staffStrip: { display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" },
  staffChip: { fontSize: "11px", fontWeight: "700", padding: "2px 8px", borderRadius: "6px", backgroundColor: "#eef2ff", color: "#4338ca" },
  cardActions: { display: "flex", gap: "6px", flexWrap: "wrap", paddingTop: "6px", borderTop: "1px solid #f1f5f9" },
  actionPrimaryBtn: { padding: "7px 11px", borderRadius: "8px", border: "none", backgroundColor: "#16a34a", color: "#fff", fontWeight: "800", fontSize: "12px", cursor: "pointer" },
  actionInfoBtn: { padding: "7px 11px", borderRadius: "8px", border: "1px solid #bae6fd", backgroundColor: "#e0f2fe", color: "#0369a1", fontWeight: "800", fontSize: "12px", cursor: "pointer" },
  actionHandoverBtn: { padding: "7px 11px", borderRadius: "8px", border: "1px solid #fed7aa", backgroundColor: "#fff7ed", color: "#c2410c", fontWeight: "800", fontSize: "12px", cursor: "pointer" },
  actionDangerBtn: { padding: "7px 11px", borderRadius: "8px", border: "1px solid #fecaca", backgroundColor: "#fee2e2", color: "#dc2626", fontWeight: "800", fontSize: "12px", cursor: "pointer" },
  actionGhostBtn: { padding: "7px 10px", borderRadius: "8px", border: "1px solid #e2e8f0", backgroundColor: "#fff", color: "#334155", fontWeight: "700", fontSize: "12px", cursor: "pointer" },
  sectionCard: { backgroundColor: "#fff", border: "1px solid #e2e8f0", borderRadius: "16px", padding: "18px" },
  sectionHeader: { display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: "12px", flexWrap: "wrap", marginBottom: "14px" },
  sectionTitle: { margin: 0, fontSize: "16px", fontWeight: "800", color: "#0f172a" },
  sectionSub: { margin: "3px 0 0 0", fontSize: "12.5px", color: "#64748b" },
  tableWrap: { overflowX: "auto" },
  table: { width: "100%", borderCollapse: "collapse", fontSize: "13px" },
  th: { textAlign: "left", padding: "10px 12px", borderBottom: "1.5px solid #e2e8f0", color: "#64748b", fontSize: "11.5px", fontWeight: "800", textTransform: "uppercase" },
  td: { padding: "10px 12px", borderBottom: "1px solid #f1f5f9", color: "#0f172a", verticalAlign: "middle" },
  emptyCard: { backgroundColor: "#fff", border: "1.5px dashed #cbd5e1", borderRadius: "16px", padding: "42px 24px", textAlign: "center" },
  emptyInline: { padding: "24px", textAlign: "center", color: "#64748b", fontSize: "13px", backgroundColor: "#f8fafc", borderRadius: "10px" },
  modalOverlay: { position: "fixed", inset: 0, backgroundColor: "rgba(15,23,42,0.6)", backdropFilter: "blur(2px)", display: "flex", alignItems: "center", justifyContent: "center", padding: "16px", zIndex: 10050 },
  modalBox: { backgroundColor: "#fff", borderRadius: "16px", width: "100%", maxWidth: "600px", maxHeight: "90vh", display: "flex", flexDirection: "column", overflow: "hidden", boxShadow: "0 20px 44px rgba(0,0,0,0.22)" },
  modalHeader: { padding: "16px 20px", borderBottom: "1px solid #e2e8f0", display: "flex", justifyContent: "space-between", alignItems: "center" },
  modalTitle: { margin: 0, fontSize: "17px", fontWeight: "800", color: "#0f172a" },
  closeBtn: { background: "transparent", border: "none", fontSize: "18px", cursor: "pointer", color: "#64748b", fontWeight: "800" },
  modalBody: { padding: "18px 20px", overflowY: "auto", display: "flex", flexDirection: "column", gap: "12px" },
  modalFooter: { display: "flex", justifyContent: "flex-end", gap: "10px", paddingTop: "8px" },
  formGrid2: { display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: "12px" },
  field: { display: "flex", flexDirection: "column", gap: "5px" },
  label: { fontSize: "12px", fontWeight: "700", color: "#334155" },
  input: { padding: "9px 11px", borderRadius: "9px", border: "1px solid #cbd5e1", fontSize: "13.5px", outline: "none", width: "100%", boxSizing: "border-box" },
  cancelBtn: { padding: "9px 14px", borderRadius: "9px", border: "1px solid #cbd5e1", backgroundColor: "#fff", color: "#334155", fontWeight: "700", fontSize: "13px", cursor: "pointer" },
  staffCheckGrid: { display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(190px, 1fr))", gap: "6px", maxHeight: "130px", overflowY: "auto", padding: "8px", border: "1px solid #e2e8f0", borderRadius: "10px", backgroundColor: "#f8fafc" },
  staffCheckItem: { display: "flex", alignItems: "center", gap: "6px", fontSize: "12.5px", color: "#0f172a", cursor: "pointer" },
  infoBanner: { padding: "10px 12px", borderRadius: "10px", backgroundColor: "#f0fdf4", border: "1px solid #bbf7d0", fontSize: "13px", color: "#166534" },
};
