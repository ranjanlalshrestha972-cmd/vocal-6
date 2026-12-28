const $ = s => document.querySelector(s);
const safe = value => String(value ?? "").replace(/[&<>"']/g, c => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
}[c]));

const form = $("#checkForm");
const codeInput = $("#checkCode");
const message = $("#checkMessage");
const result = $("#checkResult");

const setMessage = (text, ok = false) => {
  message.textContent = text;
  message.className = `form-message${ok ? " success" : ""}`;
};

function renderStatus(d) {
  const statusClass = d.payment_status === "approved" ? "approved"
    : d.payment_status === "rejected" ? "rejected"
    : d.payment_status === "review" ? "review" : "pending";

  const players = Array.isArray(d.players) ? d.players : [];
  const roster = players.length
    ? players.map((p, i) => {
        const extras = [p.ign ? `IGN: ${safe(p.ign)}` : "", p.uid ? `UID: ${safe(p.uid)}` : ""]
          .filter(Boolean).join(" · ");
        return `<div class="v6-check-player"><strong>${safe(p.label || `Player ${i + 1}`)}</strong><span>${safe(p.name)}${extras ? ` · ${extras}` : ""}</span></div>`;
      }).join("")
    : '<p class="muted">No player details recorded.</p>';

  result.innerHTML = `
    <div class="v6-check-head">
      <div>
        <div class="eyebrow">${safe(d.game)} / ${safe(d.registration_code)}</div>
        <h2>${safe(d.team_name)}</h2>
        <p class="muted">${safe(d.tournament)}</p>
      </div>
      <span class="v6-check-badge ${statusClass}">${safe(d.status_label)}</span>
    </div>

    <div class="v6-check-grid">
      <div><span>REGISTRATION RECEIVED</span><b>${d.submission_received ? "Yes — Submitted" : "Not Received"}</b></div>
      <div><span>PAYMENT SCREENSHOT</span><b>${d.payment_screenshot_uploaded ? "Uploaded & Received" : "Not Uploaded"}</b></div>
      <div><span>PAYMENT VERIFICATION</span><b>${safe(d.payment_verification)}</b></div>
      <div><span>ADMIN APPROVAL</span><b>${safe(d.approval_status)}</b></div>
      <div><span>REGISTRATION REFERENCE</span><b>${safe(d.registration_code)}</b></div>
      <div><span>SUBMITTED ON</span><b>${safe(d.submitted_at ? new Date(d.submitted_at).toLocaleString() : "—")}</b></div>
      <div><span>MANAGER</span><b>${safe(d.manager_name)}</b></div>
      <div><span>TOURNAMENT DATE</span><b>${safe(d.start_date || "To be announced")}</b></div>
    </div>

    ${d.rejection_reason ? `<div class="v6-check-reject"><strong>REJECTION REASON</strong><p>${safe(d.rejection_reason)}</p></div>` : ""}

    <div class="eyebrow v6-check-roster-title">PLAYER DETAILS (${players.length})</div>
    <div class="v6-check-roster">${roster}</div>
  `;
  result.hidden = false;
}

form.addEventListener("submit", async e => {
  e.preventDefault();
  const code = codeInput.value.trim().toUpperCase();
  result.hidden = true;
  setMessage("Checking your registration...");

  try {
    const response = await fetch(`/api/registration-details?code=${encodeURIComponent(code)}`);
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      setMessage(data.error || "Registration not found.");
      return;
    }
    setMessage("Registration found.", true);
    renderStatus(data);
  } catch {
    setMessage("Unable to reach the V6 server. Please try again.");
  }
});

const year = $("#year");
if (year) year.textContent = String(new Date().getFullYear());
