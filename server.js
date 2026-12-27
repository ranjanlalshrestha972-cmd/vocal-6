
import "dotenv/config";
import express from "express";
import session from "express-session";
import connectPgSimple from "connect-pg-simple";
import { Pool } from "pg";
import { createClient } from "@supabase/supabase-js";
import bcrypt from "bcryptjs";
import helmet from "helmet";
import multer from "multer";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === "production";

const requiredEnv = [
  "DATABASE_URL",
  "SESSION_SECRET",
  "SUPABASE_URL",
  "SUPABASE_SERVICE_ROLE_KEY"
];

for (const key of requiredEnv) {
  if (!process.env[key]) {
    throw new Error(`Missing environment variable: ${key}`);
  }
}

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: { rejectUnauthorized: false },
  max: 5
});

const supabase = createClient(
  process.env.SUPABASE_URL,
  process.env.SUPABASE_SERVICE_ROLE_KEY
);

const BUCKET = "vocal6-uploads";

const PgStore = connectPgSimple(session);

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
      connectSrc: ["'self'", "https://*.supabase.co"]
    }
  }
}));

app.use(express.json({ limit: "1mb" }));
app.use(express.urlencoded({ extended: false }));

app.use(session({
  store: new PgStore({
    pool,
    tableName: "user_sessions",
    schemaName: "public",
    createTableIfMissing: true
  }),
  secret: process.env.SESSION_SECRET,
  resave: false,
  saveUninitialized: false,
  cookie: {
    httpOnly: true,
    sameSite: "lax",
    secure: isProduction,
    maxAge: 1000 * 60 * 60 * 8
  }
}));

// Public website files
app.use(express.static(path.join(__dirname, "public")));

app.get("/control-room", (_req, res) => {
  res.sendFile(path.join(__dirname, "public", "admin.html"));
});

// Image upload: files stay in memory and are sent to Supabase Storage.
function makeImageUpload(maxBytes) {
  return multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: maxBytes },
    fileFilter: (_req, file, cb) => {
      const allowed = ["image/jpeg", "image/png", "image/webp"];

      if (allowed.includes(file.mimetype)) {
        return cb(null, true);
      }

      const error = new Error("Only JPG, PNG or WEBP images are allowed.");
      error.status = 400;
      cb(error);
    }
  });
}

const upload = makeImageUpload(3 * 1024 * 1024);
const uploadLeaderboard = makeImageUpload(5 * 1024 * 1024);

function imageExtension(file) {
  if (file.mimetype === "image/png") return "png";
  if (file.mimetype === "image/webp") return "webp";
  return "jpg";
}

async function uploadImage(file, folder) {
  if (!file) return "";

  const filename =
    `${folder}/${Date.now()}-${crypto.randomBytes(8).toString("hex")}.${imageExtension(file)}`;

  const { error } = await supabase.storage
    .from(BUCKET)
    .upload(filename, file.buffer, {
      contentType: file.mimetype,
      upsert: false
    });

  if (error) throw error;

  const { data } = supabase.storage
    .from(BUCKET)
    .getPublicUrl(filename);

  return data.publicUrl;
}

async function removeUploadedImage(publicUrl) {
  if (!publicUrl || typeof publicUrl !== "string") return;

  const marker = `/object/public/${BUCKET}/`;
  const index = publicUrl.indexOf(marker);

  if (index === -1) return;

  const storagePath = publicUrl.slice(index + marker.length);

  if (!storagePath || storagePath.includes("..")) return;

  const { error } = await supabase.storage
    .from(BUCKET)
    .remove([storagePath]);

  if (error) console.error("Storage delete failed:", error.message);
}

function requireAdmin(req, res, next) {
  if (!req.session.adminId) {
    return res.status(401).json({ error: "Admin login required." });
  }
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
  } catch {
    return false;
  }
}

async function getSettings() {
  const result = await pool.query(
    "SELECT key, value FROM v6.settings"
  );

  return Object.fromEntries(
    result.rows.map(row => [row.key, row.value])
  );
}

const MIN_PLAYER_SLOTS = 1;
const MAX_PLAYER_SLOTS = 20;

