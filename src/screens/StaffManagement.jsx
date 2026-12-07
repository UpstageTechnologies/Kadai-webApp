import { useState, useEffect, useMemo } from "react";
import { collection, onSnapshot, doc, setDoc, deleteDoc, serverTimestamp, getDoc, updateDoc, getDocs, query, where } from "firebase/firestore";
import { db, auth } from "../utils/firebase";
import { hashPassword } from "../utils/cryptoUtils";
import {
  DEFAULT_ROLE_PERMISSIONS,
  FINANCE_PERMISSION_KEYS,
  ROLE_IDS,
  resolveEffectivePermissions,
} from "../utils/authSession";
import { appendFinanceAuditLog, formatDateTime } from "../utils/financeService";
import AttendanceTimeInput from "../components/AttendanceTimeInput";
import {
  DEFAULT_PAYROLL_RULES,
  calculateLateMinutes,
  formatMinutesTo12Hour,
  normalizePayrollRules,
} from "../utils/attendanceUtils";

const FINANCE_AND_POS_ROLES = [
  {
    id: ROLE_IDS.FINANCE_MANAGER,
    label: "Finance Manager",
    icon: "💼",
    badge: "Finance Manager",
    color: "#0f766e",
    bgColor: "#ccfbf1",
    desc: "Full financial dashboard, P&L, waste loss, expenses, attendance & salary calculation",
    portalPath: "/finance",
  },
  {
    id: ROLE_IDS.CASHIER,
    label: "Cashier / Shopkeeper",
    icon: "🧾",
    badge: "Cashier / Shopkeeper",
    color: "#7c3aed",
    bgColor: "#ede9fe",
    desc: "Billing, online orders & sales view",
    portalPath: "/billing",
  },
];

const ROLE_OPTIONS = [
  ...FINANCE_AND_POS_ROLES,
  {
    id: "waiter",
    label: "Waiter / Captain",
    icon: "🍽️",
    badge: "Waiter",
    color: "#0284c7",
    bgColor: "#e0f2fe",
    desc: "Takes table orders & sends KOT to kitchen (No Billing)",
    portalPath: "/waiter",
  },
  {
    id: "kitchen",
    label: "Kitchen Staff",
    icon: "👨‍🍳",
    badge: "Kitchen",
    color: "#ea580c",
    bgColor: "#ffedd5",
    desc: "Receives live KOT orders & marks Dish Ready (No Billing)",
    portalPath: "/kitchen",
  },
  {
    id: "delivery",
    label: "Delivery Boy",
    icon: "🛵",
    badge: "Delivery",
    color: "#16a34a",
    bgColor: "#dcfce7",
    desc: "Delivers orders to customer door",
    portalPath: "/dashboard",
  },
  {
    id: "employee",
    label: "General Staff / Counter",
    icon: "🧑‍💼",
    badge: "Staff",
    color: "#4f46e5",
    bgColor: "#ede9fe",
    desc: "General store employee / cashier",
    portalPath: "/dashboard",
  },
];

const MEDICAL_ROLE_OPTIONS = [
  ...FINANCE_AND_POS_ROLES,
  {
    id: "pharmacist",
    label: "Pharmacist",
    icon: "💊",
    badge: "Pharmacist",
    color: "#0284c7",
    bgColor: "#e0f2fe",
    desc: "Medicine inventory access, stock view & POS billing sales",
    portalPath: "/pharmacist",
  },
  {
    id: "ward_incharge",
    label: "Ward In-charge",
    icon: "🏥",
    badge: "Ward In-charge",
    color: "#7c3aed",
    bgColor: "#f3e8ff",
    desc: "Hospital room inventory, room categories & room charges",
    portalPath: "/ward",
  },
  {
    id: "lab_technician",
    label: "Lab Technician",
    icon: "🧪",
    badge: "Lab Technician",
    color: "#059669",
    bgColor: "#ecfdf5",
    desc: "Laboratory diagnostic tests, test categories & service pricing",
    portalPath: "/lab",
  },
];

