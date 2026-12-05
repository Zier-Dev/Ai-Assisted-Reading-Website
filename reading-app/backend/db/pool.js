const { Pool } = require("pg");

require("dotenv").config({
  path: require("path").join(__dirname, "..", ".env")
});

console.log(
  "DATABASE_URL loaded:",
  process.env.DATABASE_URL ? "YES" : "NO"
);

console.log(
  "DATABASE_URL host:",
  process.env.DATABASE_URL
    ? new URL(process.env.DATABASE_URL).hostname
    : "MISSING"
);

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: {
    rejectUnauthorized: false
  }
});

module.exports = pool;