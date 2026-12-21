const $ = s => document.querySelector(s);
const $$ = s => [...document.querySelectorAll(s)];
let dashboardData = null;
const safe = value => String(value ?? "").replace(/[&<>"']/g, c => ({ "&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;" }[c]));
async function api(url, options = {}) {
  const response = await fetch(url, options);
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || "Request failed.");
  return data;
}
function toast(message) {
  const el = $("#toast"); el.textContent = message; el.classList.add("show");
  setTimeout(() => el.classList.remove("show"), 2600);
}
function showMessage(selector, message, ok = false) {
  const el = $(selector); el.textContent = message; el.className = `form-message${ok ? " success" : ""}`;
}
async function checkSession() {
  try {
    const d = await api("/api/admin/me");
    if (d.loggedIn) await showDashboard();
  } catch {}
}
$("#loginForm").addEventListener("submit", async e => {
  e.preventDefault();
  const data = Object.fromEntries(new FormData(e.currentTarget));
  try {
    await api("/api/admin/login", { method:"POST", headers:{"Content-Type":"application/json"}, body:JSON.stringify(data) });
    await showDashboard();
  } catch (error) { showMessage("#loginMessage", error.message); }
});
async function showDashboard() {
  $("#loginPanel").hidden = true; $("#dashboard").hidden = false; $("#logoutButton").hidden = false;
  await loadDashboard();
}
$("#logoutButton").addEventListener("click", async () => {
  await api("/api/admin/logout", {method:"POST"}); location.reload();
});
async function loadDashboard() {
  try {
    dashboardData = await api("/api/admin/dashboard");
    renderStats(); renderRegistrations($("#teamSearch").value); renderTournaments(); renderLeaderboard(); fillSettings();
  } catch (error) { toast(error.message); }
}
function renderStats() {
  const t = dashboardData.totals;
  $("#statsGrid").innerHTML = [["TOTAL TEAMS",t.teams],["PAYMENT TO REVIEW",t.pending],["APPROVED TEAMS",t.approved],["TOURNAMENTS",t.tournaments]]
    .map(([label,n]) => `<div class="stat-card"><span>${label}</span><strong>${n}</strong></div>`).join("");
}
function renderRegistrations(filter = "") {
  const list = dashboardData.registrations.filter(r => `${r.team_name} ${r.manager_name} ${r.tournament}`.toLowerCase().includes(filter.toLowerCase()));
  $("#registrationList").innerHTML = list.length ? list.map(r => `
    <article class="admin-card">
      <div class="admin-card-top"><div><div class="eyebrow">${safe(r.game)} / ${safe(r.registration_code)}</div><h3>${safe(r.team_name)}</h3><p>${safe(r.tournament)} · Registered ${safe(r.created_at)}</p></div><span class="status-pill ${r.payment_status === "approved" ? "" : "closed"}">${safe(r.payment_status.toUpperCase())}</span></div>
      <div class="admin-detail-grid"><div><span class="detail-label">MANAGER</span><span class="detail-value">${safe(r.manager_name)}</span></div><div><span class="detail-label">PHONE</span><span class="detail-value">${safe(r.manager_phone)}</span></div><div><span class="detail-label">TRANSACTION REF</span><span class="detail-value">${safe(r.transaction_ref)}</span></div></div>
      <div class="eyebrow">FIVE PLAYER ROSTER</div><div class="roster">${r.players.map((p,i)=> p && typeof p === "object" ? `<span>${i+1}. <strong>${safe(p.name)}</strong> · IGN: ${safe(p.ign)} · UID: ${safe(p.uid)}</span>` : `<span>${i+1}. ${safe(p)}</span>`).join("")}</div>
      ${r.payment_screenshot ? `<a class="payment-proof" href="${safe(r.payment_screenshot)}" target="_blank" rel="noopener">VIEW PAYMENT SCREENSHOT ↗</a>` : '<p class="muted">No screenshot uploaded.</p>'}
      <div class="admin-actions"><select id="status-${r.id}"><option value="pending" ${r.payment_status==="pending"?"selected":""}>Pending</option><option value="review" ${r.payment_status==="review"?"selected":""}>Payment Review</option><option value="approved" ${r.payment_status==="approved"?"selected":""}>Approved</option><option value="rejected" ${r.payment_status==="rejected"?"selected":""}>Rejected</option></select><input id="note-${r.id}" value="${safe(r.admin_note)}" placeholder="Optional note for team"><button class="mini-button approve" data-save-reg="${r.id}">SAVE STATUS</button><button class="mini-button reject" data-delete-reg="${r.id}">DELETE</button></div>
    </article>`).join("") : '<div class="loading-card">No registrations match this search.</div>';
  $$("[data-save-reg]").forEach(btn => btn.addEventListener("click", async () => {
    const id = btn.dataset.saveReg;
    try {
      await api(`/api/admin/registrations/${id}`, {method:"PATCH",headers:{"Content-Type":"application/json"},body:JSON.stringify({status:$(`#status-${id}`).value,note:$(`#note-${id}`).value})});
      toast("Registration status updated."); await loadDashboard();
    } catch (error) { toast(error.message); }
  }));
  $$("[data-delete-reg]").forEach(btn => btn.addEventListener("click", async () => {
    const id = btn.dataset.deleteReg;
    if (!confirm("Delete this registration record permanently?")) return;
    try {
      await api(`/api/admin/registrations/${id}`, { method: "DELETE" });
      toast("Registration deleted.");
      await loadDashboard();
    } catch (error) { toast(error.message); }
  }));
}
function renderTournaments() {
  $("#tournamentList").innerHTML = dashboardData.tournaments.map(t => `
    <article class="admin-card">
      <div class="admin-card-top"><div><div class="eyebrow">${safe(t.game)} / ${t.registration_count} TEAM(S)</div><h3>${safe(t.title)}</h3><p>NPR ${Number(t.fee).toLocaleString("en-IN")} entry · ${safe(t.start_date || "Date not set")}</p></div><span class="status-pill ${t.status === "open" ? "" : "closed"}">${safe(t.status.toUpperCase())}</span></div>
      <div class="admin-actions"><select id="tour-status-${t.id}"><option value="draft" ${t.status==="draft"?"selected":""}>Draft</option><option value="open" ${t.status==="open"?"selected":""}>Open</option><option value="closed" ${t.status==="closed"?"selected":""}>Closed</option><option value="completed" ${t.status==="completed"?"selected":""}>Completed</option></select><input id="tour-video-${t.id}" value="${safe(t.youtube_url)}" placeholder="YouTube video / live URL"><button class="mini-button approve" data-save-tour="${t.id}">UPDATE</button><button class="mini-button reject" data-delete-tour="${t.id}" data-tour-count="${t.registration_count}">DELETE</button></div>
    </article>`).join("");
  $$("[data-save-tour]").forEach(btn => btn.addEventListener("click", async () => {
    const id = btn.dataset.saveTour;
    try {
      await api(`/api/admin/tournaments/${id}`, {method:"PATCH",headers:{"Content-Type":"application/json"},body:JSON.stringify({status:$(`#tour-status-${id}`).value,youtubeUrl:$(`#tour-video-${id}`).value})});
      toast("Tournament updated."); await loadDashboard();
    } catch (error) { toast(error.message); }
  }));
  $$("[data-delete-tour]").forEach(btn => btn.addEventListener("click", async () => {
    const id = btn.dataset.deleteTour;
    const count = Number(btn.dataset.tourCount || 0);
    const warning = count > 0
      ? `Delete this tournament and its ${count} registration(s) permanently?`
      : "Delete this tournament permanently?";
    if (!confirm(warning)) return;
    try {
      await api(`/api/admin/tournaments/${id}`, { method: "DELETE" });
      toast("Tournament deleted."); await loadDashboard();
    } catch (error) { toast(error.message); }
  }));
}
const RANK_LABELS = { 1: "1ST PLACE", 2: "2ND PLACE", 3: "3RD PLACE" };
const safeImagePath = value => {
  const v = String(value ?? "");
  return v.startsWith("/uploads/leaderboard/") ? v : "";
};
function renderLeaderboard() {
  const slots = dashboardData.leaderboard || [];
  const byRank = Object.fromEntries(slots.map(s => [Number(s.rank), s]));
  $("#leaderboardSlots").innerHTML = [1, 2, 3].map(rank => {
    const slot = byRank[rank] || { rank, name: "", points: "", image_path: "" };
    const src = safe(safeImagePath(slot.image_path));
    return `
    <form class="admin-card admin-slot-card" data-slot-form="${rank}" enctype="multipart/form-data">
      <div class="admin-slot-head">
        <span class="rank-badge rank-${rank}">0${rank}</span>
        <div>
          <div class="eyebrow">${RANK_LABELS[rank]}</div>
          <h3>POSITION #${rank}</h3>
        </div>
      </div>
      <div class="admin-photo-thumb">
        ${src
          ? `<img id="slot-preview-${rank}" src="${src}" alt="${RANK_LABELS[rank]} photo">`
          : `<img id="slot-preview-${rank}" alt="${RANK_LABELS[rank]} photo preview" hidden><span id="slot-empty-${rank}" class="muted">No photo uploaded</span>`}
      </div>
      <div class="admin-photo-body">
        <div class="field">
          <label for="slot-photo-${rank}">DIRECT PHOTO (JPG / PNG / WEBP)</label>
          <input id="slot-photo-${rank}" name="photo" type="file" accept="image/png,image/jpeg,image/webp" data-slot-file="${rank}">
        </div>
        <div class="field">
          <label for="slot-name-${rank}">PLAYER / TEAM NAME</label>
          <input id="slot-name-${rank}" name="name" maxlength="60" value="${safe(slot.name)}" placeholder="e.g. NEXUS">
        </div>
        <div class="field">
          <label for="slot-points-${rank}">POINTS / LABEL</label>
          <input id="slot-points-${rank}" name="points" maxlength="40" value="${safe(slot.points)}" placeholder="e.g. 12.5K POINTS">
        </div>
        <div class="admin-actions">
          <button type="submit" class="mini-button approve">SAVE ${RANK_LABELS[rank].split(" ")[0]}</button>
          <button type="button" class="mini-button reject" data-clear-slot="${rank}">CLEAR</button>
        </div>
      </div>
    </form>`;
  }).join("");

  $$("[data-slot-file]").forEach(input => input.addEventListener("change", e => {
    const rank = input.dataset.slotFile;
    const file = e.currentTarget.files && e.currentTarget.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const img = $(`#slot-preview-${rank}`);
      const empty = $(`#slot-empty-${rank}`);
      img.src = reader.result;
      img.hidden = false;
      if (empty) empty.hidden = true;
    };
    reader.readAsDataURL(file);
  }));

  $$("[data-slot-form]").forEach(form => form.addEventListener("submit", async e => {
    e.preventDefault();
    const rank = form.dataset.slotForm;
    const submitBtn = form.querySelector("button[type='submit']");
    const data = new FormData(form);
    submitBtn.disabled = true;
    try {
      await api(`/api/admin/leaderboard/${rank}`, { method: "PUT", body: data });
      showMessage("#leaderboardMessage", `${RANK_LABELS[rank]} saved successfully.`, true);
      toast(`${RANK_LABELS[rank]} updated.`);
      await loadDashboard();
    } catch (error) {
      showMessage("#leaderboardMessage", error.message);
    } finally {
      submitBtn.disabled = false;
    }
  }));

  $$("[data-clear-slot]").forEach(btn => btn.addEventListener("click", async () => {
    const rank = btn.dataset.clearSlot;
    if (!confirm(`Clear ${RANK_LABELS[rank]} photo and details?`)) return;
    try {
      await api(`/api/admin/leaderboard/${rank}`, { method: "DELETE" });
      showMessage("#leaderboardMessage", `${RANK_LABELS[rank]} cleared.`, true);
      toast(`${RANK_LABELS[rank]} cleared.`);
      await loadDashboard();
    } catch (error) {
      showMessage("#leaderboardMessage", error.message);
    }
  }));
}
function fillSettings() {
  const form = $("#settingsForm");
  for (const [key,value] of Object.entries(dashboardData.settings)) {
    if (form.elements[key]) form.elements[key].value = value;
  }
}
$("#teamSearch").addEventListener("input", e => renderRegistrations(e.target.value));
$$("[data-tab]").forEach(btn => btn.addEventListener("click", () => {
  $$("[data-tab]").forEach(b => b.classList.toggle("active", b === btn));
  $$(".admin-tab-panel").forEach(panel => panel.hidden = panel.id !== `tab-${btn.dataset.tab}`);
}));
$("#clearRegistrationsBtn").addEventListener("click", async () => {
  const count = (dashboardData?.registrations || []).length;
  if (!count) {
    toast("No registration history to delete.");
    return;
  }
  if (!confirm(`Delete ALL ${count} past registration record(s) permanently? This cannot be undone.`)) return;
  try {
    const result = await api("/api/admin/registrations", { method: "DELETE" });
    toast(result.message || "Registration history cleared.");
    await loadDashboard();
  } catch (error) { toast(error.message); }
});
$("#tournamentForm").addEventListener("submit", async e => {
  e.preventDefault();
  const data = Object.fromEntries(new FormData(e.currentTarget));
  data.fee = Number(data.fee); data.maxTeams = Number(data.maxTeams);
  try {
    await api("/api/admin/tournaments", {method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(data)});
    e.currentTarget.reset(); showMessage("#tournamentMessage","Tournament created successfully.",true); await loadDashboard();
  } catch (error) { showMessage("#tournamentMessage",error.message); }
});
$("#settingsForm").addEventListener("submit", async e => {
  e.preventDefault();
  const data = Object.fromEntries(new FormData(e.currentTarget));
  try {
    await api("/api/admin/settings", {method:"PATCH",headers:{"Content-Type":"application/json"},body:JSON.stringify(data)});
    showMessage("#settingsMessage","Settings saved successfully.",true); await loadDashboard();
  } catch (error) { showMessage("#settingsMessage",error.message); }
});
checkSession();
