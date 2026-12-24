import React, { useState, useEffect, useRef } from "react";

import "../style/Teacher.css";
import "../style/TeacherAssessments.css";
import Header from "../components/Header";
import {
  Plus,
  PenLine,
  Eye,
  UserRoundArrowLeft,
  Trash2
} from "lucide-react";

// The database sends times in UTC, sometimes without a timezone marker.
// Treat them as UTC so they convert correctly to local time.
const parseDate = (value) => {
  if (!value) return null;

  const text = String(value);
  const hasZone = /(Z|[+-]\d{2}:?\d{2})$/.test(text);

  return new Date(hasZone ? text : `${text}Z`);
};

const formatDateTime = (value) => {
  const when = parseDate(value);

  return when
    ? `${when.toLocaleDateString()} ${when.toLocaleTimeString([], {
        hour: "2-digit",
        minute: "2-digit",
      })}`
    : "—";
};

function Teacher({ user, token, onLogout }) {
  const API_URL = (
    import.meta.env.VITE_API_URL || "http://localhost:5000"
  ).replace(/\/$/, "");

  // Attach the signed login token to protected API requests.
  const apiFetch = (url, options = {}) => {
    const headers = {
      ...(options.headers || {}),
      Authorization: `Bearer ${token}`,
    };
    return fetch(url, { ...options, headers });
  };

  const teacherId = user?.user_id ?? user?.id;

  const [search, setSearch] = useState("");
  const [selectedStudent, setSelectedStudent] = useState(null);
  const [students, setStudents] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [removingAll, setRemovingAll] = useState(false);

  // Assessment management states
  const [assessments, setAssessments] = useState([]);
  const [showAddAssessment, setShowAddAssessment] = useState(false);
  const [showAssessmentsModal, setShowAssessmentsModal] = useState(false);
  const [viewingAssessment, setViewingAssessment] = useState(null);
  const [editingAssessment, setEditingAssessment] = useState(null);
  const [showAssignAssessment, setShowAssignAssessment] = useState(false);
  const [assessmentTitle, setAssessmentTitle] = useState("");
  const [assessmentParagraph, setAssessmentParagraph] = useState("");
  const [selectedAssessmentId, setSelectedAssessmentId] = useState("");
  const [assigningStudent, setAssigningStudent] = useState(null);
  const [assessmentError, setAssessmentError] = useState("");
  const [assessmentSaving, setAssessmentSaving] = useState(false);

  // Section states
  const [section, setSection] = useState("");
  const [sectionInput, setSectionInput] = useState("");
  const [sectionModalOpen, setSectionModalOpen] = useState(false);
  const [sectionLoading, setSectionLoading] = useState(true);
  const [sectionSaving, setSectionSaving] = useState(false);
  const [sectionError, setSectionError] = useState("");

  const [showAssessmentHistory, setShowAssessmentHistory] = useState(false);
  const [assessmentHistory, setAssessmentHistory] = useState([]);
  const [assessmentHistoryLoading, setAssessmentHistoryLoading] = useState(false);
  const [assessmentHistoryError, setAssessmentHistoryError] = useState("");
  const [gradingId, setGradingId] = useState(null);
  const [gradeInput, setGradeInput] = useState("");
  const [gradeTotalInput, setGradeTotalInput] = useState("10");
  const [gradeSaving, setGradeSaving] = useState(false);
  const [gradeError, setGradeError] = useState("");

  const historyRef = useRef(null);
  const [scrollTick, setScrollTick] = useState(0);

    // Latest assessment finish time for each student
  const [assessmentDoneAt, setAssessmentDoneAt] = useState({});

  const seenKey = `seenDots-${teacherId}`;
  const [seen, setSeen] = useState(() => {
    try {
      return JSON.parse(localStorage.getItem(seenKey)) || {};
    } catch {
      return {};
    }
  });

  const markSeen = (entries) => {
    setSeen((current) => {
      const next = { ...current, ...entries };
      localStorage.setItem(seenKey, JSON.stringify(next));
      return next;
    });
  };

  const [, setClock] = useState(0);
  const studentIds = students.map((student) => student.id).join(",");

  const getLatestFinish = (items) =>
    items
      .filter((item) => item.status === "Completed" && item.completed_at)
      .map((item) => item.completed_at)
      .sort((a, b) => parseDate(b) - parseDate(a))[0] || null;

  // Re-check every minute so the dots disappear after midnight
  useEffect(() => {
    const timer = setInterval(() => setClock((n) => n + 1), 60000);
    return () => clearInterval(timer);
  }, []);

  // Check each student's finished assessments
  useEffect(() => {
    if (!teacherId || !studentIds) return;
    let cancelled = false;

    async function checkAssessments() {
      await Promise.allSettled(
        studentIds.split(",").map(async (id) => {
          const response = await apiFetch(
            `${API_URL}/api/teachers/${teacherId}/students/${id}/assessment-history`
          );
          if (!response.ok) return;

          const data = await response.json();

          if (!cancelled && Array.isArray(data)) {
            setAssessmentDoneAt((current) => ({
              ...current,
              [id]: getLatestFinish(data),
            }));
          }
        })
      );
    }

    checkAssessments();
    const timer = setInterval(checkAssessments, 5 * 60000);

    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [API_URL, teacherId, studentIds]);

  // Fetch the teacher's section.
  useEffect(() => {
    if (!teacherId || user?.role !== "Teacher") {
      setSectionLoading(false);
      return;
    }

    const controller = new AbortController();

    async function fetchSection() {
      setSectionLoading(true);
      setSectionError("");

      try {
        const response = await apiFetch(
          `${API_URL}/api/teachers/${teacherId}/section`,
          { signal: controller.signal },
        );

        if (!response.ok) {
          throw new Error("Failed to load your section.");
        }

        const data = await response.json();
        const savedSection = data.section || "";

        setSection(savedSection);
        setSectionInput(savedSection);

        // Require the teacher to set a section if none exists.
        if (!savedSection.trim()) {
          setSectionModalOpen(true);
        }
      } catch (err) {
        if (err.name !== "AbortError") {
          console.error("Error fetching teacher section:", err);
          setSectionError(err.message || "Unable to load your section.");
        }
      } finally {
        if (!controller.signal.aborted) {
          setSectionLoading(false);
        }
      }
    }

    fetchSection();

    return () => controller.abort();
  }, [API_URL, teacherId, user?.role]);

  // Fetch only students assigned to this teacher.
  useEffect(() => {
    if (!teacherId || user?.role !== "Teacher") {
      setStudents([]);
      setLoading(false);
      return;
    }

    const controller = new AbortController();

    async function fetchStudents() {
      setLoading(true);
      setError("");

      try {
        const response = await apiFetch(
          `${API_URL}/api/teachers/${teacherId}/students`,
          { signal: controller.signal },
        );

        if (!response.ok) {
          throw new Error("Failed to load your students.");
        }

        const data = await response.json();

        if (!Array.isArray(data)) {
          throw new Error("Invalid student data received.");
        }

          const formattedStudents = data.map((student) => {
          // One row per finished quiz: difficulty + score together
          const quizHistory = Array.isArray(student.quiz_history)
            ? student.quiz_history.map((quiz) => {
                const when = parseDate(quiz.created_at);

                return {
                  id: `quiz-${quiz.attempt_id}`,
                  difficulty: quiz.difficulty,
                  score: quiz.score,
                  total_questions: quiz.total_questions || 10,
                  created_at: quiz.created_at,
                  date: when ? when.toLocaleDateString() : "—",
                  time: when
                    ? when.toLocaleTimeString([], {
                        hour: "2-digit",
                        minute: "2-digit",
                      })
                    : "—",
                };
              })
            : [];

          quizHistory.sort(
            (a, b) => parseDate(b.created_at) - parseDate(a.created_at)
          );

          return {
            id: student.user_id,
            name: student.full_name || "Unnamed Student",
            section: student.section || "Not specified",
            history: quizHistory,
            practiceCount: quizHistory.length,
          };
        });

        setStudents(formattedStudents);
      } catch (err) {
        if (err.name !== "AbortError") {
          console.error("Error fetching students:", err);
          setError(err.message || "Unable to load students.");
        }
      } finally {
        if (!controller.signal.aborted) {
          setLoading(false);
        }
      }
    }

    fetchStudents();
    

    return () => controller.abort();
  }, [API_URL, teacherId, user?.role]);

  // Load assessments created by this teacher.
  useEffect(() => {
    if (!teacherId || user?.role !== "Teacher") return;

    const controller = new AbortController();

    async function fetchAssessments() {
      try {
        const response = await apiFetch(
          `${API_URL}/api/teachers/${teacherId}/assessments`,
          { signal: controller.signal },
        );

        const data = await response.json();

        if (!response.ok) {
          throw new Error(data.message || "Failed to load assessments.");
        }

        setAssessments(Array.isArray(data) ? data : []);
      } catch (err) {
        if (err.name !== "AbortError") {
          console.error("Fetch assessments error:", err);
          setAssessmentError(err.message || "Failed to load assessments.");
        }
      }
    }

    fetchAssessments();

    return () => controller.abort();
  }, [API_URL, teacherId, user?.role]);

  const handleCreateAssessment = async (event) => {
    event.preventDefault();

    const title = assessmentTitle.trim();
    const paragraph = assessmentParagraph.trim();

    if (!title || !paragraph) {
      setAssessmentError("Please enter both a title and a paragraph.");
      return;
    }

    try {
      setAssessmentSaving(true);
      setAssessmentError("");

      const response = await apiFetch(
        editingAssessment
          ? `${API_URL}/api/teachers/${teacherId}/assessments/${editingAssessment.assessment_id}`
          : `${API_URL}/api/teachers/${teacherId}/assessments`,
        {
          method: editingAssessment ? "PUT" : "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ title, paragraph }),
        },
      );

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.message || "Failed to save assessment.");
      }

      if (editingAssessment) {
        setAssessments((current) =>
          current.map((item) =>
            item.assessment_id === editingAssessment.assessment_id
              ? data.assessment
              : item
          )
        );

        setViewingAssessment(data.assessment);
      } else {
        setAssessments((current) => [data.assessment, ...current]);
      }

      setAssessmentTitle("");
      setAssessmentParagraph("");
      setEditingAssessment(null);
      setShowAddAssessment(false);
    } catch (err) {
      console.error("Create assessment error:", err);
      setAssessmentError(err.message || "Failed to create assessment.");
    } finally {
      setAssessmentSaving(false);
    }
  };

  const handleEditAssessment = (assessment) => {
    setEditingAssessment(assessment);
    setAssessmentTitle(assessment.title);
    setAssessmentParagraph(assessment.paragraph);
    setAssessmentError("");
    setShowAssessmentsModal(false);
    setShowAddAssessment(true);
  };

  const handleDeleteAssessment = async (assessment) => {
    const confirmed = window.confirm(
      `Delete assessment "${assessment.title}"?`
    );

    if (!confirmed) return;

    try {
      setAssessmentSaving(true);

      const response = await apiFetch(
        `${API_URL}/api/teachers/${teacherId}/assessments/${assessment.assessment_id}`,
        { method: "DELETE" }
      );

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.message || "Failed to delete assessment.");
      }

      setAssessments((current) =>
        current.filter(
          (item) => item.assessment_id !== assessment.assessment_id
        )
      );

      if (viewingAssessment?.assessment_id === assessment.assessment_id) {
        setViewingAssessment(null);
      }
    } catch (err) {
      console.error("Delete assessment error:", err);
      alert(err.message || "Failed to delete assessment.");
    } finally {
      setAssessmentSaving(false);
    }
  };

  const openAssignAssessment = (student) => {
    setAssigningStudent(student);
    setSelectedAssessmentId("");
    setAssessmentError("");
    setShowAssignAssessment(true);
  };

  const handleAssignAssessment = async (event) => {
    event.preventDefault();

    if (!assigningStudent || !selectedAssessmentId) {
      setAssessmentError("Please choose an assessment.");
      return;
    }

    try {
      setAssessmentSaving(true);
      setAssessmentError("");

      const response = await apiFetch(
        `${API_URL}/api/students/${assigningStudent.id}/assessments`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            teacher_id: teacherId,
            assessment_id: Number(selectedAssessmentId),
          }),
        },
      );

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.message || "Failed to assign assessment.");
      }

      setShowAssignAssessment(false);
      setAssigningStudent(null);
      setSelectedAssessmentId("");
      alert("Assessment assigned successfully.");
    } catch (err) {
      console.error("Assign assessment error:", err);
      setAssessmentError(err.message || "Failed to assign assessment.");
    } finally {
      setAssessmentSaving(false);
    }
  };

  // Search students by name.
  const filteredStudents = students.filter((student) =>
    student.name.toLowerCase().includes(search.toLowerCase()),
  );

