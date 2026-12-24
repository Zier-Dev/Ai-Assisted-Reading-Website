const express = require("express");
const cors = require("cors");
const path = require("path");
const bcrypt = require("bcryptjs");
const Groq = require("groq-sdk");
const jwt = require("jsonwebtoken");
const rateLimit = require("express-rate-limit");

require("dotenv").config({ path: path.join(__dirname, ".env") });

const pool = require("./db/pool");

pool.query('SELECT NOW()')
  .then(result => {
    console.log('Database connected successfully!');
    console.log('Database time:', result.rows[0].now);
  })
  .catch(error => {
    console.error('Database connection failed:', error.message);
  });


const app = express();
const PORT = process.env.PORT || 5000;

const groq = new Groq({
  apiKey: process.env.GROQ_API_KEY,
});

app.use((req, res, next) => {
  res.set("Cache-Control", "no-store, no-cache, must-revalidate, private");
  res.set("Pragma", "no-cache");
  res.set("Expires", "0");
  next();
});


const allowedOrigins = [
  "https://mmnhs-reading.web.app",
  "https://mmnhs-reading.firebaseapp.com",
  "http://127.0.0.1:5000",
  "http://localhost:5000",
  "http://localhost:5173",
  "http://127.0.0.1:5173",
];

const corsOptions = {
  origin: function (origin, callback) {
    if (!origin || allowedOrigins.includes(origin)) {
      callback(null, true);
    } else {
      console.error("Blocked by CORS:", origin);
      callback(null, false);
    }
  },
  methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
  allowedHeaders: ["Content-Type", "Authorization"],
};

app.use(cors(corsOptions));
app.get("/health", (req, res) => res.send("ok"));

// Explicitly handle preflight requests
app.options(/.*/, cors(corsOptions));

app.use(express.json());




// =====================================================
// HELPER FUNCTIONS
// =====================================================

const isValidId = (id) => Number.isInteger(id) && id > 0;


const requireAuth = async (req, res, next) => {
  const authHeader = req.headers.authorization || "";
  const token = authHeader.startsWith("Bearer ")
    ? authHeader.slice(7)
    : null;

  if (!token) {
    return res.status(401).json({
      error: "You must be logged in.",
    });
  }

  if (!process.env.JWT_SECRET) {
    return res.status(500).json({
      error: "Authentication is not configured.",
    });
  }

  try {
    const decoded = jwt.verify(token, process.env.JWT_SECRET);

    const userId = Number(decoded.user_id || decoded.id);

    if (!isValidId(userId)) {
      return res.status(401).json({
        error: "Invalid authentication token.",
      });
    }

    
    // Always retrieve the current account and role from Neon.
    const result = await pool.query(
      `SELECT user_id, "user", full_name, role, token_version
      FROM public.users
      WHERE user_id = $1`,
      [userId]
    );

    if (result.rows.length === 0) {
      return res.status(401).json({
        error: "Account no longer exists.",
      });
    }

    const currentUser = result.rows[0];

    // Reject tokens invalidated by logout or password/session reset.
    if (
      decoded.token_version !== currentUser.token_version
    ) {
      return res.status(401).json({
        error: "Your session has expired. Please log in again.",
      });
    }

    // Do not trust the role stored in the JWT.
    req.user = {
      id: currentUser.user_id,
      user_id: currentUser.user_id,
      username: currentUser.user,
      name: currentUser.full_name,
      full_name: currentUser.full_name,
      role: currentUser.role,
      token_version: currentUser.token_version,
    };

    next();
  } catch (error) {
    if (error.name === "JsonWebTokenError" ||
        error.name === "TokenExpiredError") {
      return res.status(401).json({
        error: "Your login has expired. Please log in again.",
      });
    }

    console.error("Authentication error:", error);

    return res.status(500).json({
      error: "Authentication failed.",
    });
  }
};

const requireRole = (...allowedRoles) => {
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({
        error: "You must be logged in.",
      });
    }

    if (!allowedRoles.includes(req.user.role)) {
      return res.status(403).json({
        error: "You are not authorized to perform this action.",
      });
    }

    next();
  };
};


