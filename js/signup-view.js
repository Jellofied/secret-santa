/* ==========================================================================
   Secret Santa — sign-up / closed view
   window.SantaSignup.render(root, ctx) renders the letter-in-front-of-the-
   postbox stationery scene for the "signup" and "closed" phases. Handles
   validation, submitting, confirmation + edit details, server/network errors.
   ========================================================================== */
(function () {
  "use strict";

  var WALL = {
    red: "assets/img/scene-wall.jpg",
    green: "assets/img/scene-wall-green.jpg"
  };
  var DEFAULT_WAITING = "Your details are saved. Check back soon to see who you're buying for.";
  var DEFAULT_CLOSED = "Matches are being wrapped — check back shortly.";
  var EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

  var activeCleanup = null;

  var SPARKLE_PATH = "M8 0c.5 4.7 3.3 7.5 8 8-4.7.5-7.5 3.3-8 8-.5-4.7-3.3-7.5-8-8 4.7-.5 7.5-3.3 8-8Z";
  var SPARKLE_SVG = '<svg viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><path d="' + SPARKLE_PATH + '"/></svg>';
  var ORNAMENT =
    '<div class="sg-mark" aria-hidden="true"><span></span>' + SPARKLE_SVG + '<span></span></div>';

  var POSTMARK =
    '<div class="sg-postmark" aria-hidden="true">' +
      '<svg viewBox="0 0 124 80" fill="none">' +
        '<path d="M2 29c6-3.2 12 3.2 18 0s12 3.2 18 0 12 3.2 18 0" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/>' +
        '<path d="M2 39c6-3.2 12 3.2 18 0s12 3.2 18 0 12 3.2 18 0" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/>' +
        '<path d="M2 49c6-3.2 12 3.2 18 0s12 3.2 18 0 12 3.2 18 0" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/>' +
        '<circle cx="89" cy="40" r="30" stroke="currentColor" stroke-width="1.5"/>' +
        '<circle cx="89" cy="40" r="16.8" stroke="currentColor" stroke-width=".8" opacity=".85"/>' +
        '<path id="sg-pm-arc" d="M 67 40 A 22 22 0 0 1 111 40"/>' +
        '<text font-size="6.2" letter-spacing=".8"><textPath href="#sg-pm-arc" startOffset="50%" text-anchor="middle">SECRET SANTA</textPath></text>' +
        '<g transform="translate(85 28.7) scale(.5)" fill="currentColor"><path d="' + SPARKLE_PATH + '"/></g>' +
        '<text x="89" y="48.5" font-size="7" letter-spacing=".7" text-anchor="middle">25</text>' +
      '</svg>' +
    '</div>';

  var SPARKLES =
    '<div class="sg-sparkles" aria-hidden="true">' +
      '<svg class="sg-spark sg-spark--a" viewBox="0 0 16 16" fill="currentColor"><path d="' + SPARKLE_PATH + '"/></svg>' +
      '<svg class="sg-spark sg-spark--b" viewBox="0 0 16 16" fill="currentColor"><path d="' + SPARKLE_PATH + '"/></svg>' +
      '<svg class="sg-spark sg-spark--c" viewBox="0 0 16 16" fill="currentColor"><path d="' + SPARKLE_PATH + '"/></svg>' +
    '</div>';

  var SEAL =
    '<svg class="sg-seal" viewBox="0 0 64 64" aria-hidden="true">' +
      '<circle cx="32" cy="32" r="28.5" fill="none" stroke="currentColor" stroke-width="1.3"/>' +
      '<circle cx="32" cy="32" r="23.5" fill="none" stroke="currentColor" stroke-width=".8" stroke-dasharray=".5 4.2" stroke-linecap="round" opacity=".7"/>' +
      '<path d="M32 17.5c1.3 8.4 4.1 11.2 12.5 12.5-8.4 1.3-11.2 4.1-12.5 12.5-1.3-8.4-4.1-11.2-12.5-12.5 8.4-1.3 11.2-4.1 12.5-12.5Z" fill="currentColor"/>' +
      '<circle cx="32" cy="8.5" r="1" fill="currentColor"/><circle cx="32" cy="55.5" r="1" fill="currentColor"/>' +
      '<circle cx="8.5" cy="32" r="1" fill="currentColor"/><circle cx="55.5" cy="32" r="1" fill="currentColor"/>' +
    '</svg>';

  var PENCIL_SVG =
    '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
      '<path d="M9.5 3.5l3 3M3 13l.7-3.2L11 2.5a1 1 0 0 1 1.4 0l1.1 1.1a1 1 0 0 1 0 1.4L6.2 12.3 3 13Z"/>' +
    '</svg>';

  function themeOf(theme) {
    return theme === "green" ? "green" : "red";
  }

  function copyOf(value, fallback) {
    return typeof value === "string" && value.trim() ? value.trim() : fallback;
  }

  function cleanProfile(profile) {
    var p = profile && typeof profile === "object" ? profile : {};
    return {
      name: typeof p.name === "string" ? p.name.slice(0, 60) : "",
      email: typeof p.email === "string" ? p.email.slice(0, 120) : "",
      hobbies: typeof p.hobbies === "string" ? p.hobbies.slice(0, 200) : ""
    };
  }

  function firstNameOf(name) {
    var parts = String(name || "").trim().split(/\s+/);
    return parts[0] || "friend";
  }

  function sceneHtml(theme, view, inner, fresh) {
    return '' +
      '<div class="sg-app" data-theme="' + theme + '" data-view="' + view + '">' +
        '<img class="sg-wall" src="' + WALL[theme] + '" alt="" width="1170" height="2535" draggable="false" decoding="async">' +
        '<div class="sg-scrim" aria-hidden="true"></div>' +
        SPARKLES +
        '<img class="sg-postbox" src="assets/img/postbox.png" alt="" width="1194" height="1548" draggable="false" decoding="async">' +
        '<article class="sg-letter" aria-label="' + (view === "closed" ? "Secret Santa" : "Secret Santa sign-up") + '">' +
          POSTMARK +
          inner +
        '</article>' +
        '<div class="sg-vignette" aria-hidden="true"></div>' +
        '<div class="sg-grain" aria-hidden="true"></div>' +
        (fresh ? '<p class="sg-sr" role="status" aria-live="polite" aria-atomic="true" data-live></p>' : '') +
      '</div>';
  }

  // ------------------------------------------------------------------------
  // Closed phase
  // ------------------------------------------------------------------------
  function renderClosed(root, ctx, theme) {
    var config = ctx.config || {};
    var closedCopy = copyOf(config.closedCopy, DEFAULT_CLOSED);
    var inner =
      '<div class="sg-views">' +
        '<div class="sg-view sg-view--closed">' +
          '<div class="sg-closed">' +
            SEAL +
            '<h1 class="sg-closed-title">Sign-ups are closed.</h1>' +
            '<p class="sg-closed-copy" data-closed-copy></p>' +
          '</div>' +
        '</div>' +
      '</div>';
    root.innerHTML = sceneHtml(theme, "closed", inner, false);
    var copyEl = root.querySelector(".sg-closed-copy");
    if (copyEl) copyEl.textContent = closedCopy;
  }

  // ------------------------------------------------------------------------
  // Sign-up phase
  // ------------------------------------------------------------------------
  function renderSignup(root, ctx, theme) {
    var config = ctx.config || {};
    var api = ctx.api || {};
    var waitingCopy = copyOf(config.waitingCopy, DEFAULT_WAITING);

    var formInner =
      '<div class="sg-view sg-view--form" data-panel="form">' +
        ORNAMENT +
        '<h1 class="sg-title"><span class="sg-title-line">Let\'s play</span> <em>Secret Santa.</em></h1>' +
        '<p class="sg-sub">Share your name, email and a few favourite things, so your Secret Santa can spoil you properly.</p>' +
        '<form class="sg-form" data-form novalidate>' +
          '<div class="sg-field" data-field="name">' +
            '<div class="sg-field-head"><label class="sg-label" for="sg-name">Name</label></div>' +
            '<input class="sg-input" id="sg-name" name="name" type="text" autocomplete="name" placeholder="Your name" maxlength="60" required aria-describedby="sg-name-error" enterkeyhint="next">' +
            '<p class="sg-field-error" id="sg-name-error" role="alert" hidden></p>' +
          '</div>' +
          '<div class="sg-field" data-field="email">' +
            '<div class="sg-field-head"><label class="sg-label" for="sg-email">Email</label></div>' +
            '<input class="sg-input" id="sg-email" name="email" type="email" inputmode="email" autocomplete="email" autocapitalize="none" spellcheck="false" placeholder="you@example.com" maxlength="120" required aria-describedby="sg-email-error" enterkeyhint="next">' +
            '<p class="sg-field-error" id="sg-email-error" role="alert" hidden></p>' +
          '</div>' +
          '<div class="sg-field" data-field="hobbies">' +
            '<div class="sg-field-head">' +
              '<label class="sg-label" for="sg-hobbies">Gift preferences &amp; hobbies</label>' +
              '<span class="sg-counter" data-counter aria-hidden="true">0 / 200</span>' +
            '</div>' +
            '<textarea class="sg-textarea" id="sg-hobbies" name="hobbies" rows="3" maxlength="200" placeholder="Coffee, hiking, vinyl, skincare…" required aria-describedby="sg-hobbies-error" enterkeyhint="done"></textarea>' +
            '<p class="sg-field-error" id="sg-hobbies-error" role="alert" hidden></p>' +
          '</div>' +
          '<div class="sg-form-error" data-form-error role="alert" hidden>' +
            '<p class="sg-form-error-text" data-form-error-text></p>' +
            '<button class="sg-retry" type="button" data-retry hidden>Try again</button>' +
          '</div>' +
          '<button class="sg-submit" type="submit" data-submit>' +
            '<span class="sg-submit-label">Submit</span>' +
            '<span class="sg-spinner" aria-hidden="true"></span>' +
          '</button>' +
          '<p class="sg-fineprint">Only used to match you for Secret Santa.</p>' +
        '</form>' +
      '</div>';

    var doneInner =
      '<div class="sg-view sg-view--done" data-panel="done" aria-hidden="true" inert>' +
        '<div class="sg-done">' +
          ORNAMENT +
          '<h2 class="sg-done-title" id="sg-done-title" tabindex="-1"><span class="sg-done-lead">You\'re on the list,</span> <em data-first-name></em></h2>' +
          '<p class="sg-done-copy" data-waiting-copy></p>' +
          '<button class="sg-edit" type="button" data-edit>' + PENCIL_SVG + '<span>Edit details</span></button>' +
        '</div>' +
      '</div>';

    root.innerHTML = sceneHtml(theme, "signup", '<div class="sg-views">' + formInner + doneInner + '</div>', true);

    var appEl = root.querySelector(".sg-app");
    var form = root.querySelector(".sg-form");
    var formView = root.querySelector(".sg-view--form");
    var doneView = root.querySelector(".sg-view--done");
    var doneTitle = root.querySelector("#sg-done-title");
    var doneName = root.querySelector("[data-first-name]");
    var waitingEl = root.querySelector("[data-waiting-copy]");
    var submitBtn = root.querySelector("[data-submit]");
    var retryBtn = root.querySelector("[data-retry]");
    var editBtn = root.querySelector("[data-edit]");
    var formError = root.querySelector("[data-form-error]");
    var formErrorText = root.querySelector("[data-form-error-text]");
    var counter = root.querySelector("[data-counter]");
    var liveEl = root.querySelector("[data-live]");

    waitingEl.textContent = waitingCopy;

    var session = { alive: true, raf: 0 };
    activeCleanup = function () {
      session.alive = false;
      if (session.raf) {
        window.cancelAnimationFrame(session.raf);
        session.raf = 0;
      }
    };

    function makeField(key, validate) {
      var wrap = root.querySelector('[data-field="' + key + '"]');
      return {
        key: key,
        wrap: wrap,
        input: wrap.querySelector(".sg-input, .sg-textarea"),
        error: wrap.querySelector(".sg-field-error"),
        validate: validate
      };
    }

    var fields = [
      makeField("name", function (value) {
        var v = value.trim();
        if (!v) return "Please tell us your name.";
        if (v.length > 60) return "Please keep your name under 60 characters.";
        return "";
      }),
      makeField("email", function (value) {
        var v = value.trim();
        if (!v) return "Please add your email address.";
        if (v.length > 120) return "That email is a little too long.";
        if (!EMAIL_RE.test(v)) return "Enter an email like name@example.com.";
        return "";
      }),
      makeField("hobbies", function (value) {
        var v = value.trim();
        if (v.length < 2) return "Share a hobby or two so Santa has a clue.";
        if (v.length > 200) return "Please keep it under 200 characters.";
        return "";
      })
    ];
    var fieldsByKey = { name: fields[0], email: fields[1], hobbies: fields[2] };

    var pending = false;
    var localProfile = cleanProfile(ctx.profile);

    // ----------------------------------------------------------------------
    // Profile + errors
    // ----------------------------------------------------------------------
    function applyProfile(profile) {
      fields.forEach(function (field) {
        field.input.value = typeof profile[field.key] === "string" ? profile[field.key] : "";
      });
    }

    function updateCounter() {
      var value = fieldsByKey.hobbies.input.value;
      counter.textContent = value.length + " / 200";
    }

    function setFieldError(field, message) {
      var hasError = !!message;
      field.wrap.classList.toggle("is-invalid", hasError);
      if (hasError) {
        field.input.setAttribute("aria-invalid", "true");
        field.error.hidden = false;
        field.error.textContent = message;
      } else {
        field.input.removeAttribute("aria-invalid");
        field.error.textContent = "";
        field.error.hidden = true;
      }
    }

    function clearFieldError(field) {
      if (field.wrap.classList.contains("is-invalid")) setFieldError(field, "");
    }

    function clearAllErrors() {
      fields.forEach(function (field) { setFieldError(field, ""); });
      clearFormError();
    }

    function setFormError(message, canRetry) {
      formErrorText.textContent = message;
      retryBtn.hidden = !canRetry;
      formError.hidden = false;
      appEl.classList.add("has-form-error");
    }

    function clearFormError() {
      if (formError.hidden && !formErrorText.textContent) return;
      formError.hidden = true;
      formErrorText.textContent = "";
      retryBtn.hidden = true;
      appEl.classList.remove("has-form-error");
    }

    function setLive(message) {
      liveEl.textContent = message || "";
    }

    function setPending(on) {
      pending = !!on;
      submitBtn.disabled = pending;
      submitBtn.classList.toggle("is-loading", pending);
      if (pending) submitBtn.setAttribute("aria-busy", "true");
      else submitBtn.removeAttribute("aria-busy");
      form.setAttribute("aria-busy", pending ? "true" : "false");
    }

    // ----------------------------------------------------------------------
    // Focus + view switching
    // ----------------------------------------------------------------------
    function focusNow(target) {
      if (!target) return;
      try { target.focus({ preventScroll: true }); }
      catch (e) { try { target.focus(); } catch (e2) {} }
    }

    function focusSoon(target) {
      if (!target) return;
      if (session.raf) window.cancelAnimationFrame(session.raf);
      session.raf = window.requestAnimationFrame(function () {
        session.raf = 0;
        if (session.alive && target.isConnected) focusNow(target);
      });
    }

    function setInert(el, on) {
      if (on) el.setAttribute("inert", "");
      else el.removeAttribute("inert");
    }

    function setPanel(which, focusTarget) {
      var showDone = which === "done";
      if (showDone) {
        formView.setAttribute("aria-hidden", "true");
        setInert(formView, true);
        doneView.removeAttribute("aria-hidden");
        setInert(doneView, false);
      } else {
        doneView.setAttribute("aria-hidden", "true");
        setInert(doneView, true);
        formView.removeAttribute("aria-hidden");
        setInert(formView, false);
      }
      if (focusTarget) focusSoon(focusTarget);
    }

    function showDone(firstName) {
      doneName.textContent = firstName + ".";
      setPanel("done", doneTitle);
      setLive("You're on the list, " + firstName + ".");
    }

    // ----------------------------------------------------------------------
    // Input + retry handlers
    // ----------------------------------------------------------------------
    fields.forEach(function (field) {
      field.input.addEventListener("input", function () {
        clearFieldError(field);
        if (!formError.hidden) clearFormError();
        if (field.key === "hobbies") updateCounter();
      });
    });

    // ----------------------------------------------------------------------
    // Submit + API result
    // ----------------------------------------------------------------------
    function getPayload() {
      return {
        name: fieldsByKey.name.input.value.trim(),
        email: fieldsByKey.email.input.value.trim(),
        hobbies: fieldsByKey.hobbies.input.value.replace(/\s+/g, " ").trim()
      };
    }

    function applyServerFields(serverFields) {
      if (!serverFields || typeof serverFields !== "object") return null;
      var firstInvalid = null;
      fields.forEach(function (field) {
        var raw = serverFields[field.key];
        var message = "";
        if (typeof raw === "string") message = raw.trim();
        else if (raw && typeof raw.message === "string") message = raw.message.trim();
        if (message) {
          setFieldError(field, message);
          if (!firstInvalid) firstInvalid = field;
        }
      });
      return firstInvalid;
    }

    function handleFailure(result) {
      setPending(false);
      result = result && typeof result === "object" ? result : {};
      var code = result.code || "ERROR";

      if (code === "CLOSED" || code === "NOT_REVEALED") {
        var fallback = code === "CLOSED"
          ? "Sign-ups have closed. Checking again…"
          : "Matches aren't ready yet. Checking again…";
        setFormError(copyOf(result.message, fallback), false);
        setLive("");
        if (typeof ctx.reloadStatus === "function") {
          try {
            var reload = ctx.reloadStatus();
            if (reload && typeof reload.then === "function") reload.then(null, function () {});
          } catch (e) { /* the shell handles its own reload failure */ }
        }
        return;
      }

      var firstInvalid = applyServerFields(result.fields);
      if (firstInvalid) {
        setLive("");
        focusNow(firstInvalid.input);
        return;
      }

      setLive("");
      setFormError(copyOf(result.message, "Something went wrong. Please try again."), true);
      focusNow(retryBtn);
    }

    function onSubmit() {
      if (pending) return;
      clearFormError();

      var firstInvalid = null;
      fields.forEach(function (field) {
        var message = field.validate(field.input.value);
        setFieldError(field, message);
        if (message && !firstInvalid) firstInvalid = field;
      });
      if (firstInvalid) {
        setLive("");
        focusNow(firstInvalid.input);
        return;
      }

      var payload = getPayload();
      if (typeof api.register !== "function") {
        setFormError("We couldn't reach Santa's list. Please try again.", true);
        focusNow(retryBtn);
        return;
      }

      setPending(true);
      setLive("Submitting your details.");

      var request;
      try {
        request = api.register(payload);
      } catch (e) {
        request = Promise.reject(e);
      }

      Promise.resolve(request).then(function (result) {
        if (!session.alive || !appEl.isConnected) return;
        if (result && result.ok === true) {
          localProfile = cleanProfile(payload);
          try {
            if (typeof ctx.rememberProfile === "function") ctx.rememberProfile(payload);
          } catch (e) { /* profile memory is best-effort */ }
          setPending(false);
          var name = typeof result.firstName === "string" ? result.firstName.trim() : "";
          showDone(name || firstNameOf(payload.name));
          return;
        }
        handleFailure(result);
      }, function () {
        if (!session.alive || !appEl.isConnected) return;
        handleFailure({ code: "ERROR" });
      });
    }

    form.addEventListener("submit", function (event) {
      event.preventDefault();
      onSubmit();
    });

    retryBtn.addEventListener("click", function () {
      onSubmit();
    });

    editBtn.addEventListener("click", function () {
      if (pending) return;
      applyProfile(localProfile);
      clearAllErrors();
      updateCounter();
      setPanel("form", fieldsByKey.name.input);
      setLive("Back to your details.");
    });

    // Initial state: prefill from the remembered profile (if any), no banner.
    applyProfile(localProfile);
    updateCounter();
  }

  // ------------------------------------------------------------------------
  // Public API
  // ------------------------------------------------------------------------
  function render(root, ctx) {
    ctx = ctx && typeof ctx === "object" ? ctx : {};
    if (activeCleanup) {
      try { activeCleanup(); } catch (e) { /* ignore stale view cleanup */ }
      activeCleanup = null;
    }
    if (!root) return;

    var theme = themeOf(ctx.theme);
    if (document.body && document.body.dataset) document.body.dataset.theme = theme;
    if (root.dataset) root.dataset.theme = theme;

    if (ctx.phase === "closed") {
      renderClosed(root, ctx, theme);
      return;
    }
    renderSignup(root, ctx, theme);
  }

  window.SantaSignup = { render: render };
})();
