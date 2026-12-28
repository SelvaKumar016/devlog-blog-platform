import cors from "cors";
import express from "express";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createToken, hashPassword, requireAuth, verifyPassword } from "./auth.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const publicDir = path.resolve(__dirname, "../public");

function mapPost(row) {
  return {
    id: row.id,
    userId: row.user_id,
    authorName: row.author_name,
    title: row.title,
    category: row.category,
    content: row.content,
    commentCount: Number(row.comment_count || 0),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapComment(row) {
  return {
    id: row.id,
    postId: row.post_id,
    userId: row.user_id,
    authorName: row.author_name,
    body: row.body,
    createdAt: row.created_at,
  };
}

export function createApp(dbPool) {
  const app = express();

  app.use(cors());
  app.use(express.json());
  app.use(express.static(publicDir));

  // Health Check
  app.get("/api/health", async (_req, res) => {
    try {
      await dbPool.query("SELECT 1");
      res.json({ success: true, status: "ok", database: "connected" });
    } catch (err) {
      res.status(503).json({ success: false, status: "error", database: "disconnected", message: err.message });
    }
  });

  // Auth: Register
  app.post("/api/auth/register", async (req, res, next) => {
    try {
      const name = typeof req.body?.name === "string" ? req.body.name.trim() : "";
      const email = typeof req.body?.email === "string" ? req.body.email.trim().toLowerCase() : "";
      const password = typeof req.body?.password === "string" ? req.body.password : "";

      if (name.length < 2) {
        return res.status(400).json({ success: false, message: "Name must be at least 2 characters." });
      }
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        return res.status(400).json({ success: false, message: "Enter a valid email address." });
      }
      if (password.length < 6) {
        return res.status(400).json({ success: false, message: "Password must be at least 6 characters." });
      }

      const [existing] = await dbPool.query("SELECT id FROM devlog_users WHERE email = ?", [email]);
      if (existing.length > 0) {
        return res.status(409).json({ success: false, message: "An account with this email already exists." });
      }

      const [result] = await dbPool.query(
        "INSERT INTO devlog_users (name, email, password_hash) VALUES (?, ?, ?)",
        [name, email, hashPassword(password)]
      );

      const user = { id: result.insertId, name, email };
      res.status(201).json({
        success: true,
        message: "Account created!",
        token: createToken(user),
        user,
      });
    } catch (err) {
      next(err);
    }
  });

  // Auth: Login
  app.post("/api/auth/login", async (req, res, next) => {
    try {
      const email = typeof req.body?.email === "string" ? req.body.email.trim().toLowerCase() : "";
      const password = typeof req.body?.password === "string" ? req.body.password : "";

      const [rows] = await dbPool.query("SELECT * FROM devlog_users WHERE email = ?", [email]);
      if (rows.length === 0 || !verifyPassword(password, rows[0].password_hash)) {
        return res.status(401).json({ success: false, message: "Invalid email or password." });
      }

      const user = { id: rows[0].id, name: rows[0].name, email: rows[0].email };
      res.json({
        success: true,
        message: `Welcome back, ${user.name}!`,
        token: createToken(user),
        user,
      });
    } catch (err) {
      next(err);
    }
  });

  app.get("/api/auth/me", requireAuth, (req, res) => {
    res.json({ success: true, user: req.user });
  });

  // Posts: List (Public)
  app.get("/api/posts", async (req, res, next) => {
    try {
      const search = typeof req.query.search === "string" ? req.query.search.trim() : "";
      const category = typeof req.query.category === "string" ? req.query.category.trim() : "";

      const conditions = [];
      const params = [];

      if (search) {
        conditions.push("(p.title LIKE ? OR p.content LIKE ? OR p.author_name LIKE ?)");
        params.push(`%${search}%`, `%${search}%`, `%${search}%`);
      }
      if (category && category !== "All") {
        conditions.push("p.category = ?");
        params.push(category);
      }

      const where = conditions.length > 0 ? `WHERE ${conditions.join(" AND ")}` : "";
      const [rows] = await dbPool.query(
        `SELECT p.*, (SELECT COUNT(*) FROM devlog_comments c WHERE c.post_id = p.id) AS comment_count
         FROM devlog_posts p
         ${where}
         ORDER BY p.id DESC`,
        params
      );

      res.json({ success: true, count: rows.length, data: rows.map(mapPost) });
    } catch (err) {
      next(err);
    }
  });

  // Posts: Single Post with Comments (Public)
  app.get("/api/posts/:id", async (req, res, next) => {
    try {
      const id = Number(req.params.id);
      const [postRows] = await dbPool.query(
        `SELECT p.*, (SELECT COUNT(*) FROM devlog_comments c WHERE c.post_id = p.id) AS comment_count
         FROM devlog_posts p WHERE p.id = ?`,
        [id]
      );
      if (postRows.length === 0) {
        return res.status(404).json({ success: false, message: "Post not found." });
      }

      const [commentRows] = await dbPool.query(
        "SELECT * FROM devlog_comments WHERE post_id = ? ORDER BY id ASC",
        [id]
      );

      res.json({
        success: true,
        data: {
          ...mapPost(postRows[0]),
          comments: commentRows.map(mapComment),
        },
      });
    } catch (err) {
      next(err);
    }
  });

  // Posts: Create (Authenticated)
  app.post("/api/posts", requireAuth, async (req, res, next) => {
    try {
      const title = typeof req.body?.title === "string" ? req.body.title.trim() : "";
      const category = typeof req.body?.category === "string" ? req.body.category.trim() : "Web Dev";
      const content = typeof req.body?.content === "string" ? req.body.content.trim() : "";

      if (title.length < 3 || content.length < 10) {
        return res.status(400).json({
          success: false,
          message: "Title (3+ chars) and content (10+ chars) are required.",
        });
      }

      const [result] = await dbPool.query(
        `INSERT INTO devlog_posts (user_id, author_name, title, category, content)
         VALUES (?, ?, ?, ?, ?)`,
        [req.user.id, req.user.name, title, category, content]
      );

      const [rows] = await dbPool.query("SELECT * FROM devlog_posts WHERE id = ?", [result.insertId]);
      res.status(201).json({
        success: true,
        message: "Blog post published!",
        data: mapPost({ ...rows[0], comment_count: 0 }),
      });
    } catch (err) {
      next(err);
    }
  });

  // Posts: Update (Author only)
  app.put("/api/posts/:id", requireAuth, async (req, res, next) => {
    try {
      const id = Number(req.params.id);
      const title = typeof req.body?.title === "string" ? req.body.title.trim() : "";
      const category = typeof req.body?.category === "string" ? req.body.category.trim() : "Web Dev";
      const content = typeof req.body?.content === "string" ? req.body.content.trim() : "";

      if (title.length < 3 || content.length < 10) {
        return res.status(400).json({
          success: false,
          message: "Title (3+ chars) and content (10+ chars) are required.",
        });
      }

      const [result] = await dbPool.query(
        `UPDATE devlog_posts
         SET title = ?, category = ?, content = ?, updated_at = NOW()
         WHERE id = ? AND user_id = ?`,
        [title, category, content, id, req.user.id]
      );

      if (result.affectedRows === 0) {
        return res.status(404).json({ success: false, message: "Post not found or you are not the author." });
      }

      const [rows] = await dbPool.query("SELECT * FROM devlog_posts WHERE id = ?", [id]);
      res.json({
        success: true,
        message: "Post updated!",
        data: mapPost(rows[0]),
      });
    } catch (err) {
      next(err);
    }
  });

  // Posts: Delete (Author only)
  app.delete("/api/posts/:id", requireAuth, async (req, res, next) => {
    try {
      const id = Number(req.params.id);
      const [result] = await dbPool.query(
        "DELETE FROM devlog_posts WHERE id = ? AND user_id = ?",
        [id, req.user.id]
      );
      if (result.affectedRows === 0) {
        return res.status(404).json({ success: false, message: "Post not found or you are not the author." });
      }

      await dbPool.query("DELETE FROM devlog_comments WHERE post_id = ?", [id]);
      res.json({ success: true, message: "Post deleted." });
    } catch (err) {
      next(err);
    }
  });

  // Comments: Add Comment (Authenticated)
  app.post("/api/posts/:id/comments", requireAuth, async (req, res, next) => {
    try {
      const postId = Number(req.params.id);
      const body = typeof req.body?.body === "string" ? req.body.body.trim() : "";

      if (body.length < 2) {
        return res.status(400).json({ success: false, message: "Comment cannot be empty." });
      }

      const [postRows] = await dbPool.query("SELECT id FROM devlog_posts WHERE id = ?", [postId]);
      if (postRows.length === 0) {
        return res.status(404).json({ success: false, message: "Post not found." });
      }

      const [result] = await dbPool.query(
        `INSERT INTO devlog_comments (post_id, user_id, author_name, body)
         VALUES (?, ?, ?, ?)`,
        [postId, req.user.id, req.user.name, body]
      );

      const [rows] = await dbPool.query("SELECT * FROM devlog_comments WHERE id = ?", [result.insertId]);
      res.status(201).json({
        success: true,
        message: "Comment posted!",
        data: mapComment(rows[0]),
      });
    } catch (err) {
      next(err);
    }
  });

  // Comments: Delete Comment (Comment Author only)
  app.delete("/api/comments/:id", requireAuth, async (req, res, next) => {
    try {
      const id = Number(req.params.id);
      const [result] = await dbPool.query(
        "DELETE FROM devlog_comments WHERE id = ? AND user_id = ?",
        [id, req.user.id]
      );
      if (result.affectedRows === 0) {
        return res.status(404).json({ success: false, message: "Comment not found or access denied." });
      }
      res.json({ success: true, message: "Comment removed." });
    } catch (err) {
      next(err);
    }
  });

  // SPA fallback
  app.get("*", (req, res) => {
    if (req.path.startsWith("/api/")) {
      return res.status(404).json({ success: false, message: "API endpoint not found." });
    }
    res.sendFile(path.join(publicDir, "index.html"));
  });

  app.use((err, _req, res, _next) => {
    console.error("Server error:", err);
    res.status(500).json({ success: false, message: "Internal server error." });
  });

  return app;
}
