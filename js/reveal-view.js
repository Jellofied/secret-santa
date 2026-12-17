/* ==========================================================================
   Secret Santa — Reveal phase
   window.SantaReveal.render(root, ctx) mounts the email gate, an automatic
   lookup for a saved email, and the postbox match reveal. Every piece of copy
   on the revealed match lives on the sliding paper sheet.
   ========================================================================== */
(function () {
  "use strict";

  var T_DROP = 2500;       // one continuous glide out of the slot (matches cardDrop)
  var T_RETRACT = 550;     // replay: sheet slips back into the slot
  var T_BEAT = 380;        // replay: quiet beat before dropping again
  var T_FONT_WAIT = 420;   // wait at most this long for display fonts before sliding

  var COPY = {
    label: "You're buying for",
    instructions: ["₹500 max — don't go over", "Keep your Santa secret", "Wrap it for exchange day"],
    notFound: "We couldn't find that email. Use the email you signed up with.",
    pending: "Your match is almost ready — check back in a moment.",
    network: "We couldn't reach Santa's list. Please try again.",
    empty: "Enter the email you signed up with.",
    invalid: "That doesn't look like an email address. Check for typos and try again."
  };
  var EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
  var STAR_PATH = "M8 0c.5 4.7 3.3 7.5 8 8-4.7.5-7.5 3.3-8 8-.5-4.7-3.3-7.5-8-8 4.7-.5 7.5-3.3 8-8Z";

  // Resolve image URLs from this script's own location so the view works
  // wherever the shell page is mounted.
  var IMG = {
    wall: "assets/img/scene-wall.jpg",
    postbox: "assets/img/postbox.png"
  };
  try {
    if (document.currentScript && document.currentScript.src) {
      var base = new URL("../assets/img/", document.currentScript.src);
      IMG.wall = new URL("scene-wall.jpg", base).href;
      IMG.postbox = new URL("postbox.png", base).href;
    }
  } catch (e) {}

  function cleanLine(value) {
    return typeof value === "string" ? value.replace(/\s+/g, " ").trim() : "";
  }

  function textList(value) {
    if (typeof value === "string") value = value.split(/\r?\n/);
    if (!Array.isArray(value)) return [];
    var out = [];
    for (var i = 0; i < value.length; i++) {
      var line = cleanLine(value[i]);
      if (line) out.push(line);
    }
    return out;
  }

  function ornament(extraClass) {
    return '<div class="rv-ornament' + (extraClass ? " " + extraClass : "") + '" aria-hidden="true">' +
      "<span></span>" +
      '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="' + STAR_PATH + '"/></svg>' +
      "<span></span></div>";
  }

  function buildRoot() {
    var wall = IMG.wall;
    var box = IMG.postbox;
    var starSvg = '<svg viewBox="0 0 16 16"><path d="' + STAR_PATH + '"/></svg>';

    var el = document.createElement("div");
    el.className = "rv-root";
    el.innerHTML = [
      /* ---- Automatic lookup for a saved email: calm paper + star ---- */
      '<section class="rv-view rv-loading" aria-label="Finding your match" hidden>',
        '<img class="rv-wall" src="' + wall + '" alt="" width="1170" height="2535" decoding="async" draggable="false">',
        '<div class="rv-wall-shade" aria-hidden="true"></div>',
        '<div class="rv-loading-sheet">',
          ornament("rv-ornament--pulse"),
          '<p class="rv-loading-kicker">Secret Santa</p>',
          '<p class="rv-loading-title">Checking Santa\'s list…</p>',
        '</div>',
        '<div class="rv-grain" aria-hidden="true"></div>',
      '</section>',

      /* ---- Email gate ---- */
      '<section class="rv-view rv-gate" aria-label="Find your Secret Santa match" hidden>',
        '<img class="rv-wall" src="' + wall + '" alt="" width="1170" height="2535" decoding="async" draggable="false">',
        '<div class="rv-wall-shade" aria-hidden="true"></div>',
        '<div class="rv-gate-scrim" aria-hidden="true"></div>',
        '<header class="rv-gate-head">',
          '<p class="rv-kicker">' +
            '<span class="rv-k-line" aria-hidden="true"></span>Secret Santa' +
            '<span class="rv-k-star" aria-hidden="true">✦</span>2026' +
            '<span class="rv-k-line rv-k-line--flip" aria-hidden="true"></span>' +
          "</p>",
          '<h1 class="rv-gate-title">Who\'s playing <em>Secret Santa?</em></h1>',
          '<p class="rv-gate-sub">Enter the email you signed up with to see who you\'re buying for.</p>',
        "</header>",
        '<div class="rv-sheet">',
          '<div class="rv-mini" aria-hidden="true">',
            '<img class="rv-mini-box" src="' + box + '" alt="" width="1194" height="1548" decoding="async" draggable="false">',
            '<span class="rv-mini-mouth"></span>',
            '<span class="rv-mini-window"><span class="rv-mini-paper">' + starSvg + "</span></span>",
          "</div>",
          '<p class="rv-sheet-kicker">Find your match</p>',
          '<form class="rv-form" id="rv-form" novalidate>',
            '<div class="rv-field" id="rv-field">',
              '<label for="rv-email">Email</label>',
              '<input id="rv-email" name="email" type="email" inputmode="email" autocomplete="email" autocapitalize="none" spellcheck="false" enterkeyhint="go" placeholder="you@example.com" maxlength="120" required aria-describedby="rv-error">',
              '<p class="rv-error" id="rv-error" role="alert" hidden></p>',
            "</div>",
            '<button class="rv-btn" id="rv-submit" type="submit">',
              '<span class="rv-btn-spin" aria-hidden="true"></span>',
              '<span class="rv-btn-label">Reveal my match</span>',
              '<svg class="rv-btn-arrow" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 8h12M9 3l5 5-5 5"/></svg>',
            "</button>",
            '<p class="rv-fineprint">We\'ll only use this to find your match.</p>',
          "</form>",
        "</div>",
        '<div class="rv-grain" aria-hidden="true"></div>',
      "</section>",

      /* ---- Match reveal: postbox scene + printed paper sheet ---- */
      '<section class="rv-view rv-reveal" aria-label="Your Secret Santa match" hidden>',
        '<img class="rv-wall" src="' + wall + '" alt="" width="1170" height="2535" decoding="async" draggable="false">',
        '<div class="rv-wall-glow" aria-hidden="true"></div>',
        '<button class="rv-back" id="rv-back" type="button">',
          '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 8H2M7 3 2 8l5 5"/></svg>',
          "<span>Back</span>",
        "</button>",
        '<div class="rv-scene" aria-hidden="true">',
          '<img class="rv-postbox" src="' + box + '" alt="" width="1194" height="1548" decoding="async" draggable="false">',
        "</div>",
        '<div class="rv-slot-mouth" aria-hidden="true"></div>',
        '<div class="rv-slot">',
          '<div class="rv-slot-window">',
            '<div class="rv-card">',
              '<div class="rv-card-inner">',
                '<p class="rv-card-label"></p>',
                '<div class="rv-card-mid"><p class="rv-card-name"></p></div>',
                '<div class="rv-card-foot">',
                  ornament(),
                  '<div class="rv-card-instructions"></div>',
                "</div>",
              "</div>",
            "</div>",
          "</div>",
        "</div>",
        '<button class="rv-replay" id="rv-replay" type="button" aria-label="Replay the card reveal" disabled></button>',
        '<div class="rv-vignette" aria-hidden="true"></div>',
        '<div class="rv-grain" aria-hidden="true"></div>',
      "</section>",

      '<div class="rv-live" role="status" aria-live="polite" aria-atomic="true"></div>'
    ].join("");
    return el;
  }

  function render(root, ctx) {
    if (!root) return;
    ctx = ctx || {};
    var cfg = ctx.config || {};
    var api = ctx.api || {};

    // #app belongs to this view; start from a clean slate on every render.
    root.textContent = "";
    var rootEl = buildRoot();
    root.appendChild(rootEl);

    function q(sel) { return rootEl.querySelector(sel); }
    var loadingEl = q(".rv-loading");
    var gateEl = q(".rv-gate");
    var revealEl = q(".rv-reveal");
    var formEl = q(".rv-form");
    var fieldEl = q(".rv-field");
    var emailInput = q("#rv-email");
    var errorEl = q("#rv-error");
    var submitBtn = q("#rv-submit");
    var backBtn = q("#rv-back");
    var replayBtn = q("#rv-replay");
    var cardLabelEl = q(".rv-card-label");
    var cardNameEl = q(".rv-card-name");
    var cardNameHost = q(".rv-card-mid");
    var cardInstEl = q(".rv-card-instructions");
    var cardInnerEl = q(".rv-card-inner");
    var liveEl = q(".rv-live");

    var motionQuery = window.matchMedia ? window.matchMedia("(prefers-reduced-motion: reduce)") : null;
    var timers = [];
    var state = "boot";        // "gate" | "pending" | "loading" | "reveal"
    var busy = false;
    var runId = 0;
    var currentEmail = "";

    // ------------------------------------------------------------------
    // Helpers
    // ------------------------------------------------------------------
    function mounted() {
      return !!(rootEl && rootEl.parentNode === root && root.contains(rootEl));
    }

    function later(fn, ms) {
      var id = window.setTimeout(function () {
        var i = timers.indexOf(id);
        if (i !== -1) timers.splice(i, 1);
        if (!mounted()) return;
        fn();
      }, ms);
      timers.push(id);
      return id;
    }

    function clearTimers() {
      timers.forEach(function (id) { window.clearTimeout(id); });
      timers = [];
    }

    function setLive(text) {
      liveEl.textContent = text;
    }

    function prefersReduced() {
      var saveData = !!(navigator.connection && navigator.connection.saveData);
      return !!((motionQuery && motionQuery.matches) || saveData);
    }

    function focusControl(el) {
      if (!el) return;
      try { el.focus({ preventScroll: true }); }
      catch (e) { try { el.focus(); } catch (e2) {} }
    }

    function focusEmail() {
      if (emailInput.disabled) return;
      focusControl(emailInput);
    }

    function fontsReady() {
      if (!document.fonts || !document.fonts.load) return Promise.resolve();
      var loads = [];
      try {
        loads.push(document.fonts.load('500 46px "Playfair Display"'));
        loads.push(document.fonts.load('600 12px "Montserrat"'));
        loads.push(document.fonts.load('700 9px "Montserrat"'));
      } catch (e) {}
      var ready = Promise.all(loads.map(function (p) {
        return p && p.catch ? p.catch(function () {}) : p;
      })).catch(function () {});
      var timeout = new Promise(function (resolve) {
        window.setTimeout(resolve, T_FONT_WAIT);
      });
      return Promise.race([ready, timeout]);
    }

    // ------------------------------------------------------------------
    // Gate field state
    // ------------------------------------------------------------------
    function showError(message) {
      fieldEl.classList.add("has-error");
      errorEl.textContent = message;
      errorEl.hidden = false;
      emailInput.setAttribute("aria-invalid", "true");
    }

    function clearError() {
      if (!fieldEl.classList.contains("has-error") && errorEl.hidden) return;
      fieldEl.classList.remove("has-error");
      errorEl.textContent = "";
      errorEl.hidden = true;
      emailInput.removeAttribute("aria-invalid");
    }

    function setPending(on) {
      busy = !!on;
      submitBtn.disabled = !!on;
      emailInput.disabled = !!on;
      submitBtn.classList.toggle("is-loading", !!on);
      if (on) submitBtn.setAttribute("aria-busy", "true");
      else submitBtn.removeAttribute("aria-busy");
    }

    // ------------------------------------------------------------------
    // Views
    // ------------------------------------------------------------------
    function showGate(prefillEmail) {
      clearTimers();
      runId++;
      state = "gate";
      setPending(false);
      revealEl.hidden = true;
      revealEl.classList.remove("is-in", "is-playing", "is-retracting", "is-complete");
      replayBtn.disabled = true;
      loadingEl.hidden = true;
      gateEl.hidden = false;
      if (typeof prefillEmail === "string") {
        emailInput.value = prefillEmail;
        if (prefillEmail) currentEmail = prefillEmail;
      }
      clearError();
      setLive("");
      // replay the soft entrance of the header + paper
      gateEl.classList.remove("is-shown");
      void gateEl.offsetWidth;
      gateEl.classList.add("is-shown");
    }

    function gateFail(email, message) {
      setPending(false);
      if (gateEl.hidden) {
        showGate(typeof email === "string" ? email : "");
      } else {
        state = "gate";
        if (typeof email === "string" && emailInput.value !== email) {
          emailInput.value = email;
          currentEmail = email;
        }
      }
      showError(message);
      focusEmail();
    }

    // ------------------------------------------------------------------
    // Card copy + fitting
    // ------------------------------------------------------------------
    function fillCard(result) {
      var label = cleanLine(result.revealLabel) || cleanLine(cfg.revealLabel) || COPY.label;
      cardLabelEl.textContent = label;

      cardNameEl.textContent = cleanLine(result.recipientName) || "—";

      var lines = textList(result.instructions);
      if (!lines.length) lines = textList(cfg.instructions);
      if (!lines.length) lines = COPY.instructions;
      cardInstEl.textContent = "";
      for (var i = 0; i < lines.length; i++) {
        var span = document.createElement("span");
        span.className = "rv-inst-line";
        span.textContent = lines[i];
        cardInstEl.appendChild(span);
      }
    }

    function announceReveal() {
      var lines = [];
      for (var i = 0; i < cardInstEl.children.length; i++) {
        lines.push(cardInstEl.children[i].textContent);
      }
      setLive(
        cardLabelEl.textContent + " " + cardNameEl.textContent + "." +
        (lines.length ? " " + lines.join(" ") : "")
      );
    }

    function fitsWrapped(availW, availH, size, maxLines) {
      if (cardNameEl.scrollWidth > availW + 0.5) return false;
      var h = cardNameEl.scrollHeight;
      if (h > availH + 0.5) return false;
      return Math.round(h / (size * 1.04)) <= maxLines;
    }

    // Long names: stay on one line while the type is still generous; below
    // that, prefer a balanced two-line wrap, then at most three lines.
    function fitName() {
      var availW = cardNameHost.clientWidth;
      var availH = cardNameHost.clientHeight;
      if (!availW || !availH || !cleanLine(cardNameEl.textContent)) return;

      var size;
      cardNameEl.style.overflowWrap = "normal";
      cardNameEl.style.whiteSpace = "nowrap";
      cardNameEl.style.lineHeight = "1.04";
      for (size = 46; size >= 20; size -= 0.5) {
        cardNameEl.style.fontSize = size + "px";
        if (cardNameEl.scrollWidth <= availW + 0.5) return;
      }

      cardNameEl.style.whiteSpace = "normal";
      for (size = 36; size >= 21; size -= 0.5) {
        cardNameEl.style.fontSize = size + "px";
        if (fitsWrapped(availW, availH, size, 2)) return;
      }
      for (size = 36; size >= 12; size -= 0.5) {
        cardNameEl.style.fontSize = size + "px";
        if (fitsWrapped(availW, availH, size, 3)) return;
      }

      // Last resort for one very long unbroken word.
      cardNameEl.style.overflowWrap = "anywhere";
      for (size = 36; size >= 11; size -= 0.5) {
        cardNameEl.style.fontSize = size + "px";
        if (fitsWrapped(availW, availH, size, 3)) return;
      }
    }

    function fitInstructions() {
      if (revealEl.hidden) return;
      cardInstEl.style.fontSize = "";
      if (cardInnerEl.scrollHeight <= cardInnerEl.clientHeight + 0.5) return;
      for (var size = 7.3; size >= 6; size -= 0.2) {
        cardInstEl.style.fontSize = size.toFixed(2) + "px";
        if (cardInnerEl.scrollHeight <= cardInnerEl.clientHeight + 0.5) break;
      }
    }

    function fitCard() {
      if (revealEl.hidden) return;
      fitName();
      fitInstructions();
    }

    // ------------------------------------------------------------------
    // Reveal + replay
    // ------------------------------------------------------------------
    function showReveal(result) {
      clearTimers();
      runId++;
      state = "reveal";
      fillCard(result);
      setPending(false);
      gateEl.hidden = true;
      gateEl.classList.remove("is-shown");
      loadingEl.hidden = true;
      revealEl.classList.remove("is-in", "is-playing", "is-retracting", "is-complete");
      revealEl.hidden = false;
      replayBtn.disabled = true;
      replayBtn.hidden = prefersReduced();

      var myId = runId;
      void revealEl.offsetWidth;
      revealEl.classList.add("is-in");
      fitCard();

      if (prefersReduced()) {
        revealEl.classList.add("is-complete");
        replayBtn.hidden = true;
        replayBtn.disabled = true;
        announceReveal();
        focusControl(backBtn);
        return;
      }

      fontsReady().then(function () {
        if (myId !== runId || state !== "reveal" || !mounted() || revealEl.hidden) return;
        fitCard();
        if (prefersReduced()) {
          revealEl.classList.remove("is-playing");
          revealEl.classList.add("is-complete");
          replayBtn.hidden = true;
          replayBtn.disabled = true;
          announceReveal();
          focusControl(backBtn);
          return;
        }
        void revealEl.offsetWidth;
        revealEl.classList.add("is-playing");
        later(function () {
          if (myId !== runId || state !== "reveal") return;
          revealEl.classList.remove("is-playing");
          revealEl.classList.add("is-complete");
          replayBtn.hidden = prefersReduced();
          replayBtn.disabled = replayBtn.hidden;
          announceReveal();
          focusControl(backBtn);
        }, T_DROP);
      });
    }

    function replayReveal() {
      if (state !== "reveal" || revealEl.hidden || replayBtn.hidden) return;
      if (!revealEl.classList.contains("is-complete")) return;
      clearTimers();
      if (prefersReduced()) {
        replayBtn.hidden = true;
        replayBtn.disabled = true;
        return;
      }

      var myId = runId;
      replayBtn.disabled = true;
      revealEl.classList.remove("is-complete");
      revealEl.classList.add("is-retracting");

      later(function () {
        if (myId !== runId || state !== "reveal") return;
        revealEl.classList.remove("is-retracting", "is-playing");
        void revealEl.offsetWidth; // sheet now rests hidden; pause a beat
        later(function () {
          if (myId !== runId || state !== "reveal") return;
          revealEl.classList.add("is-playing");
          later(function () {
            if (myId !== runId || state !== "reveal") return;
            revealEl.classList.remove("is-playing");
            revealEl.classList.add("is-complete");
            replayBtn.disabled = false;
          }, T_DROP);
        }, T_BEAT);
      }, T_RETRACT);
    }

    // ------------------------------------------------------------------
    // Lookup + api result handling
    // ------------------------------------------------------------------
    function lookup(email, fromGate) {
      var id = ++runId;
      if (fromGate) {
        state = "pending";
        clearError();
        setPending(true);
      } else {
        state = "loading";
      }

      var request;
      try {
        request = typeof api.reveal === "function" ? api.reveal(email) : Promise.reject(new Error("No reveal API"));
      } catch (err) {
        request = Promise.reject(err);
      }

      Promise.resolve(request).then(function (res) {
        if (id !== runId || !mounted()) return;
        handleResult(res, email, fromGate, id);
      }, function () {
        if (id !== runId || !mounted()) return;
        failLookup(email, COPY.network);
      });
    }

    function failLookup(email, message) {
      if (state === "loading") {
        showGate(email);
        showError(message);
        focusEmail();
      } else {
        gateFail(email, message);
      }
    }

    function handleResult(res, email, fromGate, id) {
      var obj = res && typeof res === "object" ? res : {};
      var code = typeof obj.code === "string" ? obj.code : "";

      if (obj.ok === true) {
        var name = cleanLine(obj.recipientName);
        if (name) {
          if (fromGate) {
            try {
              if (typeof ctx.rememberProfile === "function") {
                ctx.rememberProfile(Object.assign({}, ctx.profile || {}, { email: email }));
              }
            } catch (e) {}
          }
          currentEmail = email;
          showReveal(obj);
          return;
        }
      }

      // Status moved on: hand back to the shell and let it re-route the phase.
      var phaseChanged = typeof obj.phase === "string" && obj.phase && obj.phase !== "reveal";
      if (code === "NOT_REVEALED" || phaseChanged) {
        reloadForStatus(email, id);
        return;
      }

      if (code === "PENDING") {
        failLookup(email, COPY.pending);
        return;
      }
      if (code === "NOT_FOUND" || code === "INVALID") {
        var apiMessage = cleanLine(obj.message);
        failLookup(email, apiMessage || COPY.notFound);
        return;
      }
      failLookup(email, COPY.network);
    }

    function reloadForStatus(email, id) {
      var p;
      try {
        p = typeof ctx.reloadStatus === "function" ? ctx.reloadStatus() : null;
      } catch (e) {
        p = null;
      }
      Promise.resolve(p).catch(function () {}).then(function () {
        if (id !== runId || !mounted()) return;
        if (state !== "pending" && state !== "loading") return;
        // If the shell did not replace this view, land on a calm, retryable gate.
        showGate(typeof email === "string" ? email : "");
        showError(COPY.pending);
        focusEmail();
      });
    }

    // ------------------------------------------------------------------
    // Events
    // ------------------------------------------------------------------
    formEl.addEventListener("submit", function (event) {
      event.preventDefault();
      if (state !== "gate" || busy) return;

      var email = emailInput.value.trim();
      if (!email) {
        showError(COPY.empty);
        focusEmail();
        return;
      }
      if (email.length > 120 || !EMAIL_RE.test(email)) {
        showError(COPY.invalid);
        focusEmail();
        return;
      }
      if (emailInput.value !== email) emailInput.value = email;
      lookup(email, true);
    });

    emailInput.addEventListener("input", function () {
      if (!busy) clearError();
    });

    backBtn.addEventListener("click", function () {
      if (state !== "reveal") return;
      showGate(currentEmail || emailInput.value || "");
      focusEmail();
    });

    replayBtn.addEventListener("click", replayReveal);

    // ------------------------------------------------------------------
    // Boot
    // ------------------------------------------------------------------
    var savedEmail = ctx.profile && typeof ctx.profile.email === "string" ? ctx.profile.email.trim() : "";
    if (savedEmail) {
      // Auto lookup: show the calm paper/star state from the first frame (no gate flash).
      currentEmail = savedEmail;
      emailInput.value = savedEmail;
      loadingEl.hidden = false;
      gateEl.hidden = true;
      revealEl.hidden = true;
      setLive("Checking Santa's list…");
      lookup(savedEmail, false);
    } else {
      showGate("");
    }

    return undefined;
  }

  window.SantaReveal = { render: render };
})();
