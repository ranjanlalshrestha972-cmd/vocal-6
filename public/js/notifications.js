/* Vocal 6 Tournament — user-initiated Web Push subscription, status and mute/unmute */
(() => {
  const KEY_DISMISSED = "v6NotifyPromptDismissed";
  const KEY_CODE = "v6NotifyRegistrationCode";
  const KEY_PREFS = "v6NotifyPreferences";
  const CATEGORIES = ["newTournaments", "registrationOpening", "announcements", "tournamentUpdates"];

  const $ = s => document.querySelector(s);

  function urlBase64ToUint8Array(base64String) {
    const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
    const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
    return Uint8Array.from(atob(base64), char => char.charCodeAt(0));
  }

  async function api(url, options = {}) {
    const response = await fetch(url, options);
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      const error = new Error(data.error || "Request failed.");
      error.code = data.requiresNotificationSubscription ? "SUBSCRIPTION_REQUIRED" : null;
      throw error;
    }
    return data;
  }

  function isSupported() {
    return "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
  }

  async function config() {
    return api("/api/push/public-key");
  }

  async function status(code) {
    if (!isSupported()) return { configured: false, subscribed: false, muted: false, devices: 0, unsupported: true };
    const cfg = await config();
    if (!cfg.configured) return { configured: false, subscribed: false, muted: false, devices: 0 };
    return api("/api/push/status" + (code ? `?code=${encodeURIComponent(code)}` : ""));
  }

  function permissionMessage(permission) {
    if (permission === "denied") {
      return "Notifications are blocked in your browser. Enable them from the site/settings icon in the address bar, then click Retry Permission.";
    }
    if (permission === "default") {
      return "Permission was not granted. Click Enable Notifications again to continue.";
    }
    return "Notification permission is unavailable on this device or browser.";
  }

  // Must be called inside a user click handler — never auto-requests permission.
  async function enable({ registrationCode = "" } = {}) {
    if (!isSupported()) {
      throw new Error("Push notifications are not supported on this device or browser. Please use a supported browser to register.");
    }
    const cfg = await config();
    if (!cfg.configured || !cfg.publicKey) {
      throw new Error("Push notifications are not configured on this server yet.");
    }

    const permission = await Notification.requestPermission();
    if (permission !== "granted") {
      const error = new Error(permissionMessage(permission));
      error.permission = permission;
      throw error;
    }

    const registration = await navigator.serviceWorker.register("/sw.js");
    await navigator.serviceWorker.ready;
    let subscription = await registration.pushManager.getSubscription();
    if (!subscription) {
      subscription = await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(cfg.publicKey)
      });
    }

    const saved = await api("/api/push/subscribe", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ registrationCode, subscription })
    });

    // Verify server-side persistence before treating the user as subscribed.
    const verified = await status(registrationCode);
    if (!verified.subscribed || !saved.subscribed) {
      throw new Error("Your subscription could not be verified on the server. Please try again.");
    }
    return verified;
  }

  async function setMuted(muted, registrationCode = "") {
    return api("/api/push/mute", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ muted: Boolean(muted), registrationCode })
    });
  }

  window.V6Push = { isSupported, config, status, enable, setMuted, api, CATEGORIES };

  document.addEventListener("DOMContentLoaded", async () => {
    const section = $("#notifySection");
    const codeInput = $("#notifyCode");
    const enableBtn = $("#notifyEnableBtn");
    const disableBtn = $("#notifyDisableBtn");
    const dismissBtn = $("#notifyDismissBtn");
    const muteBtn = $("#notifyMuteBtn");
    const unmuteBtn = $("#notifyUnmuteBtn");
    const savePrefsBtn = $("#notifySavePrefsBtn");
    const prefsBox = $("#notifyPrefs");
    const statusEl = $("#notifyStatus");
    if (!section || !enableBtn) return;

    const setStatus = (text, ok = false) => {
      statusEl.textContent = text;
      statusEl.className = `v6-notify-status${ok ? " success" : ""}`;
    };
    const showState = s => {
      const active = Boolean(s.subscribed);
      enableBtn.hidden = active;
      disableBtn.hidden = !active;
      prefsBox.hidden = !active;
      if (muteBtn) muteBtn.hidden = !active || s.muted;
      if (unmuteBtn) unmuteBtn.hidden = !active || !s.muted;
    };

    if (!isSupported()) return;
    let cfg;
    try { cfg = await config(); } catch { return; }
    if (!cfg.configured) return;

    const savedCode = localStorage.getItem(KEY_CODE) || "";
    if (savedCode) codeInput.value = savedCode;
    const current = await status(savedCode).catch(() => null);
    if (!current) return;
    showState(current);
    if (current.subscribed) setStatus(current.muted ? "Subscribed and muted. Unmute to receive alerts." : "Notifications are active.", true);

    const successCode = $("#successCode");
    if (successCode) {
      new MutationObserver(() => {
        const code = successCode.textContent.trim();
        if (/^V6-[A-F0-9]{8}$/i.test(code)) {
          localStorage.setItem(KEY_CODE, code.toUpperCase());
          codeInput.value = code.toUpperCase();
        }
      }).observe(successCode, { childList: true, characterData: true, subtree: true });
    }

    if (localStorage.getItem(KEY_DISMISSED) === "1") return;
    const reveal = () => { section.hidden = false; };
    if ("IntersectionObserver" in window) {
      const observer = new IntersectionObserver(entries => {
        if (entries.some(e => e.isIntersecting)) { reveal(); observer.disconnect(); }
      }, { threshold: 0.15 });
      const community = $("#community");
      if (community) observer.observe(community);
    }
    setTimeout(() => { if (section.hidden) reveal(); }, 9000);

    dismissBtn.addEventListener("click", () => {
      localStorage.setItem(KEY_DISMISSED, "1");
      section.hidden = true;
    });

    enableBtn.addEventListener("click", async () => {
      enableBtn.disabled = true;
      try {
        const s = await enable({ registrationCode: codeInput.value.trim().toUpperCase() });
        localStorage.setItem(KEY_CODE, codeInput.value.trim().toUpperCase());
        localStorage.removeItem(KEY_DISMISSED);
        showState(s);
        setStatus(`Notifications enabled on ${s.devices} device(s).`, true);
      } catch (error) {
        setStatus(error.message);
      } finally {
        enableBtn.disabled = false;
      }
    });

    const changeMute = async muted => {
      try {
        const s = await setMuted(muted, codeInput.value.trim().toUpperCase() || localStorage.getItem(KEY_CODE) || "");
        showState(s);
        setStatus(muted ? "Notifications muted. Your subscription is still active." : "Notifications unmuted.", true);
      } catch (error) { setStatus(error.message); }
    };
    muteBtn?.addEventListener("click", () => changeMute(true));
    unmuteBtn?.addEventListener("click", () => changeMute(false));

    disableBtn.addEventListener("click", async () => {
      disableBtn.disabled = true;
      try {
        await api("/api/push/unsubscribe", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ registrationCode: codeInput.value.trim().toUpperCase() || localStorage.getItem(KEY_CODE) || "" })
        });
        if ("serviceWorker" in navigator) {
          const reg = await navigator.serviceWorker.getRegistration("/sw.js");
          const sub = reg && await reg.pushManager.getSubscription();
          if (sub) await sub.unsubscribe();
        }
        showState(await status());
        setStatus("Notifications disabled for this device.");
      } catch (error) {
        setStatus(error.message);
      } finally {
        disableBtn.disabled = false;
      }
    });

    savePrefsBtn.addEventListener("click", async () => {
      const prefs = Object.fromEntries(CATEGORIES.map(k => [k, Boolean(document.querySelector(`[data-notify-pref="${k}"]`)?.checked)]));
      try {
        await api("/api/push/preferences", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ registrationCode: codeInput.value.trim().toUpperCase() || "", preferences: prefs })
        });
        localStorage.setItem(KEY_PREFS, JSON.stringify(prefs));
        setStatus("Notification preferences saved.", true);
      } catch (error) { setStatus(error.message); }
    });
  });
})();
