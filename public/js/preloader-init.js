/**
 * V6 startup preloader lifecycle.
 *
 * This file is intentionally standalone (loaded synchronously in <head>) so it
 * can always dismiss the overlay, even if app.js fails to load or throws.
 * Progress is updated only when a real initialization milestone completes.
 */
(() => {
  "use strict";

  const INTRO_SEEN_KEY = "v6_intro_seen";
  const DATA_TIMEOUT_MS = 8000;   // fallback if /api/public never settles
  const WATCHDOG_MS = 12000;      // hard ceiling: never trap the homepage
  const EXIT_MS = 650;            // matches the CSS exit transition

  let finished = false;
  let lastPercent = 0;
  let dataTimer = null;
  let watchdogTimer = null;
  let exitTimer = null;
  let notice = null;

  const byId = id => document.getElementById(id);

  function markIntroSeen() {
    try { sessionStorage.setItem(INTRO_SEEN_KEY, "1"); } catch { /* private mode */ }
  }

  function setProgress(percent, label) {
    // Progress only ever moves forward, even if milestones finish out of order.
    const p = Math.max(lastPercent, Math.min(100, Math.max(0, Math.round(Number(percent) || 0))));
    lastPercent = p;
    const bar = byId("preloaderBar");
    const text = byId("preloaderPercent");
    const status = byId("preloaderStatus");
    if (bar) bar.style.width = p + "%";
    if (text) text.textContent = p + "%";
    if (status && label) status.textContent = label;
  }

  function hidePreloader() {
    const root = document.documentElement;
    root.classList.remove("v6-intro-active");

    const overlay = byId("v6Preloader");
    if (!overlay) {
      root.classList.add("v6-intro-skip");
      return;
    }
    // Let the existing CSS fade-out animation play, then hard-hide the overlay
    // so it cannot stay on top of the page even if transitions are disabled.
    overlay.classList.add("is-leaving");
    overlay.setAttribute("aria-hidden", "true");
    clearTimeout(exitTimer);
    exitTimer = setTimeout(() => {
      root.classList.add("v6-intro-skip");
      overlay.hidden = true;
      overlay.style.display = "none";
    }, EXIT_MS);
  }

  function hideNotice() {
    if (notice) {
      notice.remove();
      notice = null;
    }
  }

  function showNotice(message) {
    if (notice) {
      const text = notice.querySelector(".v6-init-notice-text");
      if (text) text.textContent = message;
      return;
    }

    const el = document.createElement("div");
    el.className = "v6-init-notice";
    el.id = "v6InitNotice";
    el.setAttribute("role", "alert");

    const text = document.createElement("span");
    text.className = "v6-init-notice-text";
    text.textContent = message;

    const retry = document.createElement("button");
    retry.type = "button";
    retry.className = "v6-init-notice-retry";
    retry.textContent = "Retry";
    retry.addEventListener("click", () => {
      retry.disabled = true;
      const settle = result => {
        retry.disabled = false;
        if (result && result.ok) hideNotice();
        else {
          text.textContent = (result && result.error) ||
            "Live V6 data is still unavailable. Keep browsing and try again later.";
        }
      };
      try {
        const app = window.V6App;
        if (app && typeof app.loadPublic === "function") {
          Promise.resolve(app.loadPublic({ timeoutMs: 10000 })).then(
            settle,
            err => settle({ ok: false, error: err && err.message })
          );
        } else {
          window.location.reload();
        }
      } catch (err) {
        settle({ ok: false, error: err && err.message });
      }
    });

    const close = document.createElement("button");
    close.type = "button";
    close.className = "v6-init-notice-close";
    close.setAttribute("aria-label", "Dismiss notice");
    close.textContent = "✕";
    close.addEventListener("click", hideNotice);

    el.append(text, retry, close);
    if (document.body) document.body.appendChild(el);
    else document.addEventListener("DOMContentLoaded", () => document.body.appendChild(el), { once: true });
    notice = el;
  }

  function armDataTimeout() {
    clearTimeout(dataTimer);
    dataTimer = setTimeout(() => {
      finish({
        degraded: true,
        message: "V6 live data is taking too long to respond. Retry when your connection improves."
      });
    }, DATA_TIMEOUT_MS);
  }

  /** Idempotent: can run only once, from any failure or success path. */
  function finish(options) {
    if (finished) {
      // A late successful response can clear a previously shown timeout notice.
      if (options && options.ok) hideNotice();
      return;
    }
    finished = true;
    clearTimeout(dataTimer);
    clearTimeout(watchdogTimer);
    markIntroSeen();

    const degraded = !!(options && options.degraded);
    const message = (options && options.message) ||
      "Some V6 live data is temporarily unavailable. The site is still usable.";

    setProgress(100, degraded ? "READY · LIMITED DATA" : "READY");
    hidePreloader();
    if (degraded) showNotice(message);
  }

  window.V6Preloader = {
    /** Call only after an actual initialization stage has completed. */
    setStage(percent, label) {
      if (finished) return;
      setProgress(percent, label);
      if (Number(percent) >= 50) armDataTimeout();
    },
    complete(options) {
      finish(options);
    },
    fail(message) {
      finish({ degraded: true, message });
    },
    hideNotice
  };

  function onDomReady() {
    if (finished) return;
    const required = byId("v6Preloader") && byId("preloaderBar") && byId("tournamentGrid");
    if (!required) {
      finish({
        degraded: true,
        message: "The V6 page layout did not load completely. Refresh or retry."
      });
      return;
    }
    // Stage 1: DOM parsed and all required preloader/page elements exist.
    if (lastPercent === 0) setProgress(25, "ARENA READY");
  }

  // Hard ceiling from <head> execution: covers app.js load failures,
  // syntax/runtime errors, unhandled rejections and stalled requests.
  watchdogTimer = setTimeout(() => {
    finish({
      degraded: true,
      message: "V6 initialization timed out. You can browse the site and retry live data."
    });
  }, WATCHDOG_MS);

  // Fail fast if the main application script could not load or parse.
  // Capture phase catches <script> resource errors (404/offline) as well as
  // runtime errors whose filename is /js/app.js.
  window.addEventListener("error", event => {
    const src = event &&
      (event.filename || (event.target && event.target.src) || "");
    if (String(src).indexOf("/js/app.js") !== -1) {
      finish({
        degraded: true,
        message: "V6 application scripts could not load. Refresh the page or retry."
      });
    }
  }, true);

  // Never rely on window.onload, which other scripts may overwrite.
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", onDomReady, { once: true });
  } else {
    onDomReady();
  }

  let skipIntro = false;
  try {
    skipIntro = sessionStorage.getItem(INTRO_SEEN_KEY) === "1" ||
      !!(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  } catch {
    skipIntro = true;
  }
  document.documentElement.classList.add(skipIntro ? "v6-intro-skip" : "v6-intro-active");
})();
