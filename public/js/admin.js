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
    renderStats(); renderRegistrations(); renderTournaments(); fillSettings();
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
      <div class="admin-actions"><select id="status-${r.id}"><option value="pending" ${r.payment_status==="pending"?"selected":""}>Pending</option><option value="review" ${r.payment_status==="review"?"selected":""}>Payment Review</option><option value="approved" ${r.payment_status==="approved"?"selected":""}>Approved</option><option value="rejected" ${r.payment_status==="rejected"?"selected":""}>Rejected</option></select><input id="note-${r.id}" value="${safe(r.admin_note)}" placeholder="Optional note for team"><button class="mini-button approve" data-save-reg="${r.id}">SAVE STATUS</button></div>
    </article>`).join("") : '<div class="loading-card">No registrations match this search.</div>';
  $$("[data-save-reg]").forEach(btn => btn.addEventListener("click", async () => {
    const id = btn.dataset.saveReg;
    try {
      await api(`/api/admin/registrations/${id}`, {method:"PATCH",headers:{"Content-Type":"application/json"},body:JSON.stringify({status:$(`#status-${id}`).value,note:$(`#note-${id}`).value})});
      toast("Registration status updated."); await loadDashboard();
    } catch (error) { toast(error.message); }
  }));
}
function renderTournaments() {
  $("#tournamentList").innerHTML = dashboardData.tournaments.map(t => `
    <article class="admin-card">
      <div class="admin-card-top"><div><div class="eyebrow">${safe(t.game)} / ${t.registration_count} TEAM(S)</div><h3>${safe(t.title)}</h3><p>NPR ${Number(t.fee).toLocaleString("en-IN")} entry · ${safe(t.start_date || "Date not set")}</p></div><span class="status-pill ${t.status === "open" ? "" : "closed"}">${safe(t.status.toUpperCase())}</span></div>
      <div class="admin-actions"><select id="tour-status-${t.id}"><option value="draft" ${t.status==="draft"?"selected":""}>Draft</option><option value="open" ${t.status==="open"?"selected":""}>Open</option><option value="closed" ${t.status==="closed"?"selected":""}>Closed</option><option value="completed" ${t.status==="completed"?"selected":""}>Completed</option></select><input id="tour-video-${t.id}" value="${safe(t.youtube_url)}" placeholder="YouTube video / live URL"><button class="mini-button approve" data-save-tour="${t.id}">UPDATE</button></div>
    </article>`).join("");
  $$("[data-save-tour]").forEach(btn => btn.addEventListener("click", async () => {
    const id = btn.dataset.saveTour;
    try {
      await api(`/api/admin/tournaments/${id}`, {method:"PATCH",headers:{"Content-Type":"application/json"},body:JSON.stringify({status:$(`#tour-status-${id}`).value,youtubeUrl:$(`#tour-video-${id}`).value})});
      toast("Tournament updated."); await loadDashboard();
    } catch (error) { toast(error.message); }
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