function defaultPlayerSlots(game) {
  const count = game === "eFootball" ? 1 : game === "Free Fire" ? 4 : 5;
  return Array.from({ length: count }, (_, i) => ({
    label: `Player ${i + 1}`,
    ign: true,
    uid: true
  }));
}

function normalizePlayerSlots(raw, fallbackGame = "Mobile Legends") {
  let list = raw;
  if (typeof list === "string") {
    try { list = JSON.parse(list); } catch { list = []; }
  }
  if (!Array.isArray(list)) return defaultPlayerSlots(fallbackGame);
  const cleaned = list
    .slice(0, MAX_PLAYER_SLOTS)
    .map((item, idx) => {
      if (typeof item === "string") {
        const label = clean(item, 70);
        return label ? { label, ign: true, uid: true } : null;
      }
      if (!item || typeof item !== "object") return null;
      const label = clean(item.label, 70) || `Player ${idx + 1}`;
      return {
        label,
        ign: item.ign === undefined ? true : Boolean(item.ign),
        uid: item.uid === undefined ? true : Boolean(item.uid)
      };
    })
    .filter(Boolean);
  return cleaned.length >= MIN_PLAYER_SLOTS ? cleaned : defaultPlayerSlots(fallbackGame);
}

function validatePlayerSlotsInput(raw) {
  if (!Array.isArray(raw)) {
    return { error: "Player slots must be a list." };
  }
  if (raw.length < MIN_PLAYER_SLOTS || raw.length > MAX_PLAYER_SLOTS) {
    return { error: `Player slots count must be between ${MIN_PLAYER_SLOTS} and ${MAX_PLAYER_SLOTS}.` };
  }
  const slots = [];
  for (let i = 0; i < raw.length; i++) {
    const item = raw[i];
    if (!item || typeof item !== "object") {
      return { error: `Invalid player slot at position ${i + 1}.` };
    }
    const label = clean(item.label, 70);
    if (!label) {
      return { error: `Enter a label for slot #${i + 1}.` };
    }
    slots.push({
      label,
      ign: Boolean(item.ign),
      uid: Boolean(item.uid)
    });
  }
  return { slots };
}

async function publicTournament(row) {
  const count = await pool.query(
    "SELECT COUNT(*)::int AS n FROM v6.registrations WHERE tournament_id=$1",
    [row.id]
  );

  return {
    ...row,
    player_slots: normalizePlayerSlots(row.player_slots_json, row.game),
    registration_count: count.rows[0].n
  };
}

