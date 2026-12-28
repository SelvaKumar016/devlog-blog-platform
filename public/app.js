const TOKEN_KEY = "devlog_token";
let currentUser = null;
let activeCategory = "All";
let editingPostId = null;
let activePost = null;
let authMode = "login";

function escapeHtml(val) {
  return String(val || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function formatDate(iso) {
  if (!iso) return "";
  return new Date(iso).toLocaleDateString("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

function showToast(msg, type = "success") {
  const el = document.getElementById("toast");
  el.className = `toast ${type}`;
  el.textContent = msg;
  el.classList.remove("hidden");
  setTimeout(() => el.classList.add("hidden"), 3200);
}

function getToken() {
  return localStorage.getItem(TOKEN_KEY) || "";
}

async function apiFetch(path, options = {}) {
  const token = getToken();
  const res = await fetch(path, {
    ...options,
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(options.headers || {}),
    },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.message || `Request failed (${res.status})`);
  return data;
}

// Theme
const themeBtn = document.getElementById("theme-toggle");
function applyTheme(theme) {
  document.documentElement.setAttribute("data-theme", theme);
  themeBtn.textContent = theme === "dark" ? "☀️" : "🌙";
  localStorage.setItem("devlog_theme", theme);
}
applyTheme(localStorage.getItem("devlog_theme") || "dark");
themeBtn.addEventListener("click", () => {
  applyTheme(document.documentElement.getAttribute("data-theme") === "dark" ? "light" : "dark");
});

// Posts Feed
async function loadPosts() {
  const search = document.getElementById("search-input").value.trim();
  const params = new URLSearchParams();
  if (search) params.set("search", search);
  if (activeCategory !== "All") params.set("category", activeCategory);

  try {
    const res = await apiFetch(`/api/posts?${params.toString()}`);
    const posts = res.data || [];
    const grid = document.getElementById("posts-grid");

    if (posts.length === 0) {
      grid.innerHTML = `<div class="panel empty-panel">No blog posts found. Click <strong>+ Write Post</strong> to publish one!</div>`;
      return;
    }

    grid.innerHTML = posts
      .map((p) => {
        const excerpt = p.content.length > 170 ? `${p.content.slice(0, 170)}...` : p.content;
        return `
          <article class="post-card">
            <div class="post-top">
              <span class="cat-tag">${escapeHtml(p.category)}</span>
              <span class="muted">${formatDate(p.createdAt)}</span>
            </div>
            <h3>${escapeHtml(p.title)}</h3>
            <p class="post-excerpt">${escapeHtml(excerpt)}</p>
            <div class="post-foot">
              <span>By <strong>${escapeHtml(p.authorName)}</strong> • ${p.commentCount} comment(s)</span>
              <button class="btn btn-secondary btn-sm read-btn" data-id="${p.id}" type="button">Read &amp; Comment</button>
            </div>
          </article>
        `;
      })
      .join("");

    grid.querySelectorAll(".read-btn").forEach((btn) => {
      btn.addEventListener("click", () => openReader(Number(btn.dataset.id)));
    });
  } catch (err) {
    document.getElementById("posts-grid").innerHTML = `<div class="panel empty-panel">${escapeHtml(err.message)}</div>`;
  }
}

document.querySelectorAll(".cat-pill").forEach((pill) => {
  pill.addEventListener("click", () => {
    document.querySelectorAll(".cat-pill").forEach((p) => p.classList.remove("active"));
    pill.classList.add("active");
    activeCategory = pill.dataset.cat;
    loadPosts();
  });
});

let searchTimer = null;
document.getElementById("search-input").addEventListener("input", () => {
  clearTimeout(searchTimer);
  searchTimer = setTimeout(loadPosts, 200);
});

// Post Editor
const postForm = document.getElementById("post-form");
function resetEditor() {
  editingPostId = null;
  postForm.reset();
  document.getElementById("editor-title").textContent = "Write a New Blog Post";
  document.getElementById("publish-post-btn").textContent = "Publish Post";
}

document.getElementById("write-post-btn").addEventListener("click", () => {
  if (!currentUser) {
    openAuthModal("login");
    showToast("Please sign in to write a blog post.", "error");
    return;
  }
  resetEditor();
  postForm.classList.remove("hidden");
  postForm.scrollIntoView({ behavior: "smooth" });
});
document.getElementById("close-editor-btn").addEventListener("click", () => {
  resetEditor();
  postForm.classList.add("hidden");
});
document.getElementById("clear-post-btn").addEventListener("click", resetEditor);

postForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  const payload = {
    title: document.getElementById("post-title").value.trim(),
    category: document.getElementById("post-category").value,
    content: document.getElementById("post-content").value.trim(),
  };

  try {
    if (editingPostId) {
      await apiFetch(`/api/posts/${editingPostId}`, { method: "PUT", body: JSON.stringify(payload) });
      showToast("Post updated!");
    } else {
      await apiFetch("/api/posts", { method: "POST", body: JSON.stringify(payload) });
      showToast("Post published!");
    }
    resetEditor();
    postForm.classList.add("hidden");
    loadPosts();
  } catch (err) {
    showToast(err.message, "error");
  }
});

// Post Reader & Comments Modal
const readerModal = document.getElementById("reader-modal");
document.getElementById("reader-close-btn").addEventListener("click", () => readerModal.classList.add("hidden"));

async function openReader(postId) {
  try {
    const res = await apiFetch(`/api/posts/${postId}`);
    activePost = res.data;
    document.getElementById("reader-category").textContent = activePost.category;
    document.getElementById("reader-title").textContent = activePost.title;
    document.getElementById("reader-meta").textContent = `By ${activePost.authorName} • ${formatDate(activePost.createdAt)}`;
    document.getElementById("reader-content").textContent = activePost.content;

    const isOwner = currentUser && Number(currentUser.id) === Number(activePost.userId);
    document.getElementById("reader-owner-actions").classList.toggle("hidden", !isOwner);

    renderComments(activePost.comments || []);
    readerModal.classList.remove("hidden");
  } catch (err) {
    showToast(err.message, "error");
  }
}

function renderComments(comments) {
  document.getElementById("comment-count").textContent = comments.length;
  const list = document.getElementById("comments-list");
  if (comments.length === 0) {
    list.innerHTML = `<p class="muted">No comments yet. Be the first to comment!</p>`;
    return;
  }

  list.innerHTML = comments
    .map((c) => {
      const canDelete = currentUser && Number(currentUser.id) === Number(c.userId);
      const delBtn = canDelete
        ? `<button class="del-comment" data-id="${c.id}" type="button">Delete</button>`
        : "";
      return `
        <div class="comment-item">
          <div class="comment-head">
            <span><strong>${escapeHtml(c.authorName)}</strong> • ${formatDate(c.createdAt)}</span>
            ${delBtn}
          </div>
          <div>${escapeHtml(c.body)}</div>
        </div>
      `;
    })
    .join("");

  list.querySelectorAll(".del-comment").forEach((btn) => {
    btn.addEventListener("click", async () => {
      try {
        await apiFetch(`/api/comments/${btn.dataset.id}`, { method: "DELETE" });
        showToast("Comment removed.");
        await openReader(activePost.id);
        loadPosts();
      } catch (err) {
        showToast(err.message, "error");
      }
    });
  });
}

document.getElementById("reader-edit-btn").addEventListener("click", () => {
  if (!activePost) return;
  editingPostId = activePost.id;
  document.getElementById("editor-title").textContent = "Edit Blog Post";
  document.getElementById("publish-post-btn").textContent = "Update Post";
  document.getElementById("post-title").value = activePost.title;
  document.getElementById("post-category").value = activePost.category;
  document.getElementById("post-content").value = activePost.content;
  readerModal.classList.add("hidden");
  postForm.classList.remove("hidden");
  postForm.scrollIntoView({ behavior: "smooth" });
});

document.getElementById("reader-delete-btn").addEventListener("click", async () => {
  if (!activePost || !confirm(`Delete "${activePost.title}"?`)) return;
  try {
    await apiFetch(`/api/posts/${activePost.id}`, { method: "DELETE" });
    readerModal.classList.add("hidden");
    showToast("Post deleted.");
    loadPosts();
  } catch (err) {
    showToast(err.message, "error");
  }
});

document.getElementById("comment-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  if (!currentUser) {
    readerModal.classList.add("hidden");
    openAuthModal("login");
    showToast("Please sign in to post a comment.", "error");
    return;
  }
  const body = document.getElementById("comment-body").value.trim();
  try {
    await apiFetch(`/api/posts/${activePost.id}/comments`, {
      method: "POST",
      body: JSON.stringify({ body }),
    });
    document.getElementById("comment-body").value = "";
    showToast("Comment posted!");
    await openReader(activePost.id);
    loadPosts();
  } catch (err) {
    showToast(err.message, "error");
  }
});

