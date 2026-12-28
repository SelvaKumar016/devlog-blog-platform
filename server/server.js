import "dotenv/config";
import { createApp } from "./app.js";
import { initializeDatabase, pool } from "./db.js";

const PORT = Number(process.env.PORT || 5090);
const app = createApp(pool);

async function start() {
  try {
    await initializeDatabase();
    console.log(
      `MySQL connected & DevLog tables ready (database: ${process.env.DB_NAME || "devlog_db"}).`
    );
  } catch (err) {
    console.warn("Warning: Could not initialize MySQL on startup:", err.message);
  }

  app.listen(PORT, () => {
    console.log(`DevLog Blog Platform running at http://localhost:${PORT}`);
  });
}

start();