async function initializeDatabase() {
  // Check that the application's tables exist.
  await pool.query(`
    SELECT
      (SELECT COUNT(*) FROM v6.admins) AS admins,
      (SELECT COUNT(*) FROM v6.tournaments) AS tournaments,
      (SELECT COUNT(*) FROM v6.registrations) AS registrations
  `);

  // Add per-tournament player slots column safely without altering existing data.
  await pool.query(`
    ALTER TABLE v6.tournaments
    ADD COLUMN IF NOT EXISTS player_slots_json jsonb NOT NULL DEFAULT '[]'::jsonb
  `);

  const emptySlotRows = await pool.query(
    `SELECT id, game FROM v6.tournaments
     WHERE player_slots_json IS NULL OR jsonb_array_length(player_slots_json) = 0`
  );
  for (const row of emptySlotRows.rows) {
    await pool.query(
      "UPDATE v6.tournaments SET player_slots_json=$1::jsonb WHERE id=$2",
      [JSON.stringify(defaultPlayerSlots(row.game)), row.id]
    );
  }

  for (const rank of [1, 2, 3]) {
    await pool.query(
      `INSERT INTO v6.leaderboard_slots (rank)
       VALUES ($1) ON CONFLICT (rank) DO NOTHING`,
      [rank]
    );
  }

  const settingsDefaults = {
    instagram_url: "https://www.instagram.com/",
    tiktok_url: "https://www.tiktok.com/",
    youtube_url: "https://www.youtube.com/",
    payment_qr: process.env.PAYMENT_QR || "/Screenshot%202026-12-13%20203948.png",
    announcement: "Welcome to Vocal 6 Tournament. Choose your game and register your squad."
  };

  for (const [key, value] of Object.entries(settingsDefaults)) {
    await pool.query(
      `INSERT INTO v6.settings (key, value)
       VALUES ($1, $2) ON CONFLICT (key) DO NOTHING`,
      [key, value]
    );
  }

  const adminUsername = process.env.ADMIN_USERNAME || "admin";
  const adminPassword = process.env.ADMIN_PASSWORD;

  if (!adminPassword) {
    throw new Error("Set ADMIN_PASSWORD in your .env file.");
  }

  const existingAdmin = await pool.query(
    "SELECT id FROM v6.admins WHERE username=$1",
    [adminUsername]
  );
  if (existingAdmin.rowCount === 0) {
    const hash = await bcrypt.hash(adminPassword, 12);

    await pool.query(
      "INSERT INTO v6.admins (username, password_hash) VALUES ($1, $2)",
      [adminUsername, hash]
    );
  } else {
    const hash = await bcrypt.hash(adminPassword, 12);

    await pool.query(
      "UPDATE v6.admins SET password_hash=$1 WHERE username=$2",
      [hash, adminUsername]
    );
  }

  const tournamentCount = await pool.query(
    "SELECT COUNT(*)::int AS n FROM v6.tournaments"
  );

  if (tournamentCount.rows[0].n === 0) {
    const seed = [
      [
        "Vocal 6 Opening Cup",
        "Free Fire",
        "The opening Vocal 6 community tournament. Register your five-player squad.",
        300,
        "open",
        "",
        32
      ],
      [
        "Legends Clash",
        "Mobile Legends",
        "Show your team's coordination in the arena.",
        300,
        "draft",
        "",
        16
      ],
      [
        "Vocal 6 eFootball League",
        "eFootball",
        "Competitive eFootball event. Contact the manager for match format.",
        200,
        "draft",
        "",
        32
      ]
    ];

    for (const item of seed) {
      await pool.query(
        `INSERT INTO v6.tournaments
         (title, game, description, fee, status, start_date, max_teams)
         VALUES ($1,$2,$3,$4,$5,$6,$7)`,
        item
      );
    }
  }

  console.log("Vocal 6 PostgreSQL database initialized.");
}

// PUBLIC API
app.get("/api/public", async (_req, res) => {
  const result = await pool.query(
    "SELECT * FROM v6.tournaments WHERE status != 'draft' ORDER BY created_at DESC"
  );

  const tournaments = await Promise.all(
    result.rows.map(publicTournament)
  );

  const leaderboard = await pool.query(
    "SELECT rank,name,points,image_path,updated_at FROM v6.leaderboard_slots ORDER BY rank ASC"
  );

  res.json({
    tournaments,
    leaderboard: leaderboard.rows,
    settings: await getSettings()
  });
});

