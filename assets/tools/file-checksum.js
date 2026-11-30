/* File checksum calculator (/free-tools/file-checksum).
   Works out SHA-256, SHA-1, SHA-384 and SHA-512 with the browser's Web Crypto API
   (crypto.subtle.digest), and MD5 with the small implementation below (RFC 1321), which Web Crypto
   doesn't offer. The file is read locally and never sent anywhere: no fetch, no XHR, no uploads. */
(function () {
  "use strict";
  var T = window.NoxTools;
  var MAX = 1024 * 1024 * 1024; // 1 GB: crypto.subtle.digest needs the whole file in memory

  // ---------- MD5 (RFC 1321), incremental ----------
  var MD5_S = [7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22,
    5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20,
    4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23,
    6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21];
  var MD5_K = new Int32Array(64);
  for (var k = 0; k < 64; k++) MD5_K[k] = Math.floor(Math.abs(Math.sin(k + 1)) * 4294967296) | 0;

  function Md5() {
    this.h = new Int32Array([0x67452301, 0xefcdab89 | 0, 0x98badcfe | 0, 0x10325476]);
    this.buf = new Uint8Array(64);
    this.bufLen = 0;
    this.total = 0;
    this.m = new Int32Array(16);
  }

  Md5.prototype.block = function (src, off) {
    var m = this.m, h = this.h, i;
    for (i = 0; i < 16; i++) {
      var p = off + i * 4;
      m[i] = src[p] | (src[p + 1] << 8) | (src[p + 2] << 16) | (src[p + 3] << 24);
    }
    var a = h[0], b = h[1], c = h[2], d = h[3], f, g, t;
    for (i = 0; i < 64; i++) {
      if (i < 16) { f = (b & c) | (~b & d); g = i; }
      else if (i < 32) { f = (d & b) | (~d & c); g = (5 * i + 1) & 15; }
      else if (i < 48) { f = b ^ c ^ d; g = (3 * i + 5) & 15; }
      else { f = c ^ (b | ~d); g = (7 * i) & 15; }
      t = (a + f + MD5_K[i] + m[g]) | 0;
      a = d; d = c; c = b;
      b = (b + ((t << MD5_S[i]) | (t >>> (32 - MD5_S[i])))) | 0;
    }
    h[0] = (h[0] + a) | 0; h[1] = (h[1] + b) | 0; h[2] = (h[2] + c) | 0; h[3] = (h[3] + d) | 0;
  };

  Md5.prototype.update = function (bytes) {
    var i = 0, n = bytes.length;
    this.total += n;
    if (this.bufLen) {
      var take = Math.min(64 - this.bufLen, n);
      this.buf.set(bytes.subarray(0, take), this.bufLen);
      this.bufLen += take;
      i = take;
      if (this.bufLen < 64) return this;
      this.block(this.buf, 0);
      this.bufLen = 0;
    }
    for (; i + 64 <= n; i += 64) this.block(bytes, i);
    if (i < n) { this.buf.set(bytes.subarray(i), 0); this.bufLen = n - i; }
    return this;
  };

  Md5.prototype.hex = function () {
    var len = this.total;
    var tail = new Uint8Array(this.bufLen < 56 ? 64 : 128);
    tail.set(this.buf.subarray(0, this.bufLen));
    tail[this.bufLen] = 0x80;
    var lo = (len % 0x20000000) * 8;           // low 32 bits of the length in bits
    var hi = Math.floor(len / 0x20000000);      // high 32 bits
    var at = tail.length - 8;
    for (var j = 0; j < 4; j++) {
      tail[at + j] = (lo >>> (8 * j)) & 0xFF;
      tail[at + 4 + j] = (hi >>> (8 * j)) & 0xFF;
    }
    this.block(tail, 0);
    if (tail.length === 128) this.block(tail, 64);
    var out = "";
    for (var w = 0; w < 4; w++) {
      for (var s = 0; s < 4; s++) {
        var byte = (this.h[w] >>> (8 * s)) & 0xFF;
        out += (byte < 16 ? "0" : "") + byte.toString(16);
      }
    }
    return out;
  };

  function md5Hex(bytes) { return new Md5().update(bytes).hex(); }

  // Hashes in 4 MB slices and yields between them, so a big file doesn't freeze the page.
  function md5Async(bytes) {
    var md = new Md5(), off = 0, STEP = 4 * 1024 * 1024;
    return new Promise(function (resolve) {
      (function next() {
        var end = Math.min(off + STEP, bytes.length);
        md.update(bytes.subarray(off, end));
        off = end;
        if (off < bytes.length) setTimeout(next, 0);
        else resolve(md.hex());
      })();
    });
  }

  function toHex(buf) {
    var b = new Uint8Array(buf), out = "";
    for (var i = 0; i < b.length; i++) out += (b[i] < 16 ? "0" : "") + b[i].toString(16);
    return out;
  }

  var ALGOS = [
    { id: "sha256", name: "SHA-256", subtle: "SHA-256", hexLen: 64 },
    { id: "sha1", name: "SHA-1", subtle: "SHA-1", hexLen: 40 },
    { id: "sha384", name: "SHA-384", subtle: "SHA-384", hexLen: 96 },
    { id: "sha512", name: "SHA-512", subtle: "SHA-512", hexLen: 128 },
    { id: "md5", name: "MD5", subtle: null, hexLen: 32 }
  ];

  function hashOne(algo, bytes) {
    if (!algo.subtle) return md5Async(bytes);
    return crypto.subtle.digest(algo.subtle, bytes).then(toHex);
  }

  // Pulls a hex checksum out of whatever was pasted: "AB CD …", "e3b0…  file.iso", "SHA256 hash: …".
  // Case-insensitive; spaces are ignored. Returns "" for nothing, null for something that isn't hex.
  function normalize(text) {
    var s = String(text || "").trim();
    if (!s) return "";
    var lengths = { 32: 1, 40: 1, 64: 1, 96: 1, 128: 1 };
    var tokens = s.split(/[\s:=()]+/);
    for (var i = 0; i < tokens.length; i++) {
      if (/^[0-9a-f]+$/i.test(tokens[i]) && lengths[tokens[i].length]) return tokens[i].toLowerCase();
    }
    var joined = s.replace(/\s+/g, "");
    return /^[0-9a-f]+$/i.test(joined) ? joined.toLowerCase() : null;
  }

  // results: { sha256: "…", … } for the hashes worked out. Returns { kind, text }.
  function compare(pasted, results) {
    var want = normalize(pasted);
    if (want === "") return { kind: "", text: "" };
    if (want === null) return { kind: "error", text: "That isn't a checksum. A checksum is made of the digits 0–9 and the letters a–f." };
    for (var i = 0; i < ALGOS.length; i++) {
      var a = ALGOS[i];
      if (results[a.id] && results[a.id] === want) {
        return { kind: "ok", text: "Match. The file's " + a.name + " checksum is the same as the one you pasted." +
          (a.id === "md5" || a.id === "sha1" ? " " + a.name + " rules out a damaged download, but not deliberate tampering." : "") };
      }
    }
    var same = ALGOS.filter(function (a) { return a.hexLen === want.length; })[0];
    if (same && !results[same.id]) return { kind: "", text: "That looks like " + (same.id === "md5" ? "an " : "a ") + same.name + " checksum. Tick " + same.name + " above to work it out and compare." };
    if (same) return { kind: "error", text: "No match. This file's " + same.name + " checksum is different from the one you pasted. Download the file again, and check you copied the checksum for the right file and version." };
    return { kind: "error", text: "No match. The checksum you pasted is " + want.length + " characters long, which isn't a length this tool works out (MD5 is 32, SHA-1 40, SHA-256 64, SHA-384 96, SHA-512 128)." };
  }

  if (window.__NOX_TEST__) {
    window.__noxTest = { md5Hex: md5Hex, md5Async: md5Async, Md5: Md5, normalize: normalize, compare: compare, hashOne: hashOne, ALGOS: ALGOS };
  }

  // ---------- UI ----------
  var $ = function (id) { return document.getElementById(id); };
  var zone = $("fc-drop"), statusEl = $("fc-status"), result = $("fc-result");
  var fileName = $("fc-file-name"), fileMeta = $("fc-file-meta");
  var compareInput = $("fc-compare"), matchEl = $("fc-match");
  var current = null, results = {}, job = 0;

  function selected() {
    return ALGOS.filter(function (a) { return $("fc-use-" + a.id).checked; });
  }

  function showCompare() {
    var r = current ? compare(compareInput.value, results) : { kind: "", text: "" };
    T.status(matchEl, r.text, r.kind);
  }

  function run() {
    if (!current) return;
    var file = current, mine = ++job;
    var algos = selected();
    ALGOS.forEach(function (a) { $("fc-row-" + a.id).hidden = true; });
    results = {};
    if (!algos.length) {
      result.hidden = true;
      T.status(statusEl, "Tick at least one checksum type.", "error");
      showCompare();
      return;
    }
    T.status(statusEl, "Reading " + file.name + "…");
    var started = Date.now();
    T.readAsArrayBuffer(file).then(function (buf) {
      if (mine !== job) return;
      var bytes = new Uint8Array(buf);
      T.status(statusEl, "Working out " + algos.map(function (a) { return a.name; }).join(", ") + "…");
      return Promise.all(algos.map(function (a) { return hashOne(a, bytes); })).then(function (hexes) {
        if (mine !== job) return;
        algos.forEach(function (a, i) {
          results[a.id] = hexes[i];
          $("fc-out-" + a.id).value = hexes[i];
          $("fc-row-" + a.id).hidden = false;
        });
        var secs = (Date.now() - started) / 1000;
        fileName.textContent = file.name;
        fileMeta.textContent = T.bytes(file.size) + " (" + file.size.toLocaleString("en-US") + " bytes) · worked out in " + (secs < 0.1 ? "under 0.1" : secs.toFixed(1)) + " s";
        result.hidden = false;
        T.status(statusEl, "Done. Paste the published checksum below to compare.", "ok");
        showCompare();
      });
    }).catch(function (err) {
      if (mine !== job) return;
      T.status(statusEl, err && err.name === "NotReadableError" ? "The browser couldn't read that file. Choose it again."
        : "Something went wrong, probably because the browser ran out of memory. Try a smaller file, or a computer instead of a phone.", "error");
    });
  }

  function choose(files) {
    var file = files[0];
    if (!file) return;
    if (file.size > MAX) {
      T.status(statusEl, "That file is " + T.bytes(file.size) + ". This tool handles files up to 1 GB, because the browser has to hold the whole file in memory. Use the command for your computer, below, for bigger files.", "error");
      return;
    }
    current = file;
    result.hidden = true;
    run();
  }

  T.dropZone(zone, choose);
  ALGOS.forEach(function (a) {
    $("fc-use-" + a.id).addEventListener("change", run);
    $("fc-copy-" + a.id).addEventListener("click", function () { T.copyText($("fc-out-" + a.id).value, $("fc-copy-" + a.id)); });
  });
  compareInput.addEventListener("input", showCompare);
})();
