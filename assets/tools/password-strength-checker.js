/* Password strength checker (/free-tools/password-strength-checker).
   Rates a password with zxcvbn 4.4.2 (Dropbox, MIT), self-hosted and loaded on first use.
   The password stays in this browser tab: no network request is made with it, it isn't stored,
   and it isn't checked against breach lists (that would mean sending something about it). */
(function () {
  "use strict";
  var T = window.NoxTools;
  var ZXCVBN = "/assets/tools/vendor/zxcvbn-4.4.2.js";
  var MAX_CHARS = 100; // zxcvbn's README suggests checking only the first 100 or so characters

  // ---------- Pure logic (no DOM) ----------
  // Score descriptions follow zxcvbn's README (score 0 to 4, by estimated guesses).
  var SCORES = [
    { label: "Too guessable", note: "A risky password. Fewer than 1,000 guesses would likely find it." },
    { label: "Very guessable", note: "Holds up only where guesses are slowed down, like a site that limits sign-in attempts. Under a million guesses." },
    { label: "Somewhat guessable", note: "Holds up against fast online guessing, but not if a site's password database leaks. Under 100 million guesses." },
    { label: "Safely unguessable", note: "Moderate protection even if a site's database leaks and is guessed offline against a slow hash. Under 10 billion guesses." },
    { label: "Very unguessable", note: "Strong protection, even offline against a slow hash. 10 billion guesses or more." }
  ];

  var SCENARIOS = [
    ["online_throttling_100_per_hour", "Online, with rate limits (100 guesses an hour)"],
    ["online_no_throttling_10_per_second", "Online, no rate limits (10 guesses a second)"],
    ["offline_slow_hashing_1e4_per_second", "Leaked database, slow hash (10,000 a second)"],
    ["offline_fast_hashing_1e10_per_second", "Leaked database, fast hash (10 billion a second)"]
  ];

  var SUP = { "0": "⁰", "1": "¹", "2": "²", "3": "³", "4": "⁴", "5": "⁵", "6": "⁶", "7": "⁷", "8": "⁸", "9": "⁹" };
  function sup(n) { return String(n).split("").map(function (c) { return SUP[c] || c; }).join(""); }

  function round(n) {
    return n >= 10 ? Math.round(n).toLocaleString("en-US") : (Math.round(n * 10) / 10).toString();
  }

  // Guesses as plain text: "1,234" up to a million, then "about 3.4 × 10⁹".
  function guesses(n) {
    if (!isFinite(n) || n < 1) return "1";
    if (n < 1e6) return Math.round(n).toLocaleString("en-US");
    var exp = Math.floor(Math.log10(n));
    var mant = Math.round(n / Math.pow(10, exp) * 10) / 10;
    if (mant >= 10) { mant = 1; exp++; }
    return "about " + mant + " × 10" + sup(exp);
  }

  function duration(seconds) {
    if (!isFinite(seconds)) return "longer than we can count";
    if (seconds < 1) return "less than a second";
    var units = [[60, "second"], [60, "minute"], [24, "hour"], [365.25, "day"]];
    var v = seconds, name = "second";
    for (var i = 0; i < units.length; i++) {
      if (v < units[i][0]) { name = units[i][1]; break; }
      v /= units[i][0];
      name = i + 1 < units.length ? units[i + 1][1] : "year";
    }
    if (name !== "year") {
      var r = Math.round(v);
      return r + " " + name + (r === 1 ? "" : "s");
    }
    if (v < 1e6) return round(v) + " year" + (round(v) === "1" ? "" : "s");
    var big = [[1e6, "million"], [1e9, "billion"], [1e12, "trillion"]];
    for (var b = big.length - 1; b >= 0; b--) {
      if (v >= big[b][0] && v < big[b][0] * 1000) return round(v / big[b][0]) + " " + big[b][1] + " years";
    }
    var exp = Math.floor(Math.log10(v));
    return (Math.round(v / Math.pow(10, exp) * 10) / 10) + " × 10" + sup(exp) + " years";
  }

  // Turns a zxcvbn result into what the page shows.
  function summarize(result, truncated) {
    var score = Math.max(0, Math.min(4, result.score | 0));
    var rows = [["Estimated guesses", guesses(result.guesses)]];
    SCENARIOS.forEach(function (s) {
      var secs = result.crack_times_seconds && result.crack_times_seconds[s[0]];
      rows.push([s[1], duration(Number(secs))]);
    });
    var feedback = result.feedback || {};
    var tips = (feedback.suggestions || []).slice();
    if (truncated) tips.push("Only the first " + MAX_CHARS + " characters were checked.");
    return {
      score: score,
      label: SCORES[score].label,
      note: SCORES[score].note,
      rows: rows,
      warning: feedback.warning || "",
      suggestions: tips
    };
  }

  var core = { SCORES: SCORES, SCENARIOS: SCENARIOS, guesses: guesses, duration: duration, summarize: summarize, MAX_CHARS: MAX_CHARS };
  if (window.__NOX_TEST__) window.__noxTest = core;

  // ---------- UI ----------
  var $ = function (id) { return document.getElementById(id); };
  var input = $("ps-password");
  if (!input || !T) return;
  var statusEl = $("ps-status"), result = $("ps-result"), meter = $("ps-meter"), meterBar = $("ps-meter-bar");
  var scoreEl = $("ps-score"), noteEl = $("ps-note"), details = $("ps-details");
  var warningEl = $("ps-warning"), tipsEl = $("ps-tips"), toggle = $("ps-toggle");
  var loading = null;
  var ready = false;

  function clearNode(el) {
    if (el.replaceChildren) el.replaceChildren();
    else el.innerHTML = "";
  }

  function render(s) {
    meter.setAttribute("data-level", String(s.score));
    meterBar.style.width = ((s.score + 1) * 20) + "%";
    scoreEl.textContent = "Score " + s.score + " of 4: " + s.label;
    noteEl.textContent = s.note;
    clearNode(details);
    s.rows.forEach(function (r) {
      var div = document.createElement("div");
      var dt = document.createElement("dt");
      var dd = document.createElement("dd");
      dt.textContent = r[0];
      dd.textContent = r[1];
      div.appendChild(dt);
      div.appendChild(dd);
      details.appendChild(div);
    });
    warningEl.textContent = s.warning;
    warningEl.hidden = !s.warning;
    clearNode(tipsEl);
    s.suggestions.forEach(function (t) {
      var li = document.createElement("li");
      li.textContent = t;
      tipsEl.appendChild(li);
    });
    tipsEl.hidden = !s.suggestions.length;
    result.hidden = false;
  }

  function check() {
    var value = input.value || "";
    if (!value) {
      result.hidden = true;
      T.status(statusEl, "");
      return;
    }
    if (!ready) {
      if (!loading) {
        T.status(statusEl, "Loading the checker (about 800 KB, from this site)…");
        loading = T.loadScript(ZXCVBN).then(function () {
          if (typeof window.zxcvbn !== "function") throw new Error("missing");
          ready = true;
          T.status(statusEl, "");
          check();
        }).catch(function () {
          loading = null;
          T.status(statusEl, "The checker couldn't load. Check your connection and type again.", "error");
        });
      }
      return;
    }
    var truncated = value.length > MAX_CHARS;
    render(summarize(window.zxcvbn(value.slice(0, MAX_CHARS)), truncated));
  }

  input.addEventListener("input", check);
  toggle.addEventListener("click", function () {
    var show = input.type === "password";
    input.type = show ? "text" : "password";
    toggle.setAttribute("aria-pressed", String(show));
    toggle.textContent = show ? "Hide" : "Show";
    input.focus();
  });
  $("ps-clear").addEventListener("click", function () {
    input.value = "";
    check();
    input.focus();
  });
})();
