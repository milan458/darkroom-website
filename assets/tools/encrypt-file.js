/* File encryptor (/free-tools/encrypt-file).
   Encrypts any file with a password, and decrypts it again, using only the browser's Web Crypto API.
   The file is read locally and never sent anywhere: no fetch, no XHR, no uploads.

   Encrypted file format (version 1), "<original name>.nox":

     offset  size  field
     0       4     magic "NOXF" (ASCII 4E 4F 58 46)
     4       1     version, 0x01
     5       4     PBKDF2 iterations, unsigned big-endian (600,000 when this page encrypts)
     9       16    salt, random (crypto.getRandomValues)
     25      12    iv / nonce, random (crypto.getRandomValues)
     37      rest  AES-256-GCM ciphertext, with the 16-byte tag at the end

   The plaintext that is encrypted is:
     [4 bytes: name length N, unsigned big-endian][N bytes: original file name, UTF-8][file bytes]

   Key = PBKDF2-HMAC-SHA256(password as UTF-8, salt, iterations, 32 bytes). No additional data.
   GCM is single-shot here, so the whole file is held in memory: hence the size limit. */
(function () {
  "use strict";
  var T = window.NoxTools;
  var MAGIC = [0x4E, 0x4F, 0x58, 0x46]; // "NOXF"
  var VERSION = 1;
  var ITERATIONS = 600000; // OWASP Password Storage Cheat Sheet, PBKDF2-HMAC-SHA256
  var SALT_LEN = 16, IV_LEN = 12, TAG_LEN = 16;
  var HEADER_LEN = 4 + 1 + 4 + SALT_LEN + IV_LEN; // 37
  var MIN_ITER = 1000, MAX_ITER = 10000000;
  var MAX = 250 * 1024 * 1024;
  var MAX_NAME = 1024;

  function friendly(message) {
    var e = new Error(message);
    e.friendly = true;
    return e;
  }

  function isNox(bytes) {
    if (bytes.length < 4) return false;
    for (var i = 0; i < 4; i++) if (bytes[i] !== MAGIC[i]) return false;
    return true;
  }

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

  // fileBytes: Uint8Array. Resolves to [header, ciphertext]: the two parts of the .nox file, kept
  // apart so the page doesn't need one more full-size copy to join them (the Blob joins them).
  function encryptParts(fileBytes, name, password, onStep, iterations) {
    iterations = iterations || ITERATIONS;
    onStep = onStep || function () {};
    var nameBytes = new TextEncoder().encode(name || "");
    if (nameBytes.length > MAX_NAME) nameBytes = nameBytes.slice(0, MAX_NAME);
    var salt = crypto.getRandomValues(new Uint8Array(SALT_LEN));
    var iv = crypto.getRandomValues(new Uint8Array(IV_LEN));
    onStep("key");
    return deriveKey(password, salt, iterations, "encrypt").then(function (key) {
      onStep("encrypt");
      var plain = new Uint8Array(4 + nameBytes.length + fileBytes.length);
      new DataView(plain.buffer).setUint32(0, nameBytes.length, false);
      plain.set(nameBytes, 4);
      plain.set(fileBytes, 4 + nameBytes.length);
      return crypto.subtle.encrypt({ name: "AES-GCM", iv: iv }, key, plain);
    }).then(function (ct) {
      var header = new Uint8Array(HEADER_LEN);
      header.set(MAGIC, 0);
      header[4] = VERSION;
      new DataView(header.buffer).setUint32(5, iterations, false);
      header.set(salt, 9);
      header.set(iv, 9 + SALT_LEN);
      return [header, new Uint8Array(ct)];
    });
  }

  // The whole .nox file as one Uint8Array (used by the tests).
  function encryptBytes(fileBytes, name, password, onStep, iterations) {
    return encryptParts(fileBytes, name, password, onStep, iterations).then(function (parts) {
      var out = new Uint8Array(parts[0].length + parts[1].length);
      out.set(parts[0], 0);
      out.set(parts[1], parts[0].length);
      return out;
    });
  }

  // headOnly: check just the first HEADER_LEN bytes (when a file is chosen), not the minimum length.
  function parseHeader(bytes, headOnly) {
    if (!isNox(bytes)) throw friendly("This isn't a file encrypted with this tool. Encrypted files start with the letters NOXF and usually end in .nox.");
    if (bytes.length < (headOnly ? HEADER_LEN : HEADER_LEN + TAG_LEN + 4)) throw friendly("This .nox file is too short. It may not have downloaded or copied completely.");
    if (bytes[4] !== VERSION) throw friendly("This .nox file is version " + bytes[4] + ", which this tool can't read. Reload the page and try again.");
    var view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    var iterations = view.getUint32(5, false);
    if (iterations < MIN_ITER || iterations > MAX_ITER) throw friendly("This .nox file is damaged (its settings are out of range).");
    return {
      version: bytes[4],
      iterations: iterations,
      salt: bytes.slice(9, 9 + SALT_LEN),
      iv: bytes.slice(9 + SALT_LEN, HEADER_LEN),
      ciphertext: bytes.subarray(HEADER_LEN)
    };
  }

  function safeName(name) {
    var clean = String(name || "").replace(/[\u0000-\u001f\u007f\\/:*?"<>|]/g, "_").replace(/^[\s.]+|[\s.]+$/g, "");
    return clean.slice(0, 255) || "decrypted-file";
  }

  // Returns { name, bytes } for the original file.
  function decryptBytes(noxBytes, password, onStep) {
    onStep = onStep || function () {};
    var h;
    try { h = parseHeader(noxBytes); } catch (e) { return Promise.reject(e); }
    onStep("key");
    return deriveKey(password, h.salt, h.iterations, "decrypt").then(function (key) {
      onStep("decrypt");
      return crypto.subtle.decrypt({ name: "AES-GCM", iv: h.iv }, key, h.ciphertext);
    }).then(function (plainBuf) {
      var plain = new Uint8Array(plainBuf);
      var n = new DataView(plainBuf).getUint32(0, false);
      if (n > MAX_NAME || 4 + n > plain.length) throw friendly("The file decrypted, but its contents aren't laid out as expected.");
      var name;
      try { name = new TextDecoder("utf-8", { fatal: true }).decode(plain.subarray(4, 4 + n)); } catch (e) { name = ""; }
      return { name: safeName(name), bytes: plain.subarray(4 + n) };
    }, function () {
      throw friendly("Couldn't decrypt. Either the password is wrong, or the file was changed or cut short. Passwords are case-sensitive.");
    });
  }

  function randomName() {
    var b = crypto.getRandomValues(new Uint8Array(6));
    return Array.prototype.map.call(b, function (x) { return (x < 16 ? "0" : "") + x.toString(16); }).join("") + ".nox";
  }

  if (window.__NOX_TEST__) {
    window.__noxTest = { encryptBytes: encryptBytes, decryptBytes: decryptBytes, parseHeader: parseHeader, safeName: safeName, randomName: randomName, MAX: MAX, ITERATIONS: ITERATIONS };
  }

  // ---------- UI ----------
  var $ = function (id) { return document.getElementById(id); };
  var modeEnc = $("ef-mode-enc"), modeDec = $("ef-mode-dec");
  var zone = $("ef-drop"), zoneTitle = $("ef-drop-title"), zoneHint = $("ef-drop-hint"), fileInput = $("ef-file");
  var chosenBox = $("ef-chosen"), chosenName = $("ef-chosen-name"), chosenMeta = $("ef-chosen-meta");
  var password = $("ef-password"), passwordLabel = $("ef-password-label"), repeat = $("ef-repeat"), repeatField = $("ef-repeat-field"), show = $("ef-show");
  var randomBox = $("ef-random-field"), random = $("ef-random");
  var run = $("ef-run"), statusEl = $("ef-status");
  var result = $("ef-result"), resultName = $("ef-result-name"), resultMeta = $("ef-result-meta"), note = $("ef-note");
  var download = $("ef-download"), again = $("ef-again");
  var steps = document.querySelectorAll(".tool-steps li");
  var mode = "encrypt", chosen = null, output = null, busy = false;

  function step(n) {
    Array.prototype.forEach.call(steps, function (li) {
      if (li.getAttribute("data-step") === String(n)) li.setAttribute("aria-current", "step");
      else li.removeAttribute("aria-current");
    });
  }

  function syncShow() {
    var type = show.checked ? "text" : "password";
    password.type = type;
    repeat.type = type;
    repeatField.hidden = mode !== "encrypt" || show.checked;
  }

  function resetOutput() {
    output = null;
    result.hidden = true;
  }

  function setMode(next) {
    mode = next;
    modeEnc.setAttribute("aria-pressed", String(mode === "encrypt"));
    modeDec.setAttribute("aria-pressed", String(mode === "decrypt"));
    zoneTitle.textContent = mode === "encrypt" ? "Choose a file or drop it here" : "Choose a .nox file or drop it here";
    zoneHint.textContent = mode === "encrypt" ? "Any type of file, up to 250 MB." : "A file this tool encrypted, ending in .nox.";
    passwordLabel.textContent = mode === "encrypt" ? "Password" : "Password it was encrypted with";
    randomBox.hidden = mode !== "encrypt";
    run.textContent = mode === "encrypt" ? "Encrypt file" : "Decrypt file";
    chosen = null;
    chosenBox.hidden = true;
    repeat.value = "";
    resetOutput();
    T.status(statusEl, "");
    syncShow();
    step(1);
  }

  function choose(files) {
    var file = files[0];
    if (!file) return;
    resetOutput();
    chosen = null;
    chosenBox.hidden = true;
    if (file.size > MAX + (mode === "decrypt" ? HEADER_LEN + TAG_LEN + 4 + MAX_NAME : 0)) {
      T.status(statusEl, "That file is " + T.bytes(file.size) + ". This tool handles files up to 250 MB, because the browser has to hold the whole file in memory.", "error");
      return;
    }
    T.readAsArrayBuffer(file.slice(0, HEADER_LEN)).then(function (buf) {
      var head = new Uint8Array(buf);
      if (mode === "decrypt") parseHeader(head, true);
      chosen = file;
      chosenName.textContent = file.name;
      chosenMeta.textContent = T.bytes(file.size);
      chosenBox.hidden = false;
      step(2);
      if (mode === "encrypt" && isNox(head)) {
        T.status(statusEl, "This file looks like it's already encrypted with this tool. To unlock it, choose Decrypt.", "");
      } else {
        T.status(statusEl, mode === "encrypt" ? "Now choose a password." : "Now type the password.");
      }
    }).catch(function (err) {
      T.status(statusEl, err && err.friendly ? err.message : "Couldn't read that file.", "error");
    });
  }

  function stepMessage(s) {
    if (s === "key") T.status(statusEl, "Turning the password into a key (600,000 rounds of PBKDF2)…");
    if (s === "encrypt") T.status(statusEl, "Encrypting " + T.bytes(chosen.size) + "…");
    if (s === "decrypt") T.status(statusEl, "Decrypting " + T.bytes(chosen.size) + "…");
  }

  function go() {
    if (busy) return;
    var pw = password.value;
    if (!chosen) return T.status(statusEl, mode === "encrypt" ? "Choose a file to encrypt first." : "Choose the .nox file first.", "error");
    if (!pw) return T.status(statusEl, mode === "encrypt" ? "Choose a password. It's the only key to the file." : "Type the password the file was encrypted with.", "error");
    if (mode === "encrypt" && !show.checked && pw !== repeat.value) return T.status(statusEl, "The two passwords don't match. Type them again.", "error");
    busy = true;
    run.disabled = true;
    resetOutput();
    var file = chosen, started = Date.now();
    T.status(statusEl, "Reading " + file.name + "…");
    T.readAsArrayBuffer(file).then(function (buf) {
      var bytes = new Uint8Array(buf);
      if (mode === "encrypt") {
        return encryptParts(bytes, file.name, pw, stepMessage).then(function (parts) {
          var name = random.checked ? randomName() : file.name + ".nox";
          output = { blob: new Blob(parts, { type: "application/octet-stream" }), name: name };
          resultName.textContent = name;
          resultMeta.textContent = T.bytes(output.blob.size) + " · encrypted in " + ((Date.now() - started) / 1000).toFixed(1) + " s";
          note.textContent = (Array.from(pw).length < 12 ? "Your password is short. Anyone with the file can try guesses on their own computer, so a longer one (four or more random words) is much safer. " : "") +
            "Send the password a different way from the file. To open it, choose Decrypt on this page.";
          T.status(statusEl, "Encrypted. Download the .nox file below.", "ok");
        });
      }
      return decryptBytes(bytes, pw, stepMessage).then(function (res) {
        output = { blob: new Blob([res.bytes], { type: "application/octet-stream" }), name: res.name };
        resultName.textContent = res.name;
        resultMeta.textContent = T.bytes(res.bytes.length) + " · decrypted in " + ((Date.now() - started) / 1000).toFixed(1) + " s";
        note.textContent = "This is the original file with its original name. It isn't saved anywhere until you download it.";
        T.status(statusEl, "Decrypted. Download the original file below.", "ok");
      });
    }).then(function () {
      result.hidden = false;
      step(3);
    }).catch(function (err) {
      var msg = err && err.friendly ? err.message
        : err && err.name === "NotReadableError" ? "The browser couldn't read that file. Choose it again."
        : "Something went wrong, probably because the browser ran out of memory. Try a smaller file, or a computer instead of a phone.";
      T.status(statusEl, msg, "error");
    }).then(function () {
      busy = false;
      run.disabled = false;
    });
  }

  T.dropZone(zone, choose);
  modeEnc.addEventListener("click", function () { if (mode !== "encrypt") setMode("encrypt"); });
  modeDec.addEventListener("click", function () { if (mode !== "decrypt") setMode("decrypt"); });
  show.addEventListener("change", syncShow);
  run.addEventListener("click", go);
  download.addEventListener("click", function () {
    if (!output) return;
    T.download(output.blob, output.name);
    T.status(statusEl, mode === "encrypt" ? "Saved " + output.name + ". Send the password separately." : "Saved " + output.name + ".", "ok");
  });
  again.addEventListener("click", function () {
    resetOutput();
    chosen = null;
    chosenBox.hidden = true;
    T.status(statusEl, "");
    step(1);
    fileInput.click();
  });
  setMode("encrypt");
})();