const normalizeText = (text) =>
  String(text || "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

const getFirstSentence = (text) => {
  const match = String(text || "").match(/^.*?[.!?](?:\s|$)/);
  return (match ? match[0] : String(text || ""))
    .trim()
    .toLowerCase();
};

// Parse JSON returned by the AI, including possible code fences.
const parseAIJson = (content) => {
  if (typeof content !== "string") {
    throw new Error("The AI returned an empty response.");
  }

  let cleaned = content.trim();

  cleaned = cleaned
    .replace(/^```json\s*/i, "")
    .replace(/^```\s*/i, "")
    .replace(/\s*```$/, "")
    .trim();

  const firstBrace = cleaned.indexOf("{");
  const lastBrace = cleaned.lastIndexOf("}");

  if (firstBrace === -1 || lastBrace === -1) {
    throw new Error("The AI did not return valid JSON.");
  }

  return JSON.parse(cleaned.substring(firstBrace, lastBrace + 1));
};

// Keep the answer key hidden when sending quiz questions to students.
const hideQuizAnswers = (questions) => {
  return questions.map((question, index) => ({
    question: question.question,
    options: question.options,
    question_number: index + 1,
  }));
};

// Ask the AI for 10 questions about a passage and validate them.
// Throws an error if the result is not a valid quiz.
const generateQuizQuestions = async ({ difficulty, paragraph }) => {
  const prompt = `
Create exactly 10 multiple-choice reading comprehension questions
based ONLY on the following reading passage.

DIFFICULTY: ${difficulty}

PASSAGE:
${paragraph}

RULES:
- Create exactly 10 questions.
- Each question must have exactly 4 answer options.
- Each question must have only one correct answer.
- Questions must test understanding of the passage.
- Do not ask questions about information that is not in the passage.
- Avoid duplicate or nearly identical questions.
- Use clear language appropriate for the passage difficulty.
- Distribute correct answer positions across the four options.
- Return valid JSON only.
- Do not include Markdown or code fences.

Use this exact JSON structure:
{
  "questions": [
    {
      "question": "Question text",
      "options": ["Option A", "Option B", "Option C", "Option D"],
      "correctAnswer": 0
    }
  ]
}

The correctAnswer must be the zero-based index of the correct option.
`;

  const aiResponse = await groq.chat.completions.create({
    model: "openai/gpt-oss-120b",
    messages: [{ role: "user", content: prompt }],
    reasoning_effort: "low",
    max_completion_tokens: 2500,
    temperature: 0.5,
  });

  const content = aiResponse.choices?.[0]?.message?.content || "";
  const questions = parseAIJson(content).questions;

  if (!Array.isArray(questions) || questions.length !== 10) {
    throw new Error("The generated quiz must contain exactly 10 questions.");
  }

  const valid = questions.every(
    (q) =>
      typeof q.question === "string" &&
      q.question.trim().length > 0 &&
      Array.isArray(q.options) &&
      q.options.length === 4 &&
      q.options.every((o) => typeof o === "string" && o.trim().length > 0) &&
      Number.isInteger(q.correctAnswer) &&
      q.correctAnswer >= 0 &&
      q.correctAnswer <= 3
  );

  if (!valid) {
    throw new Error("The AI generated an invalid quiz format.");
  }

  return questions;
};

// =====================================================
// USERS
// =====================================================

// GET ALL USERS (Admin only, never return password hashes)
app.get("/api/users", requireAuth, requireRole("Admin"), async (req, res) => {
  try {
    const result = await pool.query(`
      SELECT
        user_id,
        "user",
        full_name,
        role,
        section,
        teacher_id
      FROM public.users
      ORDER BY user_id
    `);

    res.json(result.rows);
  } catch (error) {
    console.error("Get users error:", error);
    res.status(500).json({
      error: "Failed to retrieve users.",
    });
  }
});

 const loginLimiter = rateLimit({
  windowMs: 60 * 1000, // 1 minute
  limit: 5, // 5 login attempts
  message: {
    error: "Too many login attempts. Please wait 1 minute before trying again.",
  },
  keyGenerator: (req) => {
    return req.body.browserId;
  },
  standardHeaders: true,
  legacyHeaders: false,
});

// LOGIN
app.post("/api/login", loginLimiter, async (req, res) => {


  const { user, password, role } = req.body;
  const trimmedUser = typeof user === "string" ? user.trim() : "";

  try {
    if (!trimmedUser || typeof password !== "string") {
      return res.status(400).json({
        error: "Username and password are required.",
      });
    }

    const result = await pool.query(
  `SELECT user_id, "user", full_name, role, password, token_version
   FROM public.users
   WHERE "user" = $1`,
  [trimmedUser]
);

    if (result.rows.length === 0) {
      return res.status(401).json({
        error: "Invalid username or password or role.",
      });
    }

    const userData = result.rows[0];

    const isPasswordValid = await bcrypt.compare(
      password,
      userData.password
    );

    if (!isPasswordValid) {
      return res.status(401).json({
        error: "Invalid username or password or role.",
      });
    }

    if (role && userData.role !== role) {
      return res.status(403).json({
        error: "Invalid username or password or role.",
      });
    }

    const safeUser = {
      id: userData.user_id,
      user_id: userData.user_id,
      username: userData.user,
      name: userData.full_name,
      full_name: userData.full_name,
      role: userData.role,
    };

    if (!process.env.JWT_SECRET) {
      console.error("JWT_SECRET is not configured.");
      return res.status(500).json({ error: "Authentication is not configured." });
    }

    const token = jwt.sign(
  {
    ...safeUser,
    token_version: userData.token_version,
  },
  process.env.JWT_SECRET,
  {
    expiresIn: "1h",
  }
);

    return res.json({
      success: true,
      user: safeUser,
      token,
      message: "Login successful.",
    });
  } catch (error) {
    console.error("Login error:", error);

    res.status(500).json({
      error: "Login failed.",
    });
  }
});

// VERIFY LOGIN TOKEN
app.get("/api/me", requireAuth, (req, res) => {
  res.set("Cache-Control", "no-store");
  res.json({
    authenticated: true,
    user: {
      id: req.user.id,
      user_id: req.user.user_id,
      username: req.user.username,
      name: req.user.name,
      full_name: req.user.full_name,
      role: req.user.role,
    },
  });
});

// LOGOUT (JWT is stateless; the client removes its token)

app.post("/api/logout", requireAuth, async (req, res) => {
  try {
    // Invalidate every JWT currently issued for this account.
    await pool.query(
      `UPDATE public.users
       SET token_version = token_version + 1
       WHERE user_id = $1`,
      [req.user.user_id]
    );

    res.set("Cache-Control", "no-store");

    return res.json({
      success: true,
      message: "Logged out successfully.",
    });
  } catch (error) {
    console.error("Logout error:", error);

    return res.status(500).json({
      error: "Logout failed.",
    });
  }
});


// REGISTER
// Anyone may create a Student account. Only a logged-in Admin may create
// Teacher or Admin accounts.
app.post("/api/register", async (req, res) => {
  try {
    const { user, full_name, password, role } = req.body;

    if (!user || !full_name || !password || !role) {
      return res.status(400).json({
        error: "Missing required fields.",
      });
    }

    const allowedRoles = ["Student", "Teacher", "Admin"];

    if (!allowedRoles.includes(role)) {
      return res.status(400).json({
        error: "Invalid role.",
      });
    }

    // Is the person making this request a logged-in Admin?
   let callerIsAdmin = false;

const header = req.headers.authorization || "";

if (header.startsWith("Bearer ")) {
  try {
    const decoded = jwt.verify(
      header.slice(7),
      process.env.JWT_SECRET
    );

    const adminId = Number(decoded.user_id || decoded.id);

    if (isValidId(adminId)) {
      const adminResult = await pool.query(
        `SELECT user_id
         FROM public.users
         WHERE user_id = $1
           AND role = 'Admin'
           AND token_version = $2`,
        [adminId, decoded.token_version]
      );

      callerIsAdmin = adminResult.rows.length > 0;
    }
  } catch {
    callerIsAdmin = false;
  }
}

    if (role !== "Student" && !callerIsAdmin) {
      return res.status(403).json({
        error: "Only an administrator can create Teacher or Admin accounts.",
      });
    }

    const existingUser = await pool.query(
      'SELECT user_id FROM public.users WHERE LOWER("user") = LOWER($1)',
      [user]
    );

    if (existingUser.rows.length > 0) {
      return res.status(400).json({
        error: "Username is already taken.",
      });
    }

    const hashedPassword = await bcrypt.hash(password, 10);

    const result = await pool.query(
      `INSERT INTO public.users ("user", full_name, password, role)
       VALUES ($1, $2, $3, $4)
       RETURNING user_id, "user", full_name, role`,
      [user, full_name, hashedPassword, role]
    );

    const newUser = result.rows[0];

    res.status(201).json({
      message: "User registered successfully!",
      user: {
        id: newUser.user_id,
        user_id: newUser.user_id,
        username: newUser.user,
        full_name: newUser.full_name,
        role: newUser.role,
      },
    });
  } catch (error) {
    console.error("Registration error:", error);
    res.status(500).json({
      error: error.message || "Internal server error.",
    });
  }
});

// REQUIRE LOGIN FOR ALL API ROUTES BELOW THIS POINT
app.use("/api", requireAuth);

// =====================================================
// WORD HELP: Filipino translation + very simple meaning
// =====================================================

// Language of the one-line meaning: "Filipino" or "English"
const WORD_HELP_LANGUAGE = "Filipino";

const wordHelpLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: 40,
  keyGenerator: (req) => String(req.user?.user_id || "anonymous"),
  message: { error: "Too many word lookups. Please wait a moment." },
  standardHeaders: true,
  legacyHeaders: false,
});

const escapeRegex = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

app.post("/api/word-help", wordHelpLimiter, async (req, res) => {
  const passageId = Number(req.body.passage_id);

  const word =
    typeof req.body.word === "string"
      ? req.body.word.replace(/[^\w'-]/g, "").toLowerCase()
      : "";

  if (!isValidId(passageId) || !word || word.length > 40) {
    return res.status(400).json({ error: "Invalid word or passage." });
  }

  try {
    // Saved result? Everyone after the first student gets this instantly.
    const saved = await pool.query(
      `SELECT filipino, meaning
       FROM public.word_help
       WHERE passage_id = $1 AND word = $2 AND language = $3`,
      [passageId, word, WORD_HELP_LANGUAGE]
    );

    if (saved.rowCount > 0) {
      return res.json(saved.rows[0]);
    }

    // The word must really appear in this passage. This also gives us the
    // sentence it is used in, so the meaning fits the context.
    const passage = await pool.query(
      "SELECT paragraph FROM public.reading_passages WHERE passage_id = $1",
      [passageId]
    );

    if (passage.rowCount === 0) {
      return res.status(404).json({ error: "Passage not found." });
    }

    const paragraph = passage.rows[0].paragraph;
    const pattern = new RegExp(
      `(^|[^\\w'-])${escapeRegex(word)}($|[^\\w'-])`,
      "i"
    );

    const sentences = paragraph.match(/[^.!?]+[.!?]*\s*/g) || [paragraph];
    const sentence = sentences.find((item) => pattern.test(item));

    if (!sentence) {
      return res.status(400).json({ error: "That word is not in this passage." });
    }

    const prompt = `
You are helping Filipino students who find reading English very hard.

Word: "${word}"
Sentence where it appears: "${sentence.trim()}"

Give:
1. "filipino": the Filipino (Tagalog) word that means the same as this word
   in this sentence. Use the everyday word Filipino kids really say. If
   people normally just use the English word, write that word.
2. "meaning": ONE very short, very simple sentence (12 words or fewer) that
   explains what the word means here. Write it in ${WORD_HELP_LANGUAGE}.
   Use only words a Grade 2 student knows.

Rules:
- If the word is a name of a person or place, set "filipino" to the same name
  and make "meaning" say so (for example: "Pangalan ng tao.").
- Return valid JSON only. No Markdown. No extra text.

{"filipino": "...", "meaning": "..."}
`;

    const aiResponse = await groq.chat.completions.create({
      model: "openai/gpt-oss-120b",
      messages: [{ role: "user", content: prompt }],
      reasoning_effort: "low",
      max_completion_tokens: 500,
      temperature: 0.2,
    });

    const parsed = parseAIJson(aiResponse.choices?.[0]?.message?.content || "");

    const filipino = String(parsed.filipino || "").trim();
    const meaning = String(parsed.meaning || "").trim();

    if (!filipino || !meaning || filipino.length > 60 || meaning.length > 200) {
      throw new Error("The AI returned an unusable answer.");
    }

    await pool.query(
      `INSERT INTO public.word_help (passage_id, word, language, filipino, meaning)
       VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT DO NOTHING`,
      [passageId, word, WORD_HELP_LANGUAGE, filipino, meaning]
    );

    res.json({ filipino, meaning });
  } catch (error) {
    console.error("Word help error:", error);
    res.status(500).json({ error: "Could not get the meaning right now." });
  }
});




// EDIT USER (admin only): username, full name, and optionally a new password
app.put("/api/users/:id", requireRole("Admin"), async (req, res) => {
  const userId = Number(req.params.id);

  const username =
    typeof req.body.user === "string" ? req.body.user.trim() : "";
  const fullName =
    typeof req.body.full_name === "string" ? req.body.full_name.trim() : "";
  const password =
    typeof req.body.password === "string" ? req.body.password : "";

  if (!isValidId(userId)) {
    return res.status(400).json({ error: "Invalid user ID." });
  }

  if (!username || !fullName) {
    return res
      .status(400)
      .json({ error: "Username and full name are required." });
  }

  try {
    // The username must not belong to someone else
    const duplicate = await pool.query(
      'SELECT user_id FROM public.users WHERE LOWER("user") = LOWER($1) AND user_id <> $2',
      [username, userId]
    );

    if (duplicate.rowCount > 0) {
      return res.status(400).json({ error: "Username is already taken." });
    }

    let result;

    if (password) {
      const hashedPassword = await bcrypt.hash(password, 10);

      result = await pool.query(
        `UPDATE public.users
         SET "user" = $1, full_name = $2, password = $3
         WHERE user_id = $4
         RETURNING user_id, "user", full_name, role, section`,
        [username, fullName, hashedPassword, userId]
      );
    } else {
      result = await pool.query(
        `UPDATE public.users
         SET "user" = $1, full_name = $2
         WHERE user_id = $3
         RETURNING user_id, "user", full_name, role, section`,
        [username, fullName, userId]
      );
    }

    if (result.rowCount === 0) {
      return res.status(404).json({ error: "User not found." });
    }

    res.json({
      message: "User updated successfully.",
      user: result.rows[0],
    });
  } catch (error) {
    console.error("Edit user error:", error);
    res.status(500).json({ error: "Failed to update user." });
  }
});

// DELETE USER
app.delete("/api/users/:id", requireRole("Admin"), async (req, res) => {
  const userId = Number(req.params.id);

  if (!isValidId(userId)) {
    return res.status(400).json({ error: "Invalid user ID." });
  }

  const client = await pool.connect();

  try {
    await client.query("BEGIN");

    // Get target user and lock the row
    const targetUser = await client.query(
      `SELECT role
       FROM public.users
       WHERE user_id = $1
       FOR UPDATE`,
      [userId]
    );

    if (targetUser.rows.length === 0) {
      await client.query("ROLLBACK");
      return res.status(404).json({ error: "User not found." });
    }

    // Prevent deleting the last Admin account
    if (targetUser.rows[0].role === "Admin") {
      const adminCount = await client.query(
        `SELECT COUNT(*)
         FROM public.users
         WHERE role = 'Admin'`
      );

      if (Number(adminCount.rows[0].count) <= 1) {
        await client.query("ROLLBACK");
        return res.status(400).json({
          error: "Cannot delete the last Admin account. At least one Admin must remain.",
        });
      }
    }

    // If this user is a teacher: their students lose the teacher and section
    await client.query(
      `UPDATE public.users
       SET teacher_id = NULL,
           section = NULL
       WHERE teacher_id = $1`,
      [userId]
    );

    // Delete teacher assessments and student assignments
    await client.query(
      `DELETE FROM public.student_assessments
       WHERE assessment_id IN (
         SELECT assessment_id
         FROM public.assessments
         WHERE teacher_id = $1
       )`,
      [userId]
    );

    await client.query(
      "DELETE FROM public.assessments WHERE teacher_id = $1",
      [userId]
    );

    // Delete user
    const result = await client.query(
      "DELETE FROM public.users WHERE user_id = $1 RETURNING user_id",
      [userId]
    );

    if (result.rowCount === 0) {
      await client.query("ROLLBACK");
      return res.status(404).json({ error: "User not found." });
    }

    await client.query("COMMIT");

    res.json({ message: "User deleted successfully." });
  } catch (error) {
    await client.query("ROLLBACK");
    console.error("Delete user error:", error);
    res.status(500).json({ error: error.message });
  } finally {
    client.release();
  }
});
// =====================================================
// TEACHERS AND STUDENT ASSIGNMENT
// =====================================================

// GET ALL TEACHERS
app.get("/api/teachers", async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT user_id, full_name, section
       FROM public.users
       WHERE role = $1
       ORDER BY full_name`,
      ["Teacher"]
    );

    res.json(result.rows);
  } catch (error) {
    console.error("Get teachers error:", error);
    res.status(500).json({
      message: "Failed to load teachers.",
    });
  }
});