// Auth Modal
const authModal = document.getElementById("auth-modal");
function openAuthModal(mode = "login") {
  authMode = mode;
  document.getElementById("tab-login").classList.toggle("active", mode === "login");
  document.getElementById("tab-register").classList.toggle("active", mode === "register");
  document.getElementById("auth-name-wrap").classList.toggle("hidden", mode === "login");
  document.getElementById("auth-submit-btn").textContent = mode === "login" ? "Sign In" : "Create Account";
  document.getElementById("auth-title").textContent = mode === "login" ? "Sign In to DevLog" : "Create Account";
  document.getElementById("auth-error").textContent = "";
  authModal.classList.remove("hidden");
}

document.getElementById("auth-open-btn").addEventListener("click", () => openAuthModal("login"));
document.getElementById("auth-close-btn").addEventListener("click", () => authModal.classList.add("hidden"));
document.getElementById("tab-login").addEventListener("click", () => openAuthModal("login"));
document.getElementById("tab-register").addEventListener("click", () => openAuthModal("register"));

document.getElementById("fill-demo-btn").addEventListener("click", () => {
  openAuthModal("login");
  document.getElementById("auth-email").value = "author@devlog.com";
  document.getElementById("auth-password").value = "author123";
});

function updateUserUi() {
  const loggedIn = Boolean(currentUser);
  document.getElementById("auth-open-btn").classList.toggle("hidden", loggedIn);
  document.getElementById("user-pill").classList.toggle("hidden", !loggedIn);
  if (loggedIn) {
    document.getElementById("user-name-label").textContent = currentUser.name;
  }
}

