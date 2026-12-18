/* ==========================================================================
   Secret Santa — Reveal phase
   window.SantaReveal.render(root, ctx) mounts the name gate, an automatic
   lookup for a saved name, and the postbox match reveal. Every piece of copy
   on the revealed match lives on the sliding paper sheet.
   ========================================================================== */
(function () {
  "use strict";

  var T_DROP = 2500;       // one continuous glide out of the slot (matches cardDrop)
  var T_RETRACT = 550;     // replay: sheet slips back into the slot
  var T_BEAT = 380;        // replay: quiet beat before dropping again
  var T_FONT_WAIT = 420;   // wait at most this long for display fonts before sliding

  var COPY = {
    label: "You are buying for",
    instructions: ["₹500 max — don't go over", "Keep your Santa secret", "Wrap it for exchange day"],
    interestsLabel: "Their interests",
    notFound: "We couldn't find that name. Use the name you signed up with.",
    pending: "Your match is almost ready — check back in a moment.",
    network: "We couldn't reach Santa's list. Please try again.",
    empty: "Enter the name you signed up with.",
    invalid: "Please keep your name under 60 characters."
  };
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
      /* ---- Automatic lookup for a saved name: calm paper + star ---- */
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

      /* ---- Name gate ---- */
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
          '<p class="rv-gate-sub">Enter your name to see who you are buying for.</p>',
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
              '<label for="rv-name">Your name</label>',
              '<input id="rv-name" name="name" type="text" autocomplete="name" autocapitalize="words" spellcheck="false" enterkeyhint="go" placeholder="Your name" maxlength="60" required aria-describedby="rv-error">',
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
                  '<div class="rv-card-interests">',
                    '<p class="rv-card-interests-label">Their interests</p>',
                    '<p class="rv-card-interests-text"></p>',
                  "</div>",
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
    var nameInput = q("#rv-name");
    var errorEl = q("#rv-error");
    var submitBtn = q("#rv-submit");
    var backBtn = q("#rv-back");
    var replayBtn = q("#rv-replay");
    var cardLabelEl = q(".rv-card-label");
    var cardNameEl = q(".rv-card-name");
    var cardNameHost = q(".rv-card-mid");
    var cardInterestsEl = q(".rv-card-interests");
    var cardInterestsLabelEl = q(".rv-card-interests-label");
    var cardInterestsTextEl = q(".rv-card-interests-text");
    var cardInstEl = q(".rv-card-instructions");
    var cardInnerEl = q(".rv-card-inner");
    var liveEl = q(".rv-live");

    var motionQuery = window.matchMedia ? window.matchMedia("(prefers-reduced-motion: reduce)") : null;
    var timers = [];
    var state = "boot";        // "gate" | "pending" | "loading" | "reveal"
    var busy = false;
    var runId = 0;
    var currentName = "";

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

    function focusName() {
      if (nameInput.disabled) return;
      focusControl(nameInput);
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
      nameInput.setAttribute("aria-invalid", "true");
    }

    function clearError() {
      if (!fieldEl.classList.contains("has-error") && errorEl.hidden) return;
      fieldEl.classList.remove("has-error");
      errorEl.textContent = "";
      errorEl.hidden = true;
      nameInput.removeAttribute("aria-invalid");
    }

    function setPending(on) {
      busy = !!on;
      submitBtn.disabled = !!on;
      nameInput.disabled = !!on;
      submitBtn.classList.toggle("is-loading", !!on);
      if (on) submitBtn.setAttribute("aria-busy", "true");
      else submitBtn.removeAttribute("aria-busy");
    }

    // ------------------------------------------------------------------
    // Views
    // ------------------------------------------------------------------
    function showGate(prefillName) {
      clearTimers();
      runId++;
      state = "gate";
      setPending(false);
      revealEl.hidden = true;
      revealEl.classList.remove("is-in", "is-playing", "is-retracting", "is-complete");
      replayBtn.disabled = true;
      loadingEl.hidden = true;
      gateEl.hidden = false;
      if (typeof prefillName === "string") {
        nameInput.value = prefillName;
        if (prefillName) currentName = prefillName;
      }
      clearError();
      setLive("");
      // replay the soft entrance of the header + paper
      gateEl.classList.remove("is-shown");
      void gateEl.offsetWidth;
      gateEl.classList.add("is-shown");
    }

    function gateFail(enteredName, message) {
      setPending(false);
      if (gateEl.hidden) {
        showGate(typeof enteredName === "string" ? enteredName : "");
      } else {
        state = "gate";
        if (typeof enteredName === "string" && nameInput.value !== enteredName) {
          nameInput.value = enteredName;
          currentName = enteredName;
        }
      }
      showError(message);
      focusName();
    }

    // ------------------------------------------------------------------
    // Card copy + fitting
    // ------------------------------------------------------------------
    function appendInstructionLine(container, text) {
      var amountRe = /(₹\s?\d[\d,]*)/g;
      var last = 0;
      var match;
      while ((match = amountRe.exec(text))) {
        if (match.index > last) {
          container.appendChild(document.createTextNode(text.slice(last, match.index)));
        }
        var strong = document.createElement("strong");
        strong.className = "rv-inst-strong";
        strong.textContent = match[1];
        container.appendChild(strong);
        last = amountRe.lastIndex;
      }
      if (last < text.length) {
        container.appendChild(document.createTextNode(text.slice(last)));
      }
    }

    function fillCard(result) {
      var label = cleanLine(result.revealLabel) || cleanLine(cfg.revealLabel) || COPY.label;
      cardLabelEl.textContent = label;

      cardNameEl.textContent = cleanLine(result.recipientName) || "—";

      var interests = cleanLine(result.recipientInterests);
      if (cardInterestsLabelEl) cardInterestsLabelEl.textContent = COPY.interestsLabel;
      if (interests) {
        cardInterestsTextEl.textContent = interests;
        cardInterestsEl.hidden = false;
      } else {
        cardInterestsTextEl.textContent = "";
        cardInterestsEl.hidden = true;
      }

      var lines = textList(result.instructions);
      if (!lines.length) lines = textList(cfg.instructions);
      if (!lines.length) lines = COPY.instructions;
      cardInstEl.textContent = "";
      for (var i = 0; i < lines.length; i++) {
        var span = document.createElement("span");
        span.className = "rv-inst-line";
        appendInstructionLine(span, lines[i]);
        cardInstEl.appendChild(span);
      }
    }

    function announceReveal() {
      var lines = [];
      var interests = !cardInterestsEl.hidden ? cleanLine(cardInterestsTextEl.textContent) : "";
      if (interests) lines.push(COPY.interestsLabel + ": " + interests + ".");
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

    function footerFits() {
      return cardInnerEl.scrollHeight <= cardInnerEl.clientHeight + 0.5;
    }

    function setInterestsSize(size) {
      if (cardInterestsLabelEl) cardInterestsLabelEl.style.fontSize = Math.max(5.4, size - 0.8).toFixed(2) + "px";
      cardInterestsTextEl.style.fontSize = size.toFixed(2) + "px";
    }

    function fitFooter() {
      if (revealEl.hidden) return;
      cardInstEl.style.fontSize = "";
      setInterestsSize(6.8);
      if (footerFits()) return;
      for (var size = 7.3; size >= 5.8; size -= 0.2) {
        cardInstEl.style.fontSize = size.toFixed(2) + "px";
        if (footerFits()) return;
      }
      for (var interestsSize = 6.6; interestsSize >= 5.2; interestsSize -= 0.2) {
        setInterestsSize(interestsSize);
        if (footerFits()) return;
      }
    }

    function fitCard() {
      if (revealEl.hidden) return;
      fitFooter();
      fitName();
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
    function lookup(enteredName, fromGate) {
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
        request = typeof api.reveal === "function" ? api.reveal(enteredName) : Promise.reject(new Error("No reveal API"));
      } catch (err) {
        request = Promise.reject(err);
      }

      Promise.resolve(request).then(function (res) {
        if (id !== runId || !mounted()) return;
        handleResult(res, enteredName, fromGate, id);
      }, function () {
        if (id !== runId || !mounted()) return;
        failLookup(enteredName, COPY.network);
      });
    }

    function failLookup(enteredName, message) {
      if (state === "loading") {
        showGate(enteredName);
        showError(message);
        focusName();
      } else {
        gateFail(enteredName, message);
      }
    }

    function handleResult(res, enteredName, fromGate, id) {
      var obj = res && typeof res === "object" ? res : {};
      var code = typeof obj.code === "string" ? obj.code : "";

      if (obj.ok === true) {
        var recipientName = cleanLine(obj.recipientName);
        if (recipientName) {
          if (fromGate) {
            try {
              if (typeof ctx.rememberProfile === "function") {
                ctx.rememberProfile(Object.assign({}, ctx.profile || {}, { name: enteredName }));
              }
            } catch (e) {}
          }
          currentName = enteredName;
          showReveal(obj);
          return;
        }
      }

      // Status moved on: hand back to the shell and let it re-route the phase.
      var phaseChanged = typeof obj.phase === "string" && obj.phase && obj.phase !== "reveal";
      if (code === "NOT_REVEALED" || phaseChanged) {
        reloadForStatus(enteredName, id);
        return;
      }

      if (code === "PENDING") {
        failLookup(enteredName, COPY.pending);
        return;
      }
      if (code === "NOT_FOUND" || code === "INVALID") {
        var apiMessage = cleanLine(obj.message);
        failLookup(enteredName, apiMessage || COPY.notFound);
        return;
      }
      failLookup(enteredName, COPY.network);
    }

    function reloadForStatus(enteredName, id) {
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
        showGate(typeof enteredName === "string" ? enteredName : "");
        showError(COPY.pending);
        focusName();
      });
    }

    // ------------------------------------------------------------------
    // Events
    // ------------------------------------------------------------------
    formEl.addEventListener("submit", function (event) {
      event.preventDefault();
      if (state !== "gate" || busy) return;

      var enteredName = nameInput.value.trim().replace(/\s+/g, " ");
      if (!enteredName) {
        showError(COPY.empty);
        focusName();
        return;
      }
      if (enteredName.length > 60) {
        showError(COPY.invalid);
        focusName();
        return;
      }
      if (nameInput.value !== enteredName) nameInput.value = enteredName;
      lookup(enteredName, true);
    });

    nameInput.addEventListener("input", function () {
      if (!busy) clearError();
    });

    backBtn.addEventListener("click", function () {
      if (state !== "reveal") return;
      showGate(currentName || nameInput.value || "");
      focusName();
    });

    replayBtn.addEventListener("click", replayReveal);

    // ------------------------------------------------------------------
    // Boot
    // ------------------------------------------------------------------
    var savedName = ctx.profile && typeof ctx.profile.name === "string" ? ctx.profile.name.trim() : "";
    if (savedName) {
      // Auto lookup: show the calm paper/star state from the first frame (no gate flash).
      currentName = savedName;
      nameInput.value = savedName;
      loadingEl.hidden = false;
      gateEl.hidden = true;
      revealEl.hidden = true;
      setLive("Checking Santa's list…");
      lookup(savedName, false);
    } else {
      showGate("");
    }

    return undefined;
  }

  window.SantaReveal = { render: render };
})();
