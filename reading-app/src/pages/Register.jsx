import { useState } from "react";
import "../style/Register.css";
import schoolLogo from "../assets/School_Logo_cropped.png";
import { wakeServer } from "../wakeServer";

function Register({ onGoToLogin }) {
  const API_URL = (
    import.meta.env.VITE_API_URL || "http://localhost:5000"
  ).replace(/\/$/, "");

  const [name, setName] = useState("");
  const [fullName, setFullName] = useState("");
  const [password, setPassword] = useState("");
  const [role] = useState("Student");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [showPassword, setShowPassword] = useState(false);

  async function handleRegister(event) {
    event.preventDefault();
    setError("");

    if (!name.trim() || !fullName.trim() || !password || !role) {
      setError("Please fill in all fields.");
      return;
    }

    setLoading(true);

    try {
      await wakeServer()
      const response = await fetch(`${API_URL}/api/register`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          user: name.trim(),
          full_name: fullName.trim().toUpperCase(),
          password,
          role: "Student",
        }),
      });

      const data = await response.json();

      if (response.ok) {
        if (onGoToLogin) onGoToLogin();
      } else {
        setError(data.error || data.message || "Registration failed.");
      }
        } catch (err) {
      console.error("Registration error:", err);
      setError(
        err instanceof TypeError || err instanceof SyntaxError
          ? "Cannot connect to server."
          : err.message
      );
    } finally {
      setLoading(false);
    }
  }

  function handleBackToLogin(event) {
    event.preventDefault();
    setError("");
    if (onGoToLogin) onGoToLogin();
  }

  return (
    <div className="register-container">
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

      <div className="register-box">
        <h2>Register</h2>
        {error && <div className="error-message">{error}</div>}

        <form onSubmit={handleRegister}>
          <label>
            Username:
            <input
              type="text"
              placeholder="Enter your username"
              value={name}
              onChange={(event) => setName(event.target.value)}
              disabled={loading}
              autoComplete="username"
              maxLength={20}            />
          </label>

          <label>
            Full Name:
            <input
              type="text"
              placeholder="Enter your full name"
              value={fullName}
              onChange={(event) => setFullName(event.target.value)}
              disabled={loading}
              autoComplete="name"
              maxLength={50}
            />
          </label>

                <label className="register-password-label">
        Password:

        <div className="password-wrapper">
          <input
            type={showPassword ? "text" : "password"}
            placeholder="Enter password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            disabled={loading}
            autoComplete="new-password"
            maxLength={20}
          />

          <span
            className="password-toggle"
            onClick={() => setShowPassword((prev) => !prev)}
            title={showPassword ? "Hide password" : "Show password"}
          >
            {showPassword ? (
              /* Open eye: Password visible */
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
              /* Closed eye: Password hidden */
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
      </label>

          <p>Role: {role}</p>

          <button className="submit_btn" type="submit" disabled={loading}>
            {loading ? "Registering..." : "Submit"}
          </button>

          <button
            className="back_btn"
            type="button"
            onClick={handleBackToLogin}
            disabled={loading}
          >
            Back to Login
          </button>
        </form>
      </div>
    </div>
  );
}

export default Register;