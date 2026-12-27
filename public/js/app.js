const $ = (s, root = document) => root.querySelector(s);
const $$ = (s, root = document) => [...root.querySelectorAll(s)];
let appData = { tournaments: [], leaderboard: [], settings: {} };
let chosenTournament = null;
const DEFAULT_PAYMENT_QR = "/Screenshot%202026-12-13%20203948.png";

const money = n => `NPR ${Number(n || 0).toLocaleString("en-IN")}`;
const safe = value => String(value ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const statusLabel = s => ({ open: "REGISTRATION OPEN", closed: "REGISTRATION CLOSED", completed: "COMPLETED", draft: "DRAFT" }[s] || s);

function setPaymentQr(src) {
  const image = $("#paymentQr");
  const fallback = $("#qrFallback");
  image.style.display = "";
  fallback.hidden = true;
  image.src = src || DEFAULT_PAYMENT_QR;
}

$("#paymentQr").addEventListener("load", () => {
  $("#paymentQr").style.display = "";
  $("#qrFallback").hidden = true;
});
$("#paymentQr").addEventListener("error", () => {
  $("#paymentQr").style.display = "none";
  $("#qrFallback").hidden = false;
});

async function api(url, options = {}) {
  const { timeoutMs = 15000, ...fetchOptions } = options;
  const controller = new AbortController();
  const timer = timeoutMs > 0 ? setTimeout(() => controller.abort(), timeoutMs) : null;
  try {
    const response = await fetch(url, { ...fetchOptions, signal: controller.signal });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.error || `Request failed (${response.status}).`);
    return data;
  } catch (error) {
    if (error && error.name === "AbortError") {
      throw new Error("The request timed out. Check your connection and try again.");
    }
    throw error;
  } finally {
    if (timer) clearTimeout(timer);
  }
}
function videoId(url) {
  try {
    const u = new URL(url);
    if (u.hostname.includes("youtu.be")) return u.pathname.slice(1);
    if (u.hostname.includes("youtube.com")) return u.searchParams.get("v") || u.pathname.split("/").filter(Boolean).pop();
  } catch { }
  return "";
}
function renderTournaments() {
  const grid = $("#tournamentGrid");
  if (!appData.tournaments.length) {
    grid.innerHTML = '<div class="loading-card">No public tournaments yet. Check back soon.</div>';
    return;
  }
  grid.innerHTML = appData.tournaments.map(t => `
    <article class="tournament-card" data-game="${safe(t.game)}">
      <div class="game-label">${safe(String(t.game || "").toUpperCase())} / V6-${String(t.id).padStart(3, "0")}</div>
      <h3>${safe(t.title)}</h3><p>${safe(t.description || "Tournament details will be announced soon.")}</p>
      <div class="tournament-meta"><span>ENTRY <b>${money(t.fee)}</b></span><span>TEAMS <b>${t.registration_count}${t.max_teams ? ` / ${t.max_teams}` : ""}</b></span></div>
      <div class="card-bottom"><span class="status-pill ${t.status !== "open" ? "closed" : ""}">${statusLabel(t.status)}</span>
      ${t.status === "open" ? `<button class="card-register" data-register="${t.id}">REGISTER ↗</button>` : `<span class="muted" style="font-size:9px">NOT OPEN</span>`}</div>
    </article>`).join("");
  $$("[data-register]").forEach(btn => btn.addEventListener("click", () => openRegistration(Number(btn.dataset.register))));
}
function renderSocial() {
  const s = appData.settings;
  const links = [["INSTAGRAM", s.instagram_url], ["TIKTOK", s.tiktok_url], ["YOUTUBE", s.youtube_url]];
  $("#socialLinks").innerHTML = links.map(([name, url]) => `<a href="${safe(url)}" target="_blank" rel="noopener noreferrer">${name} ↗</a>`).join("");
  $("#gateLinks").innerHTML = links.map(([name, url]) => `<a href="${safe(url)}" target="_blank" rel="noopener noreferrer">${name} ↗</a>`).join("");
}
function renderVideos() {
  const items = appData.tournaments.filter(t => t.youtube_url);
  $("#videoGrid").innerHTML = items.length ? items.map(t => {
    const id = videoId(t.youtube_url);
    return id ? `<article class="video-card"><iframe src="https://www.youtube-nocookie.com/embed/${encodeURIComponent(id)}" title="${safe(t.title)} stream" loading="lazy" allowfullscreen></iframe><h3>${safe(t.title)}</h3></article>` : "";
  }).join("") : '<div class="video-placeholder">No tournament broadcast has been published yet.</div>';
}
const RANK_TITLES = { 1: "1ST PLACE", 2: "2ND PLACE", 3: "3RD PLACE" };
const safeLeaderboardSrc = value => {
  const v = String(value ?? "");
  return v.startsWith("/uploads/leaderboard/") ? v : "";
};
function renderLeaderboard() {
  const grid = $("#leaderboardGrid");
  if (!grid) return;
  const list = appData.leaderboard || [];
  const byRank = Object.fromEntries(list.map(item => [Number(item.rank), item]));
  grid.innerHTML = [1, 2, 3].map(rank => {
    const slot = byRank[rank] || { rank, name: "", points: "", image_path: "" };
    const src = safeLeaderboardSrc(slot.image_path);
    const displayName = safe(slot.name || RANK_TITLES[rank]);
    const displayPoints = safe(slot.points || (src ? RANK_TITLES[rank] : "COMING SOON"));
    if (!src) {
      return `
      <article class="player-mini player-mini-empty rank-${rank}">
        <div class="player-mini-placeholder">NO PHOTO</div>
        <b class="rank-${rank}">0${rank}</b>
        <strong>${displayName}</strong>
        <small>${displayPoints}</small>
      </article>`;
    }
    return `
    <button type="button" class="player-mini player-mini-button rank-${rank}" data-rank="${rank}" aria-label="View ${displayName} (${RANK_TITLES[rank]}) full photo">
      <img src="${safe(src)}" alt="${displayName} - ${RANK_TITLES[rank]}" loading="lazy">
      <b class="rank-${rank}">0${rank}</b>
      <strong>${displayName}</strong>
      <small>${displayPoints}</small>
    </button>`;
  }).join("");
  $$("[data-rank]", grid).forEach(btn => btn.addEventListener("click", () => {
    const rank = Number(btn.dataset.rank);
    const slot = byRank[rank];
    const src = slot && safeLeaderboardSrc(slot.image_path);
    if (!src) return;
    $("#leaderboardModalImg").src = src;
    $("#leaderboardModalImg").alt = slot.name || RANK_TITLES[rank];
    $("#leaderboardModalTitle").textContent = `${RANK_TITLES[rank]}${slot.name ? ` · ${slot.name}` : ""}`;
    const cap = $("#leaderboardModalCaption");
    if (slot.points) {
      cap.textContent = slot.points;
      cap.hidden = false;
    } else {
      cap.textContent = "";
      cap.hidden = true;
    }
    $("#leaderboardDialog").showModal();
  }));
}
async function loadPublic({ timeoutMs = 6000, notify = true } = {}) {
  const preloader = window.V6Preloader;
  try {
    // Stage 3: the public data request is actually in flight.
    if (notify && preloader) preloader.setStage(75, "LOADING ARENA DATA");
    const payload = await api("/api/public", { timeoutMs });
    if (!payload || typeof payload !== "object") throw new Error("Invalid response from the server.");
    appData = {
      tournaments: Array.isArray(payload.tournaments) ? payload.tournaments : [],
      leaderboard: Array.isArray(payload.leaderboard) ? payload.leaderboard : [],
      settings: payload.settings && typeof payload.settings === "object" ? payload.settings : {}
    };
    // Stage 4: data received, content is about to be rendered.
    if (notify && preloader) preloader.setStage(90, "RENDERING ARENA");
    $("#announcement").textContent = appData.settings.announcement || "Welcome to Vocal 6 Tournament.";
    renderTournaments(); renderSocial(); renderVideos(); renderLeaderboard();
    setPaymentQr(appData.settings.payment_qr);
    if (notify && preloader) preloader.complete({ ok: true });
    return { ok: true };
  } catch (error) {
    const message = (error && error.message) || "Unable to load live V6 data.";
    const grid = $("#tournamentGrid");
    if (grid) {
      grid.innerHTML = `<div class="loading-card">${safe(message)} <button type="button" class="v6-inline-retry" id="v6InlineRetry">Retry</button></div>`;
      const retry = $("#v6InlineRetry");
      if (retry) retry.addEventListener("click", () => loadPublic({ timeoutMs: 10000 }));
    }
    if (notify && preloader) {
      preloader.complete({
        degraded: true,
        message: `${message} You can still explore the site while V6 services recover.`
      });
    }
    return { ok: false, error: message };
  }
}
function getTournamentSlots(tournament) {
  if (tournament && Array.isArray(tournament.player_slots) && tournament.player_slots.length) {
    return tournament.player_slots.map((s, i) => ({
      label: String(s?.label || `Player ${i + 1}`),
      ign: s?.ign === undefined ? true : Boolean(s.ign),
      uid: s?.uid === undefined ? true : Boolean(s.uid)
    }));
  }
  const game = tournament?.game;
  const count = game === "eFootball" ? 1 : game === "Free Fire" ? 4 : 5;
  return Array.from({ length: count }, (_, i) => ({
    label: `Player ${i + 1}`,
    ign: true,
    uid: true
  }));
}