// True if a date is today (uses the teacher's local time)
const isToday = (dateString) => {
  const when = parseDate(dateString);
  if (!when) return false;
  return when.toDateString() === new Date().toDateString();
};

// Finished quizzes of all time, across the teacher's current students
const totalPractices = students.reduce(
  (total, student) => total + student.history.length,
  0,
);

// Students who finished at least one quiz today
const practicedToday = students.filter((student) =>
  student.history.some((item) => isToday(item.created_at)),
).length;

// Scroll to the history panel whenever "View History" is clicked
useEffect(() => {
  if (scrollTick > 0 && historyRef.current) {
    historyRef.current.scrollIntoView({ behavior: "smooth", block: "start" });
  }
}, [scrollTick]);

const isNew = (time, key) => isToday(time) && seen[key] !== time;

const openStudentHistory = (student) => {
  markSeen({
    [`practice-${student.id}`]: student.history[0]?.created_at,
    [`done-${student.id}`]: assessmentDoneAt[student.id],
  });
  setSelectedStudent(student);
  setScrollTick((tick) => tick + 1);
};

  const handleLogout = () => {
    if (onLogout) {
      onLogout();
    }
  };

  // Open the section editor.
  const handleEditSection = () => {
    setSectionInput(section);
    setSectionError("");
    setSectionModalOpen(true);
  };

  // Save the teacher's section and update the assigned students.
  const handleSaveSection = async (event) => {
    event.preventDefault();

    const newSection = sectionInput.trim();

    if (!newSection) {
      setSectionError("Please enter a section.");
      return;
    }

    setSectionSaving(true);
    setSectionError("");

    try {
      const response = await apiFetch(
        `${API_URL}/api/teachers/${teacherId}/section`,
        {
          method: "PUT",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ section: newSection }),
        },
      );

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.message || "Failed to save your section.");
      }

      setSection(newSection);

      // Update the displayed section for all assigned students.
      setStudents((currentStudents) =>
        currentStudents.map((student) => ({
          ...student,
          section: newSection,
        })),
      );

      // Keep the selected student's history heading up to date.
      setSelectedStudent((currentStudent) =>
        currentStudent
          ? { ...currentStudent, section: newSection }
          : null,
      );

      setSectionModalOpen(false);
    } catch (err) {
      console.error("Save section error:", err);
      setSectionError(err.message || "Unable to save your section.");
    } finally {
      setSectionSaving(false);
    }
  };

  const handleRemoveStudent = async (studentId) => {  
    const confirmed = window.confirm(
      "Are you sure you want to remove this student from your assigned students?",
    );

    if (!confirmed) return;

    try {
      const response = await apiFetch(
        `${API_URL}/api/teachers/${teacherId}/students/${studentId}`,
        {
          method: "DELETE",
        },
      );

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.message || "Failed to remove student.");
      }

      setStudents((currentStudents) =>
        currentStudents.filter((student) => student.id !== studentId),
      );

      if (selectedStudent?.id === studentId) {
        setSelectedStudent(null);
      }

      alert("Student successfully unassigned.");
    } catch (err) {
      console.error("Remove student error:", err);
      alert(err.message || "Failed to remove student.");
    }
  };

  const handleRemoveAllStudents = async () => {
  if (students.length === 0) return;

  const confirmed = window.confirm(
    `Remove all ${students.length} student(s) from your assigned students?\n\nThey will be unassigned from your section.`,
  );

  if (!confirmed) return;

  setRemovingAll(true);

  const results = await Promise.allSettled(
    students.map(async (student) => {
      const response = await apiFetch(
        `${API_URL}/api/teachers/${teacherId}/students/${student.id}`,
        { method: "DELETE" },
      );

      if (!response.ok) throw new Error("Failed to remove student.");

      return student.id;
    }),
  );

  const removedIds = results
    .filter((result) => result.status === "fulfilled")
    .map((result) => result.value);

  const failedCount = results.length - removedIds.length;

  setStudents((current) =>
    current.filter((student) => !removedIds.includes(student.id)),
  );

  setSelectedStudent((current) =>
    current && removedIds.includes(current.id) ? null : current,
  );

  setRemovingAll(false);

  alert(
    failedCount === 0
      ? `Removed ${removedIds.length} student(s).`
      : `Removed ${removedIds.length} student(s). ${failedCount} could not be removed, so please try again.`,
  );
};

