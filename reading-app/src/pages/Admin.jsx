import React, { useState, useEffect } from "react";
import "../style/Admin.css";
import Header from "../components/Header";


import {
  Users,
  CirclePlus,
  RefreshCcw,
  Eye,
  UserRoundGroup,
  ShieldUser,
  Presentation,
  GraduationCap,
  Shield,
  Monitor,
  Trash2,
  X,
  Save,
} from "lucide-react";

const API_URL = import.meta.env.VITE_API_URL;

function ModalView({ isOpen, onClose, children }) {
  if (!isOpen) return null;

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal-box" onClick={(e) => e.stopPropagation()}>
        {children}
      </div>
    </div>
  );
}

function ModalView1({ isOpen, onClose, children }) {
  if (!isOpen) return null;

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="add-box" onClick={(e) => e.stopPropagation()}>
        {children}
      </div>
    </div>
  );
}

const AdminDashboard = ({ user, token, onLogout, onSessionExpired }) => {
  const [name, setName] = useState("");
  const [fullName, setFullName] = useState("");
  const [password, setPassword] = useState("");
  const [role, setRole] = useState("");

  const [users, setUsers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [registerLoading, setRegisterLoading] = useState(false);
  const [error, setError] = useState("");

  const [isOpen, setIsOpen] = useState(false);
  const [selectedUser, setSelectedUser] = useState(null);
  const [isAddOpen, setIsAddOpen] = useState(false);

  const [search, setSearch] = useState("");
  const [filterRole, setFilterRole] = useState("All");
  const [filterSection, setFilterSection] = useState("All");
  const [cleanupLoading, setCleanupLoading] = useState(false);

  const [editUsername, setEditUsername] = useState("");
  const [editFullName, setEditFullName] = useState("");
  const [editPassword, setEditPassword] = useState("");
  const [showEditPassword, setShowEditPassword] = useState(false);
  const [editSaving, setEditSaving] = useState(false);
  const [editError, setEditError] = useState("");
  

  const [showPassword, setShowPassword] = useState(false);



  useEffect(() => {
    fetchUsers();
  }, []);


// ================= FETCH USERS =================
const fetchUsers = async () => {
  try {
    setLoading(true);
    setError("");

    const response = await fetch(`${API_URL}/api/users`, {
      headers: { Authorization: `Bearer ${token}` },
      cache: "no-store",
    });

    // Invalid or expired login token: return to Login.
    if (response.status === 401) {
      onSessionExpired?.();
      return;
    }

    const data = await response.json();

    if (!response.ok) {
      throw new Error(data.error || "Failed to load users");
    }

    if (!Array.isArray(data)) {
      throw new Error("Invalid response received from server");
    }

    setUsers(data);
  } catch (error) {
    console.error("Error fetching users:", error);
    setError(error.message || "Failed to load users");
  } finally {
    setLoading(false);
  }
};


  // ================= SECTIONS =================
  const sections = [
    ...new Set(
      users
        .map((user) => user.section?.trim())
        .filter((section) => section)
    ),
  ].sort();

 // ================= VIEW USER =================
const handleViewUser = (userToView) => {
  setSelectedUser(userToView);
  setEditUsername(userToView.user || "");
  setEditFullName(userToView.full_name || "");
  setEditPassword("");
  setShowEditPassword(false);
  setEditError("");
  setIsOpen(true);
};

// ================= SAVE USER CHANGES =================
const handleSaveUser = async (event) => {
  event.preventDefault();

  if (!selectedUser) return;

  const userId = selectedUser.user_id || selectedUser.id;
  const username = editUsername.trim();
  const fullNameValue = editFullName.trim().toUpperCase();

  if (!username || !fullNameValue) {
    setEditError("Username and full name are required.");
    return;
  }

  setEditSaving(true);
  setEditError("");

  try {
    const response = await fetch(`${API_URL}/api/users/${userId}`, {
      method: "PUT",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        user: username,
        full_name: fullNameValue,
        password: editPassword, // blank keeps the current password
      }),
    });

    if (response.status === 401) {
      onSessionExpired?.();
      return;
    }

    const data = await response.json();

    if (!response.ok) {
      throw new Error(data.error || "Failed to update user");
    }

    setIsOpen(false);
    setSelectedUser(null);
    setEditPassword("");

    await fetchUsers();

    alert("User updated successfully!");
  } catch (error) {
    console.error("Edit user error:", error);
    setEditError(error.message || "Cannot connect to server");
  } finally {
    setEditSaving(false);
  }
};

  // ================= DELETE USER =================
  const handleDeleteUser = async (userId) => {
    const confirmDelete = window.confirm(
      "Are you sure you want to delete this user?"
    );

    if (!confirmDelete) return;

    try {
      const response = await fetch(`${API_URL}/api/users/${userId}`, {
  method: "DELETE",
  headers: { Authorization: `Bearer ${token}` },
});

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.error || "Failed to delete user");
      }

      setIsOpen(false);
      setSelectedUser(null);

      await fetchUsers();

      alert("User deleted successfully!");
    } catch (error) {
      console.error("Delete error:", error);
      alert(error.message || "Cannot connect to server");
    }
  };

  // ================= REGISTER USER =================
  const handleRegister = async (event) => {
    event.preventDefault();

    setError("");

    if (
      !name.trim() ||
      !fullName.trim() ||
      !password.trim() ||
      !role.trim()
    ) {
      setError("Please fill in all fields.");
      return;
    }

    setRegisterLoading(true);

    try {
      const response = await fetch(`${API_URL}/api/register`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
           Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          user: name.trim(),
          full_name: fullName.trim().toUpperCase(),
          password: password,
          role: role,
        }),
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.error || "Registration failed");
      }

      alert("User registered successfully!");

      setName("");
      setFullName("");
      setPassword("");
      setRole("");
      setError("");

      setIsAddOpen(false);

      await fetchUsers();
    } catch (error) {
      console.error("Register error:", error);
      setError(error.message || "Cannot connect to server");
    } finally {
      setRegisterLoading(false);
    }
  };

  // ================= CLOSE ADD USER =================
  const handleCloseAddUser = () => {
    if (registerLoading) return;

    setIsAddOpen(false);
    setName("");
    setFullName("");
    setPassword("");
    setRole("");
    setError("");
  };

  // ================= FILTER USERS =================
  const filteredUsers = users.filter((user) => {
    const searchTerm = search.toLowerCase().trim();

    const matchesSearch =
      (user.user || "").toLowerCase().includes(searchTerm) ||
      (user.full_name || "").toLowerCase().includes(searchTerm);

    const matchesRole =
      filterRole === "All" || user.role === filterRole;

    const matchesSection =
      filterSection === "All" || user.section === filterSection;

    return matchesSearch && matchesRole && matchesSection;
  });