// GET A STUDENT'S ASSIGNED TEACHER
app.get("/api/students/:id/teacher", async (req, res) => {
  try {
    const studentId = Number(req.params.id);

    if (!isValidId(studentId)) {
      return res.status(400).json({
        message: "Invalid student ID.",
      });
    }

    const result = await pool.query(
      `SELECT teacher_id
       FROM public.users
       WHERE user_id = $1 AND role = $2`,
      [studentId, "Student"]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({
        message: "Student not found.",
      });
    }

    res.json({
      teacher_id: result.rows[0].teacher_id,
    });
  } catch (error) {
    console.error("Check teacher error:", error);
    res.status(500).json({
      message: "Failed to check teacher assignment.",
    });
  }
});

// ASSIGN A TEACHER TO A STUDENT
app.put("/api/students/:id/teacher", async (req, res) => {
  try {
    const studentId = Number(req.params.id);
    const teacherId = Number(req.body.teacher_id);

    if (!isValidId(studentId) || !isValidId(teacherId)) {
      return res.status(400).json({
        message: "Invalid student or teacher ID.",
      });
    }

    const teacherResult = await pool.query(
      `SELECT user_id
       FROM public.users
       WHERE user_id = $1 AND role = $2`,
      [teacherId, "Teacher"]
    );

    if (teacherResult.rows.length === 0) {
      return res.status(400).json({
        message: "Selected teacher does not exist.",
      });
    }

    const result = await pool.query(
      `UPDATE public.users
       SET teacher_id = $1,
           section = (
             SELECT section
             FROM public.users
             WHERE user_id = $1 AND role = 'Teacher'
           )
       WHERE user_id = $2 AND role = $3
       RETURNING user_id, teacher_id, section`,
      [teacherId, studentId, "Student"]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({
        message: "Student not found.",
      });
    }

    res.json({
      message: "Teacher assigned successfully.",
      user_id: result.rows[0].user_id,
      teacher_id: result.rows[0].teacher_id,
    });
  } catch (error) {
    console.error("Assign teacher error:", error);
    res.status(500).json({
      message: "Failed to assign teacher.",
    });
  }
});

// =====================================================
// GENERATE OR RETRIEVE READING PASSAGE
// =====================================================