// TEAM REGISTRATION
app.post("/api/register", upload.single("paymentScreenshot"), async (req, res) => {
  const body = req.body;
  const tournamentId = Number(body.tournamentId);

  const tournamentResult = await pool.query(
    "SELECT * FROM v6.tournaments WHERE id=$1 AND status='open'",
    [tournamentId]
  );

  const tournament = tournamentResult.rows[0];

  if (!tournament) {
    return res.status(400).json({
      error: "This tournament is not accepting registrations."
    });
  }

  const teamName = clean(body.teamName, 70);
  const managerName = clean(body.managerName, 70);
  const phone = clean(body.managerPhone, 24);
  const email = clean(body.managerEmail, 120);
  const transactionRef = clean(body.transactionRef, 80);
  const socialConfirmed =
    body.socialConfirmed === "on" || body.socialConfirmed === "true";

  const configuredSlots = normalizePlayerSlots(tournament.player_slots_json, tournament.game);
  let submittedPlayers;

  try {
    submittedPlayers = JSON.parse(body.players || "[]");
  } catch {
    submittedPlayers = [];
  }

  if (!teamName || !managerName || !phone || !transactionRef) {
    return res.status(400).json({
      error: "Please complete the required team, manager and payment fields."
    });
  }

  if (!/^[0-9+()\-\s]{7,24}$/.test(phone)) {
    return res.status(400).json({ error: "Enter a valid contact number." });
  }

  if (!socialConfirmed) {
    return res.status(400).json({
      error: "Please confirm that you visited the social links."
    });
  }

  if (!Array.isArray(submittedPlayers) || submittedPlayers.length !== configuredSlots.length) {
    return res.status(400).json({
      error: `Please complete all ${configuredSlots.length} player slot(s) for this tournament.`
    });
  }

  const players = [];
  for (let i = 0; i < configuredSlots.length; i++) {
    const slot = configuredSlots[i];
    const entry = submittedPlayers[i] && typeof submittedPlayers[i] === "object"
      ? submittedPlayers[i]
      : {};
    const name = clean(entry.name, 70);
    const ign = slot.ign ? clean(entry.ign, 70) : "";
    const uid = slot.uid ? clean(entry.uid, 70) : "";

    if (!name) {
      return res.status(400).json({ error: `Enter ${slot.label}.` });
    }
    if (slot.ign && !ign) {
      return res.status(400).json({ error: `Enter In Game Name (IGN) for ${slot.label}.` });
    }
    if (slot.uid && !uid) {
      return res.status(400).json({ error: `Enter UID for ${slot.label}.` });
    }

    players.push({ label: slot.label, name, ign, uid });
  }

  const client = await pool.connect();
  let screenshot = "";

  try {
    await client.query("BEGIN");

    const lockedTournament = await client.query(
      "SELECT * FROM v6.tournaments WHERE id=$1 AND status='open' FOR UPDATE",
      [tournamentId]
    );

    if (!lockedTournament.rowCount) {
      await client.query("ROLLBACK");
      return res.status(400).json({
        error: "This tournament is not accepting registrations."
      });
    }

    const count = await client.query(
      "SELECT COUNT(*)::int AS n FROM v6.registrations WHERE tournament_id=$1",
      [tournamentId]
    );

    const maxTeams = Number(lockedTournament.rows[0].max_teams);

    if (maxTeams > 0 && count.rows[0].n >= maxTeams) {
      await client.query("ROLLBACK");
      return res.status(400).json({
        error: "This tournament has reached its team limit."
      });
    }

    if (req.file) {
      screenshot = await uploadImage(req.file, "payments");
    }

    const code = `V6-${crypto.randomBytes(4).toString("hex").toUpperCase()}`;

    const result = await client.query(
      `INSERT INTO v6.registrations
       (tournament_id,registration_code,team_name,manager_name,manager_phone,
        manager_email,players_json,transaction_ref,payment_screenshot,
        social_confirmed,payment_status)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
       RETURNING id`,
      [
        tournamentId,
        code,
        teamName,
        managerName,
        phone,
        email,
        JSON.stringify(players),
        transactionRef,
        screenshot,
        true,
        screenshot ? "review" : "pending"
      ]
    );

    await client.query("COMMIT");

    res.status(201).json({
      message: "Registration submitted. Save your registration code.",
      registrationCode: code,
      id: result.rows[0].id
    });
  } catch (error) {
    await client.query("ROLLBACK");

    if (screenshot) await removeUploadedImage(screenshot);

    if (error.code === "23505") {
      return res.status(409).json({
        error: "This team name has already registered for this tournament."
      });
    }

    throw error;
  } finally {
    client.release();
  }
});

// CHECK REGISTRATION
app.get("/api/registration/:code", async (req, res) => {
  const code = clean(req.params.code, 30).toUpperCase();

  const result = await pool.query(
    `SELECT r.registration_code,r.team_name,r.payment_status,
            r.admin_note,r.created_at,t.title AS tournament,t.game
     FROM v6.registrations r
     JOIN v6.tournaments t ON t.id=r.tournament_id
     WHERE r.registration_code=$1`,
    [code]
  );

  if (!result.rowCount) {
    return res.status(404).json({ error: "Registration not found." });
  }

  res.json(result.rows[0]);
});