function renderPlayerFields(tournament) {
  const slots = getTournamentSlots(tournament);
  const grid = $("#playerFields");
  grid.classList.toggle("single-player", slots.length === 1);
  grid.innerHTML = slots.map((slot, i) => {
    const label = safe(slot.label);
    const num = String(i + 1).padStart(2, "0");
    if (!slot.ign && !slot.uid) {
      return `
      <div class="player-card player-card-simple">
        <div class="player-card-fields">
          <label class="player-sub-field">
            <span>${num} · ${label.toUpperCase()} *</span>
            <input name="player${i}Name" required maxlength="70" placeholder="Enter ${label}">
          </label>
        </div>
      </div>`;
    }
    return `
    <div class="player-card">
      <div class="player-card-head">
        <span>${num}</span>
        <strong>${label.toUpperCase()}</strong>
      </div>
      <div class="player-card-fields">
        <label class="player-sub-field"><span>NAME *</span><input name="player${i}Name" required maxlength="70" placeholder="Full name"></label>
        ${slot.ign ? `<label class="player-sub-field"><span>IGN *</span><input name="player${i}Ign" required maxlength="70" placeholder="In-game name"></label>` : ""}
        ${slot.uid ? `<label class="player-sub-field"><span>UID *</span><input name="player${i}Uid" required maxlength="70" placeholder="In-game UID"></label>` : ""}
      </div>
    </div>`;
  }).join("");
}