document.getElementById("auth-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const errEl = document.getElementById("auth-error");
  errEl.textContent = "";
  const email = document.getElementById("auth-email").value.trim();
  const password = document.getElementById("auth-password").value;
  const name = document.getElementById("auth-name").value.trim();

  try {
    const endpoint = authMode === "login" ? "/api/auth/login" : "/api/auth/register";
    const body = authMode === "login" ? { email, password } : { name, email, password };
    const data = await apiFetch(endpoint, { method: "POST", body: JSON.stringify(body) });
    localStorage.setItem(TOKEN_KEY, data.token);
    currentUser = data.user;
    updateUserUi();
    authModal.classList.add("hidden");
    showToast(data.message);
  } catch (err) {
    errEl.textContent = err.message;
  }
});

document.getElementById("logout-btn").addEventListener("click", () => {
  localStorage.removeItem(TOKEN_KEY);
  currentUser = null;
  updateUserUi();
  postForm.classList.add("hidden");
  showToast("Logged out.");
});

async function bootstrap() {
  if (getToken()) {
    try {
      const res = await apiFetch("/api/auth/me");
      currentUser = res.user;
    } catch {
      localStorage.removeItem(TOKEN_KEY);
    }
  }
  updateUserUi();
  loadPosts();
}
bootstrap();
