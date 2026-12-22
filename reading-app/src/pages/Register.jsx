import { useState } from "react";
import "../style/Register.css";
import schoolLogo from "../assets/School_Logo_cropped.png";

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

  async function handleRegister(event) {
    event.preventDefault();
    setError("");

    if (!name.trim() || !fullName.trim() || !password || !role) {
      setError("Please fill in all fields.");
      return;
    }

    setLoading(true);

    try {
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
      setError("Cannot connect to server.");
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

          <label>
            Password:
            <input
              type="password"
              placeholder="Enter password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              disabled={loading}
              autoComplete="new-password"
              maxLength={20}
            />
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