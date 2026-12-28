# DevLog — Full-Stack Blog Platform with Comments

A full-stack blogging platform built with **HTML5, CSS3, JavaScript**, **Node.js, Express.js**, and **MySQL**.

## Key Features
- **Authentication:** User registration, login, and protected routes with salted `scrypt` password hashing & signed Bearer tokens.
- **Blog Post CRUD:** Publish, read, search, filter by category, edit, and delete posts (strict author-only edit/delete).
- **Comments Section:** Authenticated users can comment on any article and delete their own comments.
- **Demo Author Login:** `author@devlog.com` / `author123`

## Run Locally
```powershell
npm install
npm start
```
Open `http://localhost:5090`.

## Deploy on Render
- **Build Command:** `npm install`
- **Start Command:** `npm start`
- **Environment Variables:** `DB_HOST`, `DB_PORT`, `DB_USER`, `DB_PASSWORD`, `DB_NAME`, `JWT_SECRET`