// Open the student's assessment history
const openAssessmentHistory = async () => {
  if (!selectedStudent) return;

  setShowAssessmentHistory(true);
  setAssessmentHistory([]);
  setAssessmentHistoryError("");
  setGradingId(null);
  setGradeError("");
  setAssessmentHistoryLoading(true);

  try {
    const response = await apiFetch(
      `${API_URL}/api/teachers/${teacherId}/students/${selectedStudent.id}/assessment-history`
    );

    const data = await response.json();

    if (!response.ok) {
      throw new Error(data.message || "Failed to load assessment history.");
    }

    setAssessmentHistory(Array.isArray(data) ? data : []);
  } catch (err) {
    console.error("Assessment history error:", err);
    setAssessmentHistoryError(
      err.message || "Failed to load assessment history."
    );
  } finally {
    setAssessmentHistoryLoading(false);
  }
};

// Start entering or editing a grade
const startGrading = (item) => {
  setGradingId(item.assignment_id);
  setGradeInput(
    item.grade !== null && item.grade !== undefined
      ? String(Number(item.grade))
      : ""
  );
  setGradeTotalInput(
    item.grade_total !== null && item.grade_total !== undefined
      ? String(Number(item.grade_total))
      : "10"
  );
  setGradeError("");
};

const handleSaveGrade = async (assignmentId) => {
  const grade = Number(gradeInput);
  const total = Number(gradeTotalInput);

  if (gradeInput.trim() === "" || gradeTotalInput.trim() === "") {
    setGradeError("Enter both the score and the total.");
    return;
  }

  if (!Number.isFinite(grade) || !Number.isFinite(total) || total <= 0) {
    setGradeError("Enter valid numbers (the total must be above 0).");
    return;
  }

  if (grade < 0 || grade > total) {
    setGradeError("The score must be between 0 and the total.");
    return;
  }

  try {
    setGradeSaving(true);
    setGradeError("");

    const response = await apiFetch(
      `${API_URL}/api/teachers/${teacherId}/student-assessments/${assignmentId}/grade`,
      {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ grade, grade_total: total }),
      }
    );

    const data = await response.json();

    if (!response.ok) {
      throw new Error(data.message || "Failed to save the grade.");
    }

    setAssessmentHistory((current) =>
      current.map((item) =>
        item.assignment_id === assignmentId
          ? {
              ...item,
              grade: data.assignment.grade,
              grade_total: data.assignment.grade_total,
              graded_at: data.assignment.graded_at,
            }
          : item
      )
    );

    setGradingId(null);
  } catch (err) {
    console.error("Save grade error:", err);
    setGradeError(err.message || "Failed to save the grade.");
  } finally {
    setGradeSaving(false);
  }
};

 const handleDeleteAllHistory = async (studentId) => {
  const confirmed = window.confirm(
    "Are you sure you want to delete ALL history of this student, including reading practice, quiz attempts, and assessment history? This action cannot be undone."
  );

  if (!confirmed) return;

  try {
    const response = await apiFetch(
      `${API_URL}/api/teachers/${teacherId}/students/${studentId}/history`,
      {
        method: "DELETE",
      }
    );

    const data = await response.json();

    if (!response.ok) {
      throw new Error(data.message || "Failed to delete student history.");
    }

    // Clear reading history in the student list
    setStudents((currentStudents) =>
      currentStudents.map((student) =>
        student.id === studentId
          ? { ...student, history: [], practiceCount: 0 }
          : student
      )
    );

    setSelectedStudent((currentStudent) =>
      currentStudent && currentStudent.id === studentId
        ? { ...currentStudent, history: [], practiceCount: 0 }
        : currentStudent
    );

    // Clear assessment history currently displayed
    setAssessmentHistory([]);
    setAssessmentDoneAt((current) => ({ ...current, [studentId]: null }));

    alert("All reading, quiz, and assessment history deleted successfully.");
  } catch (error) {
    console.error("Delete all history error:", error);
    alert(error.message || "Failed to delete student history.");
  }
};

  return (
    <div className="teacher-page">
      <Header
        title="Teacher Dashboard"
        onLogout={handleLogout}
      />

      <main className="teacher-content">
        <section className="teacher-welcome">
          <h2>
            Welcome,{" "}
            {user?.full_name || user?.first_name || user?.name || "Teacher"}!
          </h2>

          <p>Monitor your students' reading practice and progress.</p>

          {/* New section information and button */}
          <div className="teacher-section-controls">
            <p>
              Section:{" "}
              <strong>
                {sectionLoading ? "Loading..." : section || "Not set"}
              </strong>
            </p>

            <button 
              type="button"
              className="teacher-section-button"
              onClick={() => {
                setAssessmentError("");
                setEditingAssessment(null);
                setAssessmentTitle("");
                setAssessmentParagraph("");
                setShowAddAssessment(true);
              }}
            >
             <Plus size={15}></Plus> Add Assessment
            </button>

            <button
              type="button"
              className="teacher-section-button"
              onClick={() => {
                setViewingAssessment(null);
                setShowAssessmentsModal(true);
              }}
            >
            <Eye size={15}></Eye>  View Assessments
            </button>

            <button
              type="button"
              className="teacher-section-button"
              onClick={handleEditSection}
              disabled={sectionLoading}
            >
             <PenLine size={15}></PenLine> Edit Section
            </button>

          <button
            type="button"
            className="teacher-remove-button teacher-remove-all"
            onClick={handleRemoveAllStudents}
            disabled={removingAll || loading || students.length === 0}
          >
            <Trash2 size={15}></Trash2>{removingAll ? "Removing..." : `Remove All Students (${students.length})`}
          </button>
          </div>

          {sectionError && !sectionModalOpen && (
            <p className="teacher-section-error">{sectionError}</p>
          )}
        </section>

        {/* Dashboard statistics */}
        <section className="teacher-stats">
          <div className="teacher-stat-card">
            <h3>Total Students</h3>
            <p>{students.length}</p>
          </div>

          <div className="teacher-stat-card">
            <h3>Students Practiced Today</h3>
            <p>{practicedToday} / {students.length}</p>
          </div>

          <div className="teacher-stat-card">
            <h3>Total Practices</h3>
            <p>{totalPractices}</p>
          </div>
        </section>

        {/* Assigned student list */}
        <section className="teacher-card">
          <h2>My Students</h2>

          <p className="teacher-description">
            Select a student to view their reading practice history.
          </p>
        
          

          <input
            className="teacher-search"
            type="text"
            placeholder="Search student name..."
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />

          <div className="teacher-table-wrapper">
            <table className="teacher-table">
              <thead>
                <tr>
                  <th>Student Name</th>
                  <th>Section</th>
                  <th>Total Practices</th>
                  <th>Action</th>
                  <th>Assessment</th>
                  <th>Remove</th>
                </tr>
              </thead>

              <tbody>
                {loading ? (
                  <tr>
                    <td colSpan="6" className="teacher-empty">
                      Loading students...
                    </td>
                  </tr>
                ) : error ? (
                  <tr>
                    <td colSpan="6" className="teacher-empty">
                      {error}
                    </td>
                  </tr>
                ) : filteredStudents.length === 0 ? (
                  <tr>
                    <td colSpan="6" className="teacher-empty">
                      {search
                        ? "No students match your search."
                        : "No students assigned to you yet."}
                    </td>
                  </tr>
                ) : (
                  filteredStudents.map((student) => (
                    <tr key={student.id}>
                      <td>{student.name}</td>
                      <td>{student.section}</td>
                      <td>{student.practiceCount}</td>

                      <td>
    <button
  className="teacher-view-button has-dot"
  onClick={() => openStudentHistory(student)}
>
  <Eye size={15}></Eye> View History
  {(isNew(student.history[0]?.created_at, `practice-${student.id}`) ||
    isNew(assessmentDoneAt[student.id], `done-${student.id}`)) && (
    <span className="notif-dot" title="New activity today" />
  )}
</button>
                      </td>

                      <td>
                        <button
                          className="teacher-view-button"
                          onClick={() => openAssignAssessment(student)}
                        >
                          <UserRoundArrowLeft size={15}></UserRoundArrowLeft> Assign Assessment
                        </button>
                      </td>

                      <td>
                        <button
                          className="teacher-remove-button"
                          onClick={() => handleRemoveStudent(student.id)}
                        >
                          <Trash2 size={15}></Trash2> Remove Student
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>

        {/* Selected student's reading history */}
        {selectedStudent && (
          <section className="teacher-card teacher-history" ref={historyRef}>
            <div className="teacher-history-heading">
              <div>
                <h2>Reading &amp; Quiz History</h2>
                <p>
                  {selectedStudent.name} — {selectedStudent.section}
                </p>
              </div>

           <button
              className="teacher-view-button has-dot"
              onClick={() => {
                markSeen({
                  [`review-${selectedStudent.id}`]: assessmentDoneAt[selectedStudent.id],
                });
                openAssessmentHistory();
              }}
            >
              <Eye></Eye> View Assessment History
              {isNew(assessmentDoneAt[selectedStudent.id], `review-${selectedStudent.id}`) && (
                <span className="notif-dot" title="Assessment finished today" />
              )}
            </button>

              <button
                className="teacher-clear-history-button"
                onClick={() => handleDeleteAllHistory(selectedStudent.id)}
                 disabled={
                      selectedStudent.history.length === 0 &&
                      selectedStudent.practiceCount === 0 &&
                      assessmentHistory.length === 0
                    }
              >
               <Trash2 size={15}></Trash2> Delete All History
              </button>

              <button
                className="teacher-back-button"
                onClick={() => setSelectedStudent(null)}
              >
                Close
              </button>
            </div>

            <div className="teacher-table-wrapper">
              <table className="teacher-table">
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Time</th>
                  <th>Difficulty</th>
                  <th>Score</th>
                </tr>
              </thead>

              <tbody>
                {selectedStudent.history.length === 0 ? (
                  <tr>
                    <td colSpan="4" className="teacher-empty">
                      No completed quizzes yet.
                    </td>
                  </tr>
                ) : (
                  selectedStudent.history.map((practice) => (
                    <tr key={practice.id}>
                      <td>{practice.date}</td>
                      <td>{practice.time}</td>
                      <td>{practice.difficulty}</td>
                      <td>
                        {practice.score}/{practice.total_questions}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
            </div>
          </section>
        )}
      </main>

      {/* Section setup/edit modal */}
      {showAssessmentsModal && (
        <div
          className="teacher-section-overlay"
          onClick={() => {
            setShowAssessmentsModal(false);
            setViewingAssessment(null);
          }}
        >
          <div
            className="teacher-section-modal"
            role="dialog"
            aria-modal="true"
            onClick={(event) => event.stopPropagation()}
          >
            <h2>My Assessments</h2>

            {assessments.length === 0 ? (
              <p>You haven't created any assessments yet.</p>
            ) : (
              <div className="teacher-assessment-list">
                {assessments.map((assessment) => (
                  <div
                    key={assessment.assessment_id}
                    className="teacher-assessment-item"
                  >
                    <button
                      type="button"
                      className="teacher-view-button"
                      onClick={() => setViewingAssessment(assessment)}
                    >
                      {assessment.title}
                    </button>

                    <button
                      type="button"
                      className="teacher-view-button"
                      onClick={() => handleEditAssessment(assessment)}
                    >
                      Edit
                    </button>

                    <button
                      type="button"
                      className="teacher-remove-button"
                      onClick={() => handleDeleteAssessment(assessment)}
                      disabled={assessmentSaving}
                    >
                      Delete
                    </button>
                  </div>
                ))}
              </div>
            )}

            {viewingAssessment && (
              <div className="teacher-assessment-preview">
                <h3>{viewingAssessment.title}</h3>
                <p>{viewingAssessment.paragraph}</p>
              </div>
            )}

            <div className="teacher-section-modal-actions">
              <button
                type="button"
                className="teacher-section-cancel"
                onClick={() => {
                  setShowAssessmentsModal(false);
                  setViewingAssessment(null);
                }}
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {showAddAssessment && (
        <div
          className="teacher-section-overlay"
          onClick={() => !assessmentSaving && setShowAddAssessment(false)}
        >
          <div
            className="teacher-section-modal"
            role="dialog"
            aria-modal="true"
            onClick={(event) => event.stopPropagation()}
          >
            <h2>{editingAssessment ? "Edit Assessment" : "Add Assessment"}</h2>

            <form onSubmit={handleCreateAssessment}>
              <label htmlFor="assessment-title">Assessment Title</label>

              <input
                id="assessment-title"
                type="text"
                value={assessmentTitle}
                onChange={(event) => setAssessmentTitle(event.target.value)}
                placeholder="Enter assessment title"
                maxLength={255}
                required
              />

              <label htmlFor="assessment-paragraph">Paragraph</label>

              <textarea
                id="assessment-paragraph"
                value={assessmentParagraph}
                onChange={(event) =>
                  setAssessmentParagraph(event.target.value)
                }
                placeholder="Type or paste the reading paragraph..."
                rows={7}
                required
              />

              {assessmentError && (
                <p className="teacher-section-error">{assessmentError}</p>
              )}

              <div className="teacher-section-modal-actions">
                <button
                  type="button"
                  className="teacher-section-cancel"
                  onClick={() => {
                    setShowAddAssessment(false);
                    setEditingAssessment(null);
                    setAssessmentTitle("");
                    setAssessmentParagraph("");
                  }}
                  disabled={assessmentSaving}
                >
                  Cancel
                </button>

                <button
                  type="submit"
                  className="teacher-section-save"
                  disabled={assessmentSaving}
                >
                  {assessmentSaving
                    ? "Saving..."
                    : editingAssessment
                      ? "Save Changes"
                      : "Save Assessment"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {showAssignAssessment && assigningStudent && (
        <div
          className="teacher-section-overlay"
          onClick={() => !assessmentSaving && setShowAssignAssessment(false)}
        >
          <div
            className="teacher-section-modal"
            role="dialog"
            aria-modal="true"
            onClick={(event) => event.stopPropagation()}
          >
            <h2>Assign Assessment</h2>

            <p>Choose an assessment for {assigningStudent.name}.</p>

            <form onSubmit={handleAssignAssessment}>
              <label htmlFor="assign-assessment-select">Assessment</label>

              <select
                id="assign-assessment-select"
                value={selectedAssessmentId}
                onChange={(event) =>
                  setSelectedAssessmentId(event.target.value)
                }
                required
              >
                <option value="">-- Choose an assessment --</option>

                {assessments.map((assessment) => (
                  <option
                    key={assessment.assessment_id}
                    value={assessment.assessment_id}
                  >
                    {assessment.title}
                  </option>
                ))}
              </select>

              {assessments.length === 0 && (
                <p className="teacher-section-error">
                  You haven't created any assessments yet.
                </p>
              )}

              {assessmentError && (
                <p className="teacher-section-error">{assessmentError}</p>
              )}

              <div className="teacher-section-modal-actions">
                <button
                  type="button"
                  className="teacher-section-cancel"
                  onClick={() => setShowAssignAssessment(false)}
                  disabled={assessmentSaving}
                >
                  Cancel
                </button>

                <button
                  type="submit"
                  className="teacher-section-save"
                  disabled={assessmentSaving || assessments.length === 0}
                >
                  {assessmentSaving ? "Assigning..." : "Assign Assessment"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {sectionModalOpen && (
        <div
          className="teacher-section-overlay"
          onClick={() => {
            // A teacher cannot dismiss the modal until a section is saved.
            if (section.trim()) {
              setSectionModalOpen(false);
            }
          }}
        >
          <div
            className="teacher-section-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="teacher-section-title"
            onClick={(event) => event.stopPropagation()}
          >
            <h2 id="teacher-section-title">
              {section.trim() ? "Edit Section" : "Set Your Section"}
            </h2>

            <p>
              {section.trim()
                ? "Updating your section will also update the section of all your assigned students."
                : "Please set your section before continuing. Your assigned students will use this section."}
            </p>

            <form onSubmit={handleSaveSection}>
              <label htmlFor="teacher-section-input">Section Name</label>

            <input
              id="teacher-section-input"
              type="text"
              placeholder="Example: 9-Magsaysay"
              value={sectionInput}
              onChange={(event) => {
                const value = event.target.value;

                // Allow any number, followed by a hyphen and section name.
                if (/^\d+-[A-Za-z][A-Za-z0-9 ]*$/.test(value) ||
                    /^\d+-?$/.test(value) ||
                    value === "") {
                  setSectionInput(value);
                }
              }}
              maxLength={100}
              pattern="^\d+-[A-Za-z][A-Za-z0-9 ]*$"
              required
              autoFocus
            />

              {sectionError && (
                <p className="teacher-section-error">{sectionError}</p>
              )}

              <div className="teacher-section-modal-actions">
                {section.trim() && (
                  <button
                    type="button"
                    className="teacher-section-cancel"
                    onClick={() => {
                      setSectionInput(section);
                      setSectionError("");
                      setSectionModalOpen(false);
                    }}
                    disabled={sectionSaving}
                  >
                    Cancel
                  </button>
                )}

                <button
                  type="submit"
                  className="teacher-section-save"
                  disabled={sectionSaving}
                >
                  {sectionSaving ? "Saving..." : "Save Section"}
                </button>

              </div>
            </form>
          </div>
        </div>
      )}

      {showAssessmentHistory && selectedStudent && (
  <div
    className="teacher-section-overlay"
    onClick={() => !gradeSaving && setShowAssessmentHistory(false)}
  >
    <div
      className="teacher-section-modal teacher-wide-modal"
      role="dialog"
      aria-modal="true"
      onClick={(event) => event.stopPropagation()}
    >
      <h2>Assessment History</h2>

      <p>
        {selectedStudent.name} — {selectedStudent.section}
      </p>

      {assessmentHistoryLoading ? (
        <p>Loading...</p>
      ) : assessmentHistoryError ? (
        <p className="teacher-section-error">{assessmentHistoryError}</p>
      ) : assessmentHistory.length === 0 ? (
        <p>No assessments have been assigned to this student yet.</p>
      ) : (
        <div className="teacher-table-wrapper">
          <table className="teacher-table">
            <thead>
              <tr>
                <th>Assessment</th>
                <th>Assigned</th>
                <th>Finished</th>
                <th>Status</th>
                <th>Grade</th>
                <th>Action</th>
              </tr>
            </thead>

            <tbody>
              {assessmentHistory.map((item) => {
                const finished = item.status === "Completed";
                const editing = gradingId === item.assignment_id;
                const graded =
                  item.grade !== null && item.grade !== undefined;

                return (
                  <tr key={item.assignment_id}>
                    <td>{item.title}</td>
                    <td>{formatDateTime(item.assigned_at)}</td>
                    <td>{finished ? formatDateTime(item.completed_at) : "—"}</td>
                    <td>{finished ? "Finished" : "Not yet finished"}</td>

                    <td>
                      {editing ? (
                        <div className="grade-inputs">
                          <input
                            type="number"
                            min="0"
                            step="any"
                            value={gradeInput}
                            onChange={(event) => setGradeInput(event.target.value)}
                            disabled={gradeSaving}
                            aria-label="Score"
                            autoFocus
                          />
                          <span>/</span>
                          <input
                            type="number"
                            min="1"
                            step="any"
                            value={gradeTotalInput}
                            onChange={(event) =>
                              setGradeTotalInput(event.target.value)
                            }
                            disabled={gradeSaving}
                            aria-label="Total"
                          />
                        </div>
                      ) : graded ? (
                        <span className="grade-badge">
                          {Number(item.grade)}/{Number(item.grade_total)}
                        </span>
                      ) : (
                        <span className="grade-muted">
                          {finished ? "Not graded" : "—"}
                        </span>
                      )}
                    </td>

                    <td>
                      {editing ? (
                        <div className="grade-inputs">
                          <button
                            type="button"
                            className="teacher-section-save"
                            onClick={() => handleSaveGrade(item.assignment_id)}
                            disabled={gradeSaving}
                          >
                            {gradeSaving ? "Saving..." : "Save"}
                          </button>
                          <button
                            type="button"
                            className="teacher-section-cancel"
                            onClick={() => setGradingId(null)}
                            disabled={gradeSaving}
                          >
                            Cancel
                          </button>
                        </div>
                      ) : finished ? (
                        <button
                          type="button"
                          className="teacher-view-button"
                          onClick={() => startGrading(item)}
                        >
                          {graded ? "Edit Grade" : "Grade"}
                        </button>
                      ) : (
                        <span className="grade-muted">Waiting for student</span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {gradeError && <p className="teacher-section-error">{gradeError}</p>}

      <div className="teacher-section-modal-actions">
        <button
          type="button"
          className="teacher-section-cancel"
          onClick={() => setShowAssessmentHistory(false)}
          disabled={gradeSaving}
        >
          Close
        </button>
      </div>
    </div>
  </div>
)}
    </div>
  );
}

export default Teacher;