app.post("/api/generate-reading", async (req, res) => {
const { difficulty, regenerate = false } = req.body;
const studentId = Number(req.user.user_id);

  try {
    const allowedDifficulties = ["Easy", "Medium", "Hard"];

    if (!allowedDifficulties.includes(difficulty)) {
      return res.status(400).json({
        error: "Please select Easy, Medium, or Hard.",
      });
    }

    if (!isValidId(studentId)) {
      return res.status(400).json({
        error: "A valid student ID is required. Please log in again.",
      });
    }

    const studentResult = await pool.query(
      "SELECT user_id FROM public.users WHERE user_id = $1 AND role = $2",
      [studentId, "Student"]
    );

    if (studentResult.rows.length === 0) {
      return res.status(404).json({
        error: "Student account not found.",
      });
    }

    // Only retrieve an existing unread passage during normal generation.
if (!regenerate) {
  const unreadResult = await pool.query(
    `SELECT rp.passage_id, rp.difficulty, rp.paragraph
     FROM public.reading_passages rp
     WHERE rp.difficulty = $1
       AND NOT EXISTS (
         SELECT 1
         FROM public.student_passage_reads spr
         WHERE spr.student_id = $2
           AND spr.passage_id = rp.passage_id
       )
     ORDER BY rp.passage_id ASC
     LIMIT 1`,
    [difficulty, studentId]
  );

  if (unreadResult.rows.length > 0) {
    const passage = unreadResult.rows[0];

    return res.json({
      success: true,
      source: "database",
      passage_id: passage.passage_id,
      difficulty: passage.difficulty,
      paragraph: passage.paragraph,
    });
  }
}

    const existingResult = await pool.query(
      `SELECT passage_id, difficulty, paragraph
       FROM public.reading_passages
       ORDER BY passage_id ASC`
    );

    const existingPassages = existingResult.rows;

    const previousPassagesText = existingPassages.length
      ? existingPassages
          .map(
            (passage, index) =>
              `PASSAGE ${index + 1} (ID: ${passage.passage_id}, DIFFICULTY: ${passage.difficulty}):\n${passage.paragraph}`
          )
          .join("\n\n")
      : "There are currently no passages in the database.";

    let paragraph = "";
    let accepted = false;

    for (let attempt = 1; attempt <= 3; attempt++) {
     const prompt = `
Generate ONE reading passage for a student based on the selected difficulty level.

DIFFICULTY LEVEL GUIDELINES:

EASY - ELEMENTARY LEVEL (Grades 1-6)
- Write for young elementary school children.
- Use very simple, familiar words that children understand.
- Use short and easy sentences.
- Explain ideas clearly and directly.
- Focus on familiar topics such as animals, family, school, friends, nature, food, and everyday activities.
- Avoid difficult vocabulary, technical terms, complicated ideas, and long sentences.
- Make the passage enjoyable and easy for a child to read independently.
- Target reading ability: elementary school level.

MEDIUM - HIGH SCHOOL LEVEL (Grades 7-12)
- Write for junior and senior high school students.
- Use age-appropriate vocabulary and moderately complex sentences.
- Introduce ideas that require some thinking and understanding.
- Topics may include science, technology, history, environment, society, education, and everyday challenges.
- Include some unfamiliar words that students can understand through context.
- Avoid making the passage too simple or excessively academic.
- Target reading ability: high school level.

HARD - ADVANCED READING LEVEL
- Use more advanced vocabulary and varied sentence structures.
- Include complex ideas, deeper explanations, and more detailed descriptions.
- Topics may include scientific discoveries, social issues, historical developments, technology, and critical real-world topics.
- Use challenging words and concepts that require stronger reading comprehension.
- Make the passage intellectually challenging but still understandable.
- Target reading ability: advanced high school or early college level.

GENERAL REQUIREMENTS:
- Generate only ONE complete reading passage.
- Length: 80-120 words.
- Do not include a title.
- Do not include questions or answers.
- Do not include explanations before or after the passage.
- Do not use bullet points or numbered lists.
- Do not include markdown formatting.
- Make the passage coherent, meaningful, and grammatically correct.
- Avoid repeating the same opening sentence or topic unnecessarily.
- Strictly follow the selected difficulty level.

PREVIOUSLY GENERATED PASSAGES - DO NOT REPEAT:

${previousPassagesText}

STRICT ORIGINALITY REQUIREMENTS:
- Create a completely different passage from all previously generated passages.
- Do not simply change character names, locations, objects, or a few words.
- Do not reuse the same story structure, plot, sequence of events, or central idea.
- Avoid repeating the same topic or scenario.
- Choose a fresh subject, setting, characters, and storyline.
- The passage must feel like an entirely new reading experience.

Selected difficulty: ${difficulty}

Return ONLY the reading passage.
`;

      const response = await groq.chat.completions.create({
        model: "openai/gpt-oss-120b",
        messages: [{ role: "user", content: prompt }],
        reasoning_effort: "low",
        max_completion_tokens: 1000,
        temperature: 0.9,
      });

      const candidate = (
        typeof response.choices?.[0]?.message?.content === "string"
          ? response.choices[0].message.content
          : ""
      ).trim();

      if (!candidate) continue;

      function isSimilarPassage(text1, text2) {
  const getWords = (text) =>
    new Set(
      normalizeText(text)
        .split(/\s+/)
        .filter((word) => word.length > 2)
    );

  const words1 = getWords(text1);
  const words2 = getWords(text2);

  const intersection = [...words1].filter((word) =>
    words2.has(word)
  ).length;

  const union = new Set([...words1, ...words2]).size;

  return union > 0 && intersection / union >= 0.65;
}

      const candidateNormalized = normalizeText(candidate);
      const candidateFirstSentence = getFirstSentence(candidate);
      const duplicateContent = existingPassages.some(
        (passage) =>
          normalizeText(passage.paragraph) === candidateNormalized
      );

      const duplicateOpening = existingPassages.some(
        (passage) =>
          getFirstSentence(passage.paragraph) === candidateFirstSentence
      );

      const similarContent = existingPassages.some(
        (passage) =>
          isSimilarPassage(passage.paragraph, candidate)
      );

      if (!duplicateContent && !duplicateOpening && !similarContent) {
        paragraph = candidate;
        accepted = true;
        break;
      }
    }


        if (!accepted || !paragraph) {
      return res.status(503).json({
        error:
          "The AI could not create a sufficiently different passage. Please try again.",
      });
    }

    // Generate the quiz BEFORE saving anything (up to 2 tries).
    let questions = null;

    for (let attempt = 1; attempt <= 2 && !questions; attempt++) {
      try {
        questions = await generateQuizQuestions({ difficulty, paragraph });
      } catch (quizError) {
        console.error(`Quiz generation attempt ${attempt} failed:`, quizError.message);
      }
    }

    if (!questions) {
      return res.status(503).json({
        error: "The AI could not create the quiz for this passage. Please try again.",
      });
    }

    const client = await pool.connect();

    try {
      await client.query("BEGIN");

      await client.query(
        "SELECT pg_advisory_xact_lock($1::bigint)",
        [82461027]
      );

      const countResult = await client.query(
        "SELECT COUNT(*)::int AS total FROM public.reading_passages"
      );

      if (countResult.rows[0].total >= 300) {
        // Remove all passages beyond the newest 300.
        await client.query(
          `DELETE FROM public.reading_passages
          WHERE passage_id IN (
            SELECT passage_id
            FROM public.reading_passages
            ORDER BY created_at DESC, passage_id DESC
            OFFSET 300
          )`
        );
      }

      const insertResult = await client.query(
        `INSERT INTO public.reading_passages (difficulty, paragraph)
         VALUES ($1, $2)
         RETURNING passage_id, difficulty, paragraph`,
        [difficulty, paragraph]
      );

      const savedPassage = insertResult.rows[0];

      await client.query(
        `INSERT INTO public.reading_quizzes (passage_id, questions)
         VALUES ($1, $2::jsonb)`,
        [savedPassage.passage_id, JSON.stringify(questions)]
      );

      await client.query("COMMIT");

      return res.status(201).json({
        success: true,
        source: "ai",
        passage_id: savedPassage.passage_id,
        difficulty: savedPassage.difficulty,
        paragraph: savedPassage.paragraph,
      });
    } catch (databaseError) {
      await client.query("ROLLBACK");
      throw databaseError;
    } finally {
      client.release();
    }
  } catch (error) {
    console.error("Generate/retrieve reading passage error:", error);
    res.status(500).json({
      error:
        error.message || "Failed to retrieve or generate a reading passage.",
    });
  }
});

// =====================================================
// QUIZ FEATURE
// =====================================================

