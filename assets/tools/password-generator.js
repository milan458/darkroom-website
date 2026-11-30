/* Password and passphrase generator (/free-tools/password-generator).
   Random passwords and EFF word-list passphrases, made in this browser tab with the Web Crypto API
   (crypto.getRandomValues, through NoxTools.randomInt). Nothing is sent, saved or logged. */
(function () {
  "use strict";
  var T = window.NoxTools;
  var WORDLIST = "/assets/tools/vendor/eff-large-wordlist.js";
  var WORDS = 7776;

  // ---------- Pure logic (no DOM) ----------
  var SETS = {
    upper: "ABCDEFGHIJKLMNOPQRSTUVWXYZ",
    lower: "abcdefghijklmnopqrstuvwxyz",
    digits: "0123456789",
    // Symbols most sign-up forms accept. No quotes, backslash, backtick, angle brackets or space.
    symbols: "!#$%&()*+,-./:;=?@[]^_{}~"
  };
  var LOOK_ALIKES = "Il1O0o|";

  // The character classes the options ask for, as strings, each with look-alikes removed if asked.
  function classesFor(opts) {
    var out = [];
    ["upper", "lower", "digits", "symbols"].forEach(function (name) {
      if (!opts[name]) return;
      var chars = SETS[name];
      if (opts.avoidSimilar) chars = chars.split("").filter(function (c) { return LOOK_ALIKES.indexOf(c) === -1; }).join("");
      if (chars.length) out.push(chars);
    });
    return out;
  }

  // A uniformly random password of `length` characters that uses every class at least once.
  // Each character is drawn from the whole pool; a draw that misses a class is thrown away and
  // drawn again (rejection sampling). That keeps every valid password exactly equally likely,
  // which "one of each, then shuffle" does not quite do.
  function randomPassword(length, classes, rand) {
    var pool = classes.join("");
    if (!pool || length < classes.length) throw new Error("Choose at least one kind of character.");
    for (var tries = 0; tries < 10000; tries++) {
      var chars = new Array(length);
      for (var i = 0; i < length; i++) chars[i] = pool.charAt(rand(pool.length));
      var ok = classes.every(function (set) {
        for (var j = 0; j < length; j++) if (set.indexOf(chars[j]) !== -1) return true;
        return false;
      });
      if (ok) return chars.join("");
    }
    throw new Error("Couldn't build a password with these options.");
  }

  // Number of passwords of `length` that use every class at least once (inclusion-exclusion),
  // as a BigInt, so the entropy shown is exact for the generator above.
  function validCount(length, classes) {
    var sizes = classes.map(function (c) { return c.length; });
    var pool = sizes.reduce(function (a, b) { return a + b; }, 0);
    var total = BigInt(0);
    var n = sizes.length;
    for (var mask = 0; mask < (1 << n); mask++) {
      var left = pool, bits = 0;
      for (var k = 0; k < n; k++) if (mask & (1 << k)) { left -= sizes[k]; bits++; }
      var term = BigInt(left) ** BigInt(length);
      total = bits % 2 ? total - term : total + term;
    }
    return total;
  }

  function log2Big(big) {
    if (big <= BigInt(0)) return 0;
    var s = big.toString(2);
    // Use the top 53 bits for the fraction, the rest is the exponent.
    var top = s.slice(0, 53);
    return (s.length - top.length) + Math.log2(parseInt(top, 2));
  }

  function passwordBits(length, classes) {
    return log2Big(validCount(length, classes));
  }

  // Passphrase: `count` words drawn uniformly from the list.
  function passphrase(words, count, opts, rand) {
    if (!words || words.length !== WORDS) throw new Error("The word list didn't load correctly.");
    var picks = [];
    for (var i = 0; i < count; i++) picks.push(words[rand(words.length)]);
    if (opts.capitalize) picks = picks.map(function (w) { return w.charAt(0).toUpperCase() + w.slice(1); });
    if (opts.digit) {
      var at = rand(count);
      picks[at] = picks[at] + String(rand(10));
    }
    return picks.join(opts.separator);
  }

  // Counts the words and the digit. The digit's position adds a little more that we don't count.
  function passphraseBits(count, opts) {
    return count * Math.log2(WORDS) + (opts.digit ? Math.log2(10) : 0);
  }

  function strength(bits) {
    if (bits < 28) return { level: 0, label: "Very weak", note: "A computer could try every option almost at once." };
    if (bits < 40) return { level: 1, label: "Weak", note: "Too few possibilities to hold up if a site's password database leaks." };
    if (bits < 60) return { level: 2, label: "Fair", note: "Fine where guesses are limited, like a site that locks you out, but not much more." };
    if (bits < 80) return { level: 3, label: "Strong", note: "Good for most accounts." };
    return { level: 4, label: "Very strong", note: "More than most accounts need. Good for a password manager's main password." };
  }

  var SUP = { "0": "⁰", "1": "¹", "2": "²", "3": "³", "4": "⁴", "5": "⁵", "6": "⁶", "7": "⁷", "8": "⁸", "9": "⁹", "-": "⁻" };
  function sup(n) { return String(n).split("").map(function (c) { return SUP[c] || c; }).join(""); }

  function round(n) {
    return n >= 10 ? Math.round(n).toLocaleString("en-US") : (Math.round(n * 10) / 10).toString();
  }

  // Seconds to plain words: "about 3 hours", "about 4.2 million years".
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
      return "about " + r + " " + name + (r === 1 ? "" : "s");
    }
    var years = v;
    if (years < 1e6) return "about " + round(years) + " year" + (round(years) === "1" ? "" : "s");
    var big = [[1e6, "million"], [1e9, "billion"], [1e12, "trillion"]];
    for (var b = big.length - 1; b >= 0; b--) {
      if (years >= big[b][0] && years < big[b][0] * 1000) return "about " + round(years / big[b][0]) + " " + big[b][1] + " years";
    }
    var exp = Math.floor(Math.log10(years));
    return "about " + (Math.round(years / Math.pow(10, exp) * 10) / 10) + " × 10" + sup(exp) + " years";
  }

  // Average time to find it at `rate` guesses a second: half of all possibilities.
  function averageSeconds(bits, rate) {
    return Math.pow(2, bits - 1) / rate;
  }

  var core = {
    SETS: SETS, LOOK_ALIKES: LOOK_ALIKES, classesFor: classesFor, randomPassword: randomPassword,
    validCount: validCount, log2Big: log2Big, passwordBits: passwordBits, passphrase: passphrase,
    passphraseBits: passphraseBits, strength: strength, duration: duration, averageSeconds: averageSeconds
  };
  if (window.__NOX_TEST__) window.__noxTest = core;

  // ---------- UI ----------
  var $ = function (id) { return document.getElementById(id); };
  var output = $("pg-output");
  if (!output || !T) return;
  var statusEl = $("pg-status"), meter = $("pg-meter"), meterBar = $("pg-meter-bar");
  var bitsEl = $("pg-bits"), noteEl = $("pg-note");
  var modePassword = $("pg-mode-password"), modePhrase = $("pg-mode-passphrase");
  var passwordOpts = $("pg-password-opts"), phraseOpts = $("pg-phrase-opts");
  var lengthEl = $("pg-length"), lengthValue = $("pg-length-value");
  var wordsEl = $("pg-words"), wordsValue = $("pg-words-value");
  var mode = "password";
  var wordList = null;
  var current = "";
  var SEPARATORS = { hyphen: "-", space: " ", period: ".", underscore: "_", none: "" };
  var FAST_RATE = 1e10; // zxcvbn's "offline, fast hash" ballpark: 10 billion guesses a second

  function intValue(el, min, max, fallback) {
    var n = parseInt(el.value, 10);
    if (!isFinite(n)) n = fallback;
    return Math.min(max, Math.max(min, n));
  }

  function show(text, bits) {
    current = text;
    output.textContent = text;
    var s = strength(bits);
    meter.setAttribute("data-level", String(s.level));
    meterBar.style.width = Math.max(4, Math.min(100, bits / 128 * 100)) + "%";
    bitsEl.textContent = s.label + ": about " + Math.floor(bits) + " bits of entropy.";
    noteEl.textContent = s.note + " At 10 billion guesses a second, finding it would take " + duration(averageSeconds(bits, FAST_RATE)) + " on average.";
  }

  function generatePassword() {
    var length = intValue(lengthEl, 8, 64, 20);
    lengthValue.textContent = String(length);
    var classes = classesFor({
      upper: $("pg-upper").checked, lower: $("pg-lower").checked, digits: $("pg-digits").checked,
      symbols: $("pg-symbols").checked, avoidSimilar: $("pg-similar").checked
    });
    if (!classes.length) {
      T.status(statusEl, "Tick at least one kind of character.", "error");
      return;
    }
    var pw = randomPassword(length, classes, T.randomInt);
    show(pw, passwordBits(length, classes));
    T.status(statusEl, "New password ready.", "");
  }

  function phraseOptions() {
    var sep = SEPARATORS.hasOwnProperty($("pg-sep").value) ? SEPARATORS[$("pg-sep").value] : "-";
    return { separator: sep, capitalize: $("pg-cap").checked, digit: $("pg-digit").checked };
  }

  function generatePhrase() {
    var count = intValue(wordsEl, 3, 10, 6);
    wordsValue.textContent = String(count);
    var opts = phraseOptions();
    if (!wordList) {
      T.status(statusEl, "Loading the word list (from this site)…", "");
      T.loadScript(WORDLIST).then(function () {
        var list = window.NoxEffWords;
        if (!list || list.length !== WORDS) throw new Error("bad list");
        wordList = list;
        if (mode === "passphrase") generatePhrase();
      }).catch(function () {
        T.status(statusEl, "The word list couldn't load. Check your connection and try again.", "error");
      });
      return;
    }
    show(passphrase(wordList, count, opts, T.randomInt), passphraseBits(count, opts));
    T.status(statusEl, "New passphrase ready.", "");
  }

  function generate() {
    try {
      if (mode === "password") generatePassword();
      else generatePhrase();
    } catch (err) {
      T.status(statusEl, err.message || "Something went wrong.", "error");
    }
  }

  function setMode(next) {
    mode = next;
    modePassword.setAttribute("aria-pressed", String(next === "password"));
    modePhrase.setAttribute("aria-pressed", String(next === "passphrase"));
    passwordOpts.hidden = next !== "password";
    phraseOpts.hidden = next !== "passphrase";
    generate();
  }

  modePassword.addEventListener("click", function () { setMode("password"); });
  modePhrase.addEventListener("click", function () { setMode("passphrase"); });
  lengthEl.addEventListener("input", generate);
  wordsEl.addEventListener("input", generate);
  ["pg-upper", "pg-lower", "pg-digits", "pg-symbols", "pg-similar", "pg-cap", "pg-digit"].forEach(function (id) {
    $(id).addEventListener("change", generate);
  });
  $("pg-sep").addEventListener("change", generate);
  $("pg-regen").addEventListener("click", generate);
  $("pg-copy").addEventListener("click", function () {
    if (!current) return;
    T.copyText(current, $("pg-copy"));
    T.status(statusEl, "Copied. Paste it where you need it, then save it in your password manager.", "ok");
  });

  setMode("password");
})();
