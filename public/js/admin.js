const $ = (s, root = document) => root.querySelector(s);
const $$ = (s, root = document) => [...root.querySelectorAll(s)];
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
    loadPushOverview();
  } catch (error) { toast(error.message); }
}
async function loadPushOverview() {
  const countEl = $("#pushSubscriberCount");
  if (!countEl) return;
  try {
    const d = await api("/api/admin/push/overview");
    countEl.textContent = d.configured ? String(d.subscribers) : "VAPID NOT CONFIGURED";
  } catch { countEl.textContent = "UNAVAILABLE"; }
}
$("#pushBroadcastForm")?.addEventListener("submit", async e => {
  e.preventDefault();
  const data = Object.fromEntries(new FormData(e.currentTarget));
  try {
    const d = await api("/api/admin/push/send", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(data)
    });
    showMessage("#pushAdminMessage", `Sent to ${d.sent} device(s).`, true);
    e.currentTarget.reset();
    loadPushOverview();
  } catch (error) { showMessage("#pushAdminMessage", error.message); }
});
function renderStats() {
  const t = dashboardData.totals;
  $("#statsGrid").innerHTML = [["TOTAL TEAMS",t.teams],["PAYMENT TO REVIEW",t.pending],["APPROVED TEAMS",t.approved],["TOURNAMENTS",t.tournaments]]
    .map(([label,n]) => `<div class="stat-card"><span>${label}</span><strong>${n}</strong></div>`).join("");
}
const defaultSlotsForGame = game => {
  const count = game === "eFootball" ? 1 : game === "Free Fire" ? 4 : 5;
  return Array.from({ length: count }, (_, i) => ({
    label: `Player ${i + 1}`,
    ign: true,
    uid: true
  }));
};

function createSlotEditor(container, initialSlots, onChange) {
  let slots = (Array.isArray(initialSlots) && initialSlots.length ? initialSlots : defaultSlotsForGame("Free Fire"))
    .map((s, i) => ({
      label: String(s?.label ?? `Player ${i + 1}`).trim() || `Player ${i + 1}`,
      ign: s?.ign === undefined ? true : Boolean(s.ign),
      uid: s?.uid === undefined ? true : Boolean(s.uid)
    }));

  const notify = () => { if (typeof onChange === "function") onChange(slots); };

  function render() {
    container.innerHTML = `
      <div class="slot-editor-bar">
        <label class="slot-count-field">
          <span>PLAYERS</span>
          <input type="number" min="1" max="20" value="${slots.length}" data-slot-count>
        </label>
        <button type="button" class="mini-button" data-apply-count>SET COUNT</button>
        <button type="button" class="mini-button approve" data-add-slot ${slots.length >= 20 ? "disabled" : ""}>+ ADD SLOT</button>
      </div>
      <div class="slot-editor-list">
        ${slots.map((slot, i) => `
          <div class="slot-row" data-slot-idx="${i}">
            <span class="slot-index">${String(i + 1).padStart(2, "0")}</span>
            <input type="text" class="slot-label-input" maxlength="70" value="${safe(slot.label)}" placeholder="e.g. Player ${i + 1} Name / Captain Name" data-slot-label="${i}">
            <label class="slot-flag"><input type="checkbox" ${slot.ign ? "checked" : ""} data-slot-ign="${i}"><span>IGN</span></label>
            <label class="slot-flag"><input type="checkbox" ${slot.uid ? "checked" : ""} data-slot-uid="${i}"><span>UID</span></label>
            <div class="slot-move-group">
              <button type="button" class="slot-icon-btn" title="Move up" data-move-up="${i}" ${i === 0 ? "disabled" : ""}>↑</button>
              <button type="button" class="slot-icon-btn" title="Move down" data-move-down="${i}" ${i === slots.length - 1 ? "disabled" : ""}>↓</button>
              <button type="button" class="slot-icon-btn danger" title="Remove slot" data-remove-slot="${i}" ${slots.length <= 1 ? "disabled" : ""}>✕</button>
            </div>
          </div>
        `).join("")}
      </div>
      <p class="slot-editor-hint">Uncheck IGN / UID if a slot only needs one custom text field (for example: "Captain Name", "in game name", or "uid").</p>
    `;

    const countInput = $("[data-slot-count]", container);
    const applyCount = () => {
      const target = Math.max(1, Math.min(20, Math.floor(Number(countInput.value) || slots.length)));
      if (target > slots.length) {
        while (slots.length < target) {
          slots.push({ label: `Player ${slots.length + 1}`, ign: true, uid: true });
        }
      } else if (target < slots.length) {
        slots = slots.slice(0, target);
      }
      notify();
      render();
    };

    $("[data-apply-count]", container).addEventListener("click", applyCount);
    countInput.addEventListener("keydown", e => {
      if (e.key === "Enter") { e.preventDefault(); applyCount(); }
    });
    $("[data-add-slot]", container).addEventListener("click", () => {
      if (slots.length >= 20) return;
      slots.push({ label: `Player ${slots.length + 1}`, ign: true, uid: true });
      notify();
      render();
    });
    $$("[data-slot-label]", container).forEach(input => {
      input.addEventListener("input", () => {
        slots[Number(input.dataset.slotLabel)].label = input.value;
        notify();
      });
    });
    $$("[data-slot-ign]", container).forEach(cb => {
      cb.addEventListener("change", () => {
        slots[Number(cb.dataset.slotIgn)].ign = cb.checked;
        notify();
      });
    });
    $$("[data-slot-uid]", container).forEach(cb => {
      cb.addEventListener("change", () => {
        slots[Number(cb.dataset.slotUid)].uid = cb.checked;
        notify();
      });
    });
    $$("[data-move-up]", container).forEach(btn => {
      btn.addEventListener("click", () => {
        const idx = Number(btn.dataset.moveUp);
        if (idx <= 0) return;
        [slots[idx - 1], slots[idx]] = [slots[idx], slots[idx - 1]];
        notify();
        render();
      });
    });
    $$("[data-move-down]", container).forEach(btn => {
      btn.addEventListener("click", () => {
        const idx = Number(btn.dataset.moveDown);
        if (idx >= slots.length - 1) return;
        [slots[idx], slots[idx + 1]] = [slots[idx + 1], slots[idx]];
        notify();
        render();
      });
    });
    $$("[data-remove-slot]", container).forEach(btn => {
      btn.addEventListener("click", () => {
        if (slots.length <= 1) return;
        const idx = Number(btn.dataset.removeSlot);
        slots.splice(idx, 1);
        notify();
        render();
      });
    });
  }

  render();

  return {
    getSlots: () => slots.map(s => ({ label: s.label.trim(), ign: Boolean(s.ign), uid: Boolean(s.uid) })),
    setSlots: next => { slots = next.map(s => ({ label: String(s.label ?? ""), ign: Boolean(s.ign), uid: Boolean(s.uid) })); render(); },
    validate: () => {
      if (slots.length < 1 || slots.length > 20) return "Player slots count must be between 1 and 20.";
      for (let i = 0; i < slots.length; i++) {
        if (!String(slots[i].label || "").trim()) return `Enter a label for slot #${i + 1}.`;
      }
      return null;
    }
  };
}