// GET OR GENERATE THE QUIZ FOR A READING PASSAGE
// One quiz is stored per passage.
app.get("/api/reading-passages/:passageId/quiz", async (req, res) => {
  const passageId = Number(req.params.passageId);

  if (!isValidId(passageId)) {
    return res.status(400).json({
      message: "Invalid passage ID.",
    });
  }

  try {
    const passageResult = await pool.query(
      `SELECT passage_id, difficulty, paragraph
       FROM public.reading_passages
       WHERE passage_id = $1`,
      [passageId]
    );

    if (passageResult.rowCount === 0) {
      return res.status(404).json({
        message: "Reading passage not found.",
      });
    }

    // Return the saved quiz if one already exists.
    const existingQuiz = await pool.query(
      `SELECT quiz_id, questions
       FROM public.reading_quizzes
       WHERE passage_id = $1`,
      [passageId]
    );

    if (existingQuiz.rowCount > 0) {
      return res.json({
        success: true,
        quiz_id: existingQuiz.rows[0].quiz_id,
        passage_id: passageId,
        questions: hideQuizAnswers(existingQuiz.rows[0].questions),
      });
    }

    const passage = passageResult.rows[0];

    const questions = await generateQuizQuestions(passage);

    // Save the quiz. The unique passage_id prevents duplicate quizzes.
    const savedQuiz = await pool.query(
      `INSERT INTO public.reading_quizzes (passage_id, questions)
       VALUES ($1, $2::jsonb)
       ON CONFLICT (passage_id)
       DO UPDATE SET passage_id = EXCLUDED.passage_id
       RETURNING quiz_id, questions`,
      [passageId, JSON.stringify(questions)]
    );

    const quiz = savedQuiz.rows[0];

    res.status(201).json({
      success: true,
      quiz_id: quiz.quiz_id,
      passage_id: passageId,
      questions: hideQuizAnswers(quiz.questions),
    });
  } catch (error) {
    console.error("Generate reading quiz error:", error);
    res.status(500).json({
      message: error.message || "Failed to generate reading quiz.",
    });
  }
});

// SUBMIT A STUDENT'S QUIZ ANSWERS
// The server calculates the score. The browser cannot submit its own score.
app.post("/api/reading-quizzes/:quizId/attempts", async (req, res) => {
  const quizId = Number(req.params.quizId);
  const studentId = Number(req.body.student_id);
  const answers = req.body.answers;

  if (!isValidId(quizId) || !isValidId(studentId)) {
    return res.status(400).json({
      message: "Invalid quiz ID or student ID.",
    });
  }

  if (
    !Array.isArray(answers) ||
    answers.length !== 10 ||
    !answers.every(
      (answer) => Number.isInteger(answer) && answer >= 0 && answer <= 3
    )
  ) {
    return res.status(400).json({
      message: "Please submit exactly 10 valid answers.",
    });
  }

  try {
    const studentResult = await pool.query(
      `SELECT user_id
       FROM public.users
       WHERE user_id = $1 AND role = 'Student'`,
      [studentId]
    );

    if (studentResult.rowCount === 0) {
      return res.status(404).json({
        message: "Student not found.",
      });
    }

    const quizResult = await pool.query(
      `SELECT quiz_id, questions
       FROM public.reading_quizzes
       WHERE quiz_id = $1`,
      [quizId]
    );

    if (quizResult.rowCount === 0) {
      return res.status(404).json({
        message: "Quiz not found.",
      });
    }

    const questions = quizResult.rows[0].questions;

    if (!Array.isArray(questions) || questions.length !== 10) {
      return res.status(500).json({
        message: "The saved quiz is invalid.",
      });
    }

    let score = 0;

    questions.forEach((question, index) => {
      if (answers[index] === question.correctAnswer) {
        score++;
      }
    });

    const result = await pool.query(
      `INSERT INTO public.reading_quiz_attempts
        (student_id, quiz_id, answers, score, total_questions)
       VALUES ($1, $2, $3::jsonb, $4, 10)
       RETURNING attempt_id, student_id, quiz_id,
                 answers, score, total_questions, created_at`,
      [studentId, quizId, JSON.stringify(answers), score]
    );

    res.status(201).json({
      success: true,
      message: "Quiz submitted successfully.",
      attempt: result.rows[0],
      score,
      total_questions: 10,
    });
  } catch (error) {
    console.error("Submit quiz error:", error);
    res.status(500).json({
      message: "Failed to submit quiz.",
    });
  }
});

// GET A STUDENT'S QUIZ ATTEMPTS
app.get("/api/students/:studentId/quiz-attempts", async (req, res) => {
  const studentId = Number(req.params.studentId);

  if (!isValidId(studentId)) {
    return res.status(400).json({
      message: "Invalid student ID.",
    });
  }

  try {
    const result = await pool.query(
      `SELECT
         qa.attempt_id,
         qa.student_id,
         qa.quiz_id,
         qa.score,
         qa.total_questions,
         qa.created_at,
         rq.passage_id,
         rp.difficulty,
         rp.paragraph
       FROM public.reading_quiz_attempts qa
       JOIN public.reading_quizzes rq ON rq.quiz_id = qa.quiz_id
       JOIN public.reading_passages rp ON rp.passage_id = rq.passage_id
       WHERE qa.student_id = $1
       ORDER BY qa.created_at DESC`,
      [studentId]
    );

    res.json(result.rows);
  } catch (error) {
    console.error("Get student quiz attempts error:", error);
    res.status(500).json({
      message: "Failed to load quiz attempts.",
    });
  }
});

// GET QUIZ ATTEMPTS FOR A STUDENT UNDER A PARTICULAR TEACHER
app.get(
  "/api/teachers/:teacherId/students/:studentId/quiz-attempts",
  async (req, res) => {
    const teacherId = Number(req.params.teacherId);
    const studentId = Number(req.params.studentId);

    if (!isValidId(teacherId) || !isValidId(studentId)) {
      return res.status(400).json({
        message: "Invalid teacher or student ID.",
      });
    }

    try {
      const student = await pool.query(
        `SELECT user_id
         FROM public.users
         WHERE user_id = $1
           AND teacher_id = $2
           AND role = 'Student'`,
        [studentId, teacherId]
      );

      if (student.rowCount === 0) {
        return res.status(404).json({
          message: "Student not found under this teacher.",
        });
      }

      const result = await pool.query(
        `SELECT
           qa.attempt_id,
           qa.quiz_id,
           qa.score,
           qa.total_questions,
           qa.answers,
           qa.created_at,
           rq.passage_id,
           rq.questions,
           rp.difficulty,
           rp.paragraph
         FROM public.reading_quiz_attempts qa
         JOIN public.reading_quizzes rq ON rq.quiz_id = qa.quiz_id
         JOIN public.reading_passages rp ON rp.passage_id = rq.passage_id
         WHERE qa.student_id = $1
         ORDER BY qa.created_at DESC`,
        [studentId]
      );

      res.json(result.rows);
    } catch (error) {
      console.error("Get teacher student quiz attempts error:", error);
      res.status(500).json({
        message: "Failed to load student quiz attempts.",
      });
    }
  }
);

// =====================================================
// MARK A PASSAGE AS READ
// =====================================================

app.post("/api/reading-passages/:passageId/read", async (req, res) => {
  const passageId = Number(req.params.passageId);
  const studentId = Number(req.user.user_id);

  try {
    if (!isValidId(passageId) || !isValidId(studentId)) {
      return res.status(400).json({
        error: "A valid student ID and passage ID are required.",
      });
    }

    const studentResult = await pool.query(
      "SELECT user_id FROM public.users WHERE user_id = $1 AND role = $2",
      [studentId, "Student"]
    );

    if (studentResult.rows.length === 0) {
      return res.status(404).json({
        error: "Student account not found.",
      });
    }

    const passageResult = await pool.query(
      "SELECT passage_id FROM public.reading_passages WHERE passage_id = $1",
      [passageId]
    );

    if (passageResult.rows.length === 0) {
      return res.status(404).json({
        error: "Passage not found.",
      });
    }

    await pool.query(
      `INSERT INTO public.student_passage_reads (student_id, passage_id)
       VALUES ($1, $2)
       ON CONFLICT (student_id, passage_id) DO NOTHING`,
      [studentId, passageId]
    );

    return res.json({
      success: true,
      message: "Passage marked as read.",
    });
  } catch (error) {
    console.error("Mark passage as read error:", error);
    return res.status(500).json({
      error: error.message || "Failed to save reading progress.",
    });
  }
});

