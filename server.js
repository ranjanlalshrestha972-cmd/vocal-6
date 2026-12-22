import "dotenv/config";
import express from "express";
import session from "express-session";
import SQLiteStoreFactory from "connect-sqlite3";
import Database from "better-sqlite3";
import bcrypt from "bcryptjs";
import helmet from "helmet";
import multer from "multer";
import path from "node:path";
import fs from "node:fs";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const app = express();
const PORT = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === "production";
const dataDir = "/tmp/v6-data";
const uploadDir = "/tmp/v6-uploads";
const leaderboardUploadDir = path.join(uploadDir, "leaderboard");

fs.mkdirSync(dataDir, { recursive: true });
fs.mkdirSync(uploadDir, { recursive: true });
fs.mkdirSync(leaderboardUploadDir, { recursive: true });

const db = new Database(path.join(dataDir, "phantom.sqlite"));
db.pragma("journal_mode = WAL");
db.pragma("foreign_keys = ON");

db.exec(`
  CREATE TABLE IF NOT EXISTS admins (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    username TEXT NOT NULL UNIQUE,
    password_hash TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
  CREATE TABLE IF NOT EXISTS tournaments (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    title TEXT NOT NULL,
    game TEXT NOT NULL CHECK(game IN ('Free Fire','Mobile Legends','eFootball')),
    description TEXT DEFAULT '',
    fee REAL NOT NULL DEFAULT 0,
    status TEXT NOT NULL DEFAULT 'open' CHECK(status IN ('draft','open','closed','completed')),
    start_date TEXT DEFAULT '',
    max_teams INTEGER DEFAULT 0,
    youtube_url TEXT DEFAULT '',
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
  CREATE TABLE IF NOT EXISTS registrations (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    tournament_id INTEGER NOT NULL REFERENCES tournaments(id) ON DELETE CASCADE,
    registration_code TEXT NOT NULL UNIQUE,
    team_name TEXT NOT NULL,
    manager_name TEXT NOT NULL,
    manager_phone TEXT NOT NULL,
    manager_email TEXT DEFAULT '',
    players_json TEXT NOT NULL,
    transaction_ref TEXT NOT NULL,
    payment_screenshot TEXT DEFAULT '',
    social_confirmed INTEGER NOT NULL DEFAULT 0,
    payment_status TEXT NOT NULL DEFAULT 'pending' CHECK(payment_status IN ('pending','review','approved','rejected')),
    admin_note TEXT DEFAULT '',
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE(tournament_id, team_name)
  );
  CREATE TABLE IF NOT EXISTS settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL DEFAULT ''
  );
  CREATE TABLE IF NOT EXISTS leaderboard_slots (
    rank INTEGER PRIMARY KEY CHECK(rank IN (1,2,3)),
    name TEXT NOT NULL DEFAULT '',
    points TEXT NOT NULL DEFAULT '',
    image_path TEXT NOT NULL DEFAULT '',
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
`);

for (const rank of [1, 2, 3]) {
  db.prepare("INSERT OR IGNORE INTO leaderboard_slots(rank,name,points,image_path) VALUES(?,'','','')").run(rank);
}

const settingsDefaults = {
  instagram_url: "https://www.instagram.com/",
  tiktok_url: "https://www.tiktok.com/",
  youtube_url: "https://www.youtube.com/",
  payment_qr: process.env.PAYMENT_QR || "/Screenshot%202026-12-13%20203948.png",
  announcement: "Welcome to Vocal 6 Tournament. Choose your game and register your squad."
};
for (const [key, value] of Object.entries(settingsDefaults)) {
  db.prepare("INSERT OR IGNORE INTO settings(key,value) VALUES(?,?)").run(key, value);
}

const adminUsername = process.env.ADMIN_USERNAME || "admin";
const adminPassword = process.env.ADMIN_PASSWORD || "ChangeThisPassword123!";
if (!db.prepare("SELECT id FROM admins WHERE username=?").get(adminUsername)) {
  const hash = bcrypt.hashSync(adminPassword, 12);
  db.prepare("INSERT INTO admins(username,password_hash) VALUES(?,?)").run(adminUsername, hash);
}

if (db.prepare("SELECT COUNT(*) AS n FROM tournaments").get().n === 0) {
  const seed = db.prepare(`INSERT INTO tournaments(title,game,description,fee,status,start_date,max_teams)
    VALUES(?,?,?,?,?,?,?)`);
  seed.run("Vocal 6 Opening Cup", "Free Fire", "The opening Vocal 6 community tournament. Register your five-player squad.", 300, "open", "", 32);
  seed.run("Legends Clash", "Mobile Legends", "Show your team's coordination in the arena.", 300, "draft", "", 16);
  seed.run("Vocal 6 eFootball League", "eFootball", "Competitive eFootball event. Contact the manager for match format.", 200, "draft", "", 32);
}

