import React, { useState, useEffect, useCallback } from "react";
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

  const getPageForRole = (role) => {
    if (role === "Admin") return "admin";
    if (role === "Teacher") return "teacher";
    if (role === "Student") return "reading";
    return "login";
  };

  const verifySession = useCallback(async () => {
    try {
      const response = await fetch(`${API_URL}/api/me`, {
        method: "GET",
        credentials: "include",
        cache: "no-store",
      });

      if (!response.ok) {
        setUser(null);
        setCurrentPage("login");
        return false;
      }

      const data = await response.json();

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
      setUser(null);
      setCurrentPage("login");
      return false;
    } finally {
      setCheckingSession(false);
    }
  }, []);

  useEffect(() => {
    verifySession();

    const handlePageShow = () => {
      // Recheck authentication when restored through Back/Forward.
      verifySession();
    };

    window.addEventListener("pageshow", handlePageShow);

    return () => {
      window.removeEventListener("pageshow", handlePageShow);
    };
  }, [verifySession]);

  const handleLogin = (userData) => {
    setUser(userData);
    setCurrentPage(getPageForRole(userData.role));
  };

  const handleLogout = async () => {
    const confirmLogout = window.confirm(
      "Are you sure you want to logout?"
    );

    if (!confirmLogout) return;

    try {
      await fetch(`${API_URL}/api/logout`, {
        method: "POST",
        credentials: "include",
      });
    } catch (error) {
      console.error("Logout request failed:", error);
    } finally {
      setUser(null);
      setCurrentPage("login");
      window.history.replaceState(null, "", "/");
    }
  };

  if (checkingSession) {
    return <div className="loading">Checking session...</div>;
  }

  if (currentPage === "register") {
    return (
      <Register onGoToLogin={() => setCurrentPage("login")} />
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
    return <AdminDashboard user={user} onLogout={handleLogout} />;
  }

  if (currentPage === "teacher" && user.role === "Teacher") {
    return <Teacher user={user} onLogout={handleLogout} />;
  }

  if (currentPage === "reading" && user.role === "Student") {
    return <Reading user={user} onLogout={handleLogout} />;
  }

  return <Login onLogin={handleLogin} onGoToRegister={() => setCurrentPage("register")} />;
}

export default App;