/* ==========================================================================
   Secret Santa — app shell
   Phase router (signup / closed / reveal), API client, profile memory,
   and the 390×845 stage fit. View modules: SantaSignup, SantaReveal.
   ========================================================================== */
(function () {
  "use strict";

  var BASE_W = 390;
  var BASE_H = 845;
  var PROFILE_KEY = "secretSantaProfile.v1";
  var STATUS_CACHE_KEY = "secretSantaStatus.v1";
  var STATUS_TTL_MS = 60000;
  var cfg = window.SECRET_SANTA_CONFIG || {};

  var DEFAULT_CONFIG = {
    revealLabel: "You're buying for",
    instructions: [
      "₹500 max — don't go over",
      "Keep your Santa secret",
      "Wrap it for exchange day"
    ],
    waitingCopy: "Your details are saved. Check back soon to see who you're buying for.",
    closedCopy: "Matches are being wrapped — check back shortly."
  };

  var root = document.getElementById("app");
  var stage = document.getElementById("stage");
  var device = document.getElementById("device");

  var currentStatus = null;
  var currentProfile = readProfile();
  var reloading = null;

  function $(id) { return document.getElementById(id); }

  function wait(ms) {
    return new Promise(function (resolve) { window.setTimeout(resolve, ms); });
  }

  // ------------------------------------------------------------------------
  // Layout — tall phones are covered edge-to-edge; shorter phones contain the
  // stage and continue the wall behind it; desktop gets a centred phone frame.
  // ------------------------------------------------------------------------
  var layoutQueued = false;
  function layout() {
    layoutQueued = false;
    var vw = window.innerWidth;
    var vh = window.innerHeight;
    var mobile = vw <= 640;
    document.body.classList.toggle("is-mobile", mobile);

    var s, tx = 0, ty = 0, dw, dh;
    if (mobile) {
      var stageAspect = BASE_W / BASE_H;
      var viewAspect = vw / vh;
      var canCover = viewAspect <= stageAspect * 1.015;
      document.body.classList.toggle("is-short-mobile", !canCover);
      if (canCover) {
        s = Math.max(vw / BASE_W, vh / BASE_H);
        dw = vw;
        dh = vh;
        tx = (vw - BASE_W * s) / 2;
        ty = (vh - BASE_H * s) / 2;
      } else {
        // Short phones: keep the full width so the small print stays legible
        // and let the page scroll vertically through the tall stage.
        s = vw / BASE_W;
        dw = vw;
        dh = Math.ceil(BASE_H * s);
        tx = 0;
        ty = 0;
      }
    } else {
      document.body.classList.remove("is-short-mobile");
      var maxH = Math.min(vh - 48, 928);
      var maxW = 418;
      s = Math.min(maxW / BASE_W, maxH / BASE_H);
      if (vw < 720) s = Math.min(s, (vw - 48) / BASE_W);
      s = Math.max(s, 0.4);
      dw = BASE_W * s;
      dh = BASE_H * s;
    }

    device.style.width = dw + "px";
    device.style.height = dh + "px";
    stage.style.setProperty("--s", s.toFixed(5));
    stage.style.setProperty("--tx", tx.toFixed(2) + "px");
    stage.style.setProperty("--ty", ty.toFixed(2) + "px");
  }
  function queueLayout() {
    if (layoutQueued) return;
    layoutQueued = true;
    window.requestAnimationFrame(layout);
  }
  window.addEventListener("resize", queueLayout, { passive: true });
  window.addEventListener("orientationchange", queueLayout, { passive: true });
  if (window.visualViewport) {
    window.visualViewport.addEventListener("resize", queueLayout, { passive: true });
  }

  // ------------------------------------------------------------------------
  // Profile memory (only what the visitor typed on this device)
  // ------------------------------------------------------------------------
  function cleanText(value, max) {
    return typeof value === "string" ? value.slice(0, max) : "";
  }

  function readProfile() {
    try {
      var raw = window.localStorage.getItem(PROFILE_KEY);
      if (!raw) return null;
      var data = JSON.parse(raw);
      if (!data || typeof data !== "object") return null;
      var p = {
        name: cleanText(data.name, 60),
        email: cleanText(data.email, 120),
        hobbies: cleanText(data.hobbies, 200)
      };
      return (p.name || p.email || p.hobbies) ? p : null;
    } catch (e) {
      return null;
    }
  }

  function rememberProfile(partial) {
    if (!partial || typeof partial !== "object") return;
    if (!currentProfile) currentProfile = { name: "", email: "", hobbies: "" };
    ["name", "email", "hobbies"].forEach(function (key) {
      if (typeof partial[key] === "string") {
        currentProfile[key] = cleanText(partial[key], key === "email" ? 120 : (key === "name" ? 60 : 200));
      }
    });
    try {
      window.localStorage.setItem(PROFILE_KEY, JSON.stringify(currentProfile));
    } catch (e) { /* storage can be unavailable in private modes */ }
  }

  // ------------------------------------------------------------------------
  // API client (Apps Script Web App, JSON)
  // ------------------------------------------------------------------------
  function withTimeout(promise, ms) {
    return new Promise(function (resolve, reject) {
      var id = window.setTimeout(function () { reject(new Error("Request timed out")); }, ms);
      promise.then(
        function (value) { window.clearTimeout(id); resolve(value); },
        function (err) { window.clearTimeout(id); reject(err); }
      );
    });
  }

  function readJson(response) {
    if (!response.ok) throw new Error("HTTP " + response.status);
    return response.text().then(function (text) {
      try {
        return JSON.parse(text);
      } catch (e) {
        throw new Error("Unexpected response");
      }
    });
  }

  function apiStatus() {
    var url = cfg.apiUrl;
    if (!url) return Promise.reject(new Error("API URL is not configured"));
    var sep = url.indexOf("?") === -1 ? "?" : "&";
    var request = fetch(url + sep + "action=status&_=" + Date.now(), {
      method: "GET",
      cache: "no-store",
      redirect: "follow"
    }).then(readJson);
    return withTimeout(request, cfg.requestTimeoutMs || 20000).then(function (data) {
      if (!data || data.ok !== true) throw new Error("Status request failed");
      return data;
    });
  }

  function apiPost(payload) {
    if (!cfg.apiUrl) {
      return Promise.resolve({ ok: false, code: "ERROR", message: "Secret Santa isn't connected yet." });
    }
    var request = fetch(cfg.apiUrl, {
      method: "POST",
      cache: "no-store",
      redirect: "follow",
      headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: JSON.stringify(payload)
    }).then(readJson);
    return withTimeout(request, cfg.requestTimeoutMs || 20000).catch(function () {
      return { ok: false, code: "ERROR", message: "We couldn't reach Santa's list. Please try again." };
    });
  }

  // Apps Script takes a couple of seconds to wake up. Remember the last
  // phase briefly so returning to the page is instant; a background refresh
  // (and every explicit reload) still checks the live sheet.
  function readCachedStatus() {
    try {
      var raw = window.sessionStorage.getItem(STATUS_CACHE_KEY);
      if (!raw) return null;
      var entry = JSON.parse(raw);
      if (!entry || !entry.data || (Date.now() - entry.savedAt) > STATUS_TTL_MS) return null;
      return entry.data;
    } catch (e) {
      return null;
    }
  }

  function writeCachedStatus(data) {
    try {
      window.sessionStorage.setItem(STATUS_CACHE_KEY, JSON.stringify({ savedAt: Date.now(), data: data }));
    } catch (e) { /* session storage is optional */ }
  }

  function normalizeStatus(data) {
    var c = (data && data.config) || {};
    var instructions = Array.isArray(c.instructions)
      ? c.instructions
          .filter(function (line) { return typeof line === "string" && line.trim(); })
          .map(function (line) { return line.trim().replace(/\s+/g, " "); })
          .slice(0, 4)
      : [];
    return {
      phase: ["signup", "closed", "reveal"].indexOf(data && data.phase) !== -1 ? data.phase : "signup",
      config: {
        revealLabel: typeof c.revealLabel === "string" && c.revealLabel.trim()
          ? c.revealLabel.trim() : DEFAULT_CONFIG.revealLabel,
        instructions: instructions.length ? instructions : DEFAULT_CONFIG.instructions.slice(),
        waitingCopy: typeof c.waitingCopy === "string" && c.waitingCopy.trim()
          ? c.waitingCopy.trim() : DEFAULT_CONFIG.waitingCopy,
        closedCopy: typeof c.closedCopy === "string" && c.closedCopy.trim()
          ? c.closedCopy.trim() : DEFAULT_CONFIG.closedCopy
      }
    };
  }

  // ------------------------------------------------------------------------
  // Theme + phase routing
  // ------------------------------------------------------------------------
  function requestedTheme() {
    try {
      var params = new URLSearchParams(window.location.search);
      return params.get("theme") === "green" ? "green" : "red";
    } catch (e) {
      return "red";
    }
  }

  function wallSrc(theme) {
    return theme === "green" ? "assets/img/scene-wall-green.jpg" : "assets/img/scene-wall.jpg";
  }

  function setAmbientTheme(theme) {
    document.body.dataset.theme = theme === "green" ? "green" : "red";
  }

  function renderLoading() {
    var theme = requestedTheme();
    setAmbientTheme(theme);
    root.classList.remove("is-fading");
    root.innerHTML =
      '<div class="base-layer" aria-hidden="true">' +
        '<img src="' + wallSrc(theme) + '" alt="">' +
      '</div>' +
      '<div class="app-status" role="status" aria-live="polite">' +
        '<span class="app-spinner" aria-hidden="true">✦</span>' +
        '<p class="app-loading-copy">Checking Santa\'s list…</p>' +
      '</div>';
  }

  function renderFatal() {
    var theme = requestedTheme();
    setAmbientTheme(theme);
    root.classList.remove("is-fading");
    root.innerHTML =
      '<div class="base-layer" aria-hidden="true">' +
        '<img src="' + wallSrc(theme) + '" alt="">' +
      '</div>' +
      '<div class="app-status">' +
        '<div class="app-error-card" role="alert">' +
          '<span class="app-error-star" aria-hidden="true">✦</span>' +
          '<h1 class="app-error-title">Santa\'s list is taking a nap.</h1>' +
          '<p class="app-error-copy">We couldn\'t reach the Secret Santa list. Check your connection and try again.</p>' +
          '<button class="app-retry" id="appRetry" type="button">Try again</button>' +
        '</div>' +
      '</div>';
    var retry = $("appRetry");
    if (retry) retry.addEventListener("click", startApp);
  }

  function renderPhase() {
    var phase = currentStatus.phase;
    var theme = phase === "reveal" ? "red" : requestedTheme();
    setAmbientTheme(theme);
    document.body.dataset.phase = phase;

    var ctx = {
      phase: phase,
      theme: theme,
      config: currentStatus.config,
      profile: currentProfile,
      api: {
        register: function (payload) {
          return apiPost({
            action: "register",
            name: payload && payload.name,
            email: payload && payload.email,
            hobbies: payload && payload.hobbies
          });
        },
        reveal: function (email) {
          return apiPost({ action: "reveal", email: email });
        }
      },
      rememberProfile: rememberProfile,
      reloadStatus: function () { return reloadStatus(false); }
    };

    root.innerHTML = "";
    if (phase === "reveal") {
      if (window.SantaReveal && typeof window.SantaReveal.render === "function") {
        window.SantaReveal.render(root, ctx);
      } else {
        renderFatal();
      }
    } else {
      if (window.SantaSignup && typeof window.SantaSignup.render === "function") {
        window.SantaSignup.render(root, ctx);
      } else {
        renderFatal();
      }
    }
  }

  function reloadStatus(instant) {
    if (reloading) return reloading;
    if (!instant) root.classList.add("is-fading");
    var pause = instant ? Promise.resolve() : wait(180);
    reloading = pause.then(apiStatus).then(function (data) {
      writeCachedStatus(data);
      currentStatus = normalizeStatus(data);
      renderPhase();
      root.classList.remove("is-fading");
      stage.classList.add("is-ready");
      document.body.dataset.phase = currentStatus.phase;
      reloading = null;
      return currentStatus;
    }).catch(function () {
      root.classList.remove("is-fading");
      renderFatal();
      stage.classList.add("is-ready");
      reloading = null;
      return null;
    });
    return reloading;
  }

  // Warm the local fonts before the first view paints so nothing reflows.
  function warmFonts() {
    if (!document.fonts || !document.fonts.load) return Promise.resolve();
    var loads = [
      document.fonts.load('500 37px "Playfair Display"'),
      document.fonts.load('italic 500 37px "Playfair Display"'),
      document.fonts.load('500 16px "Playfair Display"'),
      document.fonts.load('600 10px "Montserrat"'),
      document.fonts.load('700 10px "Montserrat"')
    ];
    return Promise.all(loads.map(function (p) { return p.catch(function () {}); }));
  }

  function refreshInBackground() {
    apiStatus().then(function (data) {
      writeCachedStatus(data);
      var fresh = normalizeStatus(data);
      var changed = JSON.stringify(fresh) !== JSON.stringify(currentStatus);
      if (changed) {
        currentStatus = fresh;
        if (reloading) return;
        renderPhase();
        document.body.dataset.phase = currentStatus.phase;
      }
    }).catch(function () { /* keep showing the cached phase */ });
  }

  function startApp() {
    renderLoading();
    var cached = readCachedStatus();
    if (cached) {
      currentStatus = normalizeStatus(cached);
      currentProfile = readProfile();
      renderPhase();
      stage.classList.add("is-ready");
      document.body.dataset.phase = currentStatus.phase;
      refreshInBackground();
      return;
    }
    Promise.all([apiStatus(), warmFonts()]).then(function (results) {
      writeCachedStatus(results[0]);
      currentStatus = normalizeStatus(results[0]);
      currentProfile = readProfile();
      renderPhase();
      stage.classList.add("is-ready");
      document.body.dataset.phase = currentStatus.phase;
    }).catch(function () {
      renderFatal();
      stage.classList.add("is-ready");
    });
  }

  layout();
  startApp();
})();