// ADMIN LOGIN
app.post("/api/admin/login", async (req, res) => {
  const username = clean(req.body.username, 60);
  const password = String(req.body.password || "");

  const result = await pool.query(
    "SELECT * FROM v6.admins WHERE username=$1",
    [username]
  );

  const admin = result.rows[0];

  if (!admin || !(await bcrypt.compare(password, admin.password_hash))) {
    return res.status(401).json({
      error: "Incorrect username or password."
    });
  }

  req.session.adminId = admin.id;
  req.session.adminName = admin.username;

  res.json({ message: "Logged in.", username: admin.username });
});

app.post("/api/admin/logout", requireAdmin, (req, res, next) => {
  req.session.destroy(error => {
    if (error) return next(error);
    res.json({ message: "Logged out." });
  });
});

app.get("/api/admin/me", (req, res) => {
  res.json({
    loggedIn: Boolean(req.session.adminId),
    username: req.session.adminName || ""
  });
});

// ADMIN DASHBOARD
app.get("/api/admin/dashboard", requireAdmin, async (_req, res) => {
  const [teams, pending, approved, tournamentCount, tournamentRows, registrationRows, leaderboard] =
    await Promise.all([
      pool.query("SELECT COUNT(*)::int AS n FROM v6.registrations"),
      pool.query("SELECT COUNT(*)::int AS n FROM v6.registrations WHERE payment_status IN ('pending','review')"),
      pool.query("SELECT COUNT(*)::int AS n FROM v6.registrations WHERE payment_status='approved'"),
      pool.query("SELECT COUNT(*)::int AS n FROM v6.tournaments"),
      pool.query("SELECT * FROM v6.tournaments ORDER BY id DESC"),
      pool.query(`SELECT r.*,t.title AS tournament,t.game
                  FROM v6.registrations r
                  JOIN v6.tournaments t ON t.id=r.tournament_id
                  ORDER BY r.id DESC`),
      pool.query("SELECT rank,name,points,image_path,updated_at FROM v6.leaderboard_slots ORDER BY rank ASC")
    ]);

  const totals = {
    teams: teams.rows[0].n,
    pending: pending.rows[0].n,
    approved: approved.rows[0].n,
    tournaments: tournamentCount.rows[0].n
  };

  const tournaments = await Promise.all(
    tournamentRows.rows.map(publicTournament)
  );

  const registrations = registrationRows.rows.map(row => ({
    ...row,
    players: row.players_json
  }));

  res.json({
    totals,
    tournaments,
    registrations,
    leaderboard: leaderboard.rows,
    settings: await getSettings()
  });
});

// CREATE TOURNAMENT
app.post("/api/admin/tournaments", requireAdmin, async (req, res) => {
  const title = clean(req.body.title, 100);
  const game = clean(req.body.game, 30);
  const description = clean(req.body.description, 600);
  const fee = Number(req.body.fee);

  const status = ["draft", "open", "closed", "completed"].includes(req.body.status)
    ? req.body.status
    : "draft";

  const startDate = clean(req.body.startDate, 30);
  const maxTeams = Math.max(0, Math.min(5000, Number(req.body.maxTeams) || 0));

  if (!title || !["Free Fire", "Mobile Legends", "eFootball"].includes(game) ||
    !Number.isFinite(fee) || fee < 0) {
    return res.status(400).json({
      error: "Check tournament title, game and entry fee."
    });
  }

  let playerSlots;
  if (req.body.playerSlots !== undefined) {
    const validated = validatePlayerSlotsInput(req.body.playerSlots);
    if (validated.error) {
      return res.status(400).json({ error: validated.error });
    }
    playerSlots = validated.slots;
  } else {
    playerSlots = defaultPlayerSlots(game);
  }

  const result = await pool.query(
    `INSERT INTO v6.tournaments
     (title,game,description,fee,status,start_date,max_teams,player_slots_json)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8::jsonb) RETURNING id`,
    [title, game, description, fee, status, startDate, maxTeams, JSON.stringify(playerSlots)]
  );

  res.status(201).json({
    id: result.rows[0].id,
    message: "Tournament created."
  });
});