app.set("trust proxy", 1);
app.use(helmet({
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      scriptSrc: ["'self'"],
      styleSrc: ["'self'", "'unsafe-inline'", "https://fonts.googleapis.com"],
      fontSrc: ["'self'", "https://fonts.gstatic.com"],
      imgSrc: ["'self'", "data:", "https:"],
      frameSrc: ["https://www.youtube.com", "https://www.youtube-nocookie.com"],
      connectSrc: ["'self'"]
    }
  }
}));
app.use(express.json({ limit: "1mb" }));
app.use(express.urlencoded({ extended: false }));

// Session configuration
const SQLiteStore = SQLiteStoreFactory(session);

app.use(session({
  store: new SQLiteStore({
    db: "sessions.sqlite",
    dir: dataDir
  }),

  secret: process.env.SESSION_SECRET || "local-development-secret-change-me",
  resave: false,
  saveUninitialized: false,

  cookie: {
    httpOnly: true,
    sameSite: "lax",
    secure: isProduction,
    maxAge: 1000 * 60 * 60 * 8
  }
}));

// Uploaded images
app.use("/uploads", express.static(uploadDir));

// Public website files
app.use(express.static(path.join(__dirname, "public")));

// Admin panel
app.get("/control-room", (_req, res) => {
  res.sendFile(
    path.join(__dirname, "public", "admin.html")
  );
});
function makeImageUpload(destination, maxBytes) {
  const imageStorage = multer.diskStorage({
    destination: (_req, _file, cb) => cb(null, destination),
    filename: (_req, file, cb) => {
      const ext = file.mimetype === "image/png" ? ".png" :
        file.mimetype === "image/webp" ? ".webp" : ".jpg";
      cb(null, `${Date.now()}-${crypto.randomBytes(8).toString("hex")}${ext}`);
    }
  });
  return multer({
    storage: imageStorage,
    limits: { fileSize: maxBytes },
    fileFilter: (_req, file, cb) => {
      const ok = ["image/jpeg", "image/png", "image/webp"].includes(file.mimetype);
      if (ok) return cb(null, true);
      const err = new Error("Only JPG, PNG or WEBP images are allowed.");
      err.status = 400;
      cb(err, false);
    }
  });
}
const upload = makeImageUpload(uploadDir, 3 * 1024 * 1024);
const uploadLeaderboard = makeImageUpload(leaderboardUploadDir, 5 * 1024 * 1024);

function removeUploadedFile(publicPath, targetDir, requiredPrefix) {
  if (!publicPath || !publicPath.startsWith(requiredPrefix)) return;
  const relative = publicPath.slice(requiredPrefix.length);
  if (!relative || path.basename(relative) !== relative) return;
  const fullPath = path.resolve(targetDir, relative);
  if (!fullPath.startsWith(path.resolve(targetDir) + path.sep)) return;
  try {
    fs.unlinkSync(fullPath);
  } catch (error) {
    if (error.code !== "ENOENT") console.error("Failed to remove uploaded file:", error);
  }
}
function removeLeaderboardFile(imagePath) {
  removeUploadedFile(imagePath, leaderboardUploadDir, "/uploads/leaderboard/");
}
function removePaymentScreenshot(imagePath) {
  removeUploadedFile(imagePath, uploadDir, "/uploads/");
}

function requireAdmin(req, res, next) {
  if (!req.session.adminId) return res.status(401).json({ error: "Admin login required." });
  next();
}
function clean(value, max = 160) {
  return String(value ?? "").trim().replace(/[<>]/g, "").slice(0, max);
}
function validUrl(value) {
  if (!value) return true;
  try {
    const url = new URL(value);
    return ["http:", "https:"].includes(url.protocol);
  } catch { return false; }
}
function getSettings() {
  return Object.fromEntries(db.prepare("SELECT key,value FROM settings").all().map(x => [x.key, x.value]));
}
function publicTournament(row) {
  return { ...row, registration_count: db.prepare("SELECT COUNT(*) AS n FROM registrations WHERE tournament_id=?").get(row.id).n };
}

