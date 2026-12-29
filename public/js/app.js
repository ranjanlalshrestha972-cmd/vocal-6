/* =========================================================
   EDITABLE SITE LINKS
   Replace the empty strings below with your real URLs.
   ========================================================= */
const V6_LINKS = {
  // Official Discord invite URL
  DISCORD_INVITE_URL: "https://discord.gg/7MMUNVhurW",
  // App download URL or local file path, e.g. "/downloads/vocal6.apk"
  APP_DOWNLOAD_URL: ""
};

function setupExternalLinks() {
  $$("[data-v6-link]").forEach(link => {
    const isDiscord = link.getAttribute("data-v6-link") === "discord";
    const url = String(V6_LINKS[isDiscord ? "DISCORD_INVITE_URL" : "APP_DOWNLOAD_URL"] || "").trim();
    if (!url || url.startsWith("PASTE_")) {
      link.removeAttribute("href");
      link.setAttribute("aria-disabled", "true");
      link.title = "Link not configured yet — set it in public/js/app.js";
      return;
    }
    link.href = url;
    link.removeAttribute("aria-disabled");
    link.removeAttribute("title");
    if (isDiscord) {
      link.target = "_blank";
      link.rel = "noopener noreferrer";
    }
  });
}

function setupPwaInstall() {
  const button = $("#downloadAppBtn");
  if (!button) return;

  let deferredPrompt = null;

  const isStandalone = () =>
    window.matchMedia?.("(display-mode: standalone)").matches ||
    window.navigator.standalone === true;

  const hideButton = () => {
    button.hidden = true;
    button.setAttribute("aria-hidden", "true");
  };

  const showButton = () => {
    button.hidden = false;
    button.removeAttribute("aria-hidden");
  };

  const showInstallInstructions = () => {
    const isIos = /iphone|ipad|ipod/i.test(window.navigator.userAgent);
    const message = isIos
      ? "To install Vocal 6, tap Share in Safari, then choose “Add to Home Screen”."
      : "This browser cannot show the automatic install prompt. Open your browser menu and choose “Install app” or “Add to Home screen”.";
    window.alert(message);
  };

  if (isStandalone()) {
    hideButton();
  } else {
    showButton();
  }

  window.addEventListener("beforeinstallprompt", event => {
    event.preventDefault();
    deferredPrompt = event;
    showButton();
  });

  window.addEventListener("appinstalled", () => {
    deferredPrompt = null;
    hideButton();
  });

  button.addEventListener("click", async event => {
    event.preventDefault();
    if (isStandalone()) {
      hideButton();
      return;
    }

    if (!deferredPrompt) {
      showInstallInstructions();
      return;
    }

    const promptEvent = deferredPrompt;
    deferredPrompt = null;
    try {
      await promptEvent.prompt();
      await Promise.resolve(promptEvent.userChoice).catch(() => null);
    } catch {
      showInstallInstructions();
    }
  });

  if ("serviceWorker" in navigator) {
    navigator.serviceWorker.register("/sw.js").catch(() => {
      // Installation can still be explained manually on unsupported browsers.
    });
  }
}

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
  if (!image) return;
  const fallback = $("#qrFallback");
  image.style.display = "";
  if (fallback) fallback.hidden = true;
  image.src = src || DEFAULT_PAYMENT_QR;
}