// UPDATE TOURNAMENT
app.patch("/api/admin/tournaments/:id", requireAdmin, async (req, res) => {
  const id = Number(req.params.id);
  const status = req.body.status;
  const youtube = clean(req.body.youtubeUrl, 300);

  if (status && !["draft", "open", "closed", "completed"].includes(status)) {
    return res.status(400).json({ error: "Invalid status." });
  }

  if (youtube && !validUrl(youtube)) {
    return res.status(400).json({ error: "Enter a valid YouTube URL." });
  }

  const current = await pool.query(
    "SELECT * FROM v6.tournaments WHERE id=$1",
    [id]
  );

  if (!current.rowCount) {
    return res.status(404).json({ error: "Tournament not found." });
  }

  let nextSlots = current.rows[0].player_slots_json;
  if (req.body.playerSlots !== undefined) {
    const validated = validatePlayerSlotsInput(req.body.playerSlots);
    if (validated.error) {
      return res.status(400).json({ error: validated.error });
    }
    nextSlots = validated.slots;
  }

  await pool.query(
    "UPDATE v6.tournaments SET status=$1,youtube_url=$2,player_slots_json=$3::jsonb WHERE id=$4",
    [
      status || current.rows[0].status,
      youtube || current.rows[0].youtube_url,
      JSON.stringify(normalizePlayerSlots(nextSlots, current.rows[0].game)),
      id
    ]
  );

  res.json({ message: "Tournament updated." });
});

// DELETE TOURNAMENT
app.delete("/api/admin/tournaments/:id", requireAdmin, async (req, res) => {
  const id = Number(req.params.id);

  if (!Number.isInteger(id) || id <= 0) {
    return res.status(400).json({ error: "Invalid tournament ID." });
  }

  const screenshots = await pool.query(
    `SELECT payment_screenshot FROM v6.registrations
     WHERE tournament_id=$1 AND payment_screenshot != ''`,
    [id]
  );

  const result = await pool.query(
    "DELETE FROM v6.tournaments WHERE id=$1",
    [id]
  );

  if (!result.rowCount) {
    return res.status(404).json({ error: "Tournament not found." });
  }

  for (const row of screenshots.rows) {
    await removeUploadedImage(row.payment_screenshot);
  }

  res.json({ message: "Tournament deleted." });
});

// UPDATE LEADERBOARD
app.put("/api/admin/leaderboard/:rank", requireAdmin, uploadLeaderboard.single("photo"), async (req, res) => {
  const rank = Number(req.params.rank);

  if (![1, 2, 3].includes(rank)) {
    return res.status(400).json({ error: "Rank must be 1, 2, or 3." });
  }

  const currentResult = await pool.query(
    "SELECT * FROM v6.leaderboard_slots WHERE rank=$1",
    [rank]
  );

  const current = currentResult.rows[0];
  const name = req.body.name !== undefined ? clean(req.body.name, 60) : (current?.name || "");
  const points = req.body.points !== undefined ? clean(req.body.points, 40) : (current?.points || "");

  let newImagePath = current?.image_path || "";

  if (req.file) {
    newImagePath = await uploadImage(req.file, "leaderboard");
  }

  try {
    await pool.query(
      `INSERT INTO v6.leaderboard_slots (rank,name,points,image_path,updated_at)
       VALUES ($1,$2,$3,$4,NOW())
       ON CONFLICT (rank) DO UPDATE SET
       name=EXCLUDED.name,points=EXCLUDED.points,
       image_path=EXCLUDED.image_path,updated_at=NOW()`,
      [rank, name, points, newImagePath]
    );

    if (req.file && current?.image_path && current.image_path !== newImagePath) {
      await removeUploadedImage(current.image_path);
    }

    const slot = await pool.query(
      "SELECT rank,name,points,image_path,updated_at FROM v6.leaderboard_slots WHERE rank=$1",
      [rank]
    );

    res.json({
      message: `Rank #${rank} leaderboard updated.`,
      slot: slot.rows[0]
    });
  } catch (error) {
    if (req.file && newImagePath) {
      await removeUploadedImage(newImagePath);
    }
    throw error;
  }
});

