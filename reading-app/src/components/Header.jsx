import React from "react";
import { LogOut } from "lucide-react";
import "./Header.css";

function Header({ title = "Dashboard", onLogout }) {
  return (
  <header className="shared-header">
  <div className="shared-brand">
    <img
      src="/src/assets/School_Logo_cropped.png"
      alt="School Logo"
      className="shared-logo"
    />

    <div>
      <h1>{title}</h1>
      <p>Medroso-Mendoza National High School</p>
    </div>
  </div>

  <button className="shared-logout" onClick={onLogout}>
    <LogOut size={15} />
    Logout
  </button>
</header>
  );
}

export default Header;