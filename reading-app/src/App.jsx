
import React, {
  useState,
  useEffect,
  useCallback,
  useRef,
} from "react";

import Login from "./pages/Login";
import AdminDashboard from "./pages/Admin";
import Reading from "./pages/Reading";
import Register from "./pages/Register";
import Teacher from "./pages/Teacher";
import "./App.css";

const API_URL = (
  import.meta.env.VITE_API_URL || ""
).replace(/\/$/, "");

const getPageForRole = (role) => {
  if (role === "Admin") return "admin";
  if (role === "Teacher") return "teacher";
  if (role === "Student") return "reading";
  return "login";
};

function App() {
  const [currentPage, setCurrentPage] = useState("login");
  const [user, setUser] = useState(null);
  const [checkingSession, setCheckingSession] = useState(true);

  const requestId = useRef(0);
  const logoutInProgress = useRef(false);
  const LOGOUT_KEY = "reading_app_logged_out";

  const verifySession = useCallback(async () => {
    // Do not verify while logout is being processed.
    if (logoutInProgress.current) return false;

    const currentRequest = ++requestId.current;

    try {
      const response = await fetch(`${API_URL}/api/me`, {
        method: "GET",
        credentials: "include",
        cache: "no-store",
      });

      if (currentRequest !== requestId.current) return false;

      if (!response.ok) {
        setUser(null);
        setCurrentPage("login");
        return false;
      }

      const data = await response.json();

      if (currentRequest !== requestId.current) return false;

      if (!data.authenticated || !data.user) {
        setUser(null);
        setCurrentPage("login");
        return false;
      }

      setUser(data.user);
      setCurrentPage(getPageForRole(data.user.role));

      return true;
    } catch (error) {
      console.error("Session verification failed:", error);

      if (currentRequest === requestId.current) {
        setUser(null);
        setCurrentPage("login");
      }

      return false;
    } finally {
      if (currentRequest === requestId.current) {
        setCheckingSession(false);
      }
    }
  }, []);

useEffect(() => {
  const wasLoggedOut =
    sessionStorage.getItem(LOGOUT_KEY) === "true";

  if (wasLoggedOut) {
    setUser(null);
    setCurrentPage("login");
    setCheckingSession(false);

    // Create a login-only history entry.
    window.history.pushState(
      { loggedOut: true },
      "",
      window.location.href
    );
  } else {
    verifySession();
  }


  const handlePageShow = () => {
    const loggedOut =
      sessionStorage.getItem(LOGOUT_KEY) === "true";

    if (loggedOut) {
      setUser(null);
      setCurrentPage("login");
      setCheckingSession(false);
      return;
    }

    setCheckingSession(true);
    verifySession();
  };


  window.addEventListener("pageshow", handlePageShow);

  return () => {

    window.removeEventListener("pageshow", handlePageShow);
  };
}, [verifySession]);


 const handleLogin = (userData) => {
  sessionStorage.removeItem(LOGOUT_KEY);

  setUser(userData);
  setCurrentPage(getPageForRole(userData.role));

  const handleSessionExpired = useCallback(() => {
  // Do not process another expiration during logout.
  if (logoutInProgress.current) return;

  ++requestId.current;

  setUser(null);
  setCurrentPage("login");
  setCheckingSession(false);

  // Replace the current history entry with Login.
  window.history.replaceState(null, "", "/");
}, []);
  
};
const handleLogout = useCallback(async () => {
  const confirmed = window.confirm(
    "Are you sure you want to logout?"
  );

  if (!confirmed) {
    return false;
  }

  logoutInProgress.current = true;
  ++requestId.current;

  setCheckingSession(true);
  setUser(null);
  setCurrentPage("login");

  try {
    const response = await fetch(`${API_URL}/api/logout`, {
      method: "POST",
      credentials: "include",
      cache: "no-store",
    });

    if (!response.ok) {
      throw new Error("Failed to destroy server session.");
    }

    // Replace the current history entry with the login page.
    window.location.replace("/");
    return true;
  } catch (error) {
    console.error("Logout failed:", error);

    logoutInProgress.current = false;

    alert("Logout failed. Please try again.");

    await verifySession();

    return false;
  }
}, [verifySession]);


useEffect(() => {
  if (!user) return;

  // Create a protected history entry while logged in.
  window.history.pushState(
    { protectedDashboard: true },
    "",
    window.location.href
  );

  const handleBrowserBack = () => {
    if (logoutInProgress.current) return;

    // Restore the protected history entry immediately.
    window.history.pushState(
      { protectedDashboard: true },
      "",
      window.location.href
    );

    // Browser Back now asks the user to log out.
    handleLogout();
  };

  window.addEventListener("popstate", handleBrowserBack);

  return () => {
    window.removeEventListener("popstate", handleBrowserBack);
  };
}, [user, handleLogout]);


  if (checkingSession) {
    return <div className="loading">Checking session...</div>;
  }

  if (currentPage === "register" && !user) {
    return (
      <Register
        onGoToLogin={() => setCurrentPage("login")}
      />
    );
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
      <AdminDashboard
        user={user}
        onLogout={handleLogout}
      />
    );
  }

  if (currentPage === "teacher" && user.role === "Teacher") {
    return (
      <Teacher
        user={user}
        onLogout={handleLogout}
      />
    );
  }

  if (currentPage === "reading" && user.role === "Student") {
    return (
      <Reading
        user={user}
        onLogout={handleLogout}
      />
    );
  }

  // Invalid or mismatched role/page.
  return (
    <Login
      onLogin={handleLogin}
      onGoToRegister={() => setCurrentPage("register")}
    />
  );
}

export default App;