const paymentQr = $("#paymentQr");
if (paymentQr) {
  paymentQr.addEventListener("load", () => {
    paymentQr.style.display = "";
    const qrFallback = $("#qrFallback");
    if (qrFallback) qrFallback.hidden = true;
  });
  paymentQr.addEventListener("error", () => {
    paymentQr.style.display = "none";
    const qrFallback = $("#qrFallback");
    if (qrFallback) qrFallback.hidden = false;
  });
}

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
  if (!grid) return;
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
  const socialLinks = $("#socialLinks");
  const gateLinks = $("#gateLinks");
  if (!socialLinks && !gateLinks) return;
  const s = appData.settings;
  const links = [["INSTAGRAM", s.instagram_url], ["TIKTOK", s.tiktok_url], ["YOUTUBE", s.youtube_url]];
  if (socialLinks) socialLinks.innerHTML = links.map(([name, url]) => `<a href="${safe(url)}" target="_blank" rel="noopener noreferrer">${name} ↗</a>`).join("");
  if (gateLinks) gateLinks.innerHTML = links.map(([name, url]) => `<a href="${safe(url)}" target="_blank" rel="noopener noreferrer">${name} ↗</a>`).join("");
}
function renderVideos() {
  const videoGrid = $("#videoGrid");
  if (!videoGrid) return;
  const items = appData.tournaments.filter(t => t.youtube_url);
  videoGrid.innerHTML = items.length ? items.map(t => {
    const id = videoId(t.youtube_url);
    return id ? `<article class="video-card"><iframe src="https://www.youtube-nocookie.com/embed/${encodeURIComponent(id)}" title="${safe(t.title)} stream" loading="lazy" allowfullscreen></iframe><h3>${safe(t.title)}</h3></article>` : "";
  }).join("") : '<div class="video-placeholder">No tournament broadcast has been published yet.</div>';
}
const RANK_TITLES = { 1: "1ST PLACE", 2: "2ND PLACE", 3: "3RD PLACE" };
const SUPABASE_STORAGE_ORIGIN = "https://qwrklmrgqhtldenqeuvd.supabase.co";
const safeLeaderboardSrc = value => {
  const v = String(value ?? "");
  if (v.startsWith("/uploads/leaderboard/")) return v;
  try {
    const url = new URL(v);
    if (
      url.protocol === "https:" &&
      url.origin === SUPABASE_STORAGE_ORIGIN &&
      url.pathname.startsWith("/storage/v1/object/public/vocal6-uploads/leaderboard/") &&
      !url.username &&
      !url.password
    ) {
      return url.toString();
    }
  } catch {}
  return "";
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
let publicLoadPromise = null;
let publicLoadFailures = 0;

function loadPublic(options = {}) {
  if (publicLoadPromise) return publicLoadPromise;
  publicLoadPromise = loadPublicOnce(options).finally(() => {
    publicLoadPromise = null;
  });
  return publicLoadPromise;
}

async function loadPublicOnce({ timeoutMs = 6000, notify = true } = {}) {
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
    const announcement = $("#announcement");
    if (announcement) announcement.textContent = appData.settings.announcement || "Welcome to Vocal 6 Tournament.";
    renderTournaments(); renderSocial(); renderVideos(); renderLeaderboard();
    setPaymentQr(appData.settings.payment_qr);
    publicLoadFailures = 0;
    if (notify && preloader) preloader.complete({ ok: true });
    return { ok: true };
  } catch (error) {
    publicLoadFailures++;
    const message = (error && error.message) || "Unable to load live V6 data.";
    const grid = $("#tournamentGrid");
    if (grid) {
      grid.innerHTML = `<div class="loading-card">${safe(message)} <button type="button" class="v6-inline-retry" id="v6InlineRetry">Retry</button></div>`;
      const retry = $("#v6InlineRetry");
      if (retry) {
        const delay = Math.min(1000 * (2 ** Math.min(publicLoadFailures - 1, 3)), 8000);
        retry.disabled = true;
        retry.textContent = `Retry in ${Math.ceil(delay / 1000)}s`;
        setTimeout(() => {
          if (!retry.isConnected) return;
          retry.disabled = false;
          retry.textContent = "Retry";
        }, delay);
        retry.addEventListener("click", () => {
          if (!retry.disabled) loadPublic({ timeoutMs: 10000 });
        });
      }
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
const socialConfirm = $("#socialConfirm");
if (socialConfirm) socialConfirm.addEventListener("change", e => { const teamFields = $("#teamFields"); if (teamFields) teamFields.disabled = !e.target.checked; });

function showRegNotifyGate(text, ok = false) {
  const gate = $("#regNotifyGate");
  const msg = $("#regNotifyMessage");
  if (gate) gate.hidden = false;
  if (msg) {
    msg.textContent = text;
    msg.className = `v6-notify-status${ok ? " success" : ""}`;
  }
  const formMessage = $("#formMessage");
  if (formMessage) {
    formMessage.textContent = text;
    formMessage.className = "form-message";
  }
}

function refreshRegNotifyState(pushStatus) {
  const enableBtn = $("#regNotifyEnableBtn");
  const retryBtn = $("#regNotifyRetryBtn");
  const muteBtn = $("#regNotifyMuteBtn");
  const unmuteBtn = $("#regNotifyUnmuteBtn");
  const active = Boolean(pushStatus && pushStatus.subscribed);
  if (enableBtn) enableBtn.hidden = active;
  if (retryBtn) retryBtn.hidden = active;
  if (muteBtn) muteBtn.hidden = !active || Boolean(pushStatus.muted);
  if (unmuteBtn) unmuteBtn.hidden = !active || !pushStatus.muted;
  return active;
}

function setupRegistrationNotificationGate() {
  const push = window.V6Push;
  if (!push) return;

  const performEnable = async button => {
    button.disabled = true;
    try {
      const s = await push.enable();
      if (!refreshRegNotifyState(s)) throw new Error("Subscription was not verified on the server.");
      showRegNotifyGate(s.muted ? "Subscribed and muted. Your registration can now be submitted." : "Notifications enabled. You can now submit your registration.", true);
    } catch (error) {
      showRegNotifyGate(error.message || "Could not enable notifications.");
      if (error.permission === "denied") {
        const retry = $("#regNotifyRetryBtn");
        if (retry) retry.hidden = false;
        const enable = $("#regNotifyEnableBtn");
        if (enable) enable.hidden = true;
      }
    } finally {
      button.disabled = false;
    }
  };

  $("#regNotifyEnableBtn")?.addEventListener("click", e => performEnable(e.currentTarget));
  $("#regNotifyRetryBtn")?.addEventListener("click", e => performEnable(e.currentTarget));

  const changeMute = async muted => {
    try {
      const s = await push.setMuted(muted);
      refreshRegNotifyState(s);
      showRegNotifyGate(muted ? "Notifications muted. Your subscription stays active." : "Notifications unmuted.", true);
    } catch (error) { showRegNotifyGate(error.message); }
  };
  $("#regNotifyMuteBtn")?.addEventListener("click", () => changeMute(true));
  $("#regNotifyUnmuteBtn")?.addEventListener("click", () => changeMute(false));
}

const registrationForm = $("#registrationForm");
let registrationSubmitting = false;
if (registrationForm) registrationForm.addEventListener("submit", async e => {
  e.preventDefault();
  const form = e.currentTarget;

  // Server-verified subscription gate: muted users remain subscribed and may register.
  if (window.V6Push) {
    let pushStatus;
    try { pushStatus = await window.V6Push.status(); }
    catch { pushStatus = { subscribed: false }; }
    if (!refreshRegNotifyState(pushStatus)) {
      showRegNotifyGate("Enable notifications before submitting a tournament registration.");
      return;
    }
  }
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
  if (registrationSubmitting) return;
  registrationSubmitting = true;
  const submitButton = form.querySelector("button[type='submit']");
  if (submitButton) submitButton.disabled = true;
  try {
    const result = await api("/api/register", { method: "POST", body: data });
    $("#registerDialog").close();
    $("#successCode").textContent = result.registrationCode;
    const notificationNote = $("#successNotificationNote");
    if (notificationNote) {
      notificationNote.textContent = result.notificationSent
        ? "Confirmation notification sent with your registration code."
        : "Your registration code is ready. Notifications were not delivered on this device.";
      notificationNote.className = `success-notification-note${result.notificationSent ? " is-sent" : ""}`;
    }
    $("#successDialog").showModal();
    form.reset(); $("#teamFields").disabled = true;
    await loadPublic();
  } catch (error) {
    message.textContent = error.message;
    if (error.code === "SUBSCRIPTION_REQUIRED") {
      showRegNotifyGate(error.message);
    }
  } finally {
    registrationSubmitting = false;
    if (submitButton) submitButton.disabled = false;
  }
});
const copyCode = $("#copyCode");
if (copyCode) copyCode.addEventListener("click", async () => {
  try { await navigator.clipboard.writeText($("#successCode").textContent); copyCode.textContent = "COPIED ✓"; }
  catch { copyCode.textContent = "SELECT THE CODE ABOVE"; }
});
$$("[data-close]").forEach(b => b.addEventListener("click", () => b.closest("dialog").close()));
const leaderboardDialog = $("#leaderboardDialog");
if (leaderboardDialog) leaderboardDialog.addEventListener("click", e => { if (e.target === e.currentTarget) e.currentTarget.close(); });
$$("[data-close-success]").forEach(b => b.addEventListener("click", () => { const successDialog = $("#successDialog"); if (successDialog) successDialog.close(); }));
function openStatusDialog() {
  const statusResult = $("#statusResult");
  if (statusResult) statusResult.innerHTML = "";
  const statusDialog = $("#statusDialog");
  if (statusDialog) statusDialog.showModal();
}
const statusForm = $("#statusForm");
if (statusForm) statusForm.addEventListener("submit", async e => {
  e.preventDefault();
  const result = $("#statusResult");
  result.textContent = "Checking...";
  try {
    const d = await api(`/api/registration/${encodeURIComponent($("#statusCode").value.trim())}`);
    result.innerHTML = `<div class="status-result"><div class="status-line"><span>TOURNAMENT</span><b>${safe(d.tournament)}</b></div><div class="status-line"><span>TEAM</span><b>${safe(d.team_name)}</b></div><div class="status-line"><span>GAME</span><b>${safe(d.game)}</b></div><div class="status-line"><span>PAYMENT</span><b class="status-value">${safe(d.payment_status)}</b></div>${d.admin_note ? `<p>${safe(d.admin_note)}</p>` : ""}</div>`;
  } catch (error) { result.textContent = error.message; }
});

/** Animated About Us shortcut: spark travels to the V6 logo, then reveals the link. */
function setupAboutShortcut() {
  const trigger = $("#aboutShortcut");
  const reveal = $("#aboutReveal");
  const logo = $(".topbar .brand-mark");
  if (!trigger || !reveal) return;

  let animating = false;
  let hideTimer = null;

  const hideReveal = () => {
    reveal.classList.remove("is-visible");
    trigger.setAttribute("aria-expanded", "false");
    clearTimeout(hideTimer);
    hideTimer = setTimeout(() => {
      if (!reveal.classList.contains("is-visible")) reveal.hidden = true;
    }, 300);
  };

  const showReveal = () => {
    clearTimeout(hideTimer);
    reveal.hidden = false;
    requestAnimationFrame(() => requestAnimationFrame(() => reveal.classList.add("is-visible")));
    trigger.setAttribute("aria-expanded", "true");
  };

  trigger.addEventListener("click", event => {
    event.preventDefault();
    event.stopPropagation();
    if (animating) return;
    if (!reveal.hidden) { hideReveal(); return; }

    const reduced = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduced || !logo) {
      showReveal();
      return;
    }

    const from = trigger.getBoundingClientRect();
    const to = logo.getBoundingClientRect();
    const startX = from.left + from.width / 2;
    const startY = from.top + from.height / 2;
    const dx = (to.left + to.width / 2) - startX;
    const dy = (to.top + to.height / 2) - startY;

    const spark = document.createElement("span");
    spark.className = "v6-about-spark";
    spark.style.left = `${startX}px`;
    spark.style.top = `${startY}px`;
    document.body.appendChild(spark);

    const finish = () => {
      spark.remove();
      animating = false;
      if (logo) {
        logo.classList.remove("v6-logo-highlight");
        void logo.offsetWidth;
        logo.classList.add("v6-logo-highlight");
      }
      showReveal();
    };

    animating = true;
    if (typeof spark.animate === "function") {
      const anim = spark.animate([
        { transform: "translate(-50%, -50%) scale(1)", opacity: 1 },
        { transform: `translate(-50%, -50%) translate(${dx}px, ${dy}px) scale(.65)`, opacity: .9 }
      ], { duration: 560, easing: "cubic-bezier(.22, .61, .36, 1)", fill: "forwards" });
      Promise.resolve(anim.finished).then(finish, finish);
    } else {
      setTimeout(finish, 560);
    }
  });

  reveal.addEventListener("click", event => event.stopPropagation());
  document.addEventListener("click", event => {
    if (!reveal.hidden && !reveal.contains(event.target) && !trigger.contains(event.target)) hideReveal();
  });
  document.addEventListener("keydown", event => {
    if (event.key === "Escape" && !reveal.hidden) hideReveal();
  });
}

/** Bottom nav active section indicator. */
function setupActiveNavigation() {

  const bottomNav = $(".mobile-bottom-nav");

  const bottomItems = bottomNav
    ? $$("[data-nav]", bottomNav)
    : [];

  const allNavItems = $$("[data-nav]");

  const indicator = $("#bottomNavIndicator");

  let lockUntil = 0;
  let activeKey = "home";
  let ticking = false;

  const moveIndicator = (key) => {

    if (!indicator || !bottomItems.length) return;

    const index = bottomItems.findIndex(
      item => item.dataset.nav === key
    );

    if (index < 0) return;

    indicator.style.transform =
      `translate3d(${index * 100}%, 0, 0)`;

  };

  const setActive = (key) => {

    activeKey = key;

    allNavItems.forEach(el => {

      const isActive = el.dataset.nav === key;

      el.classList.toggle("active", isActive);

    });

    moveIndicator(key);

  };

  const syncFromScroll = () => {

    ticking = false;

    if (Date.now() < lockUntil) return;

    const offset = 130;

    let best = "home";
    let bestTop = -Infinity;

    const sections = [
      ["home", "#home"],
      ["tournaments", "#tournaments"],
      ["watch", "#watch"],
      ["players", "#players"],
      ["how", "#how"]
    ];

    sections.forEach(([key, selector]) => {

      const el = $(selector);

      if (!el) return;

      const top = el.getBoundingClientRect().top - offset;

      if (top <= 0 && top > bestTop) {

        bestTop = top;
        best = key;

      }

    });

    if (
      window.innerHeight + window.scrollY >=
      document.documentElement.scrollHeight - 60
    ) {

      best = "how";

    }

    setActive(best);

  };

  const onScroll = () => {

    if (ticking) return;

    ticking = true;

    requestAnimationFrame(syncFromScroll);

  };

  bottomItems.forEach(el => {

    el.addEventListener("click", () => {

      lockUntil = Date.now() + 900;

      setActive(el.dataset.nav);

    });

  });

  window.addEventListener("scroll", onScroll, {
    passive: true
  });

  window.addEventListener("resize", () => {

    moveIndicator(activeKey);

  }, {
    passive: true
  });

  setActive("home");

  requestAnimationFrame(syncFromScroll);

}

/** Download the currently configured payment QR image with a meaningful name. */
function setupQrDownload() {
  const btn = $("#downloadQrBtn");
  const msg = $("#qrDownloadMessage");
  const img = $("#paymentQr");
  if (!btn || !msg || !img) return;

  let feedbackTimer = null;
  let busy = false;
  const feedback = (text, isError) => {
    msg.textContent = text;
    msg.classList.toggle("is-error", !!isError);
    clearTimeout(feedbackTimer);
    feedbackTimer = setTimeout(() => { msg.textContent = ""; }, 4500);
  };

  const syncHref = () => {
    const src = img.currentSrc || img.getAttribute("src");
    if (src) btn.setAttribute("href", src);
  };
  img.addEventListener("load", syncHref);
  img.addEventListener("error", syncHref);
  syncHref();

  btn.addEventListener("click", async event => {
    event.preventDefault();
    if (busy) return;
    const src = img.currentSrc || img.getAttribute("src");
    if (!src || img.style.display === "none") {
      feedback("Payment QR is not available yet.", true);
      return;
    }
    busy = true;
    btn.classList.add("is-busy");
    btn.setAttribute("aria-busy", "true");
    try {
      const response = await fetch(src, { mode: "cors" });
      if (!response.ok) throw new Error("QR fetch failed.");
      const blob = await response.blob();
      if (!blob.type.startsWith("image/")) throw new Error("Not an image.");
      const ext = blob.type === "image/jpeg" ? "jpg" : blob.type === "image/webp" ? "webp" : "png";
      const objectUrl = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = objectUrl;
      link.download = `Vocal6-Payment-QR.${ext}`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(objectUrl), 10000);
      feedback("QR code downloaded ✓");
    } catch {
      const link = document.createElement("a");
      link.href = src;
      link.download = "Vocal6-Payment-QR.png";
      link.target = "_blank";
      link.rel = "noopener noreferrer";
      document.body.appendChild(link);
      link.click();
      link.remove();
      feedback("Opened QR image — save it from the new tab.", false);
    } finally {
      busy = false;
      btn.classList.remove("is-busy");
      btn.removeAttribute("aria-busy");
    }
  });
}

function initApp() {
  try {
    const drawerStatusBtn = $("#drawerStatusBtn");
    if (drawerStatusBtn) drawerStatusBtn.addEventListener("click", openStatusDialog);
    setupAboutShortcut();
    setupActiveNavigation();
    setupQrDownload();
    setupExternalLinks();
    setupPwaInstall();
    setupRegistrationNotificationGate();
    const year = $("#year");
    if (year) year.textContent = new Date().getFullYear();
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
