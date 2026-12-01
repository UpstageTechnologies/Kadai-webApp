import { useCallback, useEffect, useMemo, useState } from "react";
import { collection, onSnapshot } from "firebase/firestore";
import { auth, db } from "../utils/firebase";
import {
  formatCurrency,
  formatDateTime,
  subscribeTerminalSessions,
  subscribeTerminals,
  toMillis,
} from "../utils/terminalService";
import {
  CASH_DENOMINATIONS,
  HANDOVER_STATUSES,
  SHIFT_SLOTS,
  buildCounterLiveMetrics,
  calculateDenominationTotal,
  calculateHandoverReconciliation,
  createShiftHandover,
  fetchAllCounterMovements,
  getDefaultHandoverChecklist,
  respondToShiftHandover,
  round2,
  subscribeCounters,
  subscribeShiftHandovers,
} from "../utils/counterShiftService";

export default function ShiftHandover({
  userProfile = {},
  initialCounterId = "",
  heldOrdersCount = 0,
  onOpenCounterManagement,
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
  const [terminals, setTerminals] = useState([]);
  const [staffList, setStaffList] = useState([]);
  const [handovers, setHandovers] = useState([]);
  const [allMovements, setAllMovements] = useState([]);
  const [openTerminalSessionsMap, setOpenTerminalSessionsMap] = useState({});
  const [loading, setLoading] = useState(() => Boolean(shopId));

  // Sub-tabs: "new" | "pending" | "history"
  const [subTab, setSubTab] = useState("new");

  // Toast
  const [toast, setToast] = useState(null);
  const showToast = useCallback((message, type = "success") => {
    setToast({ message, type });
    setTimeout(() => setToast(null), 4200);
  }, []);

  // Form State
  const [selectedSourceKey, setSelectedSourceKey] = useState(() =>
    initialCounterId ? `counter:${initialCounterId}` : ""
  );
  const [shiftSlot, setShiftSlot] = useState("Morning Shift");
  const [outgoingStaffId, setOutgoingStaffId] = useState(actorId);
  const [incomingStaffId, setIncomingStaffId] = useState("");
  const [useDenomCalc, setUseDenomCalc] = useState(true);
  const [denominations, setDenominations] = useState({});
  const [coinsMisc, setCoinsMisc] = useState("");
  const [actualCashInput, setActualCashInput] = useState("");
  const [carryForwardInput, setCarryForwardInput] = useState("1000");
  const [checklist, setChecklist] = useState(() => getDefaultHandoverChecklist());
  const [handoverNotes, setHandoverNotes] = useState("");
  const [pendingIssues, setPendingIssues] = useState("");
  const [requireAcceptance, setRequireAcceptance] = useState(true);
  const [closeTerminalSessionOpt, setCloseTerminalSessionOpt] = useState(true);
  const [openNextSessionOpt, setOpenNextSessionOpt] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  // Pending Acceptance Response Modal
  const [respondTarget, setRespondTarget] = useState(null);
  const [respondAction, setRespondAction] = useState("accept");
  const [verificationNotes, setVerificationNotes] = useState("");
  const [acceptOpenNextTerminal, setAcceptOpenNextTerminal] = useState(true);
  const [processingResponse, setProcessingResponse] = useState(false);

  // History Filters & Report Modal
  const [historyStatusFilter, setHistoryStatusFilter] = useState("all");
  const [historySearch, setHistorySearch] = useState("");
  const [historyTimeframe, setHistoryTimeframe] = useState("all");
  const [reportHandover, setReportHandover] = useState(null);

  // Live Firestore subscriptions
  useEffect(() => {
    if (!shopId) return undefined;
    const unsubCounters = subscribeCounters(db, shopId, setCounters, () => {});
    const unsubTerminals = subscribeTerminals(db, shopId, setTerminals, () => {});
    const unsubHandovers = subscribeShiftHandovers(
      db,
      shopId,
      (list) => {
        setHandovers(list);
        setLoading(false);
      },
      () => setLoading(false)
    );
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
      unsubTerminals();
      unsubHandovers();
      unsubStaff();
    };
  }, [shopId]);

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
            setOpenTerminalSessionsMap((prev) => ({ ...prev, [term.id]: active }));
          },
          () => {}
        )
      );
    return () => unsubs.forEach((u) => u());
  }, [shopId, terminals]);

  useEffect(() => {
    if (!shopId || counters.length === 0) return undefined;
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

  // Build selectable counter/terminal options
  const sourceOptions = useMemo(() => {
    const opts = [];
    counters.forEach((c) => {
      opts.push({
        key: `counter:${c.id}`,
        kind: "counter",
        label: `🧾 ${c.name} (${c.code})`,
        counter: c,
        terminal: c.terminalId ? terminals.find((t) => t.id === c.terminalId) || null : null,
      });
    });

    const linkedTermIds = new Set(counters.map((c) => c.terminalId).filter(Boolean));
    terminals
      .filter((t) => !linkedTermIds.has(t.id))
      .forEach((t) => {
        opts.push({
          key: `terminal:${t.id}`,
          kind: "terminal",
          label: `🖥️ ${t.name} (${t.code})`,
          counter: null,
          terminal: t,
        });
      });

    if (opts.length === 0) {
      opts.push({
        key: "standalone:main",
        kind: "standalone",
        label: "🏪 Main Store Counter",
        counter: null,
        terminal: null,
      });
    }
    return opts;
  }, [counters, terminals]);

  const effectiveSourceKey = useMemo(() => {
    if (selectedSourceKey && sourceOptions.some((o) => o.key === selectedSourceKey)) {
      return selectedSourceKey;
    }
    // Prefer an open counter or open terminal if available
    const openCounter = sourceOptions.find(
      (o) =>
        o.counter?.shiftStatus === "open" ||
        o.terminal?.sessionStatus === "open"
    );
    return (openCounter || sourceOptions[0])?.key || "";
  }, [selectedSourceKey, sourceOptions]);

  const activeSource = useMemo(
    () => sourceOptions.find((o) => o.key === effectiveSourceKey) || null,
    [sourceOptions, effectiveSourceKey]
  );

  // Live financial snapshot for selected source
  const liveSnapshot = useMemo(() => {
    if (!activeSource) {
      return {
        isOpen: false,
        openingCash: 0,
        cashSales: 0,
        upiSales: 0,
        cardSales: 0,
        creditSales: 0,
        totalSales: 0,
        totalRefunds: 0,
        cashRefunds: 0,
        billsCount: 0,
        totalCashIn: 0,
        totalCashDrops: 0,
        totalPettyCashOut: 0,
        expectedCashInDrawer: 0,
        activeStaffId: actorId,
        activeStaffName: actorName,
        openedAtMs: 0,
        session: null,
      };
    }

    const { counter, terminal } = activeSource;
    const termSession = terminal ? openTerminalSessionsMap[terminal.id] || null : null;

    if (counter) {
      const movs = allMovements.filter((m) => m.counterId === counter.id);
      const metrics = buildCounterLiveMetrics({
        counter,
        linkedTerminal: terminal,
        terminalSession: termSession,
        counterMovements: movs,
      });
      return {
        isOpen: Boolean(metrics?.isShiftOpen),
        openingCash: metrics?.openingFloat || 0,
        cashSales: metrics?.cashSales || 0,
        upiSales: metrics?.upiSales || 0,
        cardSales: metrics?.cardSales || 0,
        creditSales: metrics?.creditSales || 0,
        totalSales: metrics?.totalSales || 0,
        totalRefunds: metrics?.totalRefunds || 0,
        cashRefunds: metrics?.cashRefunds || 0,
        billsCount: metrics?.billsCount || 0,
        totalCashIn: metrics?.totalCashIn || 0,
        totalCashDrops: metrics?.totalCashDrops || 0,
        totalPettyCashOut: metrics?.totalPettyCashOut || 0,
        expectedCashInDrawer: metrics?.expectedCashInDrawer || 0,
        activeStaffId: metrics?.activeStaffId || actorId,
        activeStaffName: metrics?.activeStaffName || actorName,
        openedAtMs: metrics?.openedAtMs || 0,
        session: termSession,
      };
    }

    if (terminal && termSession) {
      const openAmt = round2(termSession.openingCash);
      const cashS = round2(termSession.totalCashSales);
      const cashR = round2(termSession.totalCashRefunds);
      return {
        isOpen: true,
        openingCash: openAmt,
        cashSales: cashS,
        upiSales: round2(termSession.totalUpiSales),
        cardSales: round2(termSession.totalCardSales),
        creditSales: round2(termSession.totalCreditSales),
        totalSales: round2(termSession.totalSales),
        totalRefunds: round2(termSession.totalRefunds),
        cashRefunds: cashR,
        billsCount: Number(termSession.transactionCount || 0),
        totalCashIn: 0,
        totalCashDrops: 0,
        totalPettyCashOut: 0,
        expectedCashInDrawer: round2(openAmt + cashS - cashR),
        activeStaffId: termSession.staffId || actorId,
        activeStaffName: termSession.staffName || actorName,
        openedAtMs: toMillis(termSession.openedAt || termSession.openedAtMs),
        session: termSession,
      };
    }

    return {
      isOpen: false,
      openingCash: 0,
      cashSales: 0,
      upiSales: 0,
      cardSales: 0,
      creditSales: 0,
      totalSales: 0,
      totalRefunds: 0,
      cashRefunds: 0,
      billsCount: 0,
      totalCashIn: 0,
      totalCashDrops: 0,
      totalPettyCashOut: 0,
      expectedCashInDrawer: 0,
      activeStaffId: actorId,
      activeStaffName: actorName,
      openedAtMs: 0,
      session: null,
    };
  }, [activeSource, openTerminalSessionsMap, allMovements, actorId, actorName]);

  const denomCalculatedTotal = useMemo(
    () => calculateDenominationTotal(denominations, coinsMisc),
    [denominations, coinsMisc]
  );

  const effectiveActualCash = useMemo(() => {
    if (useDenomCalc && actualCashInput === "") {
      return denomCalculatedTotal;
    }
    return actualCashInput === "" ? denomCalculatedTotal : Number(actualCashInput || 0);
  }, [useDenomCalc, actualCashInput, denomCalculatedTotal]);

  const reconciliationPreview = useMemo(
    () =>
      calculateHandoverReconciliation({
        expectedCash: liveSnapshot.expectedCashInDrawer,
        actualCashCounted: effectiveActualCash,
        cashCarriedForward: Number(carryForwardInput || 0),
      }),
    [liveSnapshot.expectedCashInDrawer, effectiveActualCash, carryForwardInput]
  );

  // Incoming & Outgoing Staff Resolver
  const recipientOptions = useMemo(() => {
    const list = [
      { id: "OWNER", name: userProfile?.name || "Store Owner", role: "Owner / Manager" },
      { id: "SAFE_EOD", name: "Store Safe (End of Day Closing)", role: "Safe Drop" },
    ];
    staffList.forEach((s) => {
      list.push({
        id: s.id,
        name: s.name || s.staffName || "Staff",
        role: s.role || "staff",
      });
    });
    return list;
  }, [staffList, userProfile?.name]);

  const resolvedIncomingId = useMemo(() => {
    if (incomingStaffId && recipientOptions.some((r) => r.id === incomingStaffId)) {
      return incomingStaffId;
    }
    const otherStaff = recipientOptions.find((r) => r.id !== outgoingStaffId);
    return otherStaff?.id || "OWNER";
  }, [incomingStaffId, recipientOptions, outgoingStaffId]);

  const pendingHandovers = useMemo(
    () => handovers.filter((h) => h.status === HANDOVER_STATUSES.PENDING_ACCEPTANCE),
    [handovers]
  );

  const kpiStats = useMemo(() => {
    const now = new Date();
    const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    let completedToday = 0;
    let totalHandedOverToday = 0;
    let disputedCount = 0;

    for (const h of handovers) {
      if (h.status === HANDOVER_STATUSES.DISPUTED) disputedCount += 1;
      const ms = toMillis(h.handedOverAt || h.handedOverAtMs);
      if (ms >= startOfToday && h.status === HANDOVER_STATUSES.COMPLETED) {
        completedToday += 1;
        totalHandedOverToday += Number(h.cashHandedOverToSafe || 0);
      }
    }
    return {
      pendingCount: pendingHandovers.length,
      completedToday,
      totalHandedOverToday,
      disputedCount,
    };
  }, [handovers, pendingHandovers.length]);

  const filteredHistory = useMemo(() => {
    const q = historySearch.trim().toLowerCase();
    const now = new Date();
    const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    const sevenDaysAgo = startOfToday - 6 * 86400000;
    const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1).getTime();

    return handovers.filter((h) => {
      if (historyStatusFilter !== "all" && h.status !== historyStatusFilter) return false;
      const ms = toMillis(h.handedOverAt || h.handedOverAtMs);
      if (historyTimeframe === "today" && ms < startOfToday) return false;
      if (historyTimeframe === "week" && ms < sevenDaysAgo) return false;
      if (historyTimeframe === "month" && ms < startOfMonth) return false;
      if (q) {
        const hay = `${h.counterName} ${h.counterCode} ${h.outgoingStaffName} ${h.incomingStaffName} ${h.shiftLabel} ${h.handoverNotes || ""}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [handovers, historyStatusFilter, historyTimeframe, historySearch]);

  const handleDenomChange = (denom, rawVal) => {
    const qty = Math.max(0, Math.floor(Number(rawVal || 0)));
    const next = { ...denominations, [denom]: qty };
    setDenominations(next);
    const total = calculateDenominationTotal(next, coinsMisc);
    setActualCashInput(String(total));
  };

  const handleCoinsChange = (rawVal) => {
    setCoinsMisc(rawVal);
    const total = calculateDenominationTotal(denominations, rawVal);
    setActualCashInput(String(total));
  };

  const handleToggleChecklist = (id) => {
    setChecklist((prev) =>
      prev.map((item) => (item.id === id ? { ...item, checked: !item.checked } : item))
    );
  };

  const handleSubmitHandover = async (e) => {
    e.preventDefault();
    if (effectiveActualCash < 0 || !Number.isFinite(effectiveActualCash)) {
      showToast("Please enter a valid counted cash amount.", "error");
      return;
    }

    const outObj = recipientOptions.find((r) => r.id === outgoingStaffId) || {
      id: actorId,
      name: actorName,
    };
    const inObj = recipientOptions.find((r) => r.id === resolvedIncomingId) || {
      id: "OWNER",
      name: "Store Owner",
    };

    const isSafeEod = inObj.id === "SAFE_EOD";
    const mustWaitAcceptance = isSafeEod ? false : requireAcceptance;

    setSubmitting(true);
    try {
      const created = await createShiftHandover(db, {
        shopId,
        counter: activeSource?.counter || null,
        terminal: activeSource?.terminal || null,
        session: liveSnapshot.session || null,
        outgoingStaffId: outObj.id,
        outgoingStaffName: outObj.name,
        incomingStaffId: inObj.id,
        incomingStaffName: inObj.name,
        shiftLabel: shiftSlot,
        shiftStartedAtMs: liveSnapshot.openedAtMs || null,
        openingCash: liveSnapshot.openingCash,
        cashSales: liveSnapshot.cashSales,
        upiSales: liveSnapshot.upiSales,
        cardSales: liveSnapshot.cardSales,
        creditSales: liveSnapshot.creditSales,
        totalSales: liveSnapshot.totalSales,
        totalRefunds: liveSnapshot.totalRefunds,
        totalCashRefunds: liveSnapshot.cashRefunds,
        billsCount: liveSnapshot.billsCount,
        cashInTotal: liveSnapshot.totalCashIn,
        cashDropTotal: liveSnapshot.totalCashDrops,
        pettyCashTotal: liveSnapshot.totalPettyCashOut,
        expectedCash: liveSnapshot.expectedCashInDrawer,
        denominations,
        coinsMisc: Number(coinsMisc || 0),
        actualCashCounted: effectiveActualCash,
        cashCarriedForward: Number(carryForwardInput || 0),
        checklist,
        handoverNotes,
        pendingIssues,
        requireIncomingAcceptance: mustWaitAcceptance,
        closeActiveTerminalSession: closeTerminalSessionOpt,
        openNextSessionForIncoming: !mustWaitAcceptance && openNextSessionOpt,
      });

      // Reset inputs & open report or pending tab
      setDenominations({});
      setCoinsMisc("");
      setActualCashInput("");
      setHandoverNotes("");
      setPendingIssues("");
      setChecklist(getDefaultHandoverChecklist());
      setReportHandover(created);
      showToast(
        mustWaitAcceptance
          ? `Shift handover submitted! Awaiting acceptance from ${inObj.name}.`
          : "Shift handover completed & verified!"
      );
      if (mustWaitAcceptance) {
        setSubTab("pending");
      } else {
        setSubTab("history");
      }
    } catch (err) {
      showToast(err.message || "Failed to submit shift handover.", "error");
    } finally {
      setSubmitting(false);
    }
  };

  const handleRespondSubmit = async (e) => {
    e.preventDefault();
    if (!respondTarget) return;
    setProcessingResponse(true);
    try {
      await respondToShiftHandover(db, {
        shopId,
        handover: respondTarget,
        action: respondAction,
        responderId: actorId,
        responderName: actorName,
        verificationNotes,
        openNextTerminalSession: respondAction === "accept" && acceptOpenNextTerminal,
        openNextCounterShift: respondAction === "accept",
      });
      showToast(
        respondAction === "accept"
          ? `Shift handover accepted! You are now active on ${respondTarget.counterName}.`
          : "Cash discrepancy flagged and handover marked disputed."
      );
      setRespondTarget(null);
      setVerificationNotes("");
    } catch (err) {
      showToast(err.message || "Could not process handover response.", "error");
    } finally {
      setProcessingResponse(false);
    }
  };

  const handlePrintHandoverSlip = (h) => {
    if (!h) return;
    const denomRows = CASH_DENOMINATIONS.filter((d) => Number(h.denominations?.[d] || 0) > 0)
      .map(
        (d) =>
          `<div class="row"><span>₹${d} × ${h.denominations[d]}</span><span>${formatCurrency(
            d * Number(h.denominations[d])
          )}</span></div>`
      )
      .join("");

    const html = `
      <!DOCTYPE html>
      <html>
        <head>
          <meta charset="utf-8" />
          <title>Shift Handover Slip - ${h.counterName}</title>
          <style>
            body { font-family: system-ui, -apple-system, sans-serif; color: #0f172a; padding: 24px; max-width: 480px; margin: 0 auto; }
            h2 { margin: 0 0 4px 0; font-size: 18px; text-align: center; }
            .sub { text-align: center; font-size: 12px; color: #64748b; margin-bottom: 16px; }
            .box { border: 1px solid #cbd5e1; border-radius: 10px; padding: 12px; margin-bottom: 12px; }
            .title { font-size: 11px; font-weight: 800; text-transform: uppercase; color: #475569; margin-bottom: 6px; }
            .row { display: flex; justify-content: space-between; font-size: 13px; padding: 4px 0; border-bottom: 1px dashed #e2e8f0; }
            .row:last-child { border-bottom: none; }
            .bold { font-weight: 800; }
          </style>
        </head>
        <body>
          <h2>${storeName}</h2>
          <div class="sub">SHIFT HANDOVER &amp; CASH RECONCILIATION SLIP</div>
          <div class="box">
            <div class="title">Shift &amp; Staff Details</div>
            <div class="row"><span>Counter / Terminal</span><span class="bold">${h.counterName} (${h.counterCode})</span></div>
            <div class="row"><span>Shift Slot</span><span>${h.shiftLabel}</span></div>
            <div class="row"><span>Outgoing Staff</span><span class="bold">${h.outgoingStaffName}</span></div>
            <div class="row"><span>Incoming Staff</span><span class="bold">${h.incomingStaffName}</span></div>
            <div class="row"><span>Handed Over At</span><span>${formatDateTime(h.handedOverAt || h.handedOverAtMs)}</span></div>
            <div class="row"><span>Status</span><span class="bold">${String(h.status || "").toUpperCase()}</span></div>
          </div>
          <div class="box">
            <div class="title">Sales &amp; Drawer Summary</div>
            <div class="row"><span>Opening Float</span><span>${formatCurrency(h.openingCash)}</span></div>
            <div class="row"><span>Cash Sales</span><span>+${formatCurrency(h.cashSales)}</span></div>
            <div class="row"><span>UPI / Card / Credit</span><span>${formatCurrency((h.upiSales || 0) + (h.cardSales || 0) + (h.creditSales || 0))}</span></div>
            <div class="row"><span>Total Gross Sales (${h.billsCount || 0} bills)</span><span class="bold">${formatCurrency(h.totalSales)}</span></div>
            <div class="row"><span>Cash Float In / Drops / Petty</span><span>+${formatCurrency(h.cashInTotal)} / -${formatCurrency((h.cashDropTotal || 0) + (h.pettyCashTotal || 0))}</span></div>
            <div class="row bold"><span>Expected Cash in Drawer</span><span>${formatCurrency(h.expectedCash)}</span></div>
            <div class="row bold"><span>Actual Cash Counted</span><span>${formatCurrency(h.actualCashCounted)}</span></div>
            <div class="row bold"><span>Variance</span><span>${h.variance >= 0 ? "+" : ""}${formatCurrency(h.variance)} (${String(h.varianceStatus || "").toUpperCase()})</span></div>
            <div class="row"><span>Retained Float (Next Shift)</span><span>${formatCurrency(h.cashCarriedForward)}</span></div>
            <div class="row bold"><span>Handed Over / Safe Drop</span><span>${formatCurrency(h.cashHandedOverToSafe)}</span></div>
          </div>
          ${denomRows ? `<div class="box"><div class="title">Denomination Breakdown</div>${denomRows}</div>` : ""}
          ${h.handoverNotes ? `<div class="box"><div class="title">Handover Notes</div><div style="font-size:12px;">${h.handoverNotes}</div></div>` : ""}
          ${h.verificationNotes ? `<div class="box"><div class="title">Verification Remarks</div><div style="font-size:12px;">${h.verificationNotes}</div></div>` : ""}
          <script>window.onload = function() { window.print(); };</script>
        </body>
      </html>
    `;
    const win = window.open("", "_blank", "width=560,height=740");
    if (win) {
      win.document.open();
      win.document.write(html);
      win.document.close();
    }
  };

  const statusPillStyle = (status) => {
    if (status === HANDOVER_STATUSES.COMPLETED) {
      return { label: "ACCEPTED ✓", bg: "#dcfce7", color: "#15803d" };
    }
    if (status === HANDOVER_STATUSES.DISPUTED) {
      return { label: "DISPUTED ⚠️", bg: "#fee2e2", color: "#dc2626" };
    }
    return { label: "PENDING ACCEPTANCE", bg: "#fef3c7", color: "#b45309" };
  };

  const varianceColor = (variance) => {
    if (Math.abs(Number(variance || 0)) < 0.01) return { bg: "#dcfce7", color: "#15803d", label: "Balanced ✓" };
    if (Number(variance) > 0) return { bg: "#e0f2fe", color: "#0369a1", label: "Excess" };
    return { bg: "#fee2e2", color: "#dc2626", label: "Shortage" };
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
              <span style={{ fontSize: "24px" }}>🔄</span>
              <h1 style={styles.title}>Shift Handover</h1>
              <span style={styles.storeBadge}>{storeName}</span>
            </div>
            <p style={styles.subtitle}>
              Cashier-to-cashier shift transition, denomination cash count, variance verification &amp; carry-forward float tracking
            </p>
          </div>
        </div>

        <div style={styles.headerActions}>
          {!isStaff && onOpenCounterManagement && (
            <button type="button" onClick={onOpenCounterManagement} style={styles.secondaryBtn}>
              🧾 Counter Management
            </button>
          )}
        </div>
      </div>

      {/* KPI STRIP */}
      <div style={styles.kpiGrid}>
        <div style={styles.kpiCard}>
          <div style={styles.kpiLabel}>Pending Acceptance</div>
          <div
            style={{
              ...styles.kpiValue,
              color: kpiStats.pendingCount > 0 ? "#d97706" : "#0f172a",
            }}
          >
            {kpiStats.pendingCount}
          </div>
          <div style={styles.kpiSub}>Awaiting incoming verification</div>
        </div>
        <div style={styles.kpiCard}>
          <div style={styles.kpiLabel}>Completed Today</div>
          <div style={{ ...styles.kpiValue, color: "#15803d" }}>{kpiStats.completedToday}</div>
          <div style={styles.kpiSub}>Verified shift transitions</div>
        </div>
        <div style={styles.kpiCard}>
          <div style={styles.kpiLabel}>Cash Dropped / Safe Today</div>
          <div style={{ ...styles.kpiValue, color: "#0369a1", fontSize: "21px" }}>
            {formatCurrency(kpiStats.totalHandedOverToday)}
          </div>
          <div style={styles.kpiSub}>From completed handovers</div>
        </div>
        <div style={styles.kpiCard}>
          <div style={styles.kpiLabel}>Disputed / Flagged</div>
          <div
            style={{
              ...styles.kpiValue,
              color: kpiStats.disputedCount > 0 ? "#dc2626" : "#64748b",
            }}
          >
            {kpiStats.disputedCount}
          </div>
          <div style={styles.kpiSub}>Requires manager review</div>
        </div>
      </div>

      {/* SUB-TABS */}
      <div style={styles.subTabRow}>
        <button
          type="button"
          onClick={() => setSubTab("new")}
          style={{
            ...styles.subTabBtn,
            ...(subTab === "new" ? styles.subTabBtnActive : {}),
          }}
        >
          🔄 Initiate Shift Handover
        </button>
        <button
          type="button"
          onClick={() => setSubTab("pending")}
          style={{
            ...styles.subTabBtn,
            ...(subTab === "pending" ? styles.subTabBtnActive : {}),
          }}
        >
          ⏳ Pending Acceptance ({pendingHandovers.length})
        </button>
        <button
          type="button"
          onClick={() => setSubTab("history")}
          style={{
            ...styles.subTabBtn,
            ...(subTab === "history" ? styles.subTabBtnActive : {}),
          }}
        >
          📜 Handover History ({handovers.length})
        </button>
      </div>

      {/* TAB 1: NEW SHIFT HANDOVER */}
      {subTab === "new" && (
        <form onSubmit={handleSubmitHandover} style={styles.twoColLayout}>
          {/* LEFT COLUMN: SOURCE, STAFF & SALES SNAPSHOT + DENOMINATIONS */}
          <div style={{ display: "flex", flexDirection: "column", gap: "16px" }}>
            <div style={styles.card}>
              <h3 style={styles.cardHeading}>1. Counter, Shift &amp; Cashier Transition</h3>
              <div style={styles.formGrid2}>
                <div style={styles.field}>
                  <label style={styles.label}>Counter / POS Terminal *</label>
                  <select
                    value={effectiveSourceKey}
                    onChange={(e) => setSelectedSourceKey(e.target.value)}
                    style={styles.input}
                  >
                    {sourceOptions.map((opt) => (
                      <option key={opt.key} value={opt.key}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div style={styles.field}>
                  <label style={styles.label}>Shift Slot</label>
                  <select
                    value={shiftSlot}
                    onChange={(e) => setShiftSlot(e.target.value)}
                    style={styles.input}
                  >
                    {SHIFT_SLOTS.map((slot) => (
                      <option key={slot} value={slot}>
                        {slot}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div style={styles.formGrid2}>
                <div style={styles.field}>
                  <label style={styles.label}>Outgoing Cashier (Handing Over)</label>
                  <select
                    value={outgoingStaffId}
                    onChange={(e) => setOutgoingStaffId(e.target.value)}
                    style={styles.input}
                    disabled={isStaff}
                  >
                    <option value={actorId}>{actorName}</option>
                    {!isStaff &&
                      staffList.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.name || s.staffName} ({s.role || "staff"})
                        </option>
                      ))}
                  </select>
                </div>

                <div style={styles.field}>
                  <label style={styles.label}>Incoming Cashier / Recipient *</label>
                  <select
                    value={resolvedIncomingId}
                    onChange={(e) => setIncomingStaffId(e.target.value)}
                    style={styles.input}
                  >
                    {recipientOptions.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.name} ({r.role})
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {heldOrdersCount > 0 && (
                <div style={styles.warnBanner}>
                  ⚠️ Notice: There are currently <strong>{heldOrdersCount} held / parked order(s)</strong> in POS. Make sure to review or transfer them before closing your shift.
                </div>
              )}

              {/* Live Drawer & Sales Summary */}
              <div style={styles.summaryPanel}>
                <div style={styles.summaryTitle}>
                  Live Counter &amp; Session Financial Summary
                  <span
                    style={{
                      ...styles.pill,
                      backgroundColor: liveSnapshot.isOpen ? "#dcfce7" : "#f1f5f9",
                      color: liveSnapshot.isOpen ? "#15803d" : "#64748b",
                    }}
                  >
                    {liveSnapshot.isOpen ? "ACTIVE SHIFT" : "NO OPEN SESSION"}
                  </span>
                </div>
                <div style={styles.summaryGrid}>
                  <div style={styles.summaryStat}>
                    <span style={styles.summaryStatLabel}>Opening Float</span>
                    <strong>{formatCurrency(liveSnapshot.openingCash)}</strong>
                  </div>
                  <div style={styles.summaryStat}>
                    <span style={styles.summaryStatLabel}>Cash Sales</span>
                    <strong style={{ color: "#15803d" }}>+{formatCurrency(liveSnapshot.cashSales)}</strong>
                  </div>
                  <div style={styles.summaryStat}>
                    <span style={styles.summaryStatLabel}>UPI / Card / Credit</span>
                    <strong>
                      {formatCurrency(
                        liveSnapshot.upiSales + liveSnapshot.cardSales + liveSnapshot.creditSales
                      )}
                    </strong>
                  </div>
                  <div style={styles.summaryStat}>
                    <span style={styles.summaryStatLabel}>Total Sales ({liveSnapshot.billsCount} bills)</span>
                    <strong style={{ color: "#2563eb" }}>{formatCurrency(liveSnapshot.totalSales)}</strong>
                  </div>
                  <div style={styles.summaryStat}>
                    <span style={styles.summaryStatLabel}>Drawer In / Drops / Petty</span>
                    <span>
                      +{formatCurrency(liveSnapshot.totalCashIn)} / -
                      {formatCurrency(
                        liveSnapshot.totalCashDrops + liveSnapshot.totalPettyCashOut + liveSnapshot.cashRefunds
                      )}
                    </span>
                  </div>
                  <div style={{ ...styles.summaryStat, backgroundColor: "#eef2ff", borderColor: "#c7d2fe" }}>
                    <span style={{ ...styles.summaryStatLabel, color: "#4338ca" }}>
                      Expected Cash in Drawer
                    </span>
                    <strong style={{ color: "#312e81", fontSize: "15px" }}>
                      {formatCurrency(liveSnapshot.expectedCashInDrawer)}
                    </strong>
                  </div>
                </div>
              </div>
            </div>

            {/* Denomination Cash Counter */}
            <div style={styles.card}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "10px", flexWrap: "wrap" }}>
                <h3 style={styles.cardHeading}>2. Physical Cash Count &amp; Denominations</h3>
                <button
                  type="button"
                  onClick={() => setUseDenomCalc((v) => !v)}
                  style={styles.smallGhostBtn}
                >
                  {useDenomCalc ? "Hide Denominations" : "Show Denominations Calculator"}
                </button>
              </div>

              {useDenomCalc && (
                <div style={styles.denomGrid}>
                  {CASH_DENOMINATIONS.map((denom) => {
                    const qty = Number(denominations[denom] || 0);
                    return (
                      <div key={denom} style={styles.denomCell}>
                        <span style={styles.denomLabel}>₹{denom}</span>
                        <span style={{ color: "#94a3b8", fontSize: "12px" }}>×</span>
                        <input
                          type="number"
                          min="0"
                          value={denominations[denom] ?? ""}
                          onChange={(e) => handleDenomChange(denom, e.target.value)}
                          placeholder="0"
                          style={styles.denomInput}
                        />
                        <span style={styles.denomTotal}>{formatCurrency(denom * qty)}</span>
                      </div>
                    );
                  })}
                  <div style={styles.denomCell}>
                    <span style={styles.denomLabel}>Loose ₹</span>
                    <input
                      type="number"
                      min="0"
                      step="0.5"
                      value={coinsMisc}
                      onChange={(e) => handleCoinsChange(e.target.value)}
                      placeholder="0"
                      style={{ ...styles.denomInput, flex: 1 }}
                    />
                  </div>
                </div>
              )}

              <div style={styles.formGrid2}>
                <div style={styles.field}>
                  <label style={styles.label}>Actual Cash Counted in Drawer (₹) *</label>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    required
                    value={actualCashInput}
                    onChange={(e) => setActualCashInput(e.target.value)}
                    placeholder={String(denomCalculatedTotal || liveSnapshot.expectedCashInDrawer)}
                    style={{ ...styles.input, fontWeight: "800", fontSize: "15px" }}
                  />
                </div>

                <div style={styles.field}>
                  <label style={styles.label}>Carry-Forward Float Left in Drawer (₹)</label>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={carryForwardInput}
                    onChange={(e) => setCarryForwardInput(e.target.value)}
                    style={styles.input}
                  />
                  <div style={{ display: "flex", gap: "6px", flexWrap: "wrap", marginTop: "4px" }}>
                    {[0, 500, 1000, 2000].map((amt) => (
                      <button
                        key={amt}
                        type="button"
                        onClick={() => setCarryForwardInput(String(amt))}
                        style={styles.quickChipBtn}
                      >
                        {amt === 0 ? "Drop All (₹0)" : `Keep ₹${amt}`}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {/* Variance & Split Box */}
              {(() => {
                const vStyle = varianceColor(reconciliationPreview.variance);
                return (
                  <div style={styles.reconBox}>
                    <div style={styles.reconRow}>
                      <span>Expected Cash in Drawer</span>
                      <strong>{formatCurrency(reconciliationPreview.expectedCash)}</strong>
                    </div>
                    <div style={styles.reconRow}>
                      <span>Actual Physical Cash Counted</span>
                      <strong>{formatCurrency(reconciliationPreview.actualCashCounted)}</strong>
                    </div>
                    <div style={styles.reconRow}>
                      <span>Cash Variance</span>
                      <span
                        style={{
                          ...styles.pill,
                          backgroundColor: vStyle.bg,
                          color: vStyle.color,
                        }}
                      >
                        {reconciliationPreview.variance >= 0 ? "+" : ""}
                        {formatCurrency(reconciliationPreview.variance)} • {vStyle.label}
                      </span>
                    </div>
                    <div style={{ ...styles.reconRow, borderTop: "1.5px solid #cbd5e1", paddingTop: "8px", marginTop: "4px" }}>
                      <span>Retained in Drawer for Next Shift</span>
                      <strong>{formatCurrency(reconciliationPreview.cashCarriedForward)}</strong>
                    </div>
                    <div style={styles.reconRow}>
                      <span style={{ fontWeight: "800", color: "#0f172a" }}>Cash Handed Over / Dropped to Safe</span>
                      <strong style={{ fontSize: "16px", color: "#4f46e5" }}>
                        {formatCurrency(reconciliationPreview.cashHandedOverToSafe)}
                      </strong>
                    </div>
                  </div>
                );
              })()}
            </div>
          </div>

          {/* RIGHT COLUMN: CHECKLIST, NOTES & SUBMIT */}
          <div style={{ display: "flex", flexDirection: "column", gap: "16px" }}>
            <div style={styles.card}>
              <h3 style={styles.cardHeading}>3. Handover Operational Checklist</h3>
              <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
                {checklist.map((item) => (
                  <label key={item.id} style={styles.checklistItem}>
                    <input
                      type="checkbox"
                      checked={item.checked}
                      onChange={() => handleToggleChecklist(item.id)}
                    />
                    <span
                      style={{
                        fontSize: "13px",
                        color: item.checked ? "#15803d" : "#1e293b",
                        fontWeight: item.checked ? "700" : "500",
                      }}
                    >
                      {item.label}
                    </span>
                  </label>
                ))}
              </div>
            </div>

            <div style={styles.card}>
              <h3 style={styles.cardHeading}>4. Shift Remarks &amp; Pending Issues</h3>
              <div style={styles.field}>
                <label style={styles.label}>Handover Notes (Stock, Customer Orders, Variance Explanation)</label>
                <textarea
                  rows={3}
                  value={handoverNotes}
                  onChange={(e) => setHandoverNotes(e.target.value)}
                  placeholder="e.g. Milk stock low for evening rush; ₹1,000 change kept in drawer..."
                  style={{ ...styles.input, resize: "vertical" }}
                />
              </div>
              <div style={styles.field}>
                <label style={styles.label}>Pending Tasks / Action Items for Next Cashier</label>
                <textarea
                  rows={2}
                  value={pendingIssues}
                  onChange={(e) => setPendingIssues(e.target.value)}
                  placeholder="e.g. Table 4 awaiting bill settlement; vendor delivery arriving at 5 PM..."
                  style={{ ...styles.input, resize: "vertical" }}
                />
              </div>

              <div style={styles.optionsBox}>
                {resolvedIncomingId !== "SAFE_EOD" && (
                  <label style={styles.optionRow}>
                    <input
                      type="checkbox"
                      checked={requireAcceptance}
                      onChange={(e) => setRequireAcceptance(e.target.checked)}
                    />
                    <span>
                      <strong>Require Incoming Cashier Acceptance</strong> (puts handover in Pending Queue until verified)
                    </span>
                  </label>
                )}

                {activeSource?.terminal && liveSnapshot.session?.status === "open" && (
                  <label style={styles.optionRow}>
                    <input
                      type="checkbox"
                      checked={closeTerminalSessionOpt}
                      onChange={(e) => setCloseTerminalSessionOpt(e.target.checked)}
                    />
                    <span>
                      Close active POS billing session on <strong>{activeSource.terminal.name}</strong>
                    </span>
                  </label>
                )}

                {!requireAcceptance &&
                  resolvedIncomingId !== "SAFE_EOD" &&
                  closeTerminalSessionOpt &&
                  activeSource?.terminal && (
                    <label style={styles.optionRow}>
                      <input
                        type="checkbox"
                        checked={openNextSessionOpt}
                        onChange={(e) => setOpenNextSessionOpt(e.target.checked)}
                      />
                      <span>
                        Auto-open next billing session with {formatCurrency(reconciliationPreview.cashCarriedForward)} float
                      </span>
                    </label>
                  )}
              </div>

              <button
                type="submit"
                disabled={submitting}
                style={{
                  ...styles.primaryBtn,
                  width: "100%",
                  padding: "13px 16px",
                  fontSize: "14.5px",
                  marginTop: "6px",
                }}
              >
                {submitting
                  ? "Submitting Shift Handover..."
                  : resolvedIncomingId === "SAFE_EOD" || !requireAcceptance
                  ? "✅ Complete & Verify Shift Handover"
                  : "🔄 Submit Handover for Incoming Acceptance"}
              </button>
            </div>
          </div>
        </form>
      )}

      {/* TAB 2: PENDING ACCEPTANCE */}
      {subTab === "pending" && (
        <div style={styles.card}>
          <h3 style={styles.cardHeading}>⏳ Handovers Awaiting Incoming Verification</h3>
          {pendingHandovers.length === 0 ? (
            <div style={styles.emptyInline}>
              All clear! There are no pending shift handovers awaiting verification.
            </div>
          ) : (
            <div style={styles.pendingGrid}>
              {pendingHandovers.map((h) => {
                const vStyle = varianceColor(h.variance);
                return (
                  <div key={h.id} style={styles.pendingCard}>
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: "8px" }}>
                      <div>
                        <div style={{ fontWeight: "800", fontSize: "15.5px", color: "#0f172a" }}>
                          {h.counterName} <span style={styles.codeBadge}>{h.counterCode}</span>
                        </div>
                        <div style={{ fontSize: "12px", color: "#64748b", marginTop: "2px" }}>
                          {h.shiftLabel} • {formatDateTime(h.handedOverAt || h.handedOverAtMs)}
                        </div>
                      </div>
                      <span style={{ ...styles.pill, backgroundColor: "#fef3c7", color: "#b45309" }}>
                        PENDING
                      </span>
                    </div>

                    <div style={styles.pendingMeta}>
                      <div>
                        <span style={{ color: "#64748b" }}>Outgoing:</span>{" "}
                        <strong>{h.outgoingStaffName}</strong>
                      </div>
                      <div>
                        <span style={{ color: "#64748b" }}>Incoming:</span>{" "}
                        <strong>{h.incomingStaffName}</strong>
                      </div>
                    </div>

                    <div style={styles.reconBox}>
                      <div style={styles.reconRow}>
                        <span>Expected Cash</span>
                        <strong>{formatCurrency(h.expectedCash)}</strong>
                      </div>
                      <div style={styles.reconRow}>
                        <span>Declared Counted Cash</span>
                        <strong>{formatCurrency(h.actualCashCounted)}</strong>
                      </div>
                      <div style={styles.reconRow}>
                        <span>Variance</span>
                        <span style={{ ...styles.pill, backgroundColor: vStyle.bg, color: vStyle.color }}>
                          {h.variance >= 0 ? "+" : ""}
                          {formatCurrency(h.variance)} ({vStyle.label})
                        </span>
                      </div>
                      <div style={styles.reconRow}>
                        <span>Float Left in Drawer</span>
                        <strong style={{ color: "#4f46e5" }}>{formatCurrency(h.cashCarriedForward)}</strong>
                      </div>
                      <div style={styles.reconRow}>
                        <span>Safe Drop / Handover</span>
                        <strong>{formatCurrency(h.cashHandedOverToSafe)}</strong>
                      </div>
                    </div>

                    {h.handoverNotes && (
                      <div style={styles.noteSnippet}>
                        <strong>Notes:</strong> {h.handoverNotes}
                      </div>
                    )}
                    {h.pendingIssues && (
                      <div style={{ ...styles.noteSnippet, backgroundColor: "#fff7ed", borderColor: "#fed7aa" }}>
                        <strong>Pending Tasks:</strong> {h.pendingIssues}
                      </div>
                    )}

                    <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
                      <button
                        type="button"
                        onClick={() => {
                          setRespondTarget(h);
                          setRespondAction("accept");
                          setVerificationNotes("");
                          setAcceptOpenNextTerminal(Boolean(h.terminalId));
                        }}
                        style={styles.acceptBtn}
                      >
                        ✅ Accept &amp; Take Over
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setRespondTarget(h);
                          setRespondAction("dispute");
                          setVerificationNotes("");
                        }}
                        style={styles.disputeBtn}
                      >
                        ⚠️ Flag Discrepancy
                      </button>
                      <button
                        type="button"
                        onClick={() => setReportHandover(h)}
                        style={styles.smallGhostBtn}
                      >
                        📄 Slip
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* TAB 3: HISTORY */}
      {subTab === "history" && (
        <div style={styles.card}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "10px", flexWrap: "wrap", marginBottom: "14px" }}>
            <h3 style={{ ...styles.cardHeading, margin: 0 }}>📜 Shift Handover Audit Trail</h3>
            <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
              <input
                type="text"
                value={historySearch}
                onChange={(e) => setHistorySearch(e.target.value)}
                placeholder="Search staff, counter, notes..."
                style={{ ...styles.input, width: "210px" }}
              />
              <select
                value={historyStatusFilter}
                onChange={(e) => setHistoryStatusFilter(e.target.value)}
                style={styles.select}
              >
                <option value="all">All Statuses</option>
                <option value={HANDOVER_STATUSES.PENDING_ACCEPTANCE}>Pending Acceptance</option>
                <option value={HANDOVER_STATUSES.COMPLETED}>Accepted / Completed</option>
                <option value={HANDOVER_STATUSES.DISPUTED}>Disputed</option>
              </select>
              <select
                value={historyTimeframe}
                onChange={(e) => setHistoryTimeframe(e.target.value)}
                style={styles.select}
              >
                <option value="all">All Time</option>
                <option value="today">Today</option>
                <option value="week">Last 7 Days</option>
                <option value="month">This Month</option>
              </select>
            </div>
          </div>

          {loading ? (
            <div style={styles.emptyInline}>Loading shift handovers...</div>
          ) : filteredHistory.length === 0 ? (
            <div style={styles.emptyInline}>No shift handovers match your filters.</div>
          ) : (
            <div style={styles.tableWrap}>
              <table style={styles.table}>
                <thead>
                  <tr>
                    <th style={styles.th}>Status</th>
                    <th style={styles.th}>Date / Shift</th>
                    <th style={styles.th}>Counter</th>
                    <th style={styles.th}>Outgoing → Incoming</th>
                    <th style={styles.th}>Expected Cash</th>
                    <th style={styles.th}>Counted</th>
                    <th style={styles.th}>Variance</th>
                    <th style={styles.th}>Float / Drop</th>
                    <th style={styles.th}>Report</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredHistory.map((h) => {
                    const pill = statusPillStyle(h.status);
                    const vStyle = varianceColor(h.variance);
                    return (
                      <tr key={h.id}>
                        <td style={styles.td}>
                          <span style={{ ...styles.pill, backgroundColor: pill.bg, color: pill.color }}>
                            {pill.label}
                          </span>
                        </td>
                        <td style={styles.td}>
                          <div style={{ fontWeight: "700" }}>{h.shiftLabel}</div>
                          <div style={{ fontSize: "11.5px", color: "#64748b" }}>
                            {formatDateTime(h.handedOverAt || h.handedOverAtMs)}
                          </div>
                        </td>
                        <td style={styles.td}>
                          <strong>{h.counterName}</strong>
                          <div style={{ fontSize: "11px", color: "#64748b" }}>{h.counterCode}</div>
                        </td>
                        <td style={styles.td}>
                          <div>
                            <strong>{h.outgoingStaffName}</strong> → <strong>{h.incomingStaffName}</strong>
                          </div>
                          {h.acceptedByName && (
                            <div style={{ fontSize: "11px", color: "#15803d" }}>
                              Verified by {h.acceptedByName}
                            </div>
                          )}
                        </td>
                        <td style={styles.td}>{formatCurrency(h.expectedCash)}</td>
                        <td style={styles.td}>
                          <strong>{formatCurrency(h.actualCashCounted)}</strong>
                        </td>
                        <td style={styles.td}>
                          <span style={{ ...styles.pill, backgroundColor: vStyle.bg, color: vStyle.color }}>
                            {h.variance >= 0 ? "+" : ""}
                            {formatCurrency(h.variance)}
                          </span>
                        </td>
                        <td style={styles.td}>
                          <div>Float: {formatCurrency(h.cashCarriedForward)}</div>
                          <div style={{ fontSize: "11px", color: "#64748b" }}>
                            Drop: {formatCurrency(h.cashHandedOverToSafe)}
                          </div>
                        </td>
                        <td style={styles.td}>
                          <button
                            type="button"
                            onClick={() => setReportHandover(h)}
                            style={styles.smallGhostBtn}
                          >
                            🧾 View Slip
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* RESPOND TO PENDING HANDOVER MODAL */}
      {respondTarget && (
        <div style={styles.modalOverlay} onClick={() => setRespondTarget(null)}>
          <div style={{ ...styles.modalBox, maxWidth: "480px" }} onClick={(e) => e.stopPropagation()}>
            <div style={styles.modalHeader}>
              <h3 style={styles.modalTitle}>
                {respondAction === "accept"
                  ? "✅ Accept Shift Handover"
                  : "⚠️ Flag Cash Discrepancy"}
              </h3>
              <button type="button" onClick={() => setRespondTarget(null)} style={styles.closeBtn}>
                ✕
              </button>
            </div>
            <form onSubmit={handleRespondSubmit} style={styles.modalBody}>
              <div style={styles.reconBox}>
                <div style={styles.reconRow}>
                  <span>Counter</span>
                  <strong>{respondTarget.counterName}</strong>
                </div>
                <div style={styles.reconRow}>
                  <span>Outgoing Cashier</span>
                  <strong>{respondTarget.outgoingStaffName}</strong>
                </div>
                <div style={styles.reconRow}>
                  <span>Declared Cash in Drawer</span>
                  <strong>{formatCurrency(respondTarget.cashCarriedForward)}</strong>
                </div>
                <div style={styles.reconRow}>
                  <span>Total Counted</span>
                  <strong>{formatCurrency(respondTarget.actualCashCounted)}</strong>
                </div>
              </div>

              <div style={styles.field}>
                <label style={styles.label}>
                  {respondAction === "accept"
                    ? "Verification Remarks (Optional)"
                    : "Discrepancy Reason / Actual Count Found *"}
                </label>
                <textarea
                  rows={3}
                  required={respondAction === "dispute"}
                  value={verificationNotes}
                  onChange={(e) => setVerificationNotes(e.target.value)}
                  placeholder={
                    respondAction === "accept"
                      ? "Confirmed drawer cash matches declared float..."
                      : "Explain shortage/excess or missing items..."
                  }
                  style={{ ...styles.input, resize: "vertical" }}
                />
              </div>

              {respondAction === "accept" && respondTarget.terminalId && (
                <label style={styles.optionRow}>
                  <input
                    type="checkbox"
                    checked={acceptOpenNextTerminal}
                    onChange={(e) => setAcceptOpenNextTerminal(e.target.checked)}
                  />
                  <span>
                    Open my POS billing session on linked terminal with{" "}
                    <strong>{formatCurrency(respondTarget.cashCarriedForward)}</strong> opening cash
                  </span>
                </label>
              )}

              <div style={styles.modalFooter}>
                <button
                  type="button"
                  onClick={() => setRespondTarget(null)}
                  style={styles.cancelBtn}
                  disabled={processingResponse}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  style={{
                    ...styles.primaryBtn,
                    backgroundColor: respondAction === "accept" ? "#16a34a" : "#dc2626",
                  }}
                  disabled={processingResponse}
                >
                  {processingResponse
                    ? "Processing..."
                    : respondAction === "accept"
                    ? "Confirm & Take Over Shift"
                    : "Submit Discrepancy"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* PRINTABLE HANDOVER SLIP MODAL */}
      {reportHandover && (
        <div style={styles.modalOverlay} onClick={() => setReportHandover(null)}>
          <div style={{ ...styles.modalBox, maxWidth: "560px" }} onClick={(e) => e.stopPropagation()}>
            <div style={{ ...styles.modalHeader, backgroundColor: "#0f172a", color: "#fff" }}>
              <div>
                <h3 style={{ ...styles.modalTitle, color: "#fff" }}>🧾 Shift Handover Slip</h3>
                <div style={{ fontSize: "12px", color: "#94a3b8", marginTop: "2px" }}>
                  {reportHandover.counterName} ({reportHandover.counterCode}) • {reportHandover.shiftLabel}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setReportHandover(null)}
                style={{ ...styles.closeBtn, color: "#cbd5e1" }}
              >
                ✕
              </button>
            </div>
            <div style={styles.modalBody}>
              <div style={styles.formGrid2}>
                <div style={styles.reconBox}>
                  <div style={{ fontSize: "11px", color: "#64748b", fontWeight: "800" }}>OUTGOING</div>
                  <strong>{reportHandover.outgoingStaffName}</strong>
                  <div style={{ fontSize: "11.5px", color: "#64748b" }}>
                    {formatDateTime(reportHandover.handedOverAt || reportHandover.handedOverAtMs)}
                  </div>
                </div>
                <div style={styles.reconBox}>
                  <div style={{ fontSize: "11px", color: "#64748b", fontWeight: "800" }}>INCOMING</div>
                  <strong>{reportHandover.incomingStaffName}</strong>
                  <div style={{ fontSize: "11.5px", color: "#64748b" }}>
                    {reportHandover.acceptedAtMs
                      ? `Accepted ${formatDateTime(reportHandover.acceptedAtMs)}`
                      : reportHandover.status}
                  </div>
                </div>
              </div>

              <div style={styles.reconBox}>
                <div style={styles.reconRow}>
                  <span>Opening Float</span>
                  <strong>{formatCurrency(reportHandover.openingCash)}</strong>
                </div>
                <div style={styles.reconRow}>
                  <span>Cash Sales</span>
                  <strong>+{formatCurrency(reportHandover.cashSales)}</strong>
                </div>
                <div style={styles.reconRow}>
                  <span>Digital / Credit Sales</span>
                  <strong>
                    {formatCurrency(
                      (reportHandover.upiSales || 0) +
                        (reportHandover.cardSales || 0) +
                        (reportHandover.creditSales || 0)
                    )}
                  </strong>
                </div>
                <div style={styles.reconRow}>
                  <span>Expected Cash in Drawer</span>
                  <strong>{formatCurrency(reportHandover.expectedCash)}</strong>
                </div>
                <div style={styles.reconRow}>
                  <span>Actual Cash Counted</span>
                  <strong>{formatCurrency(reportHandover.actualCashCounted)}</strong>
                </div>
                <div style={styles.reconRow}>
                  <span>Variance</span>
                  <strong>
                    {reportHandover.variance >= 0 ? "+" : ""}
                    {formatCurrency(reportHandover.variance)} ({reportHandover.varianceStatus})
                  </strong>
                </div>
                <div style={styles.reconRow}>
                  <span>Carry-Forward Float</span>
                  <strong>{formatCurrency(reportHandover.cashCarriedForward)}</strong>
                </div>
                <div style={styles.reconRow}>
                  <span>Handed Over / Safe Drop</span>
                  <strong style={{ color: "#4f46e5" }}>
                    {formatCurrency(reportHandover.cashHandedOverToSafe)}
                  </strong>
                </div>
              </div>

              {Array.isArray(reportHandover.checklist) && reportHandover.checklist.length > 0 && (
                <div style={styles.reconBox}>
                  <div style={{ fontSize: "11px", fontWeight: "800", color: "#475569", marginBottom: "4px" }}>
                    CHECKLIST ({reportHandover.checklist.filter((c) => c.checked).length}/
                    {reportHandover.checklist.length})
                  </div>
                  {reportHandover.checklist.map((c) => (
                    <div key={c.id} style={{ fontSize: "12px", color: c.checked ? "#15803d" : "#64748b" }}>
                      {c.checked ? "✓" : "○"} {c.label}
                    </div>
                  ))}
                </div>
              )}

              {reportHandover.handoverNotes && (
                <div style={styles.noteSnippet}>
                  <strong>Handover Notes:</strong> {reportHandover.handoverNotes}
                </div>
              )}
              {reportHandover.verificationNotes && (
                <div style={styles.noteSnippet}>
                  <strong>Verification Remarks:</strong> {reportHandover.verificationNotes}
                </div>
              )}

              <div style={styles.modalFooter}>
                <button
                  type="button"
                  onClick={() => handlePrintHandoverSlip(reportHandover)}
                  style={styles.secondaryBtn}
                >
                  🖨️ Print Handover Slip
                </button>
                <button type="button" onClick={() => setReportHandover(null)} style={styles.primaryBtn}>
                  Done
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
  headerActions: { display: "flex", gap: "10px", flexWrap: "wrap" },
  primaryBtn: { padding: "10px 16px", borderRadius: "10px", border: "none", backgroundColor: "#4f46e5", color: "#fff", fontWeight: "800", fontSize: "13px", cursor: "pointer" },
  secondaryBtn: { padding: "10px 14px", borderRadius: "10px", border: "1px solid #cbd5e1", backgroundColor: "#fff", color: "#0f172a", fontWeight: "700", fontSize: "13px", cursor: "pointer" },
  kpiGrid: { display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(210px, 1fr))", gap: "14px", marginBottom: "20px" },
  kpiCard: { backgroundColor: "#fff", border: "1px solid #e2e8f0", borderRadius: "14px", padding: "14px 16px", boxShadow: "0 2px 8px rgba(15,23,42,0.03)" },
  kpiLabel: { fontSize: "12px", fontWeight: "700", color: "#64748b", marginBottom: "6px" },
  kpiValue: { fontSize: "24px", fontWeight: "900", color: "#0f172a" },
  kpiSub: { fontSize: "11.5px", color: "#64748b", marginTop: "2px" },
  subTabRow: { display: "flex", gap: "8px", flexWrap: "wrap", marginBottom: "18px", borderBottom: "1px solid #e2e8f0", paddingBottom: "10px" },
  subTabBtn: { padding: "9px 15px", borderRadius: "10px", border: "1px solid transparent", backgroundColor: "#f8fafc", color: "#475569", fontWeight: "700", fontSize: "13px", cursor: "pointer" },
  subTabBtnActive: { backgroundColor: "#eef2ff", color: "#4338ca", borderColor: "#c7d2fe", fontWeight: "800" },
  twoColLayout: { display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(360px, 1fr))", gap: "18px", alignItems: "start" },
  card: { backgroundColor: "#fff", border: "1px solid #e2e8f0", borderRadius: "16px", padding: "18px", display: "flex", flexDirection: "column", gap: "12px", boxShadow: "0 4px 12px rgba(15,23,42,0.03)" },
  cardHeading: { margin: 0, fontSize: "15.5px", fontWeight: "800", color: "#0f172a" },
  formGrid2: { display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))", gap: "12px" },
  field: { display: "flex", flexDirection: "column", gap: "5px" },
  label: { fontSize: "12px", fontWeight: "700", color: "#334155" },
  input: { padding: "9px 11px", borderRadius: "9px", border: "1px solid #cbd5e1", fontSize: "13.5px", outline: "none", width: "100%", boxSizing: "border-box" },
  select: { padding: "9px 12px", borderRadius: "9px", border: "1px solid #cbd5e1", backgroundColor: "#fff", fontSize: "13px", fontWeight: "600" },
  warnBanner: { padding: "10px 12px", borderRadius: "10px", backgroundColor: "#fff7ed", border: "1px solid #fed7aa", color: "#9a3412", fontSize: "12.5px" },
  summaryPanel: { backgroundColor: "#f8fafc", border: "1px solid #e2e8f0", borderRadius: "12px", padding: "12px" },
  summaryTitle: { display: "flex", justifyContent: "space-between", alignItems: "center", fontSize: "12.5px", fontWeight: "800", color: "#334155", marginBottom: "10px" },
  summaryGrid: { display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))", gap: "8px" },
  summaryStat: { backgroundColor: "#fff", border: "1px solid #e2e8f0", borderRadius: "9px", padding: "8px 10px", display: "flex", flexDirection: "column", gap: "2px", fontSize: "13px" },
  summaryStatLabel: { fontSize: "11px", color: "#64748b", fontWeight: "700" },
  denomGrid: { display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(175px, 1fr))", gap: "8px", backgroundColor: "#f8fafc", padding: "10px", borderRadius: "12px", border: "1px solid #e2e8f0" },
  denomCell: { display: "flex", alignItems: "center", gap: "6px", backgroundColor: "#fff", padding: "6px 8px", borderRadius: "8px", border: "1px solid #e2e8f0" },
  denomLabel: { fontWeight: "800", fontSize: "12.5px", minWidth: "44px", color: "#0f172a" },
  denomInput: { width: "56px", padding: "4px 6px", borderRadius: "6px", border: "1px solid #cbd5e1", fontSize: "12.5px", textAlign: "center" },
  denomTotal: { fontSize: "11.5px", fontWeight: "700", color: "#475569", marginLeft: "auto" },
  quickChipBtn: { padding: "4px 9px", borderRadius: "999px", border: "1px solid #cbd5e1", backgroundColor: "#f8fafc", color: "#334155", fontSize: "11px", fontWeight: "700", cursor: "pointer" },
  reconBox: { backgroundColor: "#f8fafc", border: "1px solid #cbd5e1", borderRadius: "12px", padding: "12px", display: "flex", flexDirection: "column", gap: "6px" },
  reconRow: { display: "flex", justifyContent: "space-between", alignItems: "center", fontSize: "13px", color: "#334155" },
  pill: { fontSize: "10.5px", fontWeight: "800", padding: "3px 9px", borderRadius: "999px", whiteSpace: "nowrap" },
  checklistItem: { display: "flex", alignItems: "center", gap: "9px", padding: "8px 10px", borderRadius: "9px", border: "1px solid #e2e8f0", backgroundColor: "#f8fafc", cursor: "pointer" },
  optionsBox: { display: "flex", flexDirection: "column", gap: "8px", padding: "10px 12px", borderRadius: "10px", backgroundColor: "#f8fafc", border: "1px solid #e2e8f0" },
  optionRow: { display: "flex", alignItems: "center", gap: "8px", fontSize: "12.5px", color: "#1e293b", cursor: "pointer" },
  smallGhostBtn: { padding: "6px 10px", borderRadius: "8px", border: "1px solid #cbd5e1", backgroundColor: "#fff", color: "#334155", fontWeight: "700", fontSize: "12px", cursor: "pointer" },
  pendingGrid: { display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(340px, 1fr))", gap: "14px" },
  pendingCard: { border: "1.5px solid #fde68a", backgroundColor: "#fffdf7", borderRadius: "14px", padding: "14px", display: "flex", flexDirection: "column", gap: "10px" },
  codeBadge: { fontSize: "11px", fontWeight: "800", padding: "2px 7px", borderRadius: "6px", backgroundColor: "#f1f5f9", color: "#334155" },
  pendingMeta: { display: "flex", justifyContent: "space-between", fontSize: "12.5px", gap: "8px", flexWrap: "wrap" },
  noteSnippet: { fontSize: "12px", padding: "8px 10px", borderRadius: "8px", backgroundColor: "#f8fafc", border: "1px solid #e2e8f0", color: "#334155" },
  acceptBtn: { padding: "8px 12px", borderRadius: "8px", border: "none", backgroundColor: "#16a34a", color: "#fff", fontWeight: "800", fontSize: "12.5px", cursor: "pointer" },
  disputeBtn: { padding: "8px 12px", borderRadius: "8px", border: "1px solid #fecaca", backgroundColor: "#fee2e2", color: "#dc2626", fontWeight: "800", fontSize: "12.5px", cursor: "pointer" },
  tableWrap: { overflowX: "auto" },
  table: { width: "100%", borderCollapse: "collapse", fontSize: "13px" },
  th: { textAlign: "left", padding: "10px 12px", borderBottom: "1.5px solid #e2e8f0", color: "#64748b", fontSize: "11.5px", fontWeight: "800", textTransform: "uppercase" },
  td: { padding: "10px 12px", borderBottom: "1px solid #f1f5f9", color: "#0f172a", verticalAlign: "middle" },
  emptyInline: { padding: "28px", textAlign: "center", color: "#64748b", fontSize: "13px", backgroundColor: "#f8fafc", borderRadius: "10px" },
  modalOverlay: { position: "fixed", inset: 0, backgroundColor: "rgba(15,23,42,0.6)", backdropFilter: "blur(2px)", display: "flex", alignItems: "center", justifyContent: "center", padding: "16px", zIndex: 10050 },
  modalBox: { backgroundColor: "#fff", borderRadius: "16px", width: "100%", maxWidth: "560px", maxHeight: "90vh", display: "flex", flexDirection: "column", overflow: "hidden", boxShadow: "0 20px 44px rgba(0,0,0,0.22)" },
  modalHeader: { padding: "16px 20px", borderBottom: "1px solid #e2e8f0", display: "flex", justifyContent: "space-between", alignItems: "center" },
  modalTitle: { margin: 0, fontSize: "17px", fontWeight: "800", color: "#0f172a" },
  closeBtn: { background: "transparent", border: "none", fontSize: "18px", cursor: "pointer", color: "#64748b", fontWeight: "800" },
  modalBody: { padding: "18px 20px", overflowY: "auto", display: "flex", flexDirection: "column", gap: "12px" },
  modalFooter: { display: "flex", justifyContent: "flex-end", gap: "10px", paddingTop: "6px" },
  cancelBtn: { padding: "9px 14px", borderRadius: "9px", border: "1px solid #cbd5e1", backgroundColor: "#fff", color: "#334155", fontWeight: "700", fontSize: "13px", cursor: "pointer" },
};