// CLEAR LEADERBOARD
app.delete("/api/admin/leaderboard/:rank", requireAdmin, async (req, res) => {
  const rank = Number(req.params.rank);

  if (![1, 2, 3].includes(rank)) {
    return res.status(400).json({ error: "Rank must be 1, 2, or 3." });
  }

  const current = await pool.query(
    "SELECT * FROM v6.leaderboard_slots WHERE rank=$1",
    [rank]
  );

  if (current.rows[0]?.image_path) {
    await removeUploadedImage(current.rows[0].image_path);
  }

  await pool.query(
    `UPDATE v6.leaderboard_slots
     SET name='',points='',image_path='',updated_at=NOW()
     WHERE rank=$1`,
    [rank]
  );

  res.json({ message: `Rank #${rank} cleared.` });
});

// DELETE ONE REGISTRATION
app.delete("/api/admin/registrations/:id", requireAdmin, async (req, res) => {
  const id = Number(req.params.id);

  if (!Number.isInteger(id) || id <= 0) {
    return res.status(400).json({ error: "Invalid registration ID." });
  }

  const result = await pool.query(
    "DELETE FROM v6.registrations WHERE id=$1 RETURNING payment_screenshot",
    [id]
  );

  if (!result.rowCount) {
    return res.status(404).json({ error: "Registration not found." });
  }

  if (result.rows[0].payment_screenshot) {
    await removeUploadedImage(result.rows[0].payment_screenshot);
  }

  res.json({ message: "Registration deleted." });
});

// DELETE ALL REGISTRATIONS
app.delete("/api/admin/registrations", requireAdmin, async (_req, res) => {
  const result = await pool.query(
    "DELETE FROM v6.registrations RETURNING payment_screenshot"
  );

  for (const row of result.rows) {
    if (row.payment_screenshot) {
      await removeUploadedImage(row.payment_screenshot);
    }
  }

  res.json({
    message: `Deleted ${result.rowCount} registration record(s).`,
    deleted: result.rowCount
  });
});

// UPDATE PAYMENT STATUS
app.patch("/api/admin/registrations/:id", requireAdmin, async (req, res) => {
  const id = Number(req.params.id);
  const status = req.body.status;
  const note = clean(req.body.note, 300);

  if (!["pending", "review", "approved", "rejected"].includes(status)) {
    return res.status(400).json({ error: "Invalid payment status." });
  }

  const result = await pool.query(
    `UPDATE v6.registrations
     SET payment_status=$1,admin_note=$2
     WHERE id=$3`,
    [status, note, id]
  );

  if (!result.rowCount) {
    return res.status(404).json({ error: "Registration not found." });
  }

  res.json({ message: "Payment status updated." });
});

// UPDATE WEBSITE SETTINGS
app.patch("/api/admin/settings", requireAdmin, async (req, res) => {
  const allowed = [
    "instagram_url",
    "tiktok_url",
    "youtube_url",
    "payment_qr",
    "announcement"
  ];

  for (const key of allowed) {
    if (req.body[key] !== undefined) {
      const value = clean(
        req.body[key],
        key === "announcement" ? 300 : 400
      );

      if (key.endsWith("_url") && !validUrl(value)) {
        return res.status(400).json({
          error: `Invalid URL for ${key}.`
        });
      }

      await pool.query(
        `INSERT INTO v6.settings (key,value)
         VALUES ($1,$2)
         ON CONFLICT (key) DO UPDATE SET value=EXCLUDED.value`,
        [key, value]
      );
    }
  }

  res.json({
    message: "Settings saved.",
    settings: await getSettings()
  });
});

// ERROR HANDLER
app.use((err, _req, res, _next) => {
  console.error(err);

  if (err instanceof multer.MulterError) {
    const message = err.code === "LIMIT_FILE_SIZE"
      ? (err.field === "photo"
        ? "Leaderboard photo must be 5 MB or smaller."
        : "Image must be 3 MB or smaller.")
      : err.message;

    return res.status(400).json({ error: message });
  }

  res.status(err.status || 500).json({
    error: err.message || "Something went wrong."
  });
});

// LOCAL DEVELOPMENT
if (!isProduction) {
  initializeDatabase()
    .then(() => {
      app.listen(PORT, () => {
        console.log(`Vocal 6 Tournament running at http://localhost:${PORT}`);
      });
    })
    .catch(error => {
      console.error("Database initialization failed:", error);
      process.exit(1);
    });
}

export default app;