app.get("/api/public", (_req, res) => {
  const tournaments = db.prepare("SELECT * FROM tournaments WHERE status!='draft' ORDER BY created_at DESC").all().map(publicTournament);
  const leaderboard = db.prepare("SELECT rank,name,points,image_path,updated_at FROM leaderboard_slots ORDER BY rank ASC").all();
  res.json({ tournaments, leaderboard, settings: getSettings() });
});

app.post("/api/register", upload.single("paymentScreenshot"), (req, res) => {
  const body = req.body;
  const tournamentId = Number(body.tournamentId);
  const tournament = db.prepare("SELECT * FROM tournaments WHERE id=? AND status='open'").get(tournamentId);
  if (!tournament) return res.status(400).json({ error: "This tournament is not accepting registrations." });

  const teamName = clean(body.teamName, 70);
  const managerName = clean(body.managerName, 70);
  const phone = clean(body.managerPhone, 24);
  const email = clean(body.managerEmail, 120);
  const transactionRef = clean(body.transactionRef, 80);
  const socialConfirmed = body.socialConfirmed === "on" || body.socialConfirmed === "true";
  let players;
  try { players = JSON.parse(body.players || "[]"); } catch { players = []; }
  players = Array.isArray(players)
    ? players.slice(0, 5).map(p => {
      if (p && typeof p === "object") {
        return {
          name: clean(p.name, 70),
          ign: clean(p.ign, 70),
          uid: clean(p.uid, 70)
        };
      }
      return { name: "", ign: "", uid: "" };
    })
    : [];

  if (!teamName || !managerName || !phone || !transactionRef) {
    return res.status(400).json({ error: "Please complete the required team, manager and payment fields." });
  }
  if (!/^[0-9+()\-\s]{7,24}$/.test(phone)) return res.status(400).json({ error: "Enter a valid contact number." });
  if (!socialConfirmed) return res.status(400).json({ error: "Please confirm that you visited the social links." });
  if (players.length !== 5 || players.some(p => !p.name || !p.ign || !p.uid)) {
    return res.status(400).json({ error: "Enter Name, IGN, and UID for all five players." });
  }
  if (tournament.max_teams > 0 && publicTournament(tournament).registration_count >= tournament.max_teams) {
    return res.status(400).json({ error: "This tournament has reached its team limit." });
  }
  const screenshot = req.file ? `/uploads/${req.file.filename}` : "";
  const code = `V6-${crypto.randomBytes(4).toString("hex").toUpperCase()}`;

  try {
    const result = db.prepare(`INSERT INTO registrations
      (tournament_id,registration_code,team_name,manager_name,manager_phone,manager_email,players_json,
       transaction_ref,payment_screenshot,social_confirmed,payment_status)
      VALUES(?,?,?,?,?,?,?,?,?,?,?)`)
      .run(tournamentId, code, teamName, managerName, phone, email, JSON.stringify(players),
        transactionRef, screenshot, 1, screenshot ? "review" : "pending");
    res.status(201).json({ message: "Registration submitted. Save your registration code.", registrationCode: code, id: result.lastInsertRowid });
  } catch (error) {
    if (String(error.code).includes("SQLITE_CONSTRAINT")) {
      return res.status(409).json({ error: "This team name has already registered for this tournament." });
    }
    throw error;
  }
});

app.get("/api/registration/:code", (req, res) => {
  const code = clean(req.params.code, 30).toUpperCase();
  const row = db.prepare(`SELECT r.registration_code,r.team_name,r.payment_status,r.admin_note,r.created_at,
    t.title AS tournament,t.game FROM registrations r JOIN tournaments t ON t.id=r.tournament_id
    WHERE r.registration_code=?`).get(code);
  if (!row) return res.status(404).json({ error: "Registration not found." });
  res.json(row);
});

app.post("/api/admin/login", (req, res) => {
  const username = clean(req.body.username, 60);
  const password = String(req.body.password || "");
  const admin = db.prepare("SELECT * FROM admins WHERE username=?").get(username);
  if (!admin || !bcrypt.compareSync(password, admin.password_hash)) {
    return res.status(401).json({ error: "Incorrect username or password." });
  }
  req.session.adminId = admin.id;
  req.session.adminName = admin.username;
  res.json({ message: "Logged in.", username: admin.username });
});
app.post("/api/admin/logout", requireAdmin, (req, res) => {
  req.session.destroy(() => res.json({ message: "Logged out." }));
});
app.get("/api/admin/me", (req, res) => res.json({ loggedIn: Boolean(req.session.adminId), username: req.session.adminName || "" }));

