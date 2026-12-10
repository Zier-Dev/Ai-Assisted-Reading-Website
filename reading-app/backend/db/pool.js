const { Pool } = require("pg");
const path = require("path");

require("dotenv").config({
  path: path.join(__dirname, "..", ".env"),
});

if (!process.env.DATABASE_URL) {
  throw new Error("DATABASE_URL is missing. Check your backend .env file.");
}

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: {
    rejectUnauthorized: false,
  },
});

pool.on("error", (error) => {
  console.error("Unexpected PostgreSQL pool error:", error);
});

module.exports = pool;