// ================= STUDENTS WITH NO SECTION =================
const studentsWithoutSection = users.filter(
  (u) => u.role === "Student" && !(u.section || "").trim()
);

const handleRemoveStudentsWithoutSection = async () => {
  const targets = studentsWithoutSection;

  if (targets.length === 0) {
    alert("There are no students without a section.");
    return;
  }

  const confirmed = window.confirm(
    `Delete ${targets.length} student(s) who have no section?\n\nThis cannot be undone.`
  );

  if (!confirmed) return;

  setCleanupLoading(true);

  try {
    const results = await Promise.all(
      targets.map(async (student) => {
        try {
          const response = await fetch(
            `${API_URL}/api/users/${student.user_id}`,
            {
              method: "DELETE",
              headers: {
                Authorization: `Bearer ${token}`,
              },
            }
          );

          return {
            student,
            status: response.status,
            success: response.ok,
          };
        } catch {
          return {
            student,
            status: 0,
            success: false,
          };
        }
      })
    );

    if (results.some((r) => r.status === 401)) {
      onSessionExpired?.();
      return;
    }

    const deleted = results.filter((r) => r.success).length;

    const failed = results
      .filter((r) => !r.success)
      .map((r) => r.student.full_name || r.student.user);

    await fetchUsers();

    alert(
      failed.length === 0
        ? `Removed ${deleted} student(s).`
        : `Removed ${deleted} student(s). Could not remove: ${failed.join(", ")}`
    );
  } catch (error) {
    console.error("Student cleanup error:", error);
    alert("An error occurred while removing students.");
  } finally {
    setCleanupLoading(false);
  }
};

  return (
    <>
      <Header title="Admin Dashboard" onLogout={onLogout} />

      <div className="admin-dashboard">
        <div className="dashboard-header">
          <div className="header-left">
            <div className="dashboard-title">
              </div>
              <h1>Admin Dashboard</h1>
            <p className="greetings">
              Welcome back, {user?.name || user?.full_name || "Admin"}!
            </p>
          </div>
        </div>

        {/* ================= STATISTICS ================= */}
        <div className="stats-grid">
          <div className="stat-card">
            <h3>
              <div className="circle-icon1">
                <UserRoundGroup />
              </div>
              Total Users
            </h3>
            <p className="stat-number">{users.length}</p>
          </div>

          <div className="stat-card">
            <h3>
              <div className="circle-icon1">
                <ShieldUser />
              </div>
              Admins
            </h3>
            <p className="stat-number">
              {users.filter((user) => user.role === "Admin").length}
            </p>
          </div>

          <div className="stat-card">
            <h3>
              <div className="circle-icon1">
                <Presentation />
              </div>
              Teachers
            </h3>
            <p className="stat-number">
              {users.filter((user) => user.role === "Teacher").length}
            </p>
          </div>

          <div className="stat-card">
            <h3>
              <div className="circle-icon1">
                <GraduationCap />
              </div>
              Students
            </h3>
            <p className="stat-number">
              {users.filter((user) => user.role === "Student").length}
            </p>
          </div>
        </div>

        {/* ================= USERS ================= */}
        <div className="users-section">
          <div className="section-header">
            <div className="dashboard-title">
              <div className="circle-icon1">
                <Users size={28} className="user-logo-icon" />
              </div>

              <h2>All Users</h2>
            </div>

            <p className="para">
              Manage and view all registered users in the system
            </p>

            <div className="button-group">
                  <button
                className="danger-btn"
                onClick={handleRemoveStudentsWithoutSection}
                disabled={cleanupLoading || loading || studentsWithoutSection.length === 0}
              >
                <Trash2 />
                {cleanupLoading
                  ? "Removing..."
                  : `Remove No-Section Students (${studentsWithoutSection.length})`}
              </button>


              <button
                className="adduser-btn"
                onClick={() => {
                  setError("");
                  setIsAddOpen(true);
                }}
              >
                <CirclePlus /> Add User
              </button>

              <button
                onClick={fetchUsers}
                className="refresh-btn"
                disabled={loading}
              >
                <RefreshCcw /> {loading ? "Loading..." : "Refresh"}
              </button>

              <select
                className="role-filter"
                value={filterRole}
                onChange={(event) => setFilterRole(event.target.value)}
              >
                <option value="All">All Roles</option>
                <option value="Admin">Admins</option>
                <option value="Teacher">Teachers</option>
                <option value="Student">Students</option>
              </select>

              <select
                className="role-filter"
                value={filterSection}
                onChange={(event) => setFilterSection(event.target.value)}
              >
                <option value="All">All Sections</option>

                {sections.map((section) => (
                  <option key={section} value={section}>
                    {section}
                  </option>
                ))}
              </select>
            </div>

            <input
              className="teacher-search"
              type="text"
              placeholder="Search username or full name..."
              value={search}
              onChange={(event) => setSearch(event.target.value)}
            />
          </div>

          {/* ================= USER TABLE ================= */}
          {loading ? (
            <div className="loading">Loading users...</div>
          ) : error && users.length === 0 ? (
            <div className="error-message">{error}</div>
          ) : (
            <div className="table-container">
              <table className="users-table">
                <thead>
                  <tr>
                    <th>ID</th>
                    <th>Username</th>
                    <th>Full Name</th>
                    <th>Role</th>
                    <th>Section</th>
                    <th>Actions</th>
                  </tr>
                </thead>

                <tbody>
                  {filteredUsers.length === 0 ? (
                    <tr>
                      <td colSpan="6" className="no-data">
                        No users match your search or filter.
                      </td>
                    </tr>
                  ) : (
                    filteredUsers.map((user) => (
                      <tr key={user.user_id}>
                        <td>{user.user_id}</td>
                        <td>{user.user}</td>
                        <td>{user.full_name}</td>
                        <td>
                          <span
                            className={`role-badge ${user.role.toLowerCase()}`}
                          >
                            {user.role === "Admin" && <Shield size={16} />}
                            {user.role === "Student" && (
                              <GraduationCap size={16} />
                            )}
                            {user.role === "Teacher" && <Monitor size={16} />}
                            {user.role}
                          </span>
                        </td>
                        <td>{user.section}</td>
                        <td>
                          <button
                            className="view-btn"
                            onClick={() => handleViewUser(user)}
                          >
                            <Eye /> View
                          </button>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          )}
        </div>

            {/* ================= VIEW / EDIT USER MODAL ================= */}
    <ModalView isOpen={isOpen} onClose={() => !editSaving && setIsOpen(false)}>

          <button
            type="button"
            className="close-btn-add-user"
            onClick={() => setIsOpen(false)}
            disabled={editSaving}
          >
            <X size={20}></X>
          </button>
      
      {selectedUser && (
        <form className="modal-view edit-user-form" onSubmit={handleSaveUser}>
          <h2>User Details</h2>

          <div className="edit-user-meta">
            <span>ID: {selectedUser.user_id || selectedUser.id}</span>

            <span className={`role-badge ${selectedUser.role.toLowerCase()}`}>
              {selectedUser.role}
            </span>

            {selectedUser.section && <span>Section: {selectedUser.section}</span>}
          </div>

          <label>
            Full Name
            <input
              type="text"
              value={editFullName}
              onChange={(event) => setEditFullName(event.target.value)}
              disabled={editSaving}
            />
          </label>

          <label>
            Username
            <input
              type="text"
              value={editUsername}
              onChange={(event) => setEditUsername(event.target.value)}
              disabled={editSaving}
            />
          </label>

         <label>
  New Password

  <div className="password-wrapper">
    <input
      type={showEditPassword ? "text" : "password"}
      placeholder="Leave blank to keep the current password"
      autoComplete="new-password"
      value={editPassword}
      onChange={(event) => setEditPassword(event.target.value)}
      disabled={editSaving}
    />

    <span
      className="password-toggle"
      onClick={() => setShowEditPassword((current) => !current)}
      title={showEditPassword ? "Hide password" : "Show password"}
    >
      {showEditPassword ? (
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

          {editError && <div className="error-message">{editError}</div>}

          <div className="edit-user-actions">
            <button type="submit" className="save-btn" disabled={editSaving}>
              <Save size={17} /> {editSaving ? "Saving..." : "Save Changes"}
            </button>

            <button
              type="button"
              className="delete-btn"
              onClick={() =>
                handleDeleteUser(selectedUser.user_id || selectedUser.id)
              }
              disabled={editSaving}
            >
              <Trash2 size={17} /> Delete User
            </button>
          </div>
        </form>
      )}
    </ModalView>

        {/* ================= ADD USER MODAL ================= */}
        <ModalView1
          isOpen={isAddOpen}
          onClose={handleCloseAddUser}
        >
          <button
            className="close-btn-add-user"
            onClick={handleCloseAddUser}
          >
            <X size={20}></X>
          </button>

          <div className="register-box">
            <h2>Add User</h2>

            {error && <div className="error-message">{error}</div>}

            <form onSubmit={handleRegister}>
              <label>
                Username:
                <input
                  type="text"
                  placeholder="Username"
                  value={name}
                  onChange={(event) => setName(event.target.value)}
                  disabled={registerLoading}
                  maxLength={20}
                />
              </label>

              <label>
                Full Name:
                <input
                  type="text"
                  placeholder="Full Name"
                  value={fullName}
                  onChange={(event) => setFullName(event.target.value)}
                  disabled={registerLoading}
                  maxLength={50}
                />
              </label>

              <label className="register-password-label">
                  Password:

                  <div className="password-wrapper">
                    <input
                      type={showPassword ? "text" : "password"}
                      placeholder="Password"
                      value={password}
                      onChange={(event) => setPassword(event.target.value)}
                      disabled={registerLoading}
                      maxLength={20}
                    />

                    <span
                      className="password-toggle"
                      onClick={() => setShowPassword((prev) => !prev)}
                      title={showPassword ? "Hide password" : "Show password"}
                    >
                      {showPassword ? (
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

              <label className="word">Roles</label>

              <select
                className="role"
                value={role}
                onChange={(event) => setRole(event.target.value)}
                disabled={registerLoading}
              >
                <option value="">Select Role</option>
                <option value="Teacher">Teacher</option>
                <option value="Student">Student</option>
                <option value="Admin">Admin</option>
              </select>

              <button
                className="submit_btn"
                type="submit"
                disabled={registerLoading}
              >
                {registerLoading ? "Registering..." : "Submit"}
              </button>
            </form>
          </div>
        </ModalView1>
           </div>

      {/* ================= CLEANUP LOADING MODAL ================= */}
      {cleanupLoading && (
        <div className="cleanup-loading-overlay">
          <div
            className="cleanup-loading-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="cleanup-loading-title"
          >
            <div className="cleanup-loading-spinner" />

            <h2 id="cleanup-loading-title">
              Removing Students
            </h2>

            <p>
              Removing students without an assigned section.
              Please wait while the system processes the request.
            </p>

            <span>
              Please do not interact with the system.
            </span>
          </div>
        </div>
      )}
    </>
  );
};

export default AdminDashboard;