import mysql from "mysql2/promise";
import { hashPassword } from "./auth.js";

const dbConfig = {
  host: process.env.DB_HOST || "localhost",
  port: Number(process.env.DB_PORT || 3306),
  user: process.env.DB_USER || "root",
  password: process.env.DB_PASSWORD || "",
  database: process.env.DB_NAME || "devlog_db",
  ...(process.env.DB_SSL === "true" ? { ssl: { rejectUnauthorized: false } } : {}),
  connectTimeout: 20000,
  waitForConnections: true,
  connectionLimit: 10,
  queueLimit: 0,
};

export const pool = mysql.createPool(dbConfig);

export async function initializeDatabase() {
  const isLocal = dbConfig.host === "localhost" || dbConfig.host === "127.0.0.1";
  if (isLocal) {
    const { database, ...serverConfig } = dbConfig;
    const conn = await mysql.createConnection(serverConfig);
    try {
      await conn.query(
        `CREATE DATABASE IF NOT EXISTS \`${database}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`
      );
    } finally {
      await conn.end();
    }
  }

  await pool.query(`
    CREATE TABLE IF NOT EXISTS devlog_users (
      id INT AUTO_INCREMENT PRIMARY KEY,
      name VARCHAR(120) NOT NULL,
      email VARCHAR(160) NOT NULL UNIQUE,
      password_hash VARCHAR(255) NOT NULL,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    )
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS devlog_posts (
      id INT AUTO_INCREMENT PRIMARY KEY,
      user_id INT NOT NULL,
      author_name VARCHAR(120) NOT NULL,
      title VARCHAR(200) NOT NULL,
      category VARCHAR(50) NOT NULL DEFAULT 'Web Dev',
      content TEXT NOT NULL,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME DEFAULT NULL,
      INDEX idx_devlog_post_user (user_id)
    )
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS devlog_comments (
      id INT AUTO_INCREMENT PRIMARY KEY,
      post_id INT NOT NULL,
      user_id INT NOT NULL,
      author_name VARCHAR(120) NOT NULL,
      body TEXT NOT NULL,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      INDEX idx_devlog_comment_post (post_id)
    )
  `);

  // Seed default demo author account
  const [userRows] = await pool.query("SELECT id, name FROM devlog_users WHERE email = ?", [
    "author@devlog.com",
  ]);
  let authorId;
  if (userRows.length === 0) {
    const [ins] = await pool.query(
      "INSERT INTO devlog_users (name, email, password_hash) VALUES (?, ?, ?)",
      ["Selva Kumar R", "author@devlog.com", hashPassword("author123")]
    );
    authorId = ins.insertId;
  } else {
    authorId = userRows[0].id;
  }

  // Seed sample blog posts if empty
  const [postCount] = await pool.query("SELECT COUNT(*) AS cnt FROM devlog_posts");
  if (Number(postCount[0]?.cnt || 0) === 0) {
    const seedPosts = [
      {
        title: "Building AuthentiX: Smart Device Health Analysis with Raspberry Pi & AI",
        category: "AI & ML",
        content:
          "Buying second-hand electronics often feels like a gamble. With AuthentiX, we combined Raspberry Pi hardware testing with Python and AI scoring to evaluate device health and generate a clear trust score.\n\nBy automating diagnostics instead of relying on visual checks alone, buyers and sellers get objective transparency. The biggest lesson was keeping hardware tests reliable and turning raw metrics into a human-friendly report.",
      },
      {
        title: "Designing Clean REST APIs with Node.js, Express.js & MySQL",
        category: "Backend",
        content:
          "When moving from static frontend apps to full-stack engineering, designing a predictable REST API is essential. Separate routes, validation middleware, and clear HTTP status codes (200, 201, 400, 401, 403, 404, 409) make debugging much easier.\n\nPairing Express.js with parameterized mysql2 queries protects against SQL injection while keeping database code readable and fast to deploy on cloud platforms like Render.",
      },
      {
        title: "Why Semantic HTML & Mobile-First CSS Still Matter in 2027",
        category: "Web Dev",
        content:
          "Modern frameworks are great, but strong fundamentals make every UI better. Semantic elements like <header>, <nav>, <main>, <article>, and <footer> improve accessibility and SEO automatically.\n\nUsing CSS Grid with minmax(0, 1fr) and simple media queries helps cards align cleanly side by side on laptops and stack smoothly on narrow phone screens without horizontal overflow.",
      },
    ];

    let firstPostId = null;
    for (const p of seedPosts) {
      const [res] = await pool.query(
        `INSERT INTO devlog_posts (user_id, author_name, title, category, content)
         VALUES (?, ?, ?, ?, ?)`,
        [authorId, "Selva Kumar R", p.title, p.category, p.content]
      );
      if (!firstPostId) firstPostId = res.insertId;
    }

    if (firstPostId) {
      await pool.query(
        `INSERT INTO devlog_comments (post_id, user_id, author_name, body)
         VALUES (?, ?, ?, ?)`,
        [
          firstPostId,
          authorId,
          "Selva Kumar R",
          "Thanks for reading! Feel free to sign in and share your thoughts or questions below.",
        ]
      );
    }
  }

  await pool.query("SELECT 1");
}
