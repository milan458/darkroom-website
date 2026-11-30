/* Passcode crack-time calculator (/free-tools/passcode-crack-time).
   Plain arithmetic: how many codes a passcode or pattern allows, and how long trying them all takes
   at a chosen guess rate. Counts use BigInt so long codes stay exact. Nothing is sent anywhere, and
   the tool never asks for your actual passcode. */
(function () {
  "use strict";
  var T = window.NoxTools;

  // ---------- Pure logic (no DOM) ----------
  var CLASS_SIZES = { lower: 26, upper: 26, digits: 10, symbols: 33 }; // symbols: printable ASCII punctuation plus space

  // Guess rates in guesses per second.
  var RATES = {
    apple: { rate: 1 / 0.08, label: "about 12.5 a second (80 ms each)" },
    lockout: { rate: 100 / 3600, label: "100 an hour" },
    online: { rate: 10, label: "10 a second" },
    gpu: { rate: 1e10, label: "10 billion a second" }
  };

  var LIMITS = {
    numeric: [1, 64],
    alnum: [1, 64],
    pattern: [6, 25]
  };

  // 25 × 24 × … : ordered choices of k different bolts out of n.
  function orderedChoices(n, k) {
    var out = BigInt(1);
    for (var i = 0; i < k; i++) out *= BigInt(n - i);
    return out;
  }

  function poolSize(classes) {
    var n = 0;
    Object.keys(CLASS_SIZES).forEach(function (k) { if (classes && classes[k]) n += CLASS_SIZES[k]; });
    return n;
  }

  // Number of possible codes, as a BigInt.
  function combinations(type, length, classes) {
    switch (type) {
      case "pin4": return BigInt(10000);
      case "pin6": return BigInt(1000000);
      case "numeric": return BigInt(10) ** BigInt(length);
      case "alnum": return BigInt(poolSize(classes)) ** BigInt(length);
      case "pattern": return orderedChoices(25, length); // upper limit: not every sequence can be drawn
      default: throw new Error("Unknown passcode type");
    }
  }

  // Seconds to try every code at `rate` guesses a second. Number is fine here: even 95^64 (about
  // 10^126) is far inside a double's range, and the time only needs 2 significant figures.
  function worstSeconds(combos, rate) {
    return Number(combos) / rate;
  }

  // On average a random code is found after trying half of them: (N + 1) / 2 guesses.
  function averageSeconds(combos, rate) {
    return (Number(combos) + 1) / 2 / rate;
  }

  // Chance that `tries` different guesses include a randomly chosen code, as a fraction.
  function chance(tries, combos) {
    var n = Number(combos);
    return Math.min(1, tries / n);
  }

  function groupDigits(big) {
    return big.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  }

  var SUP = { "0": "⁰", "1": "¹", "2": "²", "3": "³", "4": "⁴", "5": "⁵", "6": "⁶", "7": "⁷", "8": "⁸", "9": "⁹", "-": "⁻" };
  function sup(n) { return String(n).split("").map(function (c) { return SUP[c] || c; }).join(""); }

  function scientific(x) {
    var exp = Math.floor(Math.log10(x));
    var mant = Math.round(x / Math.pow(10, exp) * 10) / 10;
    if (mant >= 10) { mant = 1; exp++; }
    return mant + " × 10" + sup(exp);
  }

  // Exact count for small numbers, "about 1.2 × 10³⁰ (31 digits)" for very long ones.
  function formatCount(big) {
    var s = big.toString();
    if (s.length <= 30) return groupDigits(big);
    return "about " + scientific(Number(big)) + " (" + s.length + " digits)";
  }

  function round(n) {
    return n >= 10 ? Math.round(n).toLocaleString("en-US") : (Math.round(n * 10) / 10).toString();
  }

  var YEAR = 365.25 * 86400;
  function duration(seconds) {
    if (!isFinite(seconds)) return "longer than we can count";
    if (seconds < 1) return "less than a second";
    if (seconds < 60) return plural(Math.round(seconds), "second");
    if (seconds < 3600) return plural(Math.round(seconds / 60), "minute");
    if (seconds < 86400) return plural(Math.round(seconds / 3600), "hour");
    if (seconds < YEAR) return plural(Math.round(seconds / 86400), "day");
    var years = seconds / YEAR;
    if (years < 1e6) return round(years) + " year" + (round(years) === "1" ? "" : "s");
    var big = [[1e6, "million"], [1e9, "billion"], [1e12, "trillion"]];
    for (var b = big.length - 1; b >= 0; b--) {
      if (years >= big[b][0] && years < big[b][0] * 1000) return round(years / big[b][0]) + " " + big[b][1] + " years";
    }
    return scientific(years) + " years";
  }
  function plural(n, unit) { return n + " " + unit + (n === 1 ? "" : "s"); }

  function percent(fraction) {
    if (fraction >= 1) return "100%";
    var p = fraction * 100;
    if (p >= 1) return (Math.round(p * 10) / 10) + "%";
    if (p >= 0.0001) return parseFloat(p.toPrecision(2)) + "%";
    return "1 in " + (1 / fraction >= 1e12 ? scientific(1 / fraction) : Math.round(1 / fraction).toLocaleString("en-US"));
  }

  function rateText(rate) {
    if (rate >= 1) {
      var words = [[1e12, "trillion"], [1e9, "billion"], [1e6, "million"]];
      for (var w = 0; w < words.length; w++) {
        if (rate >= words[w][0] && rate < words[w][0] * 1000) return parseFloat((rate / words[w][0]).toPrecision(3)) + " " + words[w][1] + " guesses a second";
      }
      return (rate >= 1e15 ? scientific(rate) : parseFloat(rate.toPrecision(4)).toLocaleString("en-US")) + " guesses a second";
    }
    var perHour = rate * 3600;
    return parseFloat(perHour.toPrecision(4)).toLocaleString("en-US") + " guesses an hour";
  }

  var core = {
    CLASS_SIZES: CLASS_SIZES, RATES: RATES, LIMITS: LIMITS, orderedChoices: orderedChoices, poolSize: poolSize,
    combinations: combinations, worstSeconds: worstSeconds, averageSeconds: averageSeconds, chance: chance,
    groupDigits: groupDigits, formatCount: formatCount, duration: duration, percent: percent, rateText: rateText
  };
  if (window.__NOX_TEST__) window.__noxTest = core;

  // ---------- UI ----------
  var $ = function (id) { return document.getElementById(id); };
  var typeEl = $("pc-type");
  if (!typeEl || !T) return;
  var lengthField = $("pc-length-field"), lengthEl = $("pc-length"), lengthLabel = $("pc-length-label"), lengthHelp = $("pc-length-help");
  var classesField = $("pc-classes"), rateEl = $("pc-rate"), customField = $("pc-custom-field"), customEl = $("pc-custom");
  var statusEl = $("pc-status"), resultsEl = $("pc-results"), noteEl = $("pc-note");

  var LENGTH_TEXT = {
    numeric: ["Number of digits", "1 to 64 digits."],
    alnum: ["Number of characters", "1 to 64 characters."],
    pattern: ["Bolts in the pattern", "6 to 25 bolts on a 5 × 5 plate."]
  };
  var DEFAULT_LENGTH = { numeric: 8, alnum: 8, pattern: 6 };
  var lastType = "";

  var NOTES = {
    apple: "80 milliseconds is Apple's figure for one passcode attempt on the device's own hardware. At the Lock Screen, escalating delays and the 10-attempt limit stop an attacker long before this speed matters.",
    lockout: "An illustrative online attack on a service that limits sign-in attempts, using zxcvbn's assumption of 100 guesses an hour.",
    online: "An illustrative online attack on a service with no limit on attempts, using zxcvbn's assumption of 10 guesses a second.",
    gpu: "An illustrative offline attack on a leaked copy protected by a fast hash, using zxcvbn's ballpark of 10 billion guesses a second. Apple says iPhone passcode guesses have to be made on the device itself, because the passcode is tied to a key in its hardware.",
    custom: "Your own guess rate."
  };

  function intValue(el, min, max, fallback) {
    var n = parseInt(el.value, 10);
    if (!isFinite(n)) n = fallback;
    return Math.min(max, Math.max(min, n));
  }

  function row(label, value) {
    var div = document.createElement("div");
    var dt = document.createElement("dt");
    var dd = document.createElement("dd");
    dt.textContent = label;
    dd.textContent = value;
    div.appendChild(dt);
    div.appendChild(dd);
    resultsEl.appendChild(div);
  }

  function update() {
    var type = typeEl.value || "pin6";
    var needsLength = LIMITS.hasOwnProperty(type);
    lengthField.hidden = !needsLength;
    classesField.hidden = type !== "alnum";
    customField.hidden = rateEl.value !== "custom";
    var length = 0;
    if (needsLength) {
      var lim = LIMITS[type];
      if (type !== lastType) lengthEl.value = String(DEFAULT_LENGTH[type]);
      lengthEl.setAttribute("min", String(lim[0]));
      lengthEl.setAttribute("max", String(lim[1]));
      lengthLabel.textContent = LENGTH_TEXT[type][0];
      lengthHelp.textContent = LENGTH_TEXT[type][1];
      length = intValue(lengthEl, lim[0], lim[1], DEFAULT_LENGTH[type]);
    }
    lastType = type;

    var classes = {
      lower: $("pc-lower").checked, upper: $("pc-upper").checked,
      digits: $("pc-digits").checked, symbols: $("pc-symbols").checked
    };
    if (type === "alnum" && !poolSize(classes)) {
      T.status(statusEl, "Tick at least one kind of character.", "error");
      return;
    }

    var rate;
    if (rateEl.value === "custom") {
      rate = parseFloat(customEl.value);
      if (!(rate > 0) || !isFinite(rate)) {
        T.status(statusEl, "Enter a guess rate above 0 guesses a second.", "error");
        return;
      }
    } else {
      rate = (RATES[rateEl.value] || RATES.apple).rate;
    }
    T.status(statusEl, "");

    var combos = combinations(type, length, classes);
    if (resultsEl.replaceChildren) resultsEl.replaceChildren();
    else resultsEl.innerHTML = "";
    row(type === "pattern" ? "Possible patterns (upper limit)" : "Possible codes", formatCount(combos));
    if (type === "alnum") row("Characters to choose from", String(poolSize(classes)));
    row("Guess rate", rateText(rate));
    row("Time to try them all", duration(worstSeconds(combos, rate)));
    row("Average time to find it", duration(averageSeconds(combos, rate)));
    row("Chance 10 guesses hit a random code", percent(chance(10, combos)));
    noteEl.textContent = NOTES[rateEl.value] || NOTES.apple;
  }

  ["change", "input"].forEach(function (ev) {
    typeEl.addEventListener(ev, update);
    lengthEl.addEventListener(ev, update);
    rateEl.addEventListener(ev, update);
    customEl.addEventListener(ev, update);
  });
  ["pc-lower", "pc-upper", "pc-digits", "pc-symbols"].forEach(function (id) {
    $(id).addEventListener("change", update);
  });

  update();
})();
