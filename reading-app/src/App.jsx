import React, { useState, useEffect, useCallback, useRef } from "react";

import Login from "./pages/Login";
import AdminDashboard from "./pages/Admin";
import Reading from "./pages/Reading";
import Register from "./pages/Register";
import Teacher from "./pages/Teacher";
import "./App.css";

const API_URL = (import.meta.env.VITE_API_URL || "").replace(/\/$/, "");
const TOKEN_KEY = "reading_app_token";

const getPageForRole = (role) => {
  if (role === "Admin") return "admin";
  if (role === "Teacher") return "teacher";
  if (role === "Student") return "reading";
  return "login";
};


function LogoutConfirmation({ onConfirm, onCancel }) {
  return (
    <div
      style={{
        position: "fixed",
        inset: 0,
        background: "rgba(0, 0, 0, 0.65)",
        display: "flex",
        justifyContent: "center",
        alignItems: "center",
        zIndex: 99999,
      }}
    >
      <div
        style={{
          background: "#fff",
          color: "#222",
          padding: "28px",
          borderRadius: "12px",
          width: "min(90%, 380px)",
          textAlign: "center",
          boxShadow: "0 10px 35px rgba(0,0,0,0.3)",
        }}
      >
        <h2>Logout Confirmation</h2>

        <p>Are you sure you want to logout?</p>

        <div
          style={{
            display: "flex",
            justifyContent: "center",
            gap: "12px",
            marginTop: "24px",
          }}
        >
          <button onClick={onCancel}
            style={{
              background: "#ccc",
              color: "#222",
              border: "none",
              padding: "10px 20px",
              borderRadius: "6px",
              cursor: "pointer",
            }}
          >
            Cancel
          </button>

          <button
            onClick={onConfirm}
            style={{
              background: "#800020",
              color: "white",
              border: "none",
              padding: "10px 20px",
              borderRadius: "6px",
              cursor: "pointer",
            }}
          >
            Yes, Logout
          </button>
        </div>
      </div>
    </div>
  );
}