app.get("/api/admin/dashboard", requireAdmin, (_req, res) => {
  const totals = {
    teams: db.prepare("SELECT COUNT(*) AS n FROM registrations").get().n,
    pending: db.prepare("SELECT COUNT(*) AS n FROM registrations WHERE payment_status IN ('pending','review')").get().n,
    approved: db.prepare("SELECT COUNT(*) AS n FROM registrations WHERE payment_status='approved'").get().n,
    tournaments: db.prepare("SELECT COUNT(*) AS n FROM tournaments").get().n
  };
  const tournaments = db.prepare("SELECT * FROM tournaments ORDER BY id DESC").all().map(publicTournament);
  const registrations = db.prepare(`SELECT r.*,t.title AS tournament,t.game FROM registrations r
    JOIN tournaments t ON t.id=r.tournament_id ORDER BY r.id DESC`).all()
    .map(r => ({ ...r, players: JSON.parse(r.players_json) }));
  const leaderboard = db.prepare("SELECT rank,name,points,image_path,updated_at FROM leaderboard_slots ORDER BY rank ASC").all();
  res.json({ totals, tournaments, registrations, leaderboard, settings: getSettings() });
});

app.post("/api/admin/tournaments", requireAdmin, (req, res) => {
  const title = clean(req.body.title, 100);
  const game = clean(req.body.game, 30);
  const description = clean(req.body.description, 600);
  const fee = Number(req.body.fee);
  const status = ["draft", "open", "closed", "completed"].includes(req.body.status) ? req.body.status : "draft";
  const startDate = clean(req.body.startDate, 30);
  const maxTeams = Math.max(0, Math.min(5000, Number(req.body.maxTeams) || 0));
  if (!title || !["Free Fire", "Mobile Legends", "eFootball"].includes(game) || !Number.isFinite(fee) || fee < 0) {
    return res.status(400).json({ error: "Check tournament title, game and entry fee." });
  }
  const result = db.prepare(`INSERT INTO tournaments(title,game,description,fee,status,start_date,max_teams)
    VALUES(?,?,?,?,?,?,?)`).run(title, game, description, fee, status, startDate, maxTeams);
  res.status(201).json({ id: result.lastInsertRowid, message: "Tournament created." });
});

app.patch("/api/admin/tournaments/:id", requireAdmin, (req, res) => {
  const id = Number(req.params.id);
  const status = req.body.status;
  const youtube = clean(req.body.youtubeUrl, 300);
  if (status && !["draft", "open", "closed", "completed"].includes(status)) return res.status(400).json({ error: "Invalid status." });
  if (youtube && !validUrl(youtube)) return res.status(400).json({ error: "Enter a valid YouTube URL." });
  const current = db.prepare("SELECT * FROM tournaments WHERE id=?").get(id);
  if (!current) return res.status(404).json({ error: "Tournament not found." });
  db.prepare("UPDATE tournaments SET status=?,youtube_url=? WHERE id=?")
    .run(status || current.status, youtube || current.youtube_url, id);
  res.json({ message: "Tournament updated." });
});

app.delete("/api/admin/tournaments/:id", requireAdmin, (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    return res.status(400).json({ error: "Invalid tournament ID." });
  }
  const current = db.prepare("SELECT id FROM tournaments WHERE id=?").get(id);
  if (!current) return res.status(404).json({ error: "Tournament not found." });
  const screenshots = db.prepare("SELECT payment_screenshot FROM registrations WHERE tournament_id=? AND payment_screenshot!=''").all(id);
  db.prepare("DELETE FROM tournaments WHERE id=?").run(id);
  for (const row of screenshots) {
    removePaymentScreenshot(row.payment_screenshot);
  }
  res.json({ message: "Tournament deleted." });
});