function openRegistration(id) {
  chosenTournament = appData.tournaments.find(
    t => String(t.id) === String(id)
  );

  if (!chosenTournament) {
    alert("Tournament not found. Please refresh the page.");
    return;
  }
  $("#selectedTournament").textContent = `${chosenTournament.title}  /  ${chosenTournament.game}`;
  $("#tournamentId").value = id;
  $("#feeAmount").textContent = money(chosenTournament.fee);
  setPaymentQr(appData.settings.payment_qr);
  $("#socialConfirm").checked = false;
  $("#teamFields").disabled = true;
  $("#registrationForm").reset();
  $("#tournamentId").value = id;
  renderPlayerFields(chosenTournament);
  $("#formMessage").textContent = "";
  $("#registerDialog").showModal();
}
$("#socialConfirm").addEventListener("change", e => { $("#teamFields").disabled = !e.target.checked; });

$("#registrationForm").addEventListener("submit", async e => {
  e.preventDefault();
  const form = e.currentTarget;
  const message = $("#formMessage");
  const slots = getTournamentSlots(chosenTournament);
  const data = new FormData(form);
  const players = [];
  for (let i = 0; i < slots.length; i++) {
    const slot = slots[i];
    const name = String(data.get(`player${i}Name`) || "").trim();
    const ign = slot.ign ? String(data.get(`player${i}Ign`) || "").trim() : "";
    const uid = slot.uid ? String(data.get(`player${i}Uid`) || "").trim() : "";
    if (!name) {
      message.textContent = `Enter ${slot.label}.`;
      message.className = "form-message";
      return;
    }
    if (slot.ign && !ign) {
      message.textContent = `Enter In Game Name (IGN) for ${slot.label}.`;
      message.className = "form-message";
      return;
    }
    if (slot.uid && !uid) {
      message.textContent = `Enter UID for ${slot.label}.`;
      message.className = "form-message";
      return;
    }
    players.push({ label: slot.label, name, ign, uid });
  }
  message.textContent = "Submitting registration...";
  message.className = "form-message";
  data.set("socialConfirmed", $("#socialConfirm").checked ? "true" : "false");
  data.set("players", JSON.stringify(players));
  try {
    const result = await api("/api/register", { method: "POST", body: data });
    $("#registerDialog").close();
    $("#successCode").textContent = result.registrationCode;
    $("#successDialog").showModal();
    form.reset(); $("#teamFields").disabled = true;
    await loadPublic();
  } catch (error) {
    message.textContent = error.message;
  }
});
$("#copyCode").addEventListener("click", async () => {
  try { await navigator.clipboard.writeText($("#successCode").textContent); $("#copyCode").textContent = "COPIED ✓"; }
  catch { $("#copyCode").textContent = "SELECT THE CODE ABOVE"; }
});
$$("[data-close]").forEach(b => b.addEventListener("click", () => b.closest("dialog").close()));
$("#leaderboardDialog").addEventListener("click", e => { if (e.target === e.currentTarget) e.currentTarget.close(); });
$$("[data-close-success]").forEach(b => b.addEventListener("click", () => $("#successDialog").close()));
$("#statusButton").addEventListener("click", () => { $("#statusResult").innerHTML = ""; $("#statusDialog").showModal(); });
$("#statusForm").addEventListener("submit", async e => {
  e.preventDefault();
  const result = $("#statusResult");
  result.textContent = "Checking...";
  try {
    const d = await api(`/api/registration/${encodeURIComponent($("#statusCode").value.trim())}`);
    result.innerHTML = `<div class="status-result"><div class="status-line"><span>TOURNAMENT</span><b>${safe(d.tournament)}</b></div><div class="status-line"><span>TEAM</span><b>${safe(d.team_name)}</b></div><div class="status-line"><span>GAME</span><b>${safe(d.game)}</b></div><div class="status-line"><span>PAYMENT</span><b class="status-value">${safe(d.payment_status)}</b></div>${d.admin_note ? `<p>${safe(d.admin_note)}</p>` : ""}</div>`;
  } catch (error) { result.textContent = error.message; }
});
function initApp() {
  try {
    $("#menuButton").addEventListener("click", () => $("nav").classList.toggle("open"));
    $("#year").textContent = new Date().getFullYear();
    if (typeof IntersectionObserver !== "undefined") {
      const observer = new IntersectionObserver(entries => entries.forEach(entry => { if (entry.isIntersecting) { entry.target.classList.add("visible"); observer.unobserve(entry.target); } }), { threshold: .08 });
      $$(".reveal").forEach(el => observer.observe(el));
    }
    // Stage 2: essential UI bindings completed without throwing.
    if (window.V6Preloader) window.V6Preloader.setStage(50, "UI INITIALIZED");
    loadPublic();
  } catch (error) {
    const message = (error && error.message) || "unknown error";
    if (window.V6Preloader) {
      window.V6Preloader.fail(`V6 interface initialization failed: ${message}. Please refresh or retry.`);
    }
    const grid = $("#tournamentGrid");
    if (grid) grid.innerHTML = `<div class="loading-card">Unable to initialize the arena: ${safe(message)}</div>`;
  }
}

window.V6App = { loadPublic, api };
initApp();
