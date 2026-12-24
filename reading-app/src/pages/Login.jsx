import { useState } from "react";
import "../style/Login.css";
import schoolLogo from "../assets/School_Logo_cropped.png";
import { wakeServer } from "../wakeServer";

const API_URL = import.meta.env.VITE_API_URL;

function Login({ onLogin, onGoToRegister }) {
  const [name, setName] = useState("");
  const [password, setPassword] = useState("");
  const [role, setRole] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [showPassword, setShowPassword] = useState(false);

let browserId = localStorage.getItem("browserId");

if (!browserId) {
  browserId = crypto.randomUUID();
  localStorage.setItem("browserId", browserId);
}

  async function handleLogin(event) {
    event.preventDefault();
    setError("");

    if (!name || !password || !role) {
      setError("Please fill in all fields.");
      return;
    }

    setLoading(true);

    try {
      await wakeServer();
      const response = await fetch(`${API_URL}/api/login`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          user: name.trim(),
          password,
          role,
          browserId,
        }),
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.error || "Login failed.");
      }

      onLogin(data);
        } catch (err) {
      console.error("Login error:", err);

      if (err instanceof TypeError) {
        // The browser could not reach the server at all ("Failed to fetch")
        setError(
          "Cannot reach the server right now. Please wait a minute and try again."
        );
      } else if (err instanceof SyntaxError) {
        // The server answered with something that isn't JSON (for example
        // a Render error page while it is starting up)
        setError("The server is starting up. Please try again in a moment.");
      } else {
        // Messages from the server, like "Invalid username or password or role."
        setError(err.message || "Login failed.");
      }
    } finally {
      setLoading(false);
    }
  }



  return (
    <div className="login-container">
      <div className="school-header">
        <img
          src={schoolLogo}
          alt="School Logo"
          className="school-logo"
        />
        <h1 className="school-title">
          Medroso-Mendoza National High School
          <span className="subtitle">Reading System</span>
        </h1>
      </div>

      <div className="login-box">
        <h1 className="login-word">Welcome Back</h1>
        <h4 className="login-subtitle">Please login to your account</h4>

        {error && <div className="error-message">{error}</div>}

        <form onSubmit={handleLogin}>
          <label className="word">Username</label>
          <input
            type="text"
            placeholder="Enter your username"
            value={name}
            onChange={(event) => setName(event.target.value)}
            disabled={loading}
            maxLength={20}
          />

<label className="word">Password</label>

<div className="password-wrapper">
  <input
    type={showPassword ? "text" : "password"}
    placeholder="Enter password"
    value={password}
    onChange={(event) => setPassword(event.target.value)}
    disabled={loading}
    maxLength={20}
    autoComplete="current-password"
    data-1p-ignore
    data-lpignore="true"
    data-bwignore
  />

  <span
    className="password-toggle"
    onClick={() => setShowPassword((prev) => !prev)}
    title={showPassword ? "Hide password" : "Show password"}
  >
    {showPassword ? (
      /* OPEN EYE: Password is visible */
      <svg viewBox="0 0 24 24" fill="none">
        <path
          d="M3 12S6.5 4.75 12 4.75 21 12 21 12 17.5 19.25 12 19.25 3 12 3 12Z"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <circle
          cx="12"
          cy="12"
          r="3"
          stroke="currentColor"
          strokeWidth="1.8"
        />
      </svg>
    ) : (
      /* CLOSED EYE: Password is hidden */
      <svg viewBox="0 0 24 24" fill="none">
        <path
          d="M3 3L21 21M10.58 10.58A2 2 0 0013.42 13.42M9.88 5.08A10.7 10.7 0 0112 4.75C17.5 4.75 21 12 21 12a13.2 13.2 0 01-3.2 4.4M6.1 6.1C3.9 7.7 3 12 3 12s3.5 7.25 9 7.25a10.5 10.5 0 004.1-.85"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    )}
  </span>
</div>

          <label className="word">Roles</label>
          <select
            className="role"
            value={role}
            onChange={(event) => setRole(event.target.value)}
            disabled={loading}
          >
            <option value="">Select Role</option>
            <option value="Admin">Admin</option>
            <option value="Teacher">Teacher</option>
            <option value="Student">Student</option>
          </select>

          <p className="register-link">
            Don't have an account?{" "}
            <a
              href="#"
              onClick={(event) => {
                event.preventDefault();
                onGoToRegister();
              }}
            >
              Register here
            </a>
          </p>

          <button
            type="submit"
            className="login-button"
            disabled={loading}
          >
            {loading ? "Logging in..." : "Login"}
          </button>
        </form>
      </div>
    </div>
  );
}

export default Login;