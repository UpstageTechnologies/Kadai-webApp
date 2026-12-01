import { BrowserRouter as Router, Routes, Route, Navigate } from "react-router-dom";
import Login from "./screens/Login";
import Register from "./screens/Register";
import Dashboard from "./screens/Dashboard";
import WaiterOrder from "./screens/WaiterOrder";
import KitchenDisplay from "./screens/KitchenDisplay";
import PharmacistDashboard from "./screens/medical/PharmacistDashboard";
import WardDashboard from "./screens/medical/WardDashboard";
import LabDashboard from "./screens/medical/LabDashboard";
import FinancePortal from "./screens/finance/FinancePortal";
import ProtectedRoute from "./components/ProtectedRoute";
import { ROLE_IDS, getHomeRouteForRole, useVerifiedAuthSession } from "./utils/authSession";

export default function App() {
  const authSession = useVerifiedAuthSession();
  const isAuthenticated = authSession.isAuthenticated;

  const getHomeRedirect = () => {
    return getHomeRouteForRole(authSession.role, authSession.isStaff);
  };

  if (authSession.loading && !localStorage.getItem("uid")) {
    return (
      <div style={{ display: "flex", justifyContent: "center", alignItems: "center", minHeight: "100vh", backgroundColor: "#0f172a", color: "#fff", fontFamily: "system-ui, sans-serif" }}>
        <div style={{ textAlign: "center" }}>
          <div style={{ fontSize: "36px", marginBottom: "12px" }}>🏪</div>
          <div style={{ fontSize: "16px", fontWeight: "700" }}>Loading Kadai Pro...</div>
        </div>
      </div>
    );
  }

  const posStaffRoles = [ROLE_IDS.CASHIER, ROLE_IDS.EMPLOYEE, ROLE_IDS.DELIVERY];

  return (
    <Router>
      <Routes>
        <Route path="/login" element={!isAuthenticated ? <Login /> : <Navigate to={getHomeRedirect()} replace />} />
        <Route path="/register" element={!isAuthenticated ? <Register /> : <Navigate to={getHomeRedirect()} replace />} />

        {/* Finance Manager & Accountant Protected Portals */}
        <Route
          path="/finance"
          element={
            <ProtectedRoute authSession={authSession} allowedRoles={[ROLE_IDS.FINANCE_MANAGER, ROLE_IDS.ACCOUNTANT]}>
              <FinancePortal authSession={authSession} portalMode="finance_manager" />
            </ProtectedRoute>
          }
        />
        <Route
          path="/finance/:section"
          element={
            <ProtectedRoute authSession={authSession} allowedRoles={[ROLE_IDS.FINANCE_MANAGER, ROLE_IDS.ACCOUNTANT]}>
              <FinancePortal authSession={authSession} portalMode="finance_manager" />
            </ProtectedRoute>
          }
        />
        <Route
          path="/accountant"
          element={
            <ProtectedRoute authSession={authSession} allowedRoles={[ROLE_IDS.ACCOUNTANT, ROLE_IDS.FINANCE_MANAGER]}>
              <FinancePortal authSession={authSession} portalMode="accountant" />
            </ProtectedRoute>
          }
        />

        {/* POS & Admin Dashboard Routes (Restricted from Finance/Waiter/Kitchen/Medical specialist roles) */}
        <Route
          path="/dashboard"
          element={
            <ProtectedRoute authSession={authSession} allowedRoles={posStaffRoles}>
              <Dashboard key="dash" initialTab="dashboard" />
            </ProtectedRoute>
          }
        />
        <Route
          path="/billing"
          element={
            <ProtectedRoute authSession={authSession} allowedRoles={posStaffRoles}>
              <Dashboard key="billing" initialTab="sales" />
            </ProtectedRoute>
          }
        />
        <Route
          path="/subscription"
          element={
            <ProtectedRoute authSession={authSession} ownerOnly>
              <Dashboard key="sub" initialTab="subscription" />
            </ProtectedRoute>
          }
        />
        <Route
          path="/staff"
          element={
            <ProtectedRoute authSession={authSession} ownerOnly>
              <Dashboard key="staff" initialTab="staff" />
            </ProtectedRoute>
          }
        />
        <Route
          path="/recipes"
          element={
            <ProtectedRoute authSession={authSession} ownerOnly>
              <Dashboard key="recipes" initialTab="recipes" />
            </ProtectedRoute>
          }
        />
        <Route
          path="/profit-loss"
          element={
            <ProtectedRoute authSession={authSession} ownerOnly>
              <Dashboard key="profit_loss" initialTab="profit_loss" />
            </ProtectedRoute>
          }
        />
        <Route
          path="/waste"
          element={
            <ProtectedRoute authSession={authSession} ownerOnly>
              <Dashboard key="waste" initialTab="waste" />
            </ProtectedRoute>
          }
        />
        <Route
          path="/purchases"
          element={
            <ProtectedRoute authSession={authSession} ownerOnly>
              <Dashboard key="purchases" initialTab="purchases" />
            </ProtectedRoute>
          }
        />
        <Route
          path="/feedback"
          element={
            <ProtectedRoute authSession={authSession} ownerOnly>
              <Dashboard key="feedback" initialTab="feedback" />
            </ProtectedRoute>
          }
        />
        <Route
          path="/customers"
          element={
            <ProtectedRoute authSession={authSession} allowedRoles={posStaffRoles}>
              <Dashboard key="customers" initialTab="customers" />
            </ProtectedRoute>
          }
        />
        <Route
          path="/branches"
          element={
            <ProtectedRoute authSession={authSession} ownerOnly>
              <Dashboard key="branches" initialTab="branches" />
            </ProtectedRoute>
          }
        />
        <Route
          path="/terminals"
          element={
            <ProtectedRoute authSession={authSession} ownerOnly>
              <Dashboard key="terminals" initialTab="terminals" />
            </ProtectedRoute>
          }
        />
        <Route
          path="/counters"
          element={
            <ProtectedRoute authSession={authSession} ownerOnly>
              <Dashboard key="counters" initialTab="counters" />
            </ProtectedRoute>
          }
        />
        <Route
          path="/shift-handover"
          element={
            <ProtectedRoute authSession={authSession} allowedRoles={[...posStaffRoles, ROLE_IDS.PHARMACIST]}>
              <Dashboard key="shift_handover" initialTab="shift_handover" />
            </ProtectedRoute>
          }
        />
        <Route
          path="/attendance"
          element={
            <ProtectedRoute authSession={authSession} ownerOnly>
              <Dashboard key="attendance" initialTab="staff" />
            </ProtectedRoute>
          }
        />
        <Route
          path="/rooms"
          element={
            <ProtectedRoute authSession={authSession} ownerOnly>
              <Dashboard key="rooms" initialTab="rooms" />
            </ProtectedRoute>
          }
        />
        <Route
          path="/lab-tests"
          element={
            <ProtectedRoute authSession={authSession} ownerOnly>
              <Dashboard key="lab_tests" initialTab="lab" />
            </ProtectedRoute>
          }
        />
        <Route
          path="/waiter"
          element={
            <ProtectedRoute authSession={authSession} allowedRoles={[ROLE_IDS.WAITER]}>
              <WaiterOrder />
            </ProtectedRoute>
          }
        />
        <Route
          path="/kitchen"
          element={
            <ProtectedRoute authSession={authSession} allowedRoles={[ROLE_IDS.KITCHEN]}>
              <KitchenDisplay />
            </ProtectedRoute>
          }
        />
        <Route
          path="/pharmacist"
          element={
            <ProtectedRoute authSession={authSession} allowedRoles={[ROLE_IDS.PHARMACIST]}>
              <PharmacistDashboard />
            </ProtectedRoute>
          }
        />
        <Route
          path="/ward"
          element={
            <ProtectedRoute authSession={authSession} allowedRoles={[ROLE_IDS.WARD_INCHARGE]}>
              <WardDashboard />
            </ProtectedRoute>
          }
        />
        <Route
          path="/lab"
          element={
            <ProtectedRoute authSession={authSession} allowedRoles={[ROLE_IDS.LAB_TECHNICIAN]}>
              <LabDashboard />
            </ProtectedRoute>
          }
        />
        <Route path="*" element={<Navigate to={isAuthenticated ? getHomeRedirect() : "/login"} replace />} />
      </Routes>
    </Router>
  );
}