app.put("/api/admin/leaderboard/:rank", requireAdmin, uploadLeaderboard.single("photo"), (req, res) => {
  const rank = Number(req.params.rank);
  if (![1, 2, 3].includes(rank)) {
    if (req.file) removeLeaderboardFile(`/uploads/leaderboard/${req.file.filename}`);
    return res.status(400).json({ error: "Rank must be 1, 2, or 3." });
  }
  const current = db.prepare("SELECT * FROM leaderboard_slots WHERE rank=?").get(rank);
  const name = req.body.name !== undefined ? clean(req.body.name, 60) : (current?.name || "");
  const points = req.body.points !== undefined ? clean(req.body.points, 40) : (current?.points || "");
  const newImagePath = req.file ? `/uploads/leaderboard/${req.file.filename}` : (current?.image_path || "");
  try {
    db.prepare(`INSERT INTO leaderboard_slots(rank,name,points,image_path,updated_at)
      VALUES(?,?,?,?,CURRENT_TIMESTAMP)
      ON CONFLICT(rank) DO UPDATE SET name=excluded.name, points=excluded.points, image_path=excluded.image_path, updated_at=CURRENT_TIMESTAMP`)
      .run(rank, name, points, newImagePath);
    if (req.file && current?.image_path && current.image_path !== newImagePath) {
      removeLeaderboardFile(current.image_path);
    }
    const slot = db.prepare("SELECT rank,name,points,image_path,updated_at FROM leaderboard_slots WHERE rank=?").get(rank);
    res.json({ message: `Rank #${rank} leaderboard updated.`, slot });
  } catch (error) {
    if (req.file) removeLeaderboardFile(newImagePath);
    throw error;
  }
});

app.delete("/api/admin/leaderboard/:rank", requireAdmin, (req, res) => {
  const rank = Number(req.params.rank);
  if (![1, 2, 3].includes(rank)) {
    return res.status(400).json({ error: "Rank must be 1, 2, or 3." });
  }
  const current = db.prepare("SELECT * FROM leaderboard_slots WHERE rank=?").get(rank);
  if (current?.image_path) {
    removeLeaderboardFile(current.image_path);
  }
  db.prepare("UPDATE leaderboard_slots SET name='', points='', image_path='', updated_at=CURRENT_TIMESTAMP WHERE rank=?").run(rank);
  res.json({ message: `Rank #${rank} cleared.` });
});

app.delete("/api/admin/registrations/:id", requireAdmin, (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    return res.status(400).json({ error: "Invalid registration ID." });
  }
  const row = db.prepare("SELECT id,payment_screenshot FROM registrations WHERE id=?").get(id);
  if (!row) return res.status(404).json({ error: "Registration not found." });
  db.prepare("DELETE FROM registrations WHERE id=?").run(id);
  if (row.payment_screenshot) removePaymentScreenshot(row.payment_screenshot);
  res.json({ message: "Registration deleted." });
});

app.delete("/api/admin/registrations", requireAdmin, (_req, res) => {
  const rows = db.prepare("SELECT payment_screenshot FROM registrations").all();
  const result = db.prepare("DELETE FROM registrations").run();
  for (const row of rows) {
    if (row.payment_screenshot) removePaymentScreenshot(row.payment_screenshot);
  }
  res.json({ message: `Deleted ${result.changes} registration record(s).`, deleted: result.changes });
});

app.patch("/api/admin/registrations/:id", requireAdmin, (req, res) => {
  const id = Number(req.params.id);
  const status = req.body.status;
  const note = clean(req.body.note, 300);
  if (!["pending", "review", "approved", "rejected"].includes(status)) return res.status(400).json({ error: "Invalid payment status." });
  const result = db.prepare("UPDATE registrations SET payment_status=?,admin_note=? WHERE id=?").run(status, note, id);
  if (!result.changes) return res.status(404).json({ error: "Registration not found." });
  res.json({ message: "Payment status updated." });
});

app.patch("/api/admin/settings", requireAdmin, (req, res) => {
  const allowed = ["instagram_url", "tiktok_url", "youtube_url", "payment_qr", "announcement"];
  const update = db.prepare("INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value");
  for (const key of allowed) {
    if (req.body[key] !== undefined) {
      const value = clean(req.body[key], key === "announcement" ? 300 : 400);
      if (key.endsWith("_url") && !validUrl(value)) return res.status(400).json({ error: `Invalid URL for ${key}.` });
      update.run(key, value);
    }
  }
  res.json({ message: "Settings saved.", settings: getSettings() });
});

app.use((err, _req, res, _next) => {
  console.error(err);
  if (err instanceof multer.MulterError) {
    const message = err.code === "LIMIT_FILE_SIZE"
      ? (err.field === "photo" ? "Leaderboard photo must be 5 MB or smaller." : "Image must be 3 MB or smaller.")
      : err.message;
    return res.status(400).json({ error: message });
  }
  res.status(err.status || 500).json({ error: err.message || "Something went wrong." });
});

// Vercel deployment
export default app;

// Local development
if (process.env.NODE_ENV !== "production") {
  app.listen(PORT, () => {
    console.log(`Vocal 6 Tournament running at http://localhost:${PORT}`);

    if (adminPassword === "ChangeThisPassword123!") {
      console.warn("Change the default admin password in .env");
    }
  });
}