// =====================================================
// TEACHER STUDENTS AND READING HISTORY
// =====================================================

// GET A TEACHER'S ASSIGNED STUDENTS AND READING HISTORY
app.get("/api/teachers/:id/students", async (req, res) => {
  try {
    const teacherId = Number(req.params.id);

    if (!isValidId(teacherId)) {
      return res.status(400).json({
        message: "Invalid teacher ID.",
      });
    }

    const result = await pool.query(
      `SELECT
         u.user_id,
         u.full_name,
         u.section,
         COALESCE(
           (
             SELECT json_agg(
               json_build_object(
                 'id', ra.attempt_id,
                 'date', TO_CHAR(ra.created_at, 'YYYY-MM-DD'),
                 'time', TO_CHAR(ra.created_at, 'HH12:MI AM'),
                 'difficulty', ra.difficulty,
                 'status', 'Completed'
               )
               ORDER BY ra.created_at DESC
             )
             FROM public.reading_attempts ra
             WHERE ra.student_id = u.user_id
           ),
           '[]'::json
         ) AS history,
         COALESCE(
           (
             SELECT json_agg(
               json_build_object(
                 'attempt_id', qa.attempt_id,
                 'quiz_id', qa.quiz_id,
                 'passage_id', rq.passage_id,
                 'difficulty', rp.difficulty,
                 'score', qa.score,
                 'total_questions', qa.total_questions,
                 'created_at', qa.created_at
               )
               ORDER BY qa.created_at DESC
             )
             FROM public.reading_quiz_attempts qa
             JOIN public.reading_quizzes rq ON rq.quiz_id = qa.quiz_id
             JOIN public.reading_passages rp ON rp.passage_id = rq.passage_id
             WHERE qa.student_id = u.user_id
           ),
           '[]'::json
         ) AS quiz_history
       FROM public.users u
       WHERE u.role = $1
         AND u.teacher_id = $2
       ORDER BY u.full_name`,
      ["Student", teacherId]
    );

    res.json(result.rows);
  } catch (error) {
    console.error("Fetch assigned students error:", error);
    res.status(500).json({
      message: "Failed to fetch assigned students.",
    });
  }
});

// SAVE A READING ATTEMPT
app.post("/api/reading-attempts", async (req, res) => {
  try {
    const { student_id, difficulty } = req.body;
    const studentId = Number(student_id);

    if (
      !isValidId(studentId) ||
      !["Easy", "Medium", "Hard"].includes(difficulty)
    ) {
      return res.status(400).json({
        message: "Invalid student ID or difficulty.",
      });
    }

    const student = await pool.query(
      `SELECT user_id
       FROM public.users
       WHERE user_id = $1 AND role = $2`,
      [studentId, "Student"]
    );

    if (student.rows.length === 0) {
      return res.status(404).json({
        message: "Student not found.",
      });
    }

    const result = await pool.query(
      `INSERT INTO public.reading_attempts (student_id, difficulty)
       VALUES ($1, $2)
       RETURNING attempt_id, student_id, difficulty, created_at`,
      [studentId, difficulty]
    );

    res.status(201).json({
      message: "Reading attempt saved successfully.",
      attempt: result.rows[0],
    });
  } catch (error) {
    console.error("Save reading attempt error:", error);
    res.status(500).json({
      message: "Failed to save reading attempt.",
    });
  }
});

// DELETE ALL READING HISTORY, QUIZ ATTEMPTS, AND ASSESSMENT HISTORY OF ONE STUDENT
app.delete(
  "/api/teachers/:teacherId/students/:studentId/history",
  requireRole("Teacher"),
  async (req, res) => {
    const teacherId = Number(req.params.teacherId);
    const studentId = Number(req.params.studentId);

    if (!isValidId(teacherId) || !isValidId(studentId)) {
      return res.status(400).json({
        message: "Invalid teacher or student ID.",
      });
    }

    if (Number(req.user.user_id) !== teacherId) {
      return res.status(403).json({
        message: "You can only delete history of your own students.",
      });
    }

    const client = await pool.connect();

    try {
      await client.query("BEGIN");

      // Verify the student belongs to this teacher
      const studentResult = await client.query(
        `SELECT user_id
         FROM public.users
         WHERE user_id = $1
           AND teacher_id = $2
           AND role = 'Student'`,
        [studentId, teacherId]
      );

      if (studentResult.rowCount === 0) {
        await client.query("ROLLBACK");
        return res.status(404).json({
          message: "Student not found under this teacher.",
        });
      }

      // Delete quiz attempts
      const quizResult = await client.query(
        `DELETE FROM public.reading_quiz_attempts
         WHERE student_id = $1
         RETURNING attempt_id`,
        [studentId]
      );

      // Delete reading attempts
      const readingResult = await client.query(
        `DELETE FROM public.reading_attempts
         WHERE student_id = $1
         RETURNING attempt_id`,
        [studentId]
      );

      // Delete assessment history assigned by this teacher
      const assessmentResult = await client.query(
        `DELETE FROM public.student_assessments sa
         USING public.assessments a
         WHERE sa.assessment_id = a.assessment_id
           AND sa.student_id = $1
           AND a.teacher_id = $2
         RETURNING sa.assignment_id`,
        [studentId, teacherId]
      );

      await client.query("COMMIT");

      res.json({
        success: true,
        message: "All reading, quiz, and assessment history deleted successfully.",
        deletedReadingCount: readingResult.rowCount,
        deletedQuizCount: quizResult.rowCount,
        deletedAssessmentCount: assessmentResult.rowCount,
        deletedCount:
          readingResult.rowCount +
          quizResult.rowCount +
          assessmentResult.rowCount,
      });
    } catch (error) {
      await client.query("ROLLBACK");
      console.error("Delete all student history error:", error);

      res.status(500).json({
        message: "Failed to delete student history.",
      });
    } finally {
      client.release();
    }
  }
);

// REMOVE A STUDENT FROM A TEACHER
app.delete(
  "/api/teachers/:teacherId/students/:studentId",
  async (req, res) => {
    try {
      const teacherId = Number(req.params.teacherId);
      const studentId = Number(req.params.studentId);

      if (!isValidId(teacherId) || !isValidId(studentId)) {
        return res.status(400).json({
          message: "Invalid teacher ID or student ID.",
        });
      }

      const result = await pool.query(
        `UPDATE public.users
         SET teacher_id = NULL,
            section = NULL
         WHERE user_id = $1
           AND teacher_id = $2
           AND role = $3
         RETURNING user_id, full_name`,
        [studentId, teacherId, "Student"]
      );

      if (result.rowCount === 0) {
        return res.status(404).json({
          message: "Student not found or not assigned to this teacher.",
        });
      }

      res.json({
        message: "Student successfully unassigned.",
        student: result.rows[0],
      });
    } catch (error) {
      console.error("Remove student error:", error);
      res.status(500).json({
        message: "Failed to remove student.",
      });
    }
  }
);

// =====================================================
// TEACHER SECTION
// =====================================================

// GET A TEACHER'S SECTION
app.get("/api/teachers/:id/section", async (req, res) => {
  try {
    if (
      req.user.role !== "Teacher" &&
      req.user.role !== "Admin"
    ) {
      return res.status(403).json({
        message: "Teachers or Admins only.",
      });
    }

    const teacherId = Number(req.params.id);

    if (!isValidId(teacherId)) {
      return res.status(400).json({
        message: "Invalid teacher ID.",
      });
    }

    // Teachers can only view their own section.
    // Admins can view any teacher's section.
    if (
      req.user.role === "Teacher" &&
      teacherId !== Number(
  req.user.userId ?? req.user.user_id ?? req.user.id
)
    ) {
      return res.status(403).json({
        message: "You can only access your own section.",
      });
    }

    const result = await pool.query(
      `SELECT section
       FROM public.users
       WHERE user_id = $1 AND role = 'Teacher'`,
      [teacherId]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({
        message: "Teacher not found.",
      });
    }

    res.json({
      section: result.rows[0].section || "",
    });
  } catch (error) {
    console.error("Get teacher section error:", error);
    res.status(500).json({
      message: "Failed to load teacher section.",
    });
  }
});