export default function StaffManagement({ onBack, attendanceOnly = false }) {
  const [shopType, setShopType] = useState(() => localStorage.getItem("shop_type") || "");
  const isMedical = (shopType || "").trim().toLowerCase() === "medical";
  const activeRoles = useMemo(() => (isMedical ? MEDICAL_ROLE_OPTIONS : ROLE_OPTIONS), [isMedical]);

  const [staffList, setStaffList] = useState([]);
  const [loading, setLoading] = useState(() => Boolean(auth.currentUser?.uid || localStorage.getItem("uid")));

  // Form states
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [isEditing, setIsEditing] = useState(false);

  const [name, setName] = useState("");
  const [mobile, setMobile] = useState("");
  const [selectedRole, setSelectedRole] = useState(() => (isMedical ? "pharmacist" : "waiter"));
  const [staffId, setStaffId] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [accountStatus, setAccountStatus] = useState("active"); // "active" | "inactive"
  const [approvalStatus, setApprovalStatus] = useState("approved"); // "approved" | "pending" | "rejected"
  const [approvalLimit, setApprovalLimit] = useState("50000");
  const [customPermissions, setCustomPermissions] = useState(() => ({ ...DEFAULT_ROLE_PERMISSIONS.finance_manager }));
  const [authorizedTerminals, setAuthorizedTerminals] = useState(["all"]);
  const [terminalsList, setTerminalsList] = useState([]);
  const [activityModalStaff, setActivityModalStaff] = useState(null);
  const [activityLogs, setActivityLogs] = useState([]);
  const [activityLoading, setActivityLoading] = useState(false);
  const [saving, setSaving] = useState(false);

  // Credentials Share Modal
  const [createdStaffModal, setCreatedStaffModal] = useState(null);
  const [copiedText, setCopiedText] = useState(false);

  // Sub Tab: "accounts" vs "attendance"
  const [activeSubTab, setActiveSubTab] = useState("attendance");
  const currentSubTab = attendanceOnly ? "attendance" : activeSubTab;

  // Attendance states
  const [selectedDate, setSelectedDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [attendanceRecords, setAttendanceRecords] = useState({});
  const [payrollRules, setPayrollRules] = useState(DEFAULT_PAYROLL_RULES);

  const currentUid = auth.currentUser?.uid || localStorage.getItem("uid");
  const actorId = localStorage.getItem("is_staff") === "true" ? (localStorage.getItem("staff_id") || "STAFF") : "OWNER";
  const actorName = localStorage.getItem("is_staff") === "true" ? (localStorage.getItem("staff_name") || "Staff") : "Store Owner";

  // Listen to payroll rules for shift start time / late indicator
  useEffect(() => {
    if (!currentUid) return undefined;
    const unsub = onSnapshot(
      doc(db, "users", currentUid, "finance_settings", "payroll_rules"),
      (snap) => {
        if (snap.exists()) {
          setPayrollRules(normalizePayrollRules(snap.data()));
        }
      },
      () => {}
    );
    return () => unsub();
  }, [currentUid]);

  // Sync shopType from user document
  useEffect(() => {
    if (!currentUid) return;
    const fetchShop = async () => {
      try {
        const uDoc = await getDoc(doc(db, "users", currentUid));
        if (uDoc.exists()) {
          const sT = (uDoc.data().shopType || uDoc.data().shop_type || uDoc.data().businessType || "").trim();
          if (sT) {
            setShopType(sT);
            localStorage.setItem("shop_type", sT);
          }
        }
      } catch (err) {
        console.warn("Could not read shop type:", err);
      }
    };
    fetchShop();
  }, [currentUid]);

  // Real-time listener for selected date attendance
  useEffect(() => {
    if (!currentUid || !selectedDate) return;
    const unsub = onSnapshot(
      doc(db, "users", currentUid, "staff_attendance", selectedDate),
      (snap) => {
        if (snap.exists()) {
          setAttendanceRecords(snap.data().records || {});
        } else {
          setAttendanceRecords({});
        }
      },
      (err) => console.error("Attendance listener error:", err)
    );
    return () => unsub();
  }, [currentUid, selectedDate]);

  const handleSetStaffStatus = async (sId, status) => {
    if (!currentUid) return;
    const now = new Date();
    const timeStr = formatMinutesTo12Hour(now.getHours() * 60 + now.getMinutes());

    const existing = attendanceRecords[sId] || {};
    const updated = {
      ...attendanceRecords,
      [sId]: {
        ...existing,
        status,
        inTime: existing.inTime || (status === "present" || status === "half_day" ? timeStr : ""),
        outTime: existing.outTime || "",
        notes: existing.notes || "",
        updatedAtMs: Date.now()
      }
    };

    setAttendanceRecords(updated);
    try {
      await setDoc(
        doc(db, "users", currentUid, "staff_attendance", selectedDate),
        {
          date: selectedDate,
          records: updated,
          updatedById: actorId,
          updatedByName: actorName,
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      );
    } catch (err) {
      console.error("Error updating attendance:", err);
    }
  };

  const handleUpdateStaffTime = async (sId, field, val) => {
    if (!currentUid) return;
    const existing = attendanceRecords[sId] || { status: "present" };
    const updated = {
      ...attendanceRecords,
      [sId]: {
        ...existing,
        [field]: val,
        updatedAtMs: Date.now()
      }
    };
    setAttendanceRecords(updated);
    try {
      await setDoc(
        doc(db, "users", currentUid, "staff_attendance", selectedDate),
        {
          date: selectedDate,
          records: updated,
          updatedById: actorId,
          updatedByName: actorName,
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      );
    } catch (err) {
      console.error("Error updating time:", err);
    }
  };

  const handleMarkAllPresent = async () => {
    if (!currentUid || staffList.length === 0) return;
    const now = new Date();
    const timeStr = formatMinutesTo12Hour(now.getHours() * 60 + now.getMinutes());
    const updated = { ...attendanceRecords };

    staffList.forEach((s) => {
      const sId = s.id || s.staffId;
      const existing = updated[sId] || {};
      updated[sId] = {
        ...existing,
        status: "present",
        inTime: existing.inTime || timeStr,
        notes: existing.notes || "On shift",
        updatedAtMs: Date.now()
      };
    });

    setAttendanceRecords(updated);
    try {
      await setDoc(
        doc(db, "users", currentUid, "staff_attendance", selectedDate),
        {
          date: selectedDate,
          records: updated,
          updatedById: actorId,
          updatedByName: actorName,
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      );
      alert(`✅ Marked all ${staffList.length} staff as Present for ${selectedDate}!`);
    } catch (err) {
      alert("Error marking attendance: " + err.message);
    }
  };

  const handlePrevDay = () => {
    const cur = new Date(selectedDate);
    cur.setDate(cur.getDate() - 1);
    setSelectedDate(cur.toISOString().slice(0, 10));
  };

  const handleNextDay = () => {
    const cur = new Date(selectedDate);
    cur.setDate(cur.getDate() + 1);
    setSelectedDate(cur.toISOString().slice(0, 10));
  };

  const handleExportAttendance = () => {
    if (staffList.length === 0) {
      alert("No staff members to export attendance for.");
      return;
    }

    const headers = ["Date", "Staff ID", "Staff Name", "Role", "Status", "Check-in Time", "Check-out Time", "Notes"];
    const rows = staffList.map((s) => {
      const sId = s.id || s.staffId;
      const rec = attendanceRecords[sId] || {};
      return [
        selectedDate,
        `"${sId}"`,
        `"${(s.name || "").replace(/"/g, '""')}"`,
        s.role || "staff",
        (rec.status || "not_marked").toUpperCase(),
        rec.inTime || "",
        rec.outTime || "",
        `"${(rec.notes || "").replace(/"/g, '""')}"`
      ];
    });

    const csvContent = "data:text/csv;charset=utf-8," + [headers.join(","), ...rows.map((r) => r.join(","))].join("\n");
    const encodedUri = encodeURI(csvContent);
    const link = document.createElement("a");
    link.setAttribute("href", encodedUri);
    link.setAttribute("download", `Staff_Attendance_${selectedDate}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  useEffect(() => {
    if (!currentUid) {
      return;
    }

    const unsub = onSnapshot(
      collection(db, "users", currentUid, "staffs"),
      (snapshot) => {
        const list = snapshot.docs.map((docSnap) => ({
          id: docSnap.id,
          ...docSnap.data(),
        }));
        setStaffList(list);
        setLoading(false);
      },
      (err) => {
        console.error("Error fetching staff list:", err);
        setLoading(false);
      }
    );

    return () => unsub();
  }, [currentUid]);

  const generateRandomPassword = () => {
    const chars = "abcdefghjkmnpqrstuvwxyz23456789";
    let pwd = "";
    for (let i = 0; i < 4; i++) {
      pwd += chars.charAt(Math.floor(Math.random() * chars.length));
    }
    return pwd + Math.floor(10 + Math.random() * 89);
  };

  const generateAutoStaffId = (role = selectedRole) => {
    let prefix = "EMP";
    if (role === ROLE_IDS.FINANCE_MANAGER) prefix = "FIN";
    else if (role === ROLE_IDS.CASHIER) prefix = "CSH";
    else if (role === "waiter") prefix = "WTR";
    else if (role === "kitchen") prefix = "KIT";
    else if (role === "delivery") prefix = "DEL";
    else if (role === "pharmacist") prefix = "PHARM";
    else if (role === "ward_incharge") prefix = "WARD";
    else if (role === "lab_technician") prefix = "LAB";

    const num = Math.floor(100 + Math.random() * 900);
    return `${prefix}-${num}`;
  };

  useEffect(() => {
    if (!currentUid) return undefined;
    const unsubTerms = onSnapshot(collection(db, "users", currentUid, "terminals"), (snap) => {
      setTerminalsList(snap.docs.map((d) => ({ id: d.id, ...d.data() })));
    });
    return () => unsubTerms();
  }, [currentUid]);

  const handleOpenAddModal = () => {
    setIsEditing(false);
    setName("");
    setMobile("");
    const initialRole = isMedical ? "pharmacist" : "waiter";
    setSelectedRole(initialRole);
    setStaffId(generateAutoStaffId(initialRole));
    setPassword(generateRandomPassword());
    setShowPassword(false);
    setAccountStatus("active");
    setApprovalStatus("approved");
    setApprovalLimit("50000");
    setCustomPermissions(resolveEffectivePermissions(initialRole));
    setAuthorizedTerminals(["all"]);
    setIsModalOpen(true);
  };

  const handleOpenEditModal = (staff) => {
    setIsEditing(true);
    setName(staff.name || "");
    setMobile(staff.mobile || staff.phone || "");
    const roleVal = staff.role || (isMedical ? "pharmacist" : "waiter");
    setSelectedRole(roleVal);
    setStaffId(staff.staffId || staff.id);
    setPassword("");
    setShowPassword(false);
    setAccountStatus(staff.status || (staff.isActive !== false ? "active" : "inactive"));
    setApprovalStatus(staff.approvalStatus || "approved");
    setApprovalLimit(String(staff.approvalLimit ?? (roleVal === ROLE_IDS.FINANCE_MANAGER ? 50000 : 0)));
    setCustomPermissions(resolveEffectivePermissions(roleVal, staff.permissions));
    setAuthorizedTerminals(
      Array.isArray(staff.authorizedTerminalIds) && staff.authorizedTerminalIds.length > 0
        ? staff.authorizedTerminalIds
        : ["all"]
    );
    setIsModalOpen(true);
  };

  const handleSaveStaff = async (e) => {
    e.preventDefault();
    if (!currentUid) return;
    if (!name.trim()) {
      alert("Please enter staff member name.");
      return;
    }
    if (!staffId.trim()) {
      alert("Staff ID is required.");
      return;
    }
    if (!isEditing && !password.trim()) {
      alert("Password is required.");
      return;
    }

    setSaving(true);

    try {
      const cleanStaffId = staffId.trim().toUpperCase();
      const isActiveBool = accountStatus === "active";
      const isFinanceRole = selectedRole === ROLE_IDS.FINANCE_MANAGER;

      const staffPayload = {
        staffId: cleanStaffId,
        id: cleanStaffId,
        name: name.trim(),
        mobile: mobile.trim() || "",
        phone: mobile.trim() || "",
        role: selectedRole,
        status: accountStatus,
        isActive: isActiveBool,
        approvalStatus: isFinanceRole ? approvalStatus : "approved",
        approvalLimit: isFinanceRole ? Number(approvalLimit || 0) : 0,
        permissions: isFinanceRole ? customPermissions : null,
        authorizedTerminalIds: authorizedTerminals.length > 0 ? authorizedTerminals : ["all"],
        masterUid: currentUid,
        ownerUid: currentUid,
        userId: currentUid,
        shopId: currentUid,
        updatedAt: serverTimestamp(),
      };

      // Securely hash password - NEVER store plaintext passwords in Firestore
      if (password.trim()) {
        const pwdHash = await hashPassword(password.trim());
        staffPayload.passwordHash = pwdHash;
      }

      if (!isEditing) {
        staffPayload.createdAt = serverTimestamp();
      }

      // 1. Save to subcollection under master user
      await setDoc(doc(db, "users", currentUid, "staffs", cleanStaffId), staffPayload, { merge: true });

      // 2. Save / Mirror to root 'staffs' collection for quick Staff Login lookup
      await setDoc(doc(db, "staffs", cleanStaffId), staffPayload, { merge: true });

      if (isFinanceRole) {
        await appendFinanceAuditLog(db, currentUid, {
          action: "role_permission_change",
          entityType: "staff_account",
          entityId: cleanStaffId,
          reference: cleanStaffId,
          summary: `${isEditing ? "Updated" : "Created"} ${selectedRole} account "${name.trim()}" (${accountStatus}, ${approvalStatus})`,
          newValues: {
            role: selectedRole,
            status: accountStatus,
            approvalStatus,
            approvalLimit: staffPayload.approvalLimit,
            authorizedTerminalIds: staffPayload.authorizedTerminalIds,
          },
          actorContext: { actorId: "OWNER", actorName: "Store Owner", role: ROLE_IDS.OWNER },
        });
      }

      setIsModalOpen(false);
      setSaving(false);

      if (!isEditing) {
        setCreatedStaffModal({
          staffId: cleanStaffId,
          password: password.trim(),
          name: name.trim(),
          role: selectedRole,
        });
      }
    } catch (err) {
      console.error("Error saving staff:", err);
      setSaving(false);
      alert("Failed to save staff account: " + err.message);
    }
  };

  const handleSetApprovalStatus = async (staff, nextApproval) => {
    if (!currentUid) return;
    const sId = staff.id || staff.staffId;
    if (!window.confirm(`Set access approval for "${staff.name}" (${sId}) to ${nextApproval.toUpperCase()}?`)) return;
    try {
      const updateData = { approvalStatus: nextApproval, updatedAt: serverTimestamp() };
      await updateDoc(doc(db, "users", currentUid, "staffs", sId), updateData);
      try {
        await updateDoc(doc(db, "staffs", sId), updateData);
      } catch (mirrorErr) {
        console.warn("Mirror approval notice:", mirrorErr);
      }
      await appendFinanceAuditLog(db, currentUid, {
        action: nextApproval === "approved" ? "approve" : "reject",
        entityType: "staff_access",
        entityId: sId,
        reference: sId,
        summary: `Admin set ${staff.role} "${staff.name}" access approval to ${nextApproval}`,
        actorContext: { actorId: "OWNER", actorName: "Store Owner", role: ROLE_IDS.OWNER },
      });
    } catch (err) {
      alert("Error updating approval status: " + err.message);
    }
  };

  const handleOpenActivityLogs = async (staff) => {
    if (!currentUid) return;
    const sId = staff.id || staff.staffId;
    setActivityModalStaff(staff);
    setActivityLoading(true);
    try {
      const snap = await getDocs(
        query(collection(db, "users", currentUid, "finance_audit_logs"), where("actorId", "==", sId))
      );
      const list = snap.docs
        .map((d) => ({ id: d.id, ...d.data() }))
        .sort((a, b) => (b.createdAtMs || 0) - (a.createdAtMs || 0));
      setActivityLogs(list);
    } catch (err) {
      console.warn("Could not load activity logs:", err);
      setActivityLogs([]);
    } finally {
      setActivityLoading(false);
    }
  };

  const handleToggleStaffActive = async (staff) => {
    if (!currentUid) return;
    const targetStatus = staff.status === "inactive" || staff.isActive === false ? "active" : "inactive";
    const targetIsActive = targetStatus === "active";
    const sId = staff.id || staff.staffId;
    if (!window.confirm(`Are you sure you want to ${targetIsActive ? "activate" : "deactivate"} account for "${staff.name}" (${sId})?`)) {
      return;
    }
    try {
      const updateData = {
        status: targetStatus,
        isActive: targetIsActive,
        updatedAt: serverTimestamp(),
      };
      await updateDoc(doc(db, "users", currentUid, "staffs", sId), updateData);
      try {
        await updateDoc(doc(db, "staffs", sId), updateData);
      } catch (mirrorErr) {
        console.warn("Mirror update notice:", mirrorErr);
      }
    } catch (err) {
      alert("Error updating staff status: " + err.message);
    }
  };

  const handleDeleteStaff = async (targetStaffId, staffName) => {
    if (!window.confirm(`Are you sure you want to delete staff account for "${staffName}" (${targetStaffId})?`)) {
      return;
    }

    try {
      if (currentUid) {
        await deleteDoc(doc(db, "users", currentUid, "staffs", targetStaffId));
      }
      try {
        await deleteDoc(doc(db, "staffs", targetStaffId));
      } catch (delErr) {
        console.warn("Mirror delete notice:", delErr);
      }
    } catch (err) {
      alert("Error deleting staff: " + err.message);
    }
  };

  const copyCredentials = (sId, sPwd, sRole) => {
    let portalName = "store web portal";
    if (sRole === ROLE_IDS.FINANCE_MANAGER) portalName = "Finance Manager portal (/finance)";
    else if (sRole === ROLE_IDS.CASHIER) portalName = "Cashier / Shopkeeper portal (/billing)";
    else if (sRole === "pharmacist") portalName = "Pharmacy POS portal (/pharmacist)";
    else if (sRole === "ward_incharge") portalName = "Hospital Ward portal (/ward)";
    else if (sRole === "lab_technician") portalName = "Diagnostic Lab portal (/lab)";
    else if (sRole === "waiter") portalName = "Waiter ordering portal (/waiter)";
    else if (sRole === "kitchen") portalName = "Kitchen KDS portal (/kitchen)";

    const pwdText = sPwd ? `\n• Password: ${sPwd}` : "";
    const text = `🏥 Staff Login Credentials:\n• Staff ID: ${sId}${pwdText}\n• Role: ${sRole.toUpperCase()}\nLogin at your ${portalName}.`;
    navigator.clipboard.writeText(text);
    setCopiedText(true);
    setTimeout(() => setCopiedText(false), 2000);
  };

  const attendanceStats = useMemo(() => {
    let present = 0;
    let halfDay = 0;
    let absent = 0;
    let leave = 0;

    staffList.forEach((s) => {
      const sId = s.id || s.staffId;
      const rec = attendanceRecords[sId];
      if (rec?.status === "present") present++;
      else if (rec?.status === "half_day") halfDay++;
      else if (rec?.status === "absent") absent++;
      else if (rec?.status === "leave") leave++;
    });

    const rate = staffList.length > 0 ? Math.round(((present + halfDay * 0.5) / staffList.length) * 100) : 0;
    return { present, halfDay, absent, leave, rate };
  }, [staffList, attendanceRecords]);

  return (
    <div style={styles.container}>
      {/* Top Header */}
      <div style={styles.headerRow}>
        <div style={{ display: "flex", alignItems: "center", gap: "12px" }}>
          {onBack && (
            <button type="button" onClick={onBack} style={styles.backBtn}>
              ← Back
            </button>
          )}
          <div>
            <h2 style={styles.pageTitle}>
              {attendanceOnly ? "📅 Daily Staff Attendance" : "👥 Staff Accounts & Daily Attendance"}
            </h2>
            <p style={styles.pageSubtitle}>
              {attendanceOnly
                ? "Track daily attendance, half duty, leave & in/out times (பணியாளர் வருகைப் பதிவு)"
                : "Manage staff permissions, roles, and track daily attendance (பணியாளர் வருகைப் பதிவு)"}
            </p>
          </div>
        </div>

        {!attendanceOnly && currentSubTab === "accounts" ? (
          <button type="button" onClick={handleOpenAddModal} style={styles.addBtn}>
            + Create New Staff Account
          </button>
        ) : (
          <button type="button" onClick={handleMarkAllPresent} style={{ ...styles.addBtn, backgroundColor: "#16a34a" }}>
            ✅ Mark All Present
          </button>
        )}
      </div>

      {/* Sub Tabs Switcher: Accounts vs Attendance */}
      {!attendanceOnly && (
      <div style={styles.subTabsRow}>
        <button
          type="button"
          onClick={() => setActiveSubTab("accounts")}
          style={{
            ...styles.subTabBtn,
            backgroundColor: currentSubTab === "accounts" ? "#0f172a" : "#ffffff",
            color: currentSubTab === "accounts" ? "#ffffff" : "#475569",
            borderColor: currentSubTab === "accounts" ? "#0f172a" : "#cbd5e1"
          }}
        >
          <span>👥</span>
          <span>Staff Accounts & Roles ({staffList.length})</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveSubTab("attendance")}
          style={{
            ...styles.subTabBtn,
            backgroundColor: currentSubTab === "attendance" ? "#16a34a" : "#ffffff",
            color: currentSubTab === "attendance" ? "#ffffff" : "#475569",
            borderColor: currentSubTab === "attendance" ? "#16a34a" : "#cbd5e1"
          }}
        >
          <span>📅</span>
          <span>Daily Staff Attendance (வருகைப் பதிவு)</span>
          <span style={{
            fontSize: "11px",
            padding: "2px 7px",
            borderRadius: "10px",
            backgroundColor: currentSubTab === "attendance" ? "rgba(255,255,255,0.25)" : "#dcfce7",
            color: currentSubTab === "attendance" ? "#ffffff" : "#166534",
            fontWeight: "800"
          }}>
            {attendanceStats.present}/{staffList.length} Present
          </span>
        </button>
      </div>
      )}

      {!attendanceOnly && currentSubTab === "accounts" && (
        <>
      {/* Staff List Table */}
      <div style={styles.tableCard}>
        <div style={styles.tableCardHeader}>
          <h3 style={{ margin: 0, fontSize: "16px", fontWeight: "800", color: "#0f172a" }}>
            All Registered Staff ({staffList.length})
          </h3>
          <span style={{ fontSize: "12px", color: "#64748b" }}>
            Staff members can login using their Staff ID and Password
          </span>
        </div>

        {loading ? (
          <div style={{ padding: "40px", textAlign: "center", color: "#64748b" }}>Loading staff accounts...</div>
        ) : staffList.length === 0 ? (
          <div style={{ padding: "40px", textAlign: "center", color: "#64748b" }}>
            <span style={{ fontSize: "36px", display: "block", marginBottom: "8px" }}>👥</span>
            <div style={{ fontSize: "15px", fontWeight: "700", color: "#0f172a" }}>No staff accounts found</div>
            <p style={{ fontSize: "13px", margin: "4px 0 16px 0" }}>
              {isMedical
                ? "Add your Pharmacist, Ward In-charge, and Lab Technician accounts to manage services."
                : "Add your waiters and kitchen cooks to start taking table KOT orders seamlessly."}
            </p>
            <button type="button" onClick={handleOpenAddModal} style={styles.addBtn}>
              + Add First Staff Member
            </button>
          </div>
        ) : (
          <div style={{ overflowX: "auto" }}>
            <table style={styles.table}>
              <thead>
                <tr style={styles.thRow}>
                  <th style={styles.th}>Staff ID</th>
                  <th style={styles.th}>Name</th>
                  <th style={styles.th}>Role / Permission</th>
                  <th style={styles.th}>Contact</th>
                  <th style={styles.th}>Status</th>
                  <th style={styles.th}>Created</th>
                  <th style={styles.th}>Password</th>
                  <th style={{ ...styles.th, textAlign: "right" }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {staffList.map((s, idx) => {
                  const allKnownRoles = [...ROLE_OPTIONS, ...MEDICAL_ROLE_OPTIONS];
                  const roleObj = allKnownRoles.find((r) => r.id === s.role) || {
                    id: s.role || "staff",
                    label: s.role || "Staff",
                    icon: "💼",
                    badge: s.role || "Staff",
                    color: "#4f46e5",
                    bgColor: "#ede9fe",
                  };
                  const isAct = s.status !== "inactive" && s.isActive !== false;
                  const createdDateStr = s.createdAt?.toDate
                    ? s.createdAt.toDate().toLocaleDateString()
                    : s.createdAt?.seconds
                    ? new Date(s.createdAt.seconds * 1000).toLocaleDateString()
                    : "—";

                  return (
                    <tr key={s.id || idx} style={{ ...styles.tr, opacity: isAct ? 1 : 0.65 }}>
                      <td style={styles.td}>
                        <span style={styles.staffIdBadge}>{s.staffId || s.id}</span>
                      </td>
                      <td style={styles.td}>
                        <div style={{ fontWeight: "700", color: "#0f172a", fontSize: "14px" }}>
                          {s.name || "Unnamed"}
                        </div>
                      </td>
                      <td style={styles.td}>
                        <span
                          style={{
                            ...styles.roleBadge,
                            backgroundColor: roleObj.bgColor,
                            color: roleObj.color,
                          }}
                        >
                          {roleObj.icon} {roleObj.label}
                        </span>
                      </td>
                      <td style={styles.td}>
                        <span style={{ color: "#64748b", fontSize: "13px" }}>{s.mobile || s.phone || "—"}</span>
                      </td>
                      <td style={styles.td}>
                        <div style={{ display: "flex", flexDirection: "column", gap: "4px", alignItems: "flex-start" }}>
                          <button
                            type="button"
                            onClick={() => handleToggleStaffActive(s)}
                            style={{
                              padding: "4px 8px",
                              borderRadius: "6px",
                              border: "none",
                              fontSize: "11px",
                              fontWeight: "700",
                              cursor: "pointer",
                              backgroundColor: isAct ? "#dcfce7" : "#fee2e2",
                              color: isAct ? "#166534" : "#991b1b",
                            }}
                            title={isAct ? "Click to deactivate" : "Click to activate"}
                          >
                            {isAct ? "🟢 Active" : "⏸️ Inactive"}
                          </button>
                          {s.role === ROLE_IDS.FINANCE_MANAGER && (
                            <div style={{ display: "flex", gap: "4px", alignItems: "center", flexWrap: "wrap" }}>
                              <span
                                style={{
                                  fontSize: "10px",
                                  fontWeight: "800",
                                  padding: "2px 6px",
                                  borderRadius: "6px",
                                  backgroundColor:
                                    s.approvalStatus === "rejected"
                                      ? "#fee2e2"
                                      : s.approvalStatus === "pending"
                                      ? "#fef3c7"
                                      : "#dbeafe",
                                  color:
                                    s.approvalStatus === "rejected"
                                      ? "#b91c1c"
                                      : s.approvalStatus === "pending"
                                      ? "#b45309"
                                      : "#1d4ed8",
                                  textTransform: "uppercase",
                                }}
                              >
                                {s.approvalStatus || "approved"}
                              </span>
                              {s.approvalStatus !== "approved" && (
                                <button
                                  type="button"
                                  onClick={() => handleSetApprovalStatus(s, "approved")}
                                  style={{ padding: "2px 6px", fontSize: "10px", fontWeight: "700", border: "none", borderRadius: "5px", backgroundColor: "#16a34a", color: "#fff", cursor: "pointer" }}
                                >
                                  ✓ Approve
                                </button>
                              )}
                              {s.approvalStatus !== "rejected" && (
                                <button
                                  type="button"
                                  onClick={() => handleSetApprovalStatus(s, "rejected")}
                                  style={{ padding: "2px 6px", fontSize: "10px", fontWeight: "700", border: "none", borderRadius: "5px", backgroundColor: "#ef4444", color: "#fff", cursor: "pointer" }}
                                >
                                  ✕ Reject
                                </button>
                              )}
                            </div>
                          )}
                        </div>
                      </td>
                      <td style={styles.td}>
                        <span style={{ fontSize: "12px", color: "#64748b" }}>{createdDateStr}</span>
                      </td>
                      <td style={styles.td}>
                        <span style={styles.passwordMask}>••••••••</span>
                        <button
                          type="button"
                          onClick={() => copyCredentials(s.staffId || s.id, s.password, s.role)}
                          style={styles.copyTinyBtn}
                          title="Copy login details"
                        >
                          📋 Copy
                        </button>
                      </td>
                      <td style={{ ...styles.td, textAlign: "right" }}>
                        <div style={{ display: "flex", gap: "6px", justifyContent: "flex-end" }}>
                          {roleObj.portalPath && (
                            <a
                              href={roleObj.portalPath}
                              target="_blank"
                              rel="noreferrer"
                              style={{
                                padding: "6px 8px",
                                backgroundColor: "#f1f5f9",
                                color: roleObj.color,
                                borderRadius: "6px",
                                textDecoration: "none",
                                fontSize: "11px",
                                fontWeight: "700",
                              }}
                              title="Test Portal View"
                            >
                              Portal ↗
                            </a>
                          )}
                          {s.role === ROLE_IDS.FINANCE_MANAGER && (
                            <button
                              type="button"
                              onClick={() => handleOpenActivityLogs(s)}
                              style={{
                                padding: "6px 8px",
                                backgroundColor: "#eef2ff",
                                color: "#4338ca",
                                border: "none",
                                borderRadius: "6px",
                                fontSize: "11px",
                                fontWeight: "700",
                                cursor: "pointer",
                              }}
                              title="View Finance Activity Logs"
                            >
                              🛡️ Logs
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => handleOpenEditModal(s)}
                            style={styles.editBtn}
                            title="Edit Staff / Reset Password"
                          >
                            ✏️ Edit
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteStaff(s.id || s.staffId, s.name)}
                            style={styles.delBtn}
                            title="Delete Staff"
                          >
                            🗑️
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
      </>
      )}

      {/* ATTENDANCE SUB-TAB */}
      {currentSubTab === "attendance" && (
        <div>
          {/* Attendance Controls Bar */}
          <div style={styles.attControlsRow}>
            {/* Date Navigator */}
            <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
              <button type="button" onClick={handlePrevDay} style={styles.dateNavBtn} title="Previous Day">
                ← Prev
              </button>
              <input
                type="date"
                value={selectedDate}
                onChange={(e) => setSelectedDate(e.target.value)}
                style={styles.attDateInput}
              />
              <button type="button" onClick={handleNextDay} style={styles.dateNavBtn} title="Next Day">
                Next →
              </button>
              <button
                type="button"
                onClick={() => setSelectedDate(new Date().toISOString().slice(0, 10))}
                style={{
                  ...styles.dateNavBtn,
                  backgroundColor: selectedDate === new Date().toISOString().slice(0, 10) ? "#0f172a" : "#f1f5f9",
                  color: selectedDate === new Date().toISOString().slice(0, 10) ? "#ffffff" : "#334155"
                }}
              >
                Today
              </button>
            </div>

            {/* Quick Actions */}
            <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
              <button type="button" onClick={handleMarkAllPresent} style={styles.markAllBtn}>
                <span>✅</span>
                <span>Mark All Present</span>
              </button>
              <button type="button" onClick={() => window.print()} style={styles.attPrintBtn}>
                <span>🖨️</span>
                <span>Print Sheet</span>
              </button>
              <button type="button" onClick={handleExportAttendance} style={styles.attExportBtn}>
                <span>📥</span>
                <span>Export CSV</span>
              </button>
            </div>
          </div>

          {/* Attendance Summary Stat Cards */}
          <div style={styles.attStatsGrid}>
            <div style={styles.attStatCard}>
              <div style={styles.attStatLabel}>Total Staff</div>
              <div style={{ fontSize: "22px", fontWeight: "900", color: "#0f172a" }}>{staffList.length}</div>
              <div style={styles.attStatSub}>Enrolled staff members</div>
            </div>
            <div style={{ ...styles.attStatCard, borderLeft: "4px solid #16a34a" }}>
              <div style={{ ...styles.attStatLabel, color: "#166534" }}>Present (வருகை)</div>
              <div style={{ fontSize: "22px", fontWeight: "900", color: "#16a34a" }}>{attendanceStats.present}</div>
              <div style={styles.attStatSub}>Full day on duty</div>
            </div>
            <div style={{ ...styles.attStatCard, borderLeft: "4px solid #f59e0b" }}>
              <div style={{ ...styles.attStatLabel, color: "#b45309" }}>Half Day (அரை நாள்)</div>
              <div style={{ fontSize: "22px", fontWeight: "900", color: "#f59e0b" }}>{attendanceStats.halfDay}</div>
              <div style={styles.attStatSub}>Half shift attended</div>
            </div>
            <div style={{ ...styles.attStatCard, borderLeft: "4px solid #ef4444" }}>
              <div style={{ ...styles.attStatLabel, color: "#991b1b" }}>Absent (வரவில்லை)</div>
              <div style={{ fontSize: "22px", fontWeight: "900", color: "#ef4444" }}>{attendanceStats.absent}</div>
              <div style={styles.attStatSub}>Did not report</div>
            </div>
            <div style={{ ...styles.attStatCard, borderLeft: "4px solid #6366f1" }}>
              <div style={{ ...styles.attStatLabel, color: "#4338ca" }}>On Leave (விடுப்பு)</div>
              <div style={{ fontSize: "22px", fontWeight: "900", color: "#6366f1" }}>{attendanceStats.leave}</div>
              <div style={styles.attStatSub}>Approved leave</div>
            </div>
            <div style={styles.attStatCard}>
              <div style={styles.attStatLabel}>Attendance Rate</div>
              <div style={{ fontSize: "22px", fontWeight: "900", color: attendanceStats.rate >= 80 ? "#16a34a" : "#ea580c" }}>
                {attendanceStats.rate}%
              </div>
              <div style={styles.attStatSub}>For {selectedDate}</div>
            </div>
          </div>

          {/* Attendance Table Card */}
          <div style={styles.tableCard}>
            <div style={styles.tableCardHeader}>
              <h3 style={{ margin: 0, fontSize: "15px", fontWeight: "800", color: "#0f172a" }}>
                Daily Staff Attendance Log for {selectedDate}
              </h3>
              <span style={{ fontSize: "12px", color: "#64748b" }}>
                Click status button to mark staff attendance in real-time
              </span>
            </div>

            {staffList.length === 0 ? (
              <div style={{ padding: "40px", textAlign: "center", color: "#64748b" }}>
                No staff accounts added yet. Switch to "Staff Accounts & Roles" to add staff.
              </div>
            ) : (
              <div style={{ overflowX: "auto" }}>
                <table style={styles.table}>
                  <thead>
                    <tr style={styles.thRow}>
                      <th style={styles.th}>Staff Member</th>
                      <th style={styles.th}>Role</th>
                      <th style={styles.th}>Attendance Status</th>
                      <th style={styles.th}>In Time</th>
                      <th style={styles.th}>Out Time</th>
                      <th style={styles.th}>Notes / Remarks</th>
                    </tr>
                  </thead>
                  <tbody>
                    {staffList.map((s, idx) => {
                      const sId = s.id || s.staffId;
                      const allKnownRoles = [...ROLE_OPTIONS, ...MEDICAL_ROLE_OPTIONS];
                      const roleObj = allKnownRoles.find((r) => r.id === s.role) || {
                        id: s.role || "staff",
                        label: s.role || "Staff",
                        icon: "👤",
                        color: "#4f46e5",
                        bgColor: "#ede9fe",
                      };
                      const rec = attendanceRecords[sId] || {};
                      const status = rec.status || "not_marked";
                      const lateMins =
                        status === "present" || status === "half_day"
                          ? calculateLateMinutes(rec.inTime, payrollRules.shiftStartTime, payrollRules.graceMinutes)
                          : 0;

                      return (
                        <tr key={sId || idx} style={styles.tr}>
                          <td style={styles.td}>
                            <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
                              <div style={{
                                width: "32px",
                                height: "32px",
                                borderRadius: "50%",
                                backgroundColor: roleObj.bgColor,
                                color: roleObj.color,
                                display: "flex",
                                alignItems: "center",
                                justifyContent: "center",
                                fontWeight: "800",
                                fontSize: "13px"
                              }}>
                                {s.name ? s.name.charAt(0).toUpperCase() : "S"}
                              </div>
                              <div>
                                <div style={{ fontWeight: "700", color: "#0f172a", fontSize: "13.5px" }}>
                                  {s.name}
                                </div>
                                <div style={{ fontSize: "11px", color: "#64748b" }}>
                                  ID: {sId} {s.mobile ? `• ${s.mobile}` : ""}
                                </div>
                              </div>
                            </div>
                          </td>

                          <td style={styles.td}>
                            <span style={{ ...styles.roleBadge, backgroundColor: roleObj.bgColor, color: roleObj.color }}>
                              {roleObj.icon} {roleObj.label}
                            </span>
                          </td>

                          <td style={styles.td}>
                            <div style={{ display: "flex", gap: "6px" }}>
                              <button
                                type="button"
                                onClick={() => handleSetStaffStatus(sId, "present")}
                                style={{
                                  ...styles.statusBtn,
                                  backgroundColor: status === "present" ? "#16a34a" : "#f0fdf4",
                                  color: status === "present" ? "#ffffff" : "#166534",
                                  borderColor: status === "present" ? "#16a34a" : "#bbf7d0",
                                  fontWeight: status === "present" ? "800" : "600"
                                }}
                              >
                                🟢 Present
                              </button>
                              <button
                                type="button"
                                onClick={() => handleSetStaffStatus(sId, "half_day")}
                                style={{
                                  ...styles.statusBtn,
                                  backgroundColor: status === "half_day" ? "#f59e0b" : "#fffbeb",
                                  color: status === "half_day" ? "#ffffff" : "#b45309",
                                  borderColor: status === "half_day" ? "#f59e0b" : "#fde68a",
                                  fontWeight: status === "half_day" ? "800" : "600"
                                }}
                              >
                                🟡 Half Day
                              </button>
                              <button
                                type="button"
                                onClick={() => handleSetStaffStatus(sId, "absent")}
                                style={{
                                  ...styles.statusBtn,
                                  backgroundColor: status === "absent" ? "#ef4444" : "#fef2f2",
                                  color: status === "absent" ? "#ffffff" : "#991b1b",
                                  borderColor: status === "absent" ? "#ef4444" : "#fecaca",
                                  fontWeight: status === "absent" ? "800" : "600"
                                }}
                              >
                                🔴 Absent
                              </button>
                              <button
                                type="button"
                                onClick={() => handleSetStaffStatus(sId, "leave")}
                                style={{
                                  ...styles.statusBtn,
                                  backgroundColor: status === "leave" ? "#6366f1" : "#e0e7ff",
                                  color: status === "leave" ? "#ffffff" : "#4338ca",
                                  borderColor: status === "leave" ? "#6366f1" : "#c7d2fe",
                                  fontWeight: status === "leave" ? "800" : "600"
                                }}
                              >
                                🔵 Leave
                              </button>
                            </div>
                          </td>

                          <td style={styles.td}>
                            <div style={{ display: "flex", flexDirection: "column", gap: "3px", alignItems: "flex-start" }}>
                              <AttendanceTimeInput
                                value={rec.inTime || ""}
                                onChange={(val) => handleUpdateStaffTime(sId, "inTime", val)}
                                placeholder="09:00 AM"
                              />
                              {lateMins > 0 && (
                                <span
                                  style={{
                                    fontSize: "10px",
                                    fontWeight: "800",
                                    color: "#b45309",
                                    backgroundColor: "#fef3c7",
                                    padding: "1px 6px",
                                    borderRadius: "6px",
                                  }}
                                >
                                  Late {lateMins}m
                                </span>
                              )}
                            </div>
                          </td>

                          <td style={styles.td}>
                            <AttendanceTimeInput
                              value={rec.outTime || ""}
                              onChange={(val) => handleUpdateStaffTime(sId, "outTime", val)}
                              placeholder="06:00 PM"
                            />
                          </td>

                          <td style={styles.td}>
                            <input
                              type="text"
                              value={rec.notes || ""}
                              onChange={(e) => handleUpdateStaffTime(sId, "notes", e.target.value)}
                              placeholder="Remarks, shift notes..."
                              style={styles.notesInput}
                            />
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* CREATE / EDIT STAFF MODAL */}
      {isModalOpen && (
        <div style={styles.modalOverlay} onClick={() => setIsModalOpen(false)}>
          <div style={styles.modalBox} onClick={(e) => e.stopPropagation()}>
            <div style={styles.modalHeader}>
              <h3 style={{ margin: 0, fontSize: "18px", fontWeight: "800", color: "#0f172a" }}>
                {isEditing ? "✏️ Edit Staff Account" : "➕ Create Staff Account"}
              </h3>
              <button
                type="button"
                onClick={() => setIsModalOpen(false)}
                style={{ background: "transparent", border: "none", fontSize: "18px", cursor: "pointer", color: "#64748b" }}
              >
                ✕
              </button>
            </div>

            <form onSubmit={handleSaveStaff} style={{ display: "flex", flexDirection: "column", gap: "14px" }}>
              {/* Role Selector Grid */}
              <div>
                <label style={styles.fieldLabel}>Select Role *</label>
                <div style={styles.rolePickerGrid}>
                  {activeRoles.map((r) => {
                    const isSelected = selectedRole === r.id;
                    return (
                      <div
                        key={r.id}
                        onClick={() => {
                          setSelectedRole(r.id);
                          setCustomPermissions(resolveEffectivePermissions(r.id));
                          if (r.id === ROLE_IDS.FINANCE_MANAGER) setApprovalLimit("50000");
                          if (!isEditing) {
                            setStaffId(generateAutoStaffId(r.id));
                          }
                        }}
                        style={{
                          ...styles.roleChoiceCard,
                          borderColor: isSelected ? r.color : "#e2e8f0",
                          backgroundColor: isSelected ? r.bgColor : "#ffffff",
                        }}
                      >
                        <span style={{ fontSize: "20px" }}>{r.icon}</span>
                        <div style={{ fontSize: "12px", fontWeight: "700", color: isSelected ? r.color : "#334155" }}>
                          {r.label}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Account Status */}
              <div>
                <label style={styles.fieldLabel}>Account Status *</label>
                <select
                  value={accountStatus}
                  onChange={(e) => setAccountStatus(e.target.value)}
                  style={styles.modalInput}
                >
                  <option value="active">🟢 Active (Permitted to Log In)</option>
                  <option value="inactive">⏸️ Inactive (Login Blocked)</option>
                </select>
              </div>

              {selectedRole === ROLE_IDS.FINANCE_MANAGER && (
                <div style={{ padding: "12px", borderRadius: "10px", backgroundColor: "#f8fafc", border: "1.5px solid #cbd5e1", display: "flex", flexDirection: "column", gap: "10px" }}>
                  <div style={{ fontWeight: "800", fontSize: "12.5px", color: "#0f172a" }}>
                    🛡️ Finance Access Control &amp; Granular Permissions
                  </div>
                  <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "10px" }}>
                    <div>
                      <label style={styles.fieldLabel}>Access Approval Status</label>
                      <select
                        value={approvalStatus}
                        onChange={(e) => setApprovalStatus(e.target.value)}
                        style={styles.modalInput}
                      >
                        <option value="approved">✅ Approved</option>
                        <option value="pending">⏳ Pending Approval</option>
                        <option value="rejected">❌ Rejected</option>
                      </select>
                    </div>
                    <div>
                      <label style={styles.fieldLabel}>Expense Approval Limit (₹, 0 = Unlimited)</label>
                      <input
                        type="number"
                        min="0"
                        value={approvalLimit}
                        onChange={(e) => setApprovalLimit(e.target.value)}
                        style={styles.modalInput}
                      />
                    </div>
                  </div>

                  {terminalsList.length > 0 && (
                    <div>
                      <label style={styles.fieldLabel}>Authorized Terminals</label>
                      <div style={{ display: "flex", flexWrap: "wrap", gap: "6px" }}>
                        <label style={{ fontSize: "11.5px", fontWeight: "700", display: "flex", alignItems: "center", gap: "4px", padding: "4px 8px", borderRadius: "6px", backgroundColor: "#fff", border: "1px solid #cbd5e1" }}>
                          <input
                            type="checkbox"
                            checked={authorizedTerminals.includes("all")}
                            onChange={(e) => setAuthorizedTerminals(e.target.checked ? ["all"] : terminalsList.map((t) => t.id))}
                          />
                          All Terminals
                        </label>
                        {!authorizedTerminals.includes("all") &&
                          terminalsList.map((t) => (
                            <label key={t.id} style={{ fontSize: "11.5px", fontWeight: "600", display: "flex", alignItems: "center", gap: "4px", padding: "4px 8px", borderRadius: "6px", backgroundColor: "#fff", border: "1px solid #cbd5e1" }}>
                              <input
                                type="checkbox"
                                checked={authorizedTerminals.includes(t.id)}
                                onChange={(e) => {
                                  if (e.target.checked) setAuthorizedTerminals((prev) => [...prev, t.id]);
                                  else setAuthorizedTerminals((prev) => prev.filter((id) => id !== t.id));
                                }}
                              />
                              {t.name}
                            </label>
                          ))}
                      </div>
                    </div>
                  )}

                  <div>
                    <label style={styles.fieldLabel}>Assigned Finance Permissions</label>
                    <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "6px", maxHeight: "150px", overflowY: "auto", padding: "4px" }}>
                      {FINANCE_PERMISSION_KEYS.map((perm) => (
                        <label key={perm.key} style={{ display: "flex", alignItems: "center", gap: "6px", fontSize: "11.5px", color: "#334155", cursor: "pointer" }}>
                          <input
                            type="checkbox"
                            checked={Boolean(customPermissions?.[perm.key])}
                            onChange={(e) =>
                              setCustomPermissions((prev) => ({
                                ...prev,
                                [perm.key]: e.target.checked,
                              }))
                            }
                          />
                          <span>{perm.label}</span>
                        </label>
                      ))}
                    </div>
                  </div>
                </div>
              )}

              {/* Name */}
              <div>
                <label style={styles.fieldLabel}>Full Name *</label>
                <input
                  type="text"
                  placeholder="e.g. Ramesh Kumar"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  style={styles.modalInput}
                  required
                />
              </div>

              {/* Mobile */}
              <div>
                <label style={styles.fieldLabel}>Mobile Number (Optional)</label>
                <input
                  type="tel"
                  placeholder="e.g. 9876543210"
                  value={mobile}
                  onChange={(e) => setMobile(e.target.value)}
                  style={styles.modalInput}
                />
              </div>

              {/* Staff ID */}
              <div>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "4px" }}>
                  <label style={styles.fieldLabel}>Staff Login ID *</label>
                  <button
                    type="button"
                    onClick={() => setStaffId(generateAutoStaffId(selectedRole))}
                    style={styles.genLinkBtn}
                  >
                    ⚡ Auto-Generate
                  </button>
                </div>
                <input
                  type="text"
                  placeholder={isMedical ? "e.g. PHARM-101" : "e.g. WTR-101"}
                  value={staffId}
                  onChange={(e) => setStaffId(e.target.value)}
                  style={styles.modalInput}
                  required
                />
              </div>

              {/* Password */}
              <div>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "4px" }}>
                  <label style={styles.fieldLabel}>
                    {isEditing ? "New Password (leave empty to keep unchanged)" : "Password *"}
                  </label>
                  <button
                    type="button"
                    onClick={() => setPassword(generateRandomPassword())}
                    style={styles.genLinkBtn}
                  >
                    🎲 Random Password
                  </button>
                </div>
                <div style={{ position: "relative", display: "flex", alignItems: "center" }}>
                  <input
                    type={showPassword ? "text" : "password"}
                    placeholder={isEditing ? "•••••••• (unchanged)" : "Enter password"}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    style={{ ...styles.modalInput, paddingRight: "44px" }}
                    required={!isEditing}
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword(!showPassword)}
                    style={{
                      position: "absolute",
                      right: "12px",
                      background: "transparent",
                      border: "none",
                      cursor: "pointer",
                      fontSize: "14px",
                    }}
                  >
                    {showPassword ? "👁️" : "👁️‍🗨️"}
                  </button>
                </div>
              </div>

              <div style={styles.modalFooter}>
                <button
                  type="button"
                  onClick={() => setIsModalOpen(false)}
                  style={styles.cancelBtn}
                  disabled={saving}
                >
                  Cancel
                </button>
                <button type="submit" style={styles.submitBtn} disabled={saving}>
                  {saving ? "Saving..." : isEditing ? "Update Staff" : "Create Staff Account"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* NEWLY CREATED CREDENTIALS POPUP */}
      {createdStaffModal && (
        <div style={styles.modalOverlay} onClick={() => setCreatedStaffModal(null)}>
          <div style={{ ...styles.modalBox, maxWidth: "440px", textAlign: "center" }} onClick={(e) => e.stopPropagation()}>
            <div style={styles.successIconCircle}>✓</div>
            <h3 style={{ margin: "10px 0 4px 0", fontSize: "19px", fontWeight: "800", color: "#0f172a" }}>
              Staff Account Created! 🎉
            </h3>
            <p style={{ margin: "0 0 16px 0", fontSize: "13px", color: "#64748b" }}>
              Share these credentials with <strong>{createdStaffModal.name}</strong> to login.
            </p>

            <div style={styles.credCard}>
              <div style={styles.credRow}>
                <span style={{ fontSize: "12px", color: "#64748b", fontWeight: "600" }}>STAFF LOGIN ID:</span>
                <span style={{ fontSize: "16px", fontWeight: "800", color: "#4f46e5" }}>
                  {createdStaffModal.staffId}
                </span>
              </div>
              <div style={styles.credRow}>
                <span style={{ fontSize: "12px", color: "#64748b", fontWeight: "600" }}>PASSWORD:</span>
                <span style={{ fontSize: "16px", fontWeight: "800", color: "#0f172a" }}>
                  {createdStaffModal.password}
                </span>
              </div>
              <div style={{ ...styles.credRow, borderBottom: "none" }}>
                <span style={{ fontSize: "12px", color: "#64748b", fontWeight: "600" }}>ROLE:</span>
                <span style={{ fontSize: "13px", fontWeight: "800", color: "#16a34a", textTransform: "uppercase" }}>
                  {createdStaffModal.role}
                </span>
              </div>
            </div>

            <div style={{ display: "flex", gap: "10px", marginTop: "16px" }}>
              <button
                type="button"
                onClick={() =>
                  copyCredentials(
                    createdStaffModal.staffId,
                    createdStaffModal.password,
                    createdStaffModal.role
                  )
                }
                style={{ ...styles.submitBtn, flex: 1, backgroundColor: copiedText ? "#16a34a" : "#4f46e5" }}
              >
                {copiedText ? "✓ Copied to Clipboard!" : "📋 Copy Login Details"}
              </button>
              <button
                type="button"
                onClick={() => setCreatedStaffModal(null)}
                style={{ ...styles.cancelBtn, flex: 0.8 }}
              >
                Done
              </button>
            </div>
          </div>
        </div>
      )}

      {/* FINANCE ACTIVITY LOGS MODAL */}
      {activityModalStaff && (
        <div style={styles.modalOverlay} onClick={() => setActivityModalStaff(null)}>
          <div style={{ ...styles.modalBox, maxWidth: "620px" }} onClick={(e) => e.stopPropagation()}>
            <div style={styles.modalHeader}>
              <h3 style={{ margin: 0, fontSize: "17px", fontWeight: "800", color: "#0f172a" }}>
                🛡️ Activity Logs — {activityModalStaff.name} ({activityModalStaff.staffId || activityModalStaff.id})
              </h3>
              <button
                type="button"
                onClick={() => setActivityModalStaff(null)}
                style={{ background: "transparent", border: "none", fontSize: "18px", cursor: "pointer", color: "#64748b" }}
              >
                ✕
              </button>
            </div>
            {activityLoading ? (
              <div style={{ padding: "24px", textAlign: "center", color: "#64748b" }}>Loading activity logs...</div>
            ) : activityLogs.length === 0 ? (
              <div style={{ padding: "24px", textAlign: "center", color: "#94a3b8" }}>No financial actions logged for this staff member yet.</div>
            ) : (
              <div style={{ display: "flex", flexDirection: "column", gap: "8px", maxHeight: "380px", overflowY: "auto" }}>
                {activityLogs.map((log) => (
                  <div key={log.id} style={{ padding: "10px 12px", borderRadius: "10px", backgroundColor: "#f8fafc", border: "1px solid #e2e8f0" }}>
                    <div style={{ display: "flex", justifyContent: "space-between", fontSize: "12px", fontWeight: "800" }}>
                      <span style={{ textTransform: "uppercase", color: "#4338ca" }}>{log.action} • {log.entityType}</span>
                      <span style={{ color: "#64748b", fontWeight: "600" }}>{formatDateTime(log.createdAtMs || log.createdAt)}</span>
                    </div>
                    <div style={{ fontSize: "12.5px", color: "#1e293b", marginTop: "3px" }}>{log.summary}</div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

const styles = {
  container: {
    padding: "24px",
    maxWidth: "1280px",
    margin: "0 auto",
    width: "100%",
    boxSizing: "border-box",
  },
  headerRow: {
    display: "flex",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: "20px",
    flexWrap: "wrap",
    gap: "12px",
  },
  backBtn: {
    padding: "8px 14px",
    backgroundColor: "#ffffff",
    border: "1.5px solid #cbd5e1",
    borderRadius: "10px",
    fontWeight: "700",
    fontSize: "13px",
    color: "#334155",
    cursor: "pointer",
  },
  pageTitle: {
    fontSize: "22px",
    fontWeight: "800",
    color: "#0f172a",
    margin: "0 0 2px 0",
  },
  pageSubtitle: {
    fontSize: "13px",
    color: "#64748b",
    margin: 0,
  },
  addBtn: {
    padding: "10px 18px",
    backgroundColor: "#2563eb",
    color: "#ffffff",
    border: "none",
    borderRadius: "10px",
    fontWeight: "700",
    fontSize: "13px",
    cursor: "pointer",
    boxShadow: "0 2px 8px rgba(37, 99, 235, 0.25)",
  },
  roleSummaryGrid: {
    display: "grid",
    gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))",
    gap: "12px",
    marginBottom: "24px",
  },
  roleSummaryCard: {
    backgroundColor: "#ffffff",
    borderRadius: "14px",
    padding: "16px",
    border: "1.5px solid #e2e8f0",
    boxShadow: "0 2px 6px rgba(0,0,0,0.03)",
  },
  countBadge: {
    fontSize: "11px",
    fontWeight: "800",
    padding: "3px 8px",
    borderRadius: "12px",
  },
  tableCard: {
    backgroundColor: "#ffffff",
    borderRadius: "16px",
    border: "1px solid #e2e8f0",
    boxShadow: "0 4px 12px rgba(0,0,0,0.03)",
    overflow: "hidden",
  },
  tableCardHeader: {
    padding: "16px 20px",
    borderBottom: "1px solid #f1f5f9",
    display: "flex",
    justifyContent: "space-between",
    alignItems: "center",
    flexWrap: "wrap",
    gap: "8px",
  },
  table: {
    width: "100%",
    borderCollapse: "collapse",
    textAlign: "left",
  },
  thRow: {
    backgroundColor: "#f8fafc",
    borderBottom: "1px solid #e2e8f0",
  },
  th: {
    padding: "12px 18px",
    fontSize: "12px",
    fontWeight: "700",
    color: "#475569",
    textTransform: "uppercase",
    letterSpacing: "0.5px",
  },
  tr: {
    borderBottom: "1px solid #f1f5f9",
    transition: "background 0.15s ease",
  },
  td: {
    padding: "14px 18px",
    fontSize: "13.5px",
    verticalAlign: "middle",
  },
  staffIdBadge: {
    backgroundColor: "#e0e7ff",
    color: "#4338ca",
    fontWeight: "800",
    padding: "3px 8px",
    borderRadius: "6px",
    fontSize: "12px",
    letterSpacing: "0.5px",
  },
  roleBadge: {
    display: "inline-flex",
    alignItems: "center",
    gap: "4px",
    padding: "3px 10px",
    borderRadius: "20px",
    fontSize: "11.5px",
    fontWeight: "700",
  },
  passwordMask: {
    color: "#94a3b8",
    fontSize: "12px",
    fontFamily: "monospace",
    marginRight: "8px",
  },
  copyTinyBtn: {
    background: "#f1f5f9",
    border: "1px solid #cbd5e1",
    borderRadius: "6px",
    padding: "2px 8px",
    fontSize: "11px",
    fontWeight: "600",
    cursor: "pointer",
    color: "#334155",
  },
  editBtn: {
    padding: "6px 10px",
    backgroundColor: "#f1f5f9",
    border: "1px solid #cbd5e1",
    borderRadius: "8px",
    fontSize: "12px",
    fontWeight: "600",
    cursor: "pointer",
    color: "#334155",
  },
  delBtn: {
    padding: "6px 10px",
    backgroundColor: "#fee2e2",
    border: "1px solid #fecaca",
    borderRadius: "8px",
    fontSize: "12px",
    cursor: "pointer",
    color: "#dc2626",
  },

  modalOverlay: {
    position: "fixed",
    top: 0,
    left: 0,
    width: "100vw",
    height: "100vh",
    backgroundColor: "rgba(15, 23, 42, 0.6)",
    display: "flex",
    justifyContent: "center",
    alignItems: "center",
    zIndex: 999999,
    padding: "16px",
    boxSizing: "border-box",
  },
  modalBox: {
    backgroundColor: "#ffffff",
    borderRadius: "20px",
    padding: "24px",
    width: "100%",
    maxWidth: "520px",
    maxHeight: "90vh",
    overflowY: "auto",
    boxShadow: "0 20px 25px -5px rgba(0, 0, 0, 0.2)",
    boxSizing: "border-box",
  },
  modalHeader: {
    display: "flex",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: "16px",
  },
  fieldLabel: {
    fontSize: "12.5px",
    fontWeight: "700",
    color: "#334155",
    marginBottom: "4px",
    display: "block",
  },
  modalInput: {
    width: "100%",
    padding: "10px 14px",
    borderRadius: "10px",
    border: "1.5px solid #cbd5e1",
    fontSize: "14px",
    boxSizing: "border-box",
    outline: "none",
  },
  rolePickerGrid: {
    display: "grid",
    gridTemplateColumns: "repeat(2, 1fr)",
    gap: "8px",
  },
  roleChoiceCard: {
    padding: "10px",
    borderRadius: "10px",
    border: "1.5px solid #e2e8f0",
    cursor: "pointer",
    display: "flex",
    alignItems: "center",
    gap: "8px",
    transition: "all 0.15s ease",
  },
  genLinkBtn: {
    background: "transparent",
    border: "none",
    color: "#4f46e5",
    fontSize: "11px",
    fontWeight: "700",
    cursor: "pointer",
    textDecoration: "underline",
  },
  modalFooter: {
    display: "flex",
    justifyContent: "flex-end",
    gap: "10px",
    marginTop: "16px",
    borderTop: "1px solid #f1f5f9",
    paddingTop: "14px",
  },
  cancelBtn: {
    padding: "10px 18px",
    backgroundColor: "#f1f5f9",
    border: "1px solid #cbd5e1",
    borderRadius: "10px",
    color: "#475569",
    fontWeight: "700",
    fontSize: "13px",
    cursor: "pointer",
  },
  submitBtn: {
    padding: "10px 20px",
    backgroundColor: "#2563eb",
    border: "none",
    borderRadius: "10px",
    color: "#ffffff",
    fontWeight: "700",
    fontSize: "13px",
    cursor: "pointer",
    boxShadow: "0 2px 6px rgba(37, 99, 235, 0.25)",
  },

  successIconCircle: {
    width: "56px",
    height: "56px",
    borderRadius: "28px",
    backgroundColor: "#dcfce7",
    color: "#16a34a",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    fontSize: "28px",
    fontWeight: "bold",
    margin: "0 auto 12px auto",
  },
  credCard: {
    backgroundColor: "#f8fafc",
    border: "1.5px solid #e2e8f0",
    borderRadius: "12px",
    padding: "14px",
    textAlign: "left",
  },
  credRow: {
    display: "flex",
    justifyContent: "space-between",
    alignItems: "center",
    padding: "8px 0",
    borderBottom: "1px solid #e2e8f0",
  },
  subTabsRow: {
    display: "flex",
    gap: "10px",
    marginBottom: "20px",
    flexWrap: "wrap",
  },
  subTabBtn: {
    padding: "9px 18px",
    borderRadius: "10px",
    border: "1.5px solid",
    fontSize: "13px",
    fontWeight: "700",
    cursor: "pointer",
    display: "flex",
    alignItems: "center",
    gap: "8px",
    transition: "all 0.15s ease",
  },
  attControlsRow: {
    display: "flex",
    justifyContent: "space-between",
    alignItems: "center",
    backgroundColor: "#ffffff",
    padding: "14px 18px",
    borderRadius: "12px",
    border: "1px solid #e2e8f0",
    marginBottom: "16px",
    flexWrap: "wrap",
    gap: "12px",
  },
  dateNavBtn: {
    padding: "6px 12px",
    borderRadius: "8px",
    border: "1px solid #cbd5e1",
    backgroundColor: "#f1f5f9",
    color: "#334155",
    fontSize: "12px",
    fontWeight: "700",
    cursor: "pointer",
  },
  attDateInput: {
    padding: "6px 10px",
    borderRadius: "8px",
    border: "1.5px solid #cbd5e1",
    fontSize: "12.5px",
    fontWeight: "600",
    color: "#1e293b",
    outline: "none",
  },
  markAllBtn: {
    padding: "7px 14px",
    borderRadius: "8px",
    border: "none",
    backgroundColor: "#16a34a",
    color: "#ffffff",
    fontSize: "12.5px",
    fontWeight: "700",
    cursor: "pointer",
    display: "flex",
    alignItems: "center",
    gap: "5px",
  },
  attPrintBtn: {
    padding: "7px 12px",
    borderRadius: "8px",
    border: "1px solid #cbd5e1",
    backgroundColor: "#ffffff",
    color: "#334155",
    fontSize: "12.5px",
    fontWeight: "600",
    cursor: "pointer",
  },
  attExportBtn: {
    padding: "7px 12px",
    borderRadius: "8px",
    border: "1px solid #c7d2fe",
    backgroundColor: "#eff6ff",
    color: "#4338ca",
    fontSize: "12.5px",
    fontWeight: "700",
    cursor: "pointer",
  },
  attStatsGrid: {
    display: "grid",
    gridTemplateColumns: "repeat(auto-fit, minmax(160px, 1fr))",
    gap: "12px",
    marginBottom: "16px",
  },
  attStatCard: {
    backgroundColor: "#ffffff",
    borderRadius: "12px",
    padding: "14px 16px",
    border: "1px solid #e2e8f0",
  },
  attStatLabel: {
    fontSize: "11px",
    fontWeight: "700",
    color: "#64748b",
    textTransform: "uppercase",
    marginBottom: "4px",
  },
  attStatSub: {
    fontSize: "11px",
    color: "#94a3b8",
    marginTop: "2px",
  },
  statusBtn: {
    padding: "4px 9px",
    borderRadius: "6px",
    border: "1px solid",
    fontSize: "11.5px",
    cursor: "pointer",
    transition: "all 0.1s ease",
  },
  timeInput: {
    width: "85px",
    padding: "4px 8px",
    borderRadius: "6px",
    border: "1px solid #cbd5e1",
    fontSize: "11.5px",
    outline: "none",
    textAlign: "center",
  },
  notesInput: {
    width: "100%",
    minWidth: "120px",
    padding: "4px 8px",
    borderRadius: "6px",
    border: "1px solid #cbd5e1",
    fontSize: "11.5px",
    outline: "none",
  },
};
