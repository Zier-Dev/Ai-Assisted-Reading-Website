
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

const API_URL = import.meta.env.VITE_API_URL;

function App() {
  const [currentPage, setCurrentPage] = useState("login");
  const [user, setUser] = useState(null);
  const [checkingSession, setCheckingSession] = useState(true);

  const requestId = useRef(0);

  const getPageForRole = (role) => {
    if (role === "Admin") return "admin";
    if (role === "Teacher") return "teacher";
    if (role === "Student") return "reading";
    return "login";
  };

  const verifySession = useCallback(async () => {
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

      if (!data.user) {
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
    verifySession();

    const handlePageShow = (event) => {
      // Only recheck when Chrome restores a page from its cache.
      if (event.persisted) {
        // Hide the restored dashboard immediately.
        setCheckingSession(true);
        setUser(null);
        setCurrentPage("login");

        verifySession();
      }
    };

    const handlePopState = () => {
      // Also verify when navigating through browser history.
      setCheckingSession(true);
      setUser(null);
      setCurrentPage("login");

      verifySession();
    };

    window.addEventListener("pageshow", handlePageShow);
    window.addEventListener("popstate", handlePopState);

    return () => {
      window.removeEventListener("pageshow", handlePageShow);
      window.removeEventListener("popstate", handlePopState);
    };
  }, [verifySession]);

  const handleLogin = (userData) => {
    // The backend must already have created the session.
    setUser(userData);
    setCurrentPage(getPageForRole(userData.role));
  };

  const handleLogout = async () => {
    const confirmLogout = window.confirm(
      "Are you sure you want to logout?"
    );

    if (!confirmLogout) return;

    // Immediately hide the protected page.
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
        throw new Error("The server could not end your session.");
      }

      window.history.replaceState(null, "", "/");
    } catch (error) {
      console.error("Logout failed:", error);
      alert(
        "Logout could not be confirmed by the server. Please try logging out again."
      );
    } finally {
      setCheckingSession(false);
    }
  };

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

  return (
    <Login
      onLogin={handleLogin}
      onGoToRegister={() => setCurrentPage("register")}
    />
  );
}

export default App;
