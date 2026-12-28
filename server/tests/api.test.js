import assert from "node:assert/strict";
import test from "node:test";
import { createApp } from "../app.js";

function createMockDbPool() {
  const users = [];
  const posts = [];
  const comments = [];
  let nextUserId = 1;
  let nextPostId = 1;
  let nextCommentId = 1;

  return {
    async query(sql, params = []) {
      const upper = sql.trim().toUpperCase();
      if (upper === "SELECT 1") return [[{ 1: 1 }]];
      if (upper.startsWith("SELECT ID FROM DEVLOG_USERS WHERE EMAIL = ?")) {
        return [users.filter((u) => u.email === params[0]).map((u) => ({ id: u.id }))];
      }
      if (upper.startsWith("INSERT INTO DEVLOG_USERS")) {
        const u = { id: nextUserId++, name: params[0], email: params[1], password_hash: params[2] };
        users.push(u);
        return [{ insertId: u.id }];
      }
      if (upper.startsWith("SELECT * FROM DEVLOG_USERS WHERE EMAIL = ?")) {
        return [users.filter((u) => u.email === params[0])];
      }
      if (upper.startsWith("INSERT INTO DEVLOG_POSTS")) {
        const p = {
          id: nextPostId++,
          user_id: params[0],
          author_name: params[1],
          title: params[2],
          category: params[3],
          content: params[4],
          created_at: new Date().toISOString(),
          updated_at: null,
        };
        posts.push(p);
        return [{ insertId: p.id }];
      }
      if (upper.startsWith("SELECT * FROM DEVLOG_POSTS WHERE ID = ?")) {
        return [posts.filter((p) => p.id === Number(params[0]))];
      }
      if (upper.startsWith("SELECT ID FROM DEVLOG_POSTS WHERE ID = ?")) {
        return [posts.filter((p) => p.id === Number(params[0])).map((p) => ({ id: p.id }))];
      }
      if (upper.includes("FROM DEVLOG_POSTS P WHERE P.ID = ?")) {
        const found = posts.filter((p) => p.id === Number(params[0])).map((p) => ({
          ...p,
          comment_count: comments.filter((c) => c.post_id === p.id).length,
        }));
        return [found];
      }
      if (upper.startsWith("UPDATE DEVLOG_POSTS")) {
        const [title, category, content, id, userId] = params;
        const idx = posts.findIndex((p) => p.id === Number(id) && p.user_id === Number(userId));
        if (idx === -1) return [{ affectedRows: 0 }];
        posts[idx] = { ...posts[idx], title, category, content };
        return [{ affectedRows: 1 }];
      }
      if (upper.startsWith("DELETE FROM DEVLOG_POSTS")) {
        const [id, userId] = params;
        const idx = posts.findIndex((p) => p.id === Number(id) && p.user_id === Number(userId));
        if (idx === -1) return [{ affectedRows: 0 }];
        posts.splice(idx, 1);
        return [{ affectedRows: 1 }];
      }
      if (upper.startsWith("INSERT INTO DEVLOG_COMMENTS")) {
        const c = {
          id: nextCommentId++,
          post_id: params[0],
          user_id: params[1],
          author_name: params[2],
          body: params[3],
          created_at: new Date().toISOString(),
        };
        comments.push(c);
        return [{ insertId: c.id }];
      }
      if (upper.startsWith("SELECT * FROM DEVLOG_COMMENTS WHERE ID = ?")) {
        return [comments.filter((c) => c.id === Number(params[0]))];
      }
      if (upper.startsWith("SELECT * FROM DEVLOG_COMMENTS WHERE POST_ID = ?")) {
        return [comments.filter((c) => c.post_id === Number(params[0]))];
      }
      if (upper.startsWith("DELETE FROM DEVLOG_COMMENTS WHERE POST_ID = ?")) {
        for (let i = comments.length - 1; i >= 0; i--) {
          if (comments[i].post_id === Number(params[0])) comments.splice(i, 1);
        }
        return [{ affectedRows: 1 }];
      }
      throw new Error(`Unexpected SQL: ${sql}`);
    },
  };
}

test("DevLog API supports auth, post CRUD, ownership checks, and comments", async () => {
  const app = createApp(createMockDbPool());
  const server = app.listen(0);
  const { port } = server.address();
  const base = `http://127.0.0.1:${port}`;

  try {
    const regA = await (
      await fetch(`${base}/api/auth/register`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: "Selva Kumar", email: "selva@blog.com", password: "password123" }),
      })
    ).json();
    const regB = await (
      await fetch(`${base}/api/auth/register`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: "Reader", email: "reader@blog.com", password: "password123" }),
      })
    ).json();

    // User A publishes post
    const postRes = await fetch(`${base}/api/posts`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${regA.token}` },
      body: JSON.stringify({
        title: "Full-Stack Journey",
        category: "Web Dev",
        content: "Building real-world apps with Express and MySQL is fun!",
      }),
    });
    assert.equal(postRes.status, 201);
    const postId = (await postRes.json()).data.id;

    // User B cannot delete User A's post
    const blockedDel = await fetch(`${base}/api/posts/${postId}`, {
      method: "DELETE",
      headers: { Authorization: `Bearer ${regB.token}` },
    });
    assert.equal(blockedDel.status, 404);

    // User B adds a comment
    const commentRes = await fetch(`${base}/api/posts/${postId}/comments`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${regB.token}` },
      body: JSON.stringify({ body: "Awesome post! Very helpful." }),
    });
    assert.equal(commentRes.status, 201);

    // Fetch single post with comments
    const detail = await (await fetch(`${base}/api/posts/${postId}`)).json();
    assert.equal(detail.data.comments.length, 1);

    // User A updates & deletes own post
    const updRes = await fetch(`${base}/api/posts/${postId}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${regA.token}` },
      body: JSON.stringify({
        title: "Full-Stack Journey (Updated)",
        category: "Web Dev",
        content: "Updated content with REST API tips.",
      }),
    });
    assert.equal(updRes.status, 200);

    const delRes = await fetch(`${base}/api/posts/${postId}`, {
      method: "DELETE",
      headers: { Authorization: `Bearer ${regA.token}` },
    });
    assert.equal(delRes.status, 200);
  } finally {
    server.close();
  }
});