// SAVE OR UPDATE A TEACHER'S SECTION (one teacher per section)
app.put("/api/teachers/:id/section", async (req, res) => {
  if (req.user.role !== "Teacher" && req.user.role !== "Admin") {
    return res.status(403).json({
      message: "Teachers or Admins only.",
    });
  }

  const teacherId = Number(req.params.id);

  if (!isValidId(teacherId)) {
    return res.status(400).json({
      message: "Invalid teacher ID.",
    });
  }

  // Teachers can only update their own section.
  // Admins can update any teacher's section.
  if (
    req.user.role === "Teacher" &&
    teacherId !== Number(req.user.user_id ?? req.user.id)
  ) {
    return res.status(403).json({
      message: "You can only update your own section.",
    });
  }

  // Trim and collapse repeated spaces: "9-Magsaysay   A" -> "9-Magsaysay A"
  const section =
    typeof req.body.section === "string"
      ? req.body.section.trim().replace(/\s+/g, " ")
      : "";

  if (!section || section.length > 100) {
    return res.status(400).json({
      message: "Section is required and must be 100 characters or fewer.",
    });
  }

  const client = await pool.connect();

  try {
    await client.query("BEGIN");

    // Is this section already used by a different teacher?
    const duplicate = await client.query(
      `SELECT user_id
       FROM public.users
       WHERE role = 'Teacher'
         AND user_id <> $2
         AND LOWER(TRIM(section)) = LOWER($1)`,
      [section, teacherId]
    );

    if (duplicate.rowCount > 0) {
      await client.query("ROLLBACK");
      return res.status(409).json({
        message: "That section is already taken by another teacher.",
      });
    }

    const teacherResult = await client.query(
      `UPDATE public.users
       SET section = $1
       WHERE user_id = $2 AND role = 'Teacher'
       RETURNING user_id`,
      [section, teacherId]
    );

    if (teacherResult.rowCount === 0) {
      await client.query("ROLLBACK");
      return res.status(404).json({
        message: "Teacher not found.",
      });
    }

    await client.query(
      `UPDATE public.users
       SET section = $1
       WHERE teacher_id = $2 AND role = 'Student'`,
      [section, teacherId]
    );

    await client.query("COMMIT");

    res.json({
      message: "Section updated successfully.",
      section,
    });
  } catch (error) {
    await client.query("ROLLBACK");

    // Two teachers saving the same section at the same moment
    if (error.code === "23505") {
      return res.status(409).json({
        message: "That section is already taken by another teacher.",
      });
    }

    console.error("Update teacher section error:", error);
    res.status(500).json({
      message: "Failed to update section.",
    });
  } finally {
    client.release();
  }
});

// =====================================================
// TEACHER-CREATED ASSESSMENTS
// These are separate from AI reading passage quizzes.
// =====================================================

// GET ALL ASSESSMENTS CREATED BY A TEACHER
app.get("/api/teachers/:teacherId/assessments", async (req, res) => {
  const teacherId = Number(req.params.teacherId);

  if (!isValidId(teacherId)) {
    return res.status(400).json({
      message: "Invalid teacher ID.",
    });
  }

  try {
    const teacher = await pool.query(
      "SELECT user_id FROM public.users WHERE user_id = $1 AND role = 'Teacher'",
      [teacherId]
    );

    if (teacher.rowCount === 0) {
      return res.status(404).json({
        message: "Teacher not found.",
      });
    }

    const result = await pool.query(
      `SELECT assessment_id, teacher_id, title, paragraph, created_at
       FROM public.assessments
       WHERE teacher_id = $1
       ORDER BY created_at DESC, assessment_id DESC`,
      [teacherId]
    );

    res.json(result.rows);
  } catch (error) {
    console.error("Get assessments error:", error);
    res.status(500).json({
      message: "Failed to load assessments.",
    });
  }
});

// CREATE AN ASSESSMENT
app.post("/api/teachers/:teacherId/assessments", async (req, res) => {
  const teacherId = Number(req.params.teacherId);
  const title =
    typeof req.body.title === "string" ? req.body.title.trim() : "";
  const paragraph =
    typeof req.body.paragraph === "string"
      ? req.body.paragraph.trim()
      : "";

  if (!isValidId(teacherId)) {
    return res.status(400).json({
      message: "Invalid teacher ID.",
    });
  }

  if (!title || !paragraph) {
    return res.status(400).json({
      message: "Title and paragraph are required.",
    });
  }

  if (title.length > 255) {
    return res.status(400).json({
      message: "Title must be 255 characters or fewer.",
    });
  }

  try {
    const result = await pool.query(
      `INSERT INTO public.assessments (teacher_id, title, paragraph)
       SELECT user_id, $2, $3
       FROM public.users
       WHERE user_id = $1 AND role = 'Teacher'
       RETURNING assessment_id, teacher_id, title, paragraph, created_at`,
      [teacherId, title, paragraph]
    );

    if (result.rowCount === 0) {
      return res.status(404).json({
        message: "Teacher not found.",
      });
    }

    res.status(201).json({
      message: "Assessment created successfully.",
      assessment: result.rows[0],
    });
  } catch (error) {
    console.error("Create assessment error:", error);
    res.status(500).json({
      message: "Failed to create assessment.",
    });
  }
});

// EDIT A TEACHER-CREATED ASSESSMENT
app.put(
  "/api/teachers/:teacherId/assessments/:assessmentId",
  async (req, res) => {
    const teacherId = Number(req.params.teacherId);
    const assessmentId = Number(req.params.assessmentId);

    const title =
      typeof req.body.title === "string" ? req.body.title.trim() : "";

    const paragraph =
      typeof req.body.paragraph === "string"
        ? req.body.paragraph.trim()
        : "";

    if (!isValidId(teacherId) || !isValidId(assessmentId)) {
      return res.status(400).json({
        message: "Invalid teacher or assessment ID.",
      });
    }

    if (!title || !paragraph) {
      return res.status(400).json({
        message: "Title and paragraph are required.",
      });
    }

    if (title.length > 255) {
      return res.status(400).json({
        message: "Title must be 255 characters or fewer.",
      });
    }

    try {
      const result = await pool.query(
        `UPDATE public.assessments
         SET title = $1,
             paragraph = $2
         WHERE assessment_id = $3
           AND teacher_id = $4
         RETURNING assessment_id, teacher_id, title, paragraph, created_at`,
        [title, paragraph, assessmentId, teacherId]
      );

      if (result.rowCount === 0) {
        return res.status(404).json({
          message: "Assessment not found for this teacher.",
        });
      }

      res.json({
        message: "Assessment updated successfully.",
        assessment: result.rows[0],
      });
    } catch (error) {
      console.error("Edit assessment error:", error);
      res.status(500).json({
        message: "Failed to update assessment.",
      });
    }
  }
);

// DELETE A TEACHER-CREATED ASSESSMENT
app.delete(
  "/api/teachers/:teacherId/assessments/:assessmentId",
  async (req, res) => {
    const teacherId = Number(req.params.teacherId);
    const assessmentId = Number(req.params.assessmentId);

    if (!isValidId(teacherId) || !isValidId(assessmentId)) {
      return res.status(400).json({
        message: "Invalid teacher or assessment ID.",
      });
    }

    try {
      const result = await pool.query(
        `DELETE FROM public.assessments
         WHERE assessment_id = $1
           AND teacher_id = $2
         RETURNING assessment_id`,
        [assessmentId, teacherId]
      );

      if (result.rowCount === 0) {
        return res.status(404).json({
          message: "Assessment not found for this teacher.",
        });
      }

      res.json({
        message: "Assessment deleted successfully.",
        assessment_id: assessmentId,
      });
    } catch (error) {
      console.error("Delete assessment error:", error);
      res.status(500).json({
        message: "Failed to delete assessment.",
      });
    }
  }
);

