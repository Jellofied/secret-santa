/* ==========================================================================
   Card Reveal — tap to slide Joel's card out of the post box.
   States: loading → peeking → revealing → complete
   Tap the scene once to reveal; tap again (or press R, Enter or Space) to replay.
   ========================================================================== */
(function () {
  "use strict";

  var BASE_W = 390;
  var BASE_H = 845;
  var T_DROP = 2500;      // one continuous, silky glide out of the slot
  var T_RETRACT = 550;    // replay: sheet slips back into the slot
  var T_BEAT = 500;       // replay: pause at the peek before dropping again

  var LABELS = {
    loading: "Loading Joel's card",
    peeking: "Reveal Joel's card",
    revealing: "Revealing Joel's card",
    replaying: "Replaying Joel's card reveal",
    complete: "Replay Joel's card reveal"
  };

  var stage = document.getElementById("stage");
  var device = document.getElementById("device");
  var card = document.getElementById("card");
  var trigger = document.getElementById("stageAction");

  var state = "loading";
  var timers = [];
  var reducedMotion = false;

  var motionQuery = window.matchMedia("(prefers-reduced-motion: reduce)");

  // ------------------------------------------------------------------------
  // Small helpers
  // ------------------------------------------------------------------------
  function wait(ms) {
    return new Promise(function (resolve) { window.setTimeout(resolve, ms); });
  }

  function later(fn, ms) {
    var id = window.setTimeout(function () {
      var i = timers.indexOf(id);
      if (i !== -1) timers.splice(i, 1);
      fn();
    }, ms);
    timers.push(id);
    return id;
  }

  function clearTimers() {
    timers.forEach(function (id) { window.clearTimeout(id); });
    timers = [];
  }

  function setState(next) {
    state = next;
    stage.dataset.state = next;
    if (LABELS[next]) trigger.setAttribute("aria-label", LABELS[next]);
  }

  function prefersReduced() {
    var saveData = !!(navigator.connection && navigator.connection.saveData);
    return motionQuery.matches || saveData;
  }

  // ------------------------------------------------------------------------
  // Layout — 9:19.5 stage fills tall phones, is contained on short phones,
  // and sits in a phone frame on desktop.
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
      s = canCover
        ? Math.max(vw / BASE_W, vh / BASE_H)
        : Math.min(vw / BASE_W, vh / BASE_H);
      dw = vw;
      dh = vh;
      tx = (vw - BASE_W * s) / 2;
      ty = (vh - BASE_H * s) / 2;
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
  // Reveal
  // ------------------------------------------------------------------------
  function startReveal() {
    if (reducedMotion) {
      stage.classList.add("is-complete");
      setState("complete");
      return;
    }
    clearTimers();
    setState("revealing");
    stage.classList.remove("is-prompted", "is-retracting", "is-replaying", "is-complete");
    // restart the drop from the very first frame
    stage.classList.remove("is-revealing");
    void card.offsetWidth;
    stage.classList.add("is-revealing");
    later(finishReveal, T_DROP);
  }

  function finishReveal() {
    setState("complete");
    stage.classList.add("is-complete");
  }

  function replay() {
    if (state === "loading" || state === "replaying") return;
    clearTimers();

    if (reducedMotion) {
      // No motion: a quick cross-fade of the finished frame.
      setState("complete");
      stage.classList.add("is-complete", "is-replaying");
      later(function () {
        stage.classList.remove("is-replaying");
      }, 200);
      return;
    }

    if (state === "complete") {
      // Slip the sheet back up into the slot, pause, then let it drop again.
      setState("replaying");
      stage.classList.add("is-retracting", "is-replaying");
      stage.classList.remove("is-complete");
      later(function () {
        stage.classList.remove("is-retracting", "is-replaying", "is-revealing");
        void card.offsetWidth;
        setState("peeking");
        later(startReveal, T_BEAT);
      }, T_RETRACT);
    } else {
      stage.classList.remove("is-revealing", "is-retracting", "is-replaying", "is-complete");
      void card.offsetWidth;
      setState("peeking");
      later(startReveal, T_BEAT);
    }
  }

  // ------------------------------------------------------------------------
  // Interaction
  // ------------------------------------------------------------------------
  function activate() {
    if (state === "peeking") {
      startReveal();
    } else if (state === "complete") {
      replay();
    }
  }

  // Native button handles click, Enter and Space (and has a focus ring).
  trigger.addEventListener("click", activate);

  // R replays from anywhere on the page (no visible shortcut legend).
  window.addEventListener("keydown", function (e) {
    if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey) return;
    var tag = (e.target && e.target.tagName) || "";
    if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
    if ((e.key === "r" || e.key === "R") && (state === "peeking" || state === "complete")) {
      e.preventDefault();
      activate();
    }
  });

  if (motionQuery.addEventListener) {
    motionQuery.addEventListener("change", function () {
      reducedMotion = prefersReduced();
      document.documentElement.classList.toggle("reduce-motion", reducedMotion);
      if (reducedMotion && state !== "loading" && state !== "complete") {
        clearTimers();
        stage.classList.remove("is-prompted", "is-revealing", "is-retracting", "is-replaying");
        stage.classList.add("is-complete");
        setState("complete");
      }
    });
  }

  // ------------------------------------------------------------------------
  // Boot
  // ------------------------------------------------------------------------
  function waitForImage(src) {
    return new Promise(function (resolve) {
      var img = new Image();
      img.onload = function () {
        if (img.decode) { img.decode().then(resolve, resolve); } else { resolve(); }
      };
      img.onerror = resolve;
      img.src = src;
    });
  }

  function preload() {
    var images = [
      "assets/img/scene-wall.jpg",
      "assets/img/postbox.png",
      "assets/img/card-paper.jpg",
      "assets/img/grain.png"
    ].map(waitForImage);

    var fonts = [];
    if (document.fonts && document.fonts.load) {
      fonts.push(document.fonts.load('500 46px "Playfair Display"'));
      fonts.push(document.fonts.load('600 10px "Montserrat"'));
    }
    var fontPromise = Promise.all(fonts.map(function (p) {
      return p.catch(function () {});
    })).then(function () {
      return document.fonts ? document.fonts.ready.catch(function () {}) : null;
    });

    return Promise.all([Promise.all(images), fontPromise]);
  }

  function boot() {
    reducedMotion = prefersReduced();
    document.documentElement.classList.toggle("reduce-motion", reducedMotion);

    layout();

    var startedAt = Date.now();
    preload().then(function () {
      var remaining = Math.max(0, 240 - (Date.now() - startedAt));
      return wait(remaining);
    }).then(function () {
      stage.classList.add("is-ready");

      if (reducedMotion) {
        stage.classList.add("is-complete");
        setState("complete");
        return;
      }

      // Wait for the visitor: the sheet peeks out, the prompt invites a tap.
      setState("peeking");
      stage.classList.add("is-prompted");
    }).catch(function () {
      // Never leave the sheet un-revealed if something unexpected fails.
      stage.classList.add("is-ready", "is-complete");
      setState("complete");
    });
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", boot, { once: true });
  } else {
    boot();
  }
})();
