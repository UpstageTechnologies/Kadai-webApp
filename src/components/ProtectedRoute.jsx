import { Navigate } from "react-router-dom";
import { getHomeRouteForRole, normalizeRole, performFullLogout } from "../utils/authSession";

export default function ProtectedRoute({
  authSession,
  allowedRoles = null, // array of allowed role IDs or null for any authenticated
  ownerOnly = false,
  children,
}) {
  if (authSession?.loading) {
    return (
      <div
        style={{
          display: "flex",
          justifyContent: "center",
          alignItems: "center",
          minHeight: "100vh",
          backgroundColor: "#f8fafc",
          color: "#0f172a",
          fontFamily: "system-ui, sans-serif",
        }}
      >
        <div style={{ textAlign: "center" }}>
          <div style={{ fontSize: "34px", marginBottom: "10px" }}>🔐</div>
          <div style={{ fontSize: "15px", fontWeight: "700" }}>Verifying session &amp; permissions...</div>
        </div>
      </div>
    );
  }

  if (!authSession?.isAuthenticated) {
    if (authSession?.revokedReason) {
      return (
        <div
          style={{
            display: "flex",
            justifyContent: "center",
            alignItems: "center",
            minHeight: "100vh",
            backgroundColor: "#f8fafc",
            padding: "20px",
            fontFamily: "system-ui, sans-serif",
          }}
        >
          <div
            style={{
              maxWidth: "420px",
              width: "100%",
              backgroundColor: "#ffffff",
              borderRadius: "16px",
              padding: "28px",
              border: "1px solid #fecaca",
              boxShadow: "0 10px 30px rgba(15, 23, 42, 0.08)",
              textAlign: "center",
            }}
          >
            <div style={{ fontSize: "38px", marginBottom: "10px" }}>⛔</div>
            <h2 style={{ margin: "0 0 8px", fontSize: "19px", fontWeight: "800", color: "#b91c1c" }}>
              Access Restricted
            </h2>
            <p style={{ margin: "0 0 18px", fontSize: "13.5px", color: "#475569", lineHeight: "1.5" }}>
              {authSession.revokedReason}
            </p>
            <button
              type="button"
              onClick={performFullLogout}
              style={{
                padding: "10px 18px",
                borderRadius: "10px",
                border: "none",
                backgroundColor: "#0f172a",
                color: "#ffffff",
                fontWeight: "700",
                fontSize: "13px",
                cursor: "pointer",
              }}
            >
              Return to Login
            </button>
          </div>
        </div>
      );
    }
    return <Navigate to="/login" replace />;
  }

  const isStaff = Boolean(authSession.isStaff);
  const role = isStaff ? normalizeRole(authSession.role) : "owner";

  // Owner / Admin always has full access
  if (!isStaff) {
    return children;
  }

  if (ownerOnly) {
    return <Navigate to={getHomeRouteForRole(role, true)} replace />;
  }

  if (Array.isArray(allowedRoles) && allowedRoles.length > 0) {
    const allowedSet = new Set(allowedRoles.map((r) => normalizeRole(r)));
    if (!allowedSet.has(role)) {
      const targetHome = getHomeRouteForRole(role, true);
      if (typeof window !== "undefined" && window.location.pathname === targetHome) {
        return (
          <div style={{ display: "flex", justifyContent: "center", alignItems: "center", minHeight: "100vh", backgroundColor: "#f8fafc", padding: "20px", fontFamily: "system-ui, sans-serif" }}>
            <div style={{ maxWidth: "420px", width: "100%", backgroundColor: "#ffffff", borderRadius: "16px", padding: "28px", border: "1px solid #fecaca", textAlign: "center" }}>
              <div style={{ fontSize: "38px", marginBottom: "10px" }}>⛔</div>
              <h2 style={{ margin: "0 0 8px", fontSize: "19px", fontWeight: "800", color: "#b91c1c" }}>Access Restricted</h2>
              <p style={{ margin: "0 0 18px", fontSize: "13.5px", color: "#475569" }}>
                Your staff role does not have portal access. Contact the store owner.
              </p>
              <button type="button" onClick={performFullLogout} style={{ padding: "10px 18px", borderRadius: "10px", border: "none", backgroundColor: "#0f172a", color: "#ffffff", fontWeight: "700", fontSize: "13px", cursor: "pointer" }}>
                Return to Login
              </button>
            </div>
          </div>
        );
      }
      return <Navigate to={targetHome} replace />;
    }
  }

  return children;
}