function App() {
  const [currentPage, setCurrentPage] = useState("login");
  const [user, setUser] = useState(null);
  const [token, setToken] = useState(() => localStorage.getItem(TOKEN_KEY));
  const [checkingAuth, setCheckingAuth] = useState(true);
  const requestId = useRef(0);
  const [showLogoutConfirm, setShowLogoutConfirm] = useState(false);
  const logoutConfirmOpen = useRef(false);

 const clearLogin = useCallback(() => {
  localStorage.removeItem(TOKEN_KEY);

  logoutConfirmOpen.current = false;
  setShowLogoutConfirm(false);

  setToken(null);
  setUser(null);
  setCurrentPage("login");
  setCheckingAuth(false);
}, []);

  const verifyToken = useCallback(async () => {
    const currentRequest = ++requestId.current;
    const savedToken = localStorage.getItem(TOKEN_KEY);

    if (!savedToken) {
      clearLogin();
      return false;
    }

    try {
      const response = await fetch(`${API_URL}/api/me`, {
        headers: { Authorization: `Bearer ${savedToken}` },
        cache: "no-store",
      });

      if (currentRequest !== requestId.current) return false;
      if (!response.ok) {
        clearLogin();
        return false;
      }

      const data = await response.json();
      if (currentRequest !== requestId.current) return false;

      setToken(savedToken);
      setUser(data.user);
      setCurrentPage(getPageForRole(data.user.role));
      return true;
    } catch (error) {
      console.error("Login verification failed:", error);
      if (currentRequest === requestId.current) clearLogin();
      return false;
    } finally {
      if (currentRequest === requestId.current) setCheckingAuth(false);
    }
  }, [clearLogin]);

  useEffect(() => {
    verifyToken();
  }, [verifyToken]);


useEffect(() => {
 const handlePageShow = (event) => {
  if (!event.persisted) return;

  // Never restore a stale modal
  logoutConfirmOpen.current = false;
  setShowLogoutConfirm(false);

  const savedToken = localStorage.getItem(TOKEN_KEY);
  if (!savedToken) {
    ++requestId.current;
    clearLogin();
    window.history.replaceState({ loggedOut: true }, "", window.location.pathname);
    return;
  }

  setCheckingAuth(true);
  verifyToken();
};

  window.addEventListener("pageshow", handlePageShow);

  return () => {
    window.removeEventListener("pageshow", handlePageShow);
  };
}, [clearLogin, verifyToken]);


  const handleLogin = (loginData) => {
    localStorage.setItem(TOKEN_KEY, loginData.token);
    setToken(loginData.token);
    setUser(loginData.user);
    setCurrentPage(getPageForRole(loginData.user.role));
    setCheckingAuth(false);
  };

  const handleSessionExpired = useCallback(() => {
    ++requestId.current;
    clearLogin();
    window.history.replaceState(null, "", "/");
  }, [clearLogin]);

 
const handleLogout = useCallback(() => {
  if (logoutConfirmOpen.current) return;

  logoutConfirmOpen.current = true;
  setShowLogoutConfirm(true);
}, []);

const cancelLogout = () => {
  logoutConfirmOpen.current = false;
  setShowLogoutConfirm(false);
};

const confirmLogout = () => {
  // Invalidate any authentication request still running.
  ++requestId.current;

  // Remove the JWT.
  localStorage.removeItem(TOKEN_KEY);

  // Close the modal and clear the authenticated state.
  logoutConfirmOpen.current = false;
  setShowLogoutConfirm(false);
  setToken(null);
  setUser(null);
  setCurrentPage("login");
  setCheckingAuth(false);

  // Replace the current URL without reloading the application.
  window.history.replaceState(
    { loggedOut: true },
    "",
    "/"
  );
};



useEffect(() => {
  if (!user) return;

  // Create exactly one guard entry: [base, guard]
  const ensureGuard = () => {
    if (window.history.state?.guard) return;
    window.history.replaceState({ base: true }, "", window.location.href);
    window.history.pushState({ guard: true }, "", window.location.href);
  };

  // Browsers only keep entries created after a user gesture.
  // After a fresh login there's already been one; after a page refresh, wait for the first interaction.
  let removeGestureListeners = () => {};
  if (navigator.userActivation?.hasBeenActive) {
    ensureGuard();
  } else {
    const onGesture = () => {
      ensureGuard();
      removeGestureListeners();
    };
    window.addEventListener("pointerdown", onGesture);
    window.addEventListener("keydown", onGesture);
    removeGestureListeners = () => {
      window.removeEventListener("pointerdown", onGesture);
      window.removeEventListener("keydown", onGesture);
    };
  }

  const handlePopState = (event) => {
    // We just moved forward onto the guard entry (our own go(1)). Ignore.
    if (event.state?.guard) return;

    // Back landed on the base entry: show modal and bounce back to the guard.
    if (!logoutConfirmOpen.current) {
      logoutConfirmOpen.current = true;
      setShowLogoutConfirm(true);
    }
    window.history.go(1);
  };

  window.addEventListener("popstate", handlePopState);

  return () => {
    removeGestureListeners();
    window.removeEventListener("popstate", handlePopState);
  };
}, [user]);

  if (checkingAuth) {
    return <div className="loading">Checking login...</div>;
  }

  if (currentPage === "register" && !user) {
    return <Register onGoToLogin={() => setCurrentPage("login")} />;
  }

  if (!user) {
    return (
      <Login
        onLogin={handleLogin}
        onGoToRegister={() => setCurrentPage("register")}
      />
    );
  }

  if (currentPage === "admin" && user.role === "Admin") {
return (
  <>
    <AdminDashboard
      user={user}
      token={token}
      onLogout={handleLogout}
      onSessionExpired={handleSessionExpired}
    />

    {showLogoutConfirm && (
      <LogoutConfirmation
        onConfirm={confirmLogout}
        onCancel={cancelLogout}
      />
    )}
  </>
);
  }
if (currentPage === "teacher" && user.role === "Teacher") {
  return (
    <>
      <Teacher
        user={user}
        token={token}
        onLogout={handleLogout}
      />

      {showLogoutConfirm && (
        <LogoutConfirmation
          onConfirm={confirmLogout}
          onCancel={cancelLogout}
        />
      )}
    </>
  );
}

 if (currentPage === "reading" && user.role === "Student") {
  return (
    <>
      <Reading
        user={user}
        token={token}
        onLogout={handleLogout}
      />

      {showLogoutConfirm && (
        <LogoutConfirmation
          onConfirm={confirmLogout}
          onCancel={cancelLogout}
        />
      )}
    </>
  );
}

  return (
    <Login
      onLogin={handleLogin}
      onGoToRegister={() => setCurrentPage("register")}
    />
  );
}

export default App;