// ASSIGN AN ASSESSMENT TO A STUDENT
// A NEW ASSIGNMENT REPLACES THE PREVIOUS ACTIVE ONE.
app.post("/api/students/:studentId/assessments", async (req, res) => {
  const studentId = Number(req.params.studentId);
  const teacherId = Number(req.body.teacher_id);
  const assessmentId = Number(req.body.assessment_id);

  if (
    ![studentId, teacherId, assessmentId].every(isValidId)
  ) {
    return res.status(400).json({
      message: "Invalid student, teacher, or assessment ID.",
    });
  }

  const client = await pool.connect();

  try {
    await client.query("BEGIN");

    const student = await client.query(
      `SELECT user_id
       FROM public.users
       WHERE user_id = $1
         AND role = 'Student'
         AND teacher_id = $2
       FOR UPDATE`,
      [studentId, teacherId]
    );

    if (student.rowCount === 0) {
      await client.query("ROLLBACK");
      return res.status(404).json({
        message: "Student not found or not assigned to this teacher.",
      });
    }

    const assessment = await client.query(
      `SELECT assessment_id
       FROM public.assessments
       WHERE assessment_id = $1
         AND teacher_id = $2`,
      [assessmentId, teacherId]
    );

    if (assessment.rowCount === 0) {
      await client.query("ROLLBACK");
      return res.status(404).json({
        message: "Assessment not found for this teacher.",
      });
    }

    await client.query(
      `UPDATE public.student_assessments
       SET status = 'Replaced'
       WHERE student_id = $1 AND status = 'Assigned'`,
      [studentId]
    );

    const inserted = await client.query(
      `INSERT INTO public.student_assessments
         (student_id, assessment_id, status)
       VALUES ($1, $2, 'Assigned')
       RETURNING assignment_id, student_id, assessment_id,
                 assigned_at, status`,
      [studentId, assessmentId]
    );

    await client.query("COMMIT");

    res.status(201).json({
      message: "Assessment assigned successfully.",
      assignment: inserted.rows[0],
    });
  } catch (error) {
    await client.query("ROLLBACK");
    console.error("Assign assessment error:", error);
    res.status(500).json({
      message: "Failed to assign assessment.",
    });
  } finally {
    client.release();
  }
});

// GET THE CURRENT ACTIVE ASSESSMENT FOR A STUDENT
app.get("/api/students/:studentId/assessment", async (req, res) => {
  const studentId = Number(req.params.studentId);

  if (!isValidId(studentId)) {
    return res.status(400).json({
      message: "Invalid student ID.",
    });
  }

  try {
    const student = await pool.query(
      "SELECT user_id FROM public.users WHERE user_id = $1 AND role = 'Student'",
      [studentId]
    );

    if (student.rowCount === 0) {
      return res.status(404).json({
        message: "Student not found.",
      });
    }

    const result = await pool.query(
      `SELECT
         sa.assignment_id,
         sa.status,
         sa.assigned_at,
         a.assessment_id,
         a.title,
         a.paragraph
       FROM public.student_assessments sa
       JOIN public.assessments a
         ON a.assessment_id = sa.assessment_id
       WHERE sa.student_id = $1
         AND sa.status = 'Assigned'
       ORDER BY sa.assigned_at DESC, sa.assignment_id DESC
       LIMIT 1`,
      [studentId]
    );

    res.json({
      assessment: result.rows[0] || null,
    });
  } catch (error) {
    console.error("Get student assessment error:", error);
    res.status(500).json({
      message: "Failed to load assigned assessment.",
    });
  }
});

// GET A STUDENT'S ASSESSMENT HISTORY (only for the student's own teacher)
app.get(
  "/api/teachers/:teacherId/students/:studentId/assessment-history",
  requireRole("Teacher"),
  async (req, res) => {
    const teacherId = Number(req.params.teacherId);
    const studentId = Number(req.params.studentId);

    if (!isValidId(teacherId) || !isValidId(studentId)) {
      return res.status(400).json({ message: "Invalid teacher or student ID." });
    }

    if (Number(req.user.user_id) !== teacherId) {
      return res
        .status(403)
        .json({ message: "You can only view your own students." });
    }

    try {
      const student = await pool.query(
        `SELECT user_id
         FROM public.users
         WHERE user_id = $1 AND teacher_id = $2 AND role = 'Student'`,
        [studentId, teacherId]
      );

      if (student.rowCount === 0) {
        return res
          .status(404)
          .json({ message: "Student not found under this teacher." });
      }

      const result = await pool.query(
        `SELECT
           sa.assignment_id,
           sa.status,
           sa.assigned_at,
           sa.completed_at,
           sa.grade,
           sa.grade_total,
           sa.graded_at,
           a.assessment_id,
           a.title
         FROM public.student_assessments sa
         JOIN public.assessments a ON a.assessment_id = sa.assessment_id
         WHERE sa.student_id = $1
           AND a.teacher_id = $2
           AND sa.status IN ('Assigned', 'Completed')
         ORDER BY COALESCE(sa.completed_at, sa.assigned_at) DESC,
                  sa.assignment_id DESC`,
        [studentId, teacherId]
      );

      res.json(result.rows);
    } catch (error) {
      console.error("Get assessment history error:", error);
      res.status(500).json({ message: "Failed to load assessment history." });
    }
  }
);

// GRADE (OR RE-GRADE) A FINISHED ASSESSMENT
app.put(
  "/api/teachers/:teacherId/student-assessments/:assignmentId/grade",
  requireRole("Teacher"),
  async (req, res) => {
    const teacherId = Number(req.params.teacherId);
    const assignmentId = Number(req.params.assignmentId);
    const grade = Number(req.body.grade);
    const gradeTotal = Number(req.body.grade_total);

    if (!isValidId(teacherId) || !isValidId(assignmentId)) {
      return res.status(400).json({ message: "Invalid teacher or assignment ID." });
    }

    if (Number(req.user.user_id) !== teacherId) {
      return res
        .status(403)
        .json({ message: "You can only grade your own students." });
    }

    if (
      !Number.isFinite(grade) ||
      !Number.isFinite(gradeTotal) ||
      gradeTotal <= 0 ||
      grade < 0 ||
      grade > gradeTotal
    ) {
      return res.status(400).json({
        message: "Enter a score from 0 up to the total (the total must be above 0).",
      });
    }

    try {
      const result = await pool.query(
        `UPDATE public.student_assessments sa
         SET grade = $1,
             grade_total = $2,
             graded_at = CURRENT_TIMESTAMP
         FROM public.assessments a, public.users u
         WHERE sa.assignment_id = $3
           AND a.assessment_id = sa.assessment_id
           AND a.teacher_id = $4
           AND u.user_id = sa.student_id
           AND u.teacher_id = $4
           AND sa.status = 'Completed'
         RETURNING sa.assignment_id, sa.grade, sa.grade_total, sa.graded_at`,
        [grade, gradeTotal, assignmentId, teacherId]
      );

      if (result.rowCount === 0) {
        return res.status(404).json({
          message: "Finished assessment not found for one of your students.",
        });
      }

      res.json({
        message: "Grade saved.",
        assignment: result.rows[0],
      });
    } catch (error) {
      console.error("Save grade error:", error);
      res.status(500).json({ message: "Failed to save the grade." });
    }
  }
);

// FINISH AN ASSESSMENT
app.post("/api/student-assessments/:assignmentId/finish", async (req, res) => {
  const assignmentId = Number(req.params.assignmentId);
  const studentId = Number(req.body.student_id);

  if (!isValidId(assignmentId) || !isValidId(studentId)) {
    return res.status(400).json({
      message: "Invalid assignment or student ID.",
    });
  }

  try {
    const result = await pool.query(
      `UPDATE public.student_assessments
       SET status = 'Completed',
           completed_at = CURRENT_TIMESTAMP
       WHERE assignment_id = $1
         AND student_id = $2
         AND status = 'Assigned'
       RETURNING assignment_id, status, completed_at`,
      [assignmentId, studentId]
    );

    if (result.rowCount === 0) {
      return res.status(404).json({
        message: "Active assessment assignment not found.",
      });
    }

    res.json({
      message: "Assessment completed successfully.",
      assignment: result.rows[0],
    });
  } catch (error) {
    console.error("Finish assessment error:", error);
    res.status(500).json({
      message: "Failed to finish assessment.",
    });
  }
});

// React SPA fallback
app.get("/{*splat}", (req, res) => {
  res.sendFile(path.join(__dirname, "../frontend/dist/index.html"));
});

// =====================================================
// START SERVER
// =====================================================

app.listen(PORT, () => {
  console.log(`Server running on port ${PORT}`);
});