let createSlotsTouched = false;
const createSlotEditorInst = createSlotEditor(
  $("#createSlotEditor"),
  defaultSlotsForGame($("#tournamentForm").elements.game.value),
  () => { createSlotsTouched = true; }
);
$("#tournamentForm").elements.game.addEventListener("change", e => {
  if (!createSlotsTouched) {
    createSlotEditorInst.setSlots(defaultSlotsForGame(e.target.value));
  }
});

const tournamentSlotEditors = new Map();

function renderRegistrations(filter = "") {
  const list = dashboardData.registrations.filter(r => `${r.team_name} ${r.manager_name} ${r.tournament}`.toLowerCase().includes(filter.toLowerCase()));
  $("#registrationList").innerHTML = list.length ? list.map(r => {
    const players = Array.isArray(r.players) ? r.players : [];
    const rosterHtml = players.map((p, i) => {
      if (p && typeof p === "object") {
        const label = p.label ? String(p.label) : `Player ${i + 1}`;
        const extras = [
          p.ign ? `IGN: ${safe(p.ign)}` : "",
          p.uid ? `UID: ${safe(p.uid)}` : ""
        ].filter(Boolean).join(" · ");
        return `<span><strong>${safe(label)}:</strong> ${safe(p.name)}${extras ? ` · ${extras}` : ""}</span>`;
      }
      return `<span>${i + 1}. ${safe(p)}</span>`;
    }).join("");
    return `
    <article class="admin-card">
      <div class="admin-card-top"><div><div class="eyebrow">${safe(r.game)} / ${safe(r.registration_code)}</div><h3>${safe(r.team_name)}</h3><p>${safe(r.tournament)} · Registered ${safe(r.created_at)}</p></div><span class="status-pill ${r.payment_status === "approved" ? "" : "closed"}">${safe(r.payment_status.toUpperCase())}</span></div>
      <div class="admin-detail-grid"><div><span class="detail-label">MANAGER</span><span class="detail-value">${safe(r.manager_name)}</span></div><div><span class="detail-label">PHONE</span><span class="detail-value">${safe(r.manager_phone)}</span></div><div><span class="detail-label">TRANSACTION REF</span><span class="detail-value">${safe(r.transaction_ref)}</span></div></div>
      <div class="eyebrow">PLAYER ROSTER (${players.length})</div><div class="roster">${rosterHtml}</div>
      ${r.payment_screenshot ? `<a class="payment-proof" href="${safe(r.payment_screenshot)}" target="_blank" rel="noopener">VIEW PAYMENT SCREENSHOT ↗</a>` : '<p class="muted">No screenshot uploaded.</p>'}
      <div class="admin-actions"><select id="status-${r.id}"><option value="pending" ${r.payment_status==="pending"?"selected":""}>Pending</option><option value="review" ${r.payment_status==="review"?"selected":""}>Payment Review</option><option value="approved" ${r.payment_status==="approved"?"selected":""}>Approved</option><option value="rejected" ${r.payment_status==="rejected"?"selected":""}>Rejected</option></select><input id="note-${r.id}" value="${safe(r.admin_note)}" placeholder="Optional note for team"><button class="mini-button approve" data-save-reg="${r.id}">SAVE STATUS</button><button class="mini-button reject" data-delete-reg="${r.id}">DELETE</button></div>
    </article>`;
  }).join("") : '<div class="loading-card">No registrations match this search.</div>';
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
  tournamentSlotEditors.clear();
  $("#tournamentList").innerHTML = dashboardData.tournaments.map(t => {
    const slotCount = Array.isArray(t.player_slots) ? t.player_slots.length : defaultSlotsForGame(t.game).length;
    return `
    <article class="admin-card">
      <div class="admin-card-top"><div><div class="eyebrow">${safe(t.game)} / ${t.registration_count} TEAM(S) / ${slotCount} PLAYER SLOT(S)</div><h3>${safe(t.title)}</h3><p>NPR ${Number(t.fee).toLocaleString("en-IN")} entry · ${safe(t.start_date || "Date not set")}</p></div><span class="status-pill ${t.status === "open" ? "" : "closed"}">${safe(t.status.toUpperCase())}</span></div>
      <div class="admin-actions"><select id="tour-status-${t.id}"><option value="draft" ${t.status==="draft"?"selected":""}>Draft</option><option value="open" ${t.status==="open"?"selected":""}>Open</option><option value="closed" ${t.status==="closed"?"selected":""}>Closed</option><option value="completed" ${t.status==="completed"?"selected":""}>Completed</option></select><input id="tour-video-${t.id}" value="${safe(t.youtube_url)}" placeholder="YouTube video / live URL"><button class="mini-button approve" data-save-tour="${t.id}">UPDATE</button><button class="mini-button reject" data-delete-tour="${t.id}" data-tour-count="${t.registration_count}">DELETE</button></div>
      <details class="slot-details">
        <summary>EDIT PLAYER SLOTS (<span id="tour-slot-count-${t.id}">${slotCount}</span>)</summary>
        <div id="tour-slots-${t.id}" class="slot-editor"></div>
      </details>
    </article>`;
  }).join("");

  dashboardData.tournaments.forEach(t => {
    const container = $(`#tour-slots-${t.id}`);
    const countLabel = $(`#tour-slot-count-${t.id}`);
    const initial = Array.isArray(t.player_slots) && t.player_slots.length
      ? t.player_slots
      : defaultSlotsForGame(t.game);
    const editor = createSlotEditor(container, initial, next => {
      if (countLabel) countLabel.textContent = String(next.length);
    });
    tournamentSlotEditors.set(String(t.id), editor);
  });

  $$("[data-save-tour]").forEach(btn => btn.addEventListener("click", async () => {
    const id = btn.dataset.saveTour;
    const editor = tournamentSlotEditors.get(String(id));
    if (editor) {
      const slotError = editor.validate();
      if (slotError) { toast(slotError); return; }
    }
    try {
      await api(`/api/admin/tournaments/${id}`, {
        method:"PATCH",
        headers:{"Content-Type":"application/json"},
        body:JSON.stringify({
          status:$(`#tour-status-${id}`).value,
          youtubeUrl:$(`#tour-video-${id}`).value,
          playerSlots: editor ? editor.getSlots() : undefined
        })
      });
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
const SUPABASE_STORAGE_ORIGIN = "https://qwrklmrgqhtldenqeuvd.supabase.co";
const safeImagePath = value => {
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
        <input type="hidden" name="adjustments" value="${safe(JSON.stringify(slot.image_adjustments || {}))}">
        <input type="hidden" name="adjustedPhoto" hidden>
        <div class="admin-actions">
          <button type="submit" class="mini-button approve">SAVE ${RANK_LABELS[rank].split(" ")[0]}</button>
          <button type="button" class="mini-button" data-adjust-slot="${rank}">ADJUST PHOTO</button>
          <button type="button" class="mini-button reject" data-clear-slot="${rank}">CLEAR</button>
        </div>
        <p class="muted v6-editor-hint">Drag, zoom and crop before saving. Your original upload is preserved.</p>
      </div>
    </form>`;
  }).join("");

  const previewAdjusted = (rank, file) => {
    const img = $(`#slot-preview-${rank}`);
    const empty = $(`#slot-empty-${rank}`);
    if (img) {
      img.src = URL.createObjectURL(file);
      img.hidden = false;
    }
    if (empty) empty.hidden = true;
  };

  const applyAdjustment = (rank, file, adjustments) => {
    const form = $(`[data-slot-form="${rank}"]`);
    const transfer = new DataTransfer();
    transfer.items.add(file);
    form.elements.adjustedPhoto.files = transfer.files;
    form.elements.adjustments.value = JSON.stringify(adjustments);
    previewAdjusted(rank, file);
  };

  const validatePhotoFile = file => {
    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) {
      throw new Error("Only JPG, PNG or WEBP images are allowed.");
    }
    if (file.size > 5 * 1024 * 1024) {
      throw new Error("Leaderboard photo must be 5 MB or smaller.");
    }
  };

  $$("[data-slot-file]").forEach(input => input.addEventListener("change", e => {
    const rank = input.dataset.slotFile;
    const file = e.currentTarget.files && e.currentTarget.files[0];
    if (!file) return;
    try {
      validatePhotoFile(file);
    } catch (error) {
      showMessage("#leaderboardMessage", error.message);
      e.currentTarget.value = "";
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const img = $(`#slot-preview-${rank}`);
      const empty = $(`#slot-empty-${rank}`);
      img.src = reader.result;
      img.hidden = false;
      if (empty) empty.hidden = true;
      if (window.ImageEditor) {
        ImageEditor.open({
          source: reader.result,
          adjustments: {},
          title: `ADJUST POSITION #${rank}`,
          onApply: (adjustedFile, adjustments) => applyAdjustment(rank, adjustedFile, adjustments)
        });
      }
    };
    reader.readAsDataURL(file);
  }));

  $$("[data-adjust-slot]").forEach(btn => btn.addEventListener("click", () => {
    const rank = btn.dataset.adjustSlot;
    const form = $(`[data-slot-form="${rank}"]`);
    const slot = (dashboardData.leaderboard || []).find(s => Number(s.rank) === Number(rank)) || {};
    const newFile = form.elements.photo.files && form.elements.photo.files[0];
    let adjustments = {};
    try { adjustments = JSON.parse(form.elements.adjustments.value || "{}"); } catch {}
    const source = newFile
      ? URL.createObjectURL(newFile)
      : (safeImagePath(slot.image_original_path) || safeImagePath(slot.image_path));
    if (!source) {
      showMessage("#leaderboardMessage", "Choose a photo first, or save an existing one before adjusting.");
      return;
    }
    ImageEditor.open({
      source,
      adjustments,
      title: `ADJUST POSITION #${rank}`,
      onApply: (adjustedFile, nextAdjustments) => applyAdjustment(rank, adjustedFile, nextAdjustments)
    });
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
  const slotError = createSlotEditorInst.validate();
  if (slotError) {
    showMessage("#tournamentMessage", slotError);
    return;
  }
  const data = Object.fromEntries(new FormData(e.currentTarget));
  data.fee = Number(data.fee);
  data.maxTeams = Number(data.maxTeams);
  data.playerSlots = createSlotEditorInst.getSlots();
  try {
    await api("/api/admin/tournaments", {method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(data)});
    e.currentTarget.reset();
    createSlotsTouched = false;
    createSlotEditorInst.setSlots(defaultSlotsForGame(e.currentTarget.elements.game.value));
    showMessage("#tournamentMessage","Tournament created successfully.",true);
    await loadDashboard();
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
