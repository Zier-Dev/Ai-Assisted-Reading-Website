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

function App() {
  const [currentPage, setCurrentPage] = useState("login");
  const [user, setUser] = useState(null);
  const [token, setToken] = useState(() => localStorage.getItem(TOKEN_KEY));
  const [checkingAuth, setCheckingAuth] = useState(true);
  const requestId = useRef(0);
  const logoutInProgress = useRef(false);

  const clearLogin = useCallback(() => {
    localStorage.removeItem(TOKEN_KEY);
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

  const handleLogin = (loginData) => {
    localStorage.setItem(TOKEN_KEY, loginData.token);
    setToken(loginData.token);
    setUser(loginData.user);
    setCurrentPage(getPageForRole(loginData.user.role));
    setCheckingAuth(false);
    logoutInProgress.current = false;
  };

  const handleSessionExpired = useCallback(() => {
    ++requestId.current;
    clearLogin();
    window.history.replaceState(null, "", "/");
  }, [clearLogin]);

  const handleLogout = useCallback(async () => {
    const confirmed = window.confirm("Are you sure you want to logout?");
    if (!confirmed) return false;

    logoutInProgress.current = true;
    ++requestId.current;

    try {
      await fetch(`${API_URL}/api/logout`, {
        method: "POST",
        cache: "no-store",
      });
    } catch (error) {
      // JWT logout is client-side; clear the local token even if the API is offline.
      console.error("Logout request failed:", error);
    }

    clearLogin();
    window.location.replace("/");
    return true;
  }, [clearLogin]);

  // Keep the existing browser Back-button logout confirmation.
  useEffect(() => {
    if (!user) return;

    window.history.pushState(
      { protectedDashboard: true },
      "",
      window.location.href
    );

    const handleBrowserBack = () => {
      if (logoutInProgress.current) return;

      window.history.pushState(
        { protectedDashboard: true },
        "",
        window.location.href
      );

      handleLogout();
    };

    window.addEventListener("popstate", handleBrowserBack);
    return () => window.removeEventListener("popstate", handleBrowserBack);
  }, [user, handleLogout]);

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
      <AdminDashboard
        user={user}
        token={token}
        onLogout={handleLogout}
        onSessionExpired={handleSessionExpired}
      />
    );
  }

  if (currentPage === "teacher" && user.role === "Teacher") {
    return <Teacher user={user} token={token} onLogout={handleLogout} />;
  }

  if (currentPage === "reading" && user.role === "Student") {
    return <Reading user={user} token={token} onLogout={handleLogout} />;
  }

  return (
    <Login
      onLogin={handleLogin}
      onGoToRegister={() => setCurrentPage("register")}
    />
  );
}

export default App;
