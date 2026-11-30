/* Text encryptor (/free-tools/encrypt-text).
   Encrypts and decrypts a text message with a password, using only the browser's Web Crypto API.
   Nothing is sent anywhere: no fetch, no XHR, no uploads.

   Format of the encrypted text (version 1):

     "NOX1." + base64( version | iterations | salt | iv | ciphertext+tag )

     version     1 byte                 0x01
     iterations  4 bytes, big-endian    PBKDF2 rounds (600,000 when this page encrypts)
     salt        16 bytes               random, from crypto.getRandomValues
     iv          12 bytes               random, from crypto.getRandomValues
     ciphertext  rest                   AES-256-GCM of the UTF-8 message, with the 16-byte tag at the end

   base64 is the standard alphabet (A-Z a-z 0-9 + /) with "=" padding.
   Key = PBKDF2-HMAC-SHA256(password as UTF-8, salt, iterations, 32 bytes). No additional data.
   Changing the version, iterations, salt or iv changes the key or nonce, so GCM rejects it. */
(function () {
  "use strict";
  var T = window.NoxTools;
  var PREFIX = "NOX1.";
  var VERSION = 1;
  var ITERATIONS = 600000; // OWASP Password Storage Cheat Sheet, PBKDF2-HMAC-SHA256
  var SALT_LEN = 16, IV_LEN = 12, TAG_LEN = 16, HEADER_LEN = 1 + 4 + SALT_LEN + IV_LEN;
  var MIN_ITER = 1000, MAX_ITER = 10000000;

  // ---------- base64 (standard alphabet, padded) ----------
  var B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
  var B64_INDEX = {};
  for (var b = 0; b < 64; b++) B64_INDEX[B64.charAt(b)] = b;

  function b64encode(bytes) {
    var out = [], i = 0, n = bytes.length;
    for (; i + 2 < n; i += 3) {
      var v = (bytes[i] << 16) | (bytes[i + 1] << 8) | bytes[i + 2];
      out.push(B64.charAt(v >> 18), B64.charAt((v >> 12) & 63), B64.charAt((v >> 6) & 63), B64.charAt(v & 63));
    }
    if (n - i === 1) {
      var v1 = bytes[i] << 16;
      out.push(B64.charAt(v1 >> 18), B64.charAt((v1 >> 12) & 63), "==");
    } else if (n - i === 2) {
      var v2 = (bytes[i] << 16) | (bytes[i + 1] << 8);
      out.push(B64.charAt(v2 >> 18), B64.charAt((v2 >> 12) & 63), B64.charAt((v2 >> 6) & 63), "=");
    }
    return out.join("");
  }

  // Accepts the URL-safe alphabet too, and missing padding. Throws on anything else.
  function b64decode(text) {
    var s = text.replace(/-/g, "+").replace(/_/g, "/").replace(/=+$/, "");
    if (s.length % 4 === 1) throw new Error("bad length");
    var out = new Uint8Array(Math.floor(s.length * 3 / 4));
    var o = 0, acc = 0, bits = 0;
    for (var i = 0; i < s.length; i++) {
      var d = B64_INDEX[s.charAt(i)];
      if (d === undefined) throw new Error("bad character");
      acc = (acc << 6) | d;
      bits += 6;
      if (bits >= 8) {
        bits -= 8;
        out[o++] = (acc >> bits) & 0xFF;
      }
    }
    return out.subarray(0, o);
  }

  // ---------- packing ----------
  function pack(iterations, salt, iv, ciphertext) {
    var bytes = new Uint8Array(HEADER_LEN + ciphertext.length);
    bytes[0] = VERSION;
    new DataView(bytes.buffer).setUint32(1, iterations, false);
    bytes.set(salt, 5);
    bytes.set(iv, 5 + SALT_LEN);
    bytes.set(ciphertext, HEADER_LEN);
    return PREFIX + b64encode(bytes);
  }

  function friendly(message) {
    var e = new Error(message);
    e.friendly = true;
    return e;
  }

  function unpack(text) {
    var s = String(text).replace(/\s+/g, "");
    if (!s) throw friendly("Paste the encrypted text first.");
    if (s.indexOf(PREFIX) !== 0) {
      if (/^NOX\d+\./.test(s)) throw friendly("This text was made by a newer version of this tool. Reload the page and try again.");
      throw friendly("This doesn't look like text from this tool. It should start with NOX1.");
    }
    var bytes;
    try { bytes = b64decode(s.slice(PREFIX.length)); } catch (e) {
      throw friendly("The encrypted text has characters that don't belong in it. Copy it again, from NOX1. to the end.");
    }
    if (bytes.length < HEADER_LEN + TAG_LEN) throw friendly("The encrypted text is too short. Part of it may be missing.");
    if (bytes[0] !== VERSION) throw friendly("The encrypted text says it's version " + bytes[0] + ", which this tool can't read.");
    var iterations = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint32(1, false);
    if (iterations < MIN_ITER || iterations > MAX_ITER) throw friendly("The encrypted text is damaged (its settings are out of range).");
    return {
      version: bytes[0],
      iterations: iterations,
      salt: bytes.slice(5, 5 + SALT_LEN),
      iv: bytes.slice(5 + SALT_LEN, HEADER_LEN),
      ciphertext: bytes.slice(HEADER_LEN)
    };
  }

  // ---------- crypto ----------
  function deriveKey(password, salt, iterations, usage) {
    var subtle = crypto.subtle;
    return subtle.importKey("raw", new TextEncoder().encode(password), "PBKDF2", false, ["deriveKey"]).then(function (base) {
      return subtle.deriveKey(
        { name: "PBKDF2", salt: salt, iterations: iterations, hash: "SHA-256" },
        base,
        { name: "AES-GCM", length: 256 },
        false,
        [usage]
      );
    });
  }

  function encryptText(message, password, iterations) {
    iterations = iterations || ITERATIONS;
    var salt = crypto.getRandomValues(new Uint8Array(SALT_LEN));
    var iv = crypto.getRandomValues(new Uint8Array(IV_LEN));
    return deriveKey(password, salt, iterations, "encrypt").then(function (key) {
      return crypto.subtle.encrypt({ name: "AES-GCM", iv: iv }, key, new TextEncoder().encode(message));
    }).then(function (ct) {
      return pack(iterations, salt, iv, new Uint8Array(ct));
    });
  }

  function decryptText(text, password) {
    var p;
    try { p = unpack(text); } catch (e) { return Promise.reject(e); }
    return deriveKey(password, p.salt, p.iterations, "decrypt").then(function (key) {
      return crypto.subtle.decrypt({ name: "AES-GCM", iv: p.iv }, key, p.ciphertext);
    }).then(function (plain) {
      return new TextDecoder("utf-8", { fatal: true }).decode(plain);
    }, function () {
      throw friendly("Couldn't decrypt. Either the password is wrong, or the text was changed or cut off. Passwords are case-sensitive; check you copied everything from NOX1. to the end.");
    });
  }

  if (window.__NOX_TEST__) {
    window.__noxTest = { pack: pack, unpack: unpack, b64encode: b64encode, b64decode: b64decode, encryptText: encryptText, decryptText: decryptText, ITERATIONS: ITERATIONS };
  }

  // ---------- UI ----------
  var $ = function (id) { return document.getElementById(id); };
  var modeEnc = $("et-mode-enc"), modeDec = $("et-mode-dec");
  var input = $("et-input"), inputLabel = $("et-input-label"), inputCount = $("et-input-count");
  var password = $("et-password"), repeat = $("et-repeat"), repeatField = $("et-repeat-field"), show = $("et-show");
  var run = $("et-run"), statusEl = $("et-status");
  var result = $("et-result"), output = $("et-output"), outputLabel = $("et-output-label"), outputCount = $("et-output-count");
  var copy = $("et-copy"), clear = $("et-clear"), note = $("et-note");
  var mode = "encrypt", busy = false;
  var HINT = "This looks like text that's already encrypted. To unlock it, choose Decrypt.";

  function count(text) {
    var chars = Array.from(text).length;
    var bytes = new TextEncoder().encode(text).length;
    return chars.toLocaleString("en-US") + (chars === 1 ? " character" : " characters") +
      (bytes !== chars ? " · " + bytes.toLocaleString("en-US") + " bytes" : "");
  }

  function updateCount() {
    inputCount.textContent = count(input.value);
    var looksEncrypted = mode === "encrypt" && /^\s*NOX1\./.test(input.value);
    if (looksEncrypted) T.status(statusEl, HINT, "");
    else if (statusEl.textContent === HINT) T.status(statusEl, "");
  }

  function syncShow() {
    var type = show.checked ? "text" : "password";
    password.type = type;
    repeat.type = type;
    repeatField.hidden = mode !== "encrypt" || show.checked;
  }

  function setMode(next) {
    mode = next;
    modeEnc.setAttribute("aria-pressed", String(mode === "encrypt"));
    modeDec.setAttribute("aria-pressed", String(mode === "decrypt"));
    inputLabel.textContent = mode === "encrypt" ? "Message to encrypt" : "Encrypted text (starts with NOX1.)";
    input.classList.toggle("is-mono", mode === "decrypt");
    input.placeholder = mode === "encrypt" ? "Type or paste the message" : "NOX1.…";
    run.textContent = mode === "encrypt" ? "Encrypt" : "Decrypt";
    repeat.value = "";
    result.hidden = true;
    output.value = "";
    T.status(statusEl, "");
    syncShow();
    updateCount();
  }

  function finish(text, label, help) {
    output.value = text;
    outputLabel.textContent = label;
    output.classList.toggle("is-mono", mode === "encrypt");
    outputCount.textContent = count(text);
    note.textContent = help;
    result.hidden = false;
  }

  function go() {
    if (busy) return;
    var pw = password.value;
    if (mode === "encrypt") {
      if (!input.value) return T.status(statusEl, "Type or paste a message to encrypt.", "error");
      if (!pw) return T.status(statusEl, "Choose a password. It's the only key to the message.", "error");
      if (!show.checked && pw !== repeat.value) return T.status(statusEl, "The two passwords don't match. Type them again.", "error");
    } else {
      if (!input.value.trim()) return T.status(statusEl, "Paste the encrypted text first.", "error");
      if (!pw) return T.status(statusEl, "Type the password the message was encrypted with.", "error");
    }
    busy = true;
    run.disabled = true;
    result.hidden = true;
    T.status(statusEl, "Turning the password into a key (600,000 rounds of PBKDF2)…");
    var job = mode === "encrypt" ? encryptText(input.value, pw) : decryptText(input.value, pw);
    job.then(function (text) {
      if (mode === "encrypt") {
        var short = Array.from(pw).length < 12;
        finish(text, "Encrypted text", (short ? "Your password is short. Anyone who gets this text can try guesses on their own computer, so a longer one (four or more random words) is much safer. " : "") +
          "Send the password a different way from the text, for example by phone if the text goes by email.");
        T.status(statusEl, "Encrypted. Copy the text below; it can only be opened with the password.", "ok");
      } else {
        finish(text, "Decrypted message", "This is the original message. It isn't saved anywhere; closing the tab clears it.");
        T.status(statusEl, "Decrypted.", "ok");
      }
    }).catch(function (err) {
      T.status(statusEl, err && err.friendly ? err.message : "Something went wrong. This browser may not support the Web Crypto API.", "error");
    }).then(function () {
      busy = false;
      run.disabled = false;
    });
  }

  modeEnc.addEventListener("click", function () { if (mode !== "encrypt") setMode("encrypt"); });
  modeDec.addEventListener("click", function () { if (mode !== "decrypt") setMode("decrypt"); });
  input.addEventListener("input", updateCount);
  show.addEventListener("change", syncShow);
  run.addEventListener("click", go);
  copy.addEventListener("click", function () { T.copyText(output.value, copy); });
  clear.addEventListener("click", function () {
    input.value = "";
    password.value = "";
    repeat.value = "";
    output.value = "";
    result.hidden = true;
    T.status(statusEl, "");
    updateCount();
  });
  setMode("encrypt");
})();
