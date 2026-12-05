import { useState } from "react";
import "../style/Login.css";
import schoolLogo from "../assets/School_Logo_cropped.png";



function Login({ onGoToRegister }) {
  const [name, setName] = useState("");
  const [password, setPassword] = useState("");
  const [role, setRole] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);


async function handleLogin(event) {
  event.preventDefault();
  setError("");

  if (!name || !password || !role) {
    setError("Please fill in all fields.");
    return;
  }

  setLoading(true);

  try {
    const response = await fetch(`${import.meta.env.VITE_API_URL}/api/login`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        user: name,
        password: password,
        role: role,
      }),
    });

    const data = await response.json();

    if (response.ok) {
      sessionStorage.setItem("user", JSON.stringify(data.user));

      if (data.user.role === "Admin") {
        window.location.href = "/Admin";
      } else if (data.user.role === "Teacher") {
        window.location.href = "/Teacher";
      } else if (data.user.role === "Student") {
        window.location.href = "/Reading";
      }
    } else {
      setError(data.error || "Login failed");
    }
  } catch (err) {
    console.error("Login error:", err);
    setError("Cannot connect to server.");
  } finally {
    setLoading(false);
  }
}

  return (
    <div className="login-container">
     
     
     <div className="school-header">
         <img  src={schoolLogo}
  alt="School Logo"
  className="school-logo"/>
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
          />

          <label className="word">Password</label>
          <input
            type="password"
            placeholder="Enter password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            disabled={loading}
          />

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
                Don't have an account?{' '}
                <a href="#" 
          onClick={(e) => {
            e.preventDefault();
            onGoToRegister(); 
          }}
                >
                  Register here
                </a>
              </p>

          <button type="submit" className="login-button" disabled={loading}>
            {loading ? "Logging in..." : "Login"}
          </button>

        </form>

      </div>
    </div>
  );
}

export default Login;