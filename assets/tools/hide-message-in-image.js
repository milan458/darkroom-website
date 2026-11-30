/* Hide a message in an image (/free-tools/hide-message-in-image).
   Least-significant-bit steganography: the message goes into the lowest bit of the red, green and
   blue values of each pixel, in reading order, after a short header. With a password, the message
   is first encrypted with AES-256-GCM (key from PBKDF2-SHA256, 600,000 iterations). The tool writes
   and reads its own PNG files, so canvas quirks (premultiplied alpha, color conversion,
   anti-fingerprinting noise) can't flip the hidden bits. Runs entirely in the browser: nothing is
   uploaded or sent anywhere. */
(function () {
  "use strict";

  // ---------- Format ----------
  // Header (10 bytes): "NOXS", version (1), flags (bit 0 = encrypted), payload length (uint32, big endian).
  // Encrypted payload: salt (16) | iv (12) | AES-GCM ciphertext with its 16-byte tag.
  var MAGIC = [0x4E, 0x4F, 0x58, 0x53];
  var VERSION = 1;
  var FLAG_ENCRYPTED = 1;
  var HEADER_LEN = 10;
  var SALT_LEN = 16, IV_LEN = 12, TAG_LEN = 16;
  var CRYPTO_OVERHEAD = SALT_LEN + IV_LEN + TAG_LEN;
  var ITERATIONS = 600000;
  var MAX_PIXELS = 16777216; // 4096 × 4096, the canvas limit on iPhone and iPad

  var enc = new TextEncoder();
  var dec = new TextDecoder("utf-8", { fatal: true });

  // Bytes that fit in the pixels after the header: 3 bits per pixel (R, G, B; never alpha).
  function capacityBytes(pixelCount) {
    return Math.max(0, Math.floor(pixelCount * 3 / 8) - HEADER_LEN);
  }

  function buildHeader(flags, length) {
    var h = new Uint8Array(HEADER_LEN);
    h.set(MAGIC, 0);
    h[4] = VERSION;
    h[5] = flags;
    new DataView(h.buffer).setUint32(6, length >>> 0, false);
    return h;
  }

  // Returns { version, flags, length } or null when the bytes don't start with the header.
  function parseHeader(bytes) {
    if (!bytes || bytes.length < HEADER_LEN) return null;
    for (var i = 0; i < 4; i++) if (bytes[i] !== MAGIC[i]) return null;
    return {
      version: bytes[4],
      flags: bytes[5],
      length: new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint32(6, false),
    };
  }

  // Writes bytes into the RGB least significant bits of an RGBA array, most significant bit first,
  // pixel after pixel. Every alpha value is set to 255 so no pixel is premultiplied later.
  function embedBytes(rgba, bytes) {
    var pixels = rgba.length >> 2;
    if (bytes.length * 8 > pixels * 3) throw new Error("too-long");
    for (var a = 3; a < rgba.length; a += 4) rgba[a] = 255;
    var bit = 0;
    for (var i = 0; i < bytes.length; i++) {
      var b = bytes[i];
      for (var k = 7; k >= 0; k--, bit++) {
        var o = ((bit / 3) | 0) * 4 + (bit % 3);
        rgba[o] = (rgba[o] & 0xFE) | ((b >> k) & 1);
      }
    }
    return rgba;
  }

  // Reads `count` bytes starting at byte `start` of the hidden stream.
  function extractBytes(rgba, start, count) {
    var pixels = rgba.length >> 2;
    if ((start + count) * 8 > pixels * 3) return null;
    var out = new Uint8Array(count);
    var bit = start * 8;
    for (var i = 0; i < count; i++) {
      var v = 0;
      for (var k = 0; k < 8; k++, bit++) {
        var o = ((bit / 3) | 0) * 4 + (bit % 3);
        v = (v << 1) | (rgba[o] & 1);
      }
      out[i] = v;
    }
    return out;
  }

  function concat(parts) {
    var n = 0, i;
    for (i = 0; i < parts.length; i++) n += parts[i].length;
    var out = new Uint8Array(n), p = 0;
    for (i = 0; i < parts.length; i++) { out.set(parts[i], p); p += parts[i].length; }
    return out;
  }

  // ---------- Crypto (Web Crypto API) ----------
  function deriveKey(password, salt) {
    var subtle = crypto.subtle;
    return subtle.importKey("raw", enc.encode(password.normalize("NFC")), "PBKDF2", false, ["deriveKey"]).then(function (base) {
      return subtle.deriveKey({ name: "PBKDF2", salt: salt, iterations: ITERATIONS, hash: "SHA-256" }, base,
        { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
    });
  }

  function aad(flags) { return new Uint8Array(MAGIC.concat([VERSION, flags])); }

  function encryptText(text, password) {
    var salt = crypto.getRandomValues(new Uint8Array(SALT_LEN));
    var iv = crypto.getRandomValues(new Uint8Array(IV_LEN));
    return deriveKey(password, salt).then(function (key) {
      return crypto.subtle.encrypt({ name: "AES-GCM", iv: iv, additionalData: aad(FLAG_ENCRYPTED), tagLength: 128 }, key, enc.encode(text));
    }).then(function (ct) { return concat([salt, iv, new Uint8Array(ct)]); });
  }

  // Rejects with Error("wrong-password") when the password is wrong or the payload was changed.
  function decryptPayload(payload, password) {
    if (payload.length < CRYPTO_OVERHEAD) return Promise.reject(new Error("damaged"));
    var salt = payload.slice(0, SALT_LEN), iv = payload.slice(SALT_LEN, SALT_LEN + IV_LEN);
    return deriveKey(password, salt).then(function (key) {
      return crypto.subtle.decrypt({ name: "AES-GCM", iv: iv, additionalData: aad(FLAG_ENCRYPTED), tagLength: 128 }, key, payload.slice(SALT_LEN + IV_LEN));
    }).then(function (pt) { return dec.decode(pt); }, function () { throw new Error("wrong-password"); });
  }

  // Size of the payload for a message, so the page can show the capacity before encrypting.
  function payloadSize(text, withPassword) {
    return enc.encode(text).length + (withPassword ? CRYPTO_OVERHEAD : 0);
  }

  // Header + payload, ready to embed.
  function packMessage(text, password) {
    if (password) {
      return encryptText(text, password).then(function (p) { return concat([buildHeader(FLAG_ENCRYPTED, p.length), p]); });
    }
    var p = enc.encode(text);
    return Promise.resolve(concat([buildHeader(0, p.length), p]));
  }

  // Hides a message in an RGBA array (changed in place). Rejects with Error("too-long").
  function hideMessage(rgba, text, password) {
    if (payloadSize(text, !!password) > capacityBytes(rgba.length >> 2)) return Promise.reject(new Error("too-long"));
    return packMessage(text, password).then(function (stream) { embedBytes(rgba, stream); return rgba; });
  }

  // Reads a message back. Resolves to { found: false }, { found: true, encrypted: true, needsPassword: true },
  // or { found: true, encrypted, text }. Rejects with Error("wrong-password") or Error("damaged").
  function revealMessage(rgba, password) {
    var header = parseHeader(extractBytes(rgba, 0, HEADER_LEN));
    if (!header) return Promise.resolve({ found: false });
    if (header.version !== VERSION) return Promise.reject(new Error("version"));
    if (header.length > capacityBytes(rgba.length >> 2)) return Promise.reject(new Error("damaged"));
    var payload = extractBytes(rgba, HEADER_LEN, header.length);
    var encrypted = (header.flags & FLAG_ENCRYPTED) !== 0;
    if (encrypted) {
      if (!password) return Promise.resolve({ found: true, encrypted: true, needsPassword: true, length: header.length });
      return decryptPayload(payload, password).then(function (text) { return { found: true, encrypted: true, text: text }; });
    }
    try {
      return Promise.resolve({ found: true, encrypted: false, text: dec.decode(payload) });
    } catch (e) {
      return Promise.reject(new Error("damaged"));
    }
  }

  // ---------- PNG (written and read here, not by the canvas) ----------
  var CRC_TABLE = (function () {
    var t = new Uint32Array(256);
    for (var n = 0; n < 256; n++) {
      var c = n;
      for (var k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1;
      t[n] = c >>> 0;
    }
    return t;
  })();

  function crc32(bytes, start, end) {
    var c = 0xFFFFFFFF;
    for (var i = start; i < end; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xFF] ^ (c >>> 8);
    return (c ^ 0xFFFFFFFF) >>> 0;
  }

  function adler32(bytes) {
    var a = 1, b = 0, i = 0, n = bytes.length;
    while (i < n) {
      var end = Math.min(i + 3800, n);
      for (; i < end; i++) { a += bytes[i]; b += a; }
      a %= 65521; b %= 65521;
    }
    return ((b << 16) | a) >>> 0;
  }

  // zlib stream with uncompressed ("stored") blocks: used only where CompressionStream is missing.
  function zlibStored(data) {
    var blocks = Math.max(1, Math.ceil(data.length / 65535));
    var out = new Uint8Array(2 + data.length + blocks * 5 + 4);
    out[0] = 0x78; out[1] = 0x01;
    var p = 2;
    for (var i = 0; i < blocks; i++) {
      var start = i * 65535, len = Math.min(65535, data.length - start);
      out[p++] = i === blocks - 1 ? 1 : 0;
      out[p++] = len & 0xFF; out[p++] = len >> 8;
      out[p++] = ~len & 0xFF; out[p++] = (~len >> 8) & 0xFF;
      out.set(data.subarray(start, start + len), p);
      p += len;
    }
    new DataView(out.buffer).setUint32(p, adler32(data), false);
    return out;
  }

  function streamThrough(data, transform) {
    return new Response(new Blob([data]).stream().pipeThrough(transform)).arrayBuffer().then(function (b) { return new Uint8Array(b); });
  }

  function deflate(data) {
    if (typeof CompressionStream === "function") {
      return streamThrough(data, new CompressionStream("deflate")).catch(function () { return zlibStored(data); });
    }
    return Promise.resolve(zlibStored(data));
  }

  function inflate(data) {
    if (typeof DecompressionStream !== "function") return Promise.reject(new Error("no-inflate"));
    return streamThrough(data, new DecompressionStream("deflate"));
  }

  function paeth(a, b, c) {
    var p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
    return pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
  }

  function chunk(type, data) {
    var out = new Uint8Array(12 + data.length);
    var view = new DataView(out.buffer);
    view.setUint32(0, data.length, false);
    for (var i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
    out.set(data, 8);
    view.setUint32(8 + data.length, crc32(out, 4, 8 + data.length), false);
    return out;
  }

  // Encodes an opaque RGBA array as an 8-bit RGB PNG (alpha is dropped; it is always 255 here).
  // No text, time or color chunks, so the file carries no metadata.
  function encodePng(width, height, rgba) {
    var stride = width * 3;
    var raw = new Uint8Array((stride + 1) * height);
    var prev = new Uint8Array(stride), row = new Uint8Array(stride);
    for (var y = 0; y < height; y++) {
      var s = y * width * 4;
      for (var x = 0, j = 0; x < width; x++, s += 4) { row[j++] = rgba[s]; row[j++] = rgba[s + 1]; row[j++] = rgba[s + 2]; }
      var o = y * (stride + 1);
      raw[o++] = 4; // Paeth filter
      for (var i = 0; i < stride; i++) {
        var left = i >= 3 ? row[i - 3] : 0, up = prev[i], upLeft = i >= 3 ? prev[i - 3] : 0;
        raw[o + i] = (row[i] - paeth(left, up, upLeft)) & 0xFF;
      }
      var t = prev; prev = row; row = t;
    }
    var ihdr = new Uint8Array(13);
    var v = new DataView(ihdr.buffer);
    v.setUint32(0, width, false); v.setUint32(4, height, false);
    ihdr[8] = 8; ihdr[9] = 2; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
    return deflate(raw).then(function (z) {
      return concat([new Uint8Array([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]), chunk("IHDR", ihdr), chunk("IDAT", z), chunk("IEND", new Uint8Array(0))]);
    });
  }

  // Decodes 8-bit RGB or RGBA, non-interlaced PNGs to { width, height, data: RGBA }. Resolves to null for
  // anything else (the page then falls back to the browser's decoder).
  function decodePng(bytes) {
    var sig = [0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A];
    for (var s = 0; s < 8; s++) if (bytes[s] !== sig[s]) return Promise.resolve(null);
    var view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    var i = 8, width = 0, height = 0, type = -1, idat = [];
    while (i + 12 <= bytes.length) {
      var len = view.getUint32(i, false);
      var name = String.fromCharCode(bytes[i + 4], bytes[i + 5], bytes[i + 6], bytes[i + 7]);
      if (i + 12 + len > bytes.length) return Promise.resolve(null);
      if (name === "IHDR") {
        width = view.getUint32(i + 8, false); height = view.getUint32(i + 12, false);
        if (bytes[i + 16] !== 8 || bytes[i + 20] !== 0 || bytes[i + 18] !== 0 || bytes[i + 19] !== 0) return Promise.resolve(null);
        type = bytes[i + 17];
        if (type !== 2 && type !== 6) return Promise.resolve(null);
      } else if (name === "IDAT") {
        idat.push(bytes.subarray(i + 8, i + 8 + len));
      } else if (name === "IEND") break;
      i += 12 + len;
    }
    if (!width || !height || !idat.length || width * height > MAX_PIXELS) return Promise.resolve(null);
    var bpp = type === 6 ? 4 : 3, stride = width * bpp;
    return inflate(concat(idat)).then(function (raw) {
      if (raw.length < (stride + 1) * height) return null;
      var out = new Uint8Array(width * height * 4);
      var prev = new Uint8Array(stride), row = new Uint8Array(stride);
      for (var y = 0; y < height; y++) {
        var o = y * (stride + 1), f = raw[o++];
        if (f > 4) return null;
        for (var x = 0; x < stride; x++) {
          var a = x >= bpp ? row[x - bpp] : 0, b = prev[x], c = x >= bpp ? prev[x - bpp] : 0, r = raw[o + x];
          row[x] = (f === 0 ? r : f === 1 ? r + a : f === 2 ? r + b : f === 3 ? r + ((a + b) >> 1) : r + paeth(a, b, c)) & 0xFF;
        }
        for (var p = 0, q = y * width * 4; p < stride; p += bpp, q += 4) {
          out[q] = row[p]; out[q + 1] = row[p + 1]; out[q + 2] = row[p + 2]; out[q + 3] = bpp === 4 ? row[p + 3] : 255;
        }
        var t = prev; prev = row; row = t;
      }
      return { width: width, height: height, data: out };
    }, function () { return null; });
  }

  if (window.__NOX_TEST__) {
    window.__noxTest = {
      HEADER_LEN: HEADER_LEN, CRYPTO_OVERHEAD: CRYPTO_OVERHEAD, ITERATIONS: ITERATIONS,
      capacityBytes: capacityBytes, buildHeader: buildHeader, parseHeader: parseHeader,
      embedBytes: embedBytes, extractBytes: extractBytes, payloadSize: payloadSize,
      hideMessage: hideMessage, revealMessage: revealMessage, encodePng: encodePng, decodePng: decodePng,
      zlibStored: zlibStored, inflate: inflate, crc32: crc32,
    };
  }

  // ---------- Page ----------
  var T = window.NoxTools;
  var $ = function (id) { return document.getElementById(id); };
  if (!T || !$("hm-mode-hide")) return;
  var MAX_FILE = 50 * 1024 * 1024;

  var modeHide = $("hm-mode-hide"), modeReveal = $("hm-mode-reveal");
  var hidePane = $("hm-hide"), revealPane = $("hm-reveal");
  var statusEl = $("hm-status");
  var message = $("hm-message"), password = $("hm-password"), showPw = $("hm-show-password");
  var sizeSel = $("hm-size"), capacityEl = $("hm-capacity"), meter = $("hm-meter");
  var hideBtn = $("hm-hide-btn"), coverInfo = $("hm-cover-info"), hideResult = $("hm-hide-result");
  var revealPw = $("hm-reveal-password"), revealBtn = $("hm-reveal-btn"), revealOut = $("hm-revealed");
  var revealResult = $("hm-reveal-result"), revealInfo = $("hm-reveal-info");

  var cover = null;   // { name, width, height, data (RGBA), scaled }
  var coverFile = null;
  var hidden = null;  // { name, width, height, data } read for Reveal
  var busy = false;

  function setMode(reveal) {
    modeHide.setAttribute("aria-pressed", reveal ? "false" : "true");
    modeReveal.setAttribute("aria-pressed", reveal ? "true" : "false");
    hidePane.hidden = reveal;
    revealPane.hidden = !reveal;
    T.status(statusEl, "");
  }

  // Draws the picture on a white background (transparent areas become white) and reads the pixels.
  function loadPixels(file, maxSide) {
    function fromSource(src, w, h) {
      var scale = 1;
      if (maxSide && Math.max(w, h) > maxSide) scale = maxSide / Math.max(w, h);
      if (w * h * scale * scale > MAX_PIXELS) scale = Math.sqrt(MAX_PIXELS / (w * h));
      var cw = Math.max(1, Math.floor(w * scale)), ch = Math.max(1, Math.floor(h * scale));
      var canvas = document.createElement("canvas");
      canvas.width = cw; canvas.height = ch;
      var ctx = canvas.getContext("2d");
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, cw, ch);
      ctx.drawImage(src, 0, 0, cw, ch);
      var img = ctx.getImageData(0, 0, cw, ch);
      if (src.close) src.close();
      return { width: cw, height: ch, data: img.data, scaled: scale < 1, origWidth: w, origHeight: h };
    }
    var opts = { imageOrientation: "from-image", premultiplyAlpha: "none", colorSpaceConversion: "none" };
    var viaBitmap = typeof createImageBitmap === "function"
      ? createImageBitmap(file, opts).then(function (bmp) { return fromSource(bmp, bmp.width, bmp.height); })
      : Promise.reject(new Error("no-bitmap"));
    return viaBitmap.catch(function () {
      return new Promise(function (resolve, reject) {
        var url = URL.createObjectURL(file);
        var img = new Image();
        img.onload = function () {
          try { resolve(fromSource(img, img.naturalWidth, img.naturalHeight)); } catch (e) { reject(e); }
          URL.revokeObjectURL(url);
        };
        img.onerror = function () { URL.revokeObjectURL(url); reject(new Error("decode")); };
        img.src = url;
      });
    });
  }

  function fmt(n) { return n.toLocaleString("en-US"); }

  function updateCapacity() {
    var text = message.value;
    var need = payloadSize(text, !!password.value);
    if (!cover) {
      capacityEl.textContent = "Message: " + fmt(enc.encode(text).length) + " bytes. Choose a picture to see how much fits.";
      meter.setAttribute("data-level", "0");
      meter.firstElementChild && (meter.firstElementChild.style.width = "0");
      hideBtn.disabled = true;
      return;
    }
    var cap = capacityBytes(cover.width * cover.height);
    var pct = cap ? Math.min(100, need / cap * 100) : 100;
    var fits = need <= cap;
    capacityEl.textContent = (fits ? "Uses " : "Too long: needs ") + fmt(need) + " of " + fmt(cap) + " bytes" +
      (password.value ? " (password protection adds " + CRYPTO_OVERHEAD + ")." : ".");
    capacityEl.classList.toggle("is-error", !fits);
    meter.setAttribute("data-level", fits ? "4" : "1");
    meter.setAttribute("aria-valuenow", String(Math.round(pct)));
    if (meter.firstElementChild) meter.firstElementChild.style.width = pct.toFixed(1) + "%";
    hideBtn.disabled = !fits || !text.length || busy;
  }

  function maxSide() { return sizeSel.value === "2048" ? 2048 : 0; }

  function chooseCover(files) {
    var file = files[0];
    if (!file) return;
    hideResult.hidden = true;
    if (file.size > MAX_FILE) { T.status(statusEl, "That file is over 50 MB. Choose a smaller picture.", "error"); return; }
    T.status(statusEl, "Reading " + file.name + "…");
    loadPixels(file, maxSide()).then(function (px) {
      coverFile = file;
      cover = px;
      cover.name = file.name;
      coverInfo.textContent = file.name + ": " + fmt(px.width) + " × " + fmt(px.height) + " pixels" +
        (px.scaled ? " (scaled down from " + fmt(px.origWidth) + " × " + fmt(px.origHeight) + ")" : "") +
        ". Room for about " + fmt(capacityBytes(px.width * px.height)) + " bytes of text.";
      T.status(statusEl, "");
      updateCapacity();
      message.focus();
    }).catch(function () {
      cover = null; coverFile = null;
      coverInfo.textContent = "";
      updateCapacity();
      T.status(statusEl, "This browser can't open that file as a picture. Try a JPEG, PNG or WebP. For iPhone HEIC photos, convert to JPG first.", "error");
    });
  }

  function outName(name) {
    var base = T.baseName(name);
    return T.extension(name) === "png" ? base + "-copy.png" : base + ".png";
  }

  function hide() {
    if (!cover || busy) return;
    var text = message.value, pw = password.value;
    if (!text) { T.status(statusEl, "Type a message first.", "error"); return; }
    busy = true; hideBtn.disabled = true;
    T.status(statusEl, pw ? "Encrypting with your password and hiding the message…" : "Hiding the message…");
    var data = new Uint8ClampedArray(cover.data); // keep the cover untouched for another try
    hideMessage(data, text, pw).then(function (rgba) {
      return encodePng(cover.width, cover.height, rgba).then(function (png) {
        // Read the file back exactly as a recipient would, to prove the message survives.
        return decodePng(png).then(function (back) {
          if (!back) throw new Error("check");
          return revealMessage(back.data, pw).then(function (r) {
            if (!r.found || r.text !== text) throw new Error("check");
            return png;
          });
        });
      });
    }).then(function (png) {
      var name = outName(cover.name);
      T.download(new Blob([png], { type: "image/png" }), name);
      $("hm-hide-summary").textContent = "Saved " + name + " (" + T.bytes(png.length) + "). We read it back and the message is inside." +
        (pw ? " It opens only with your password." : " Anyone with this tool can read it, because you didn't set a password.");
      hideResult.hidden = false;
      T.status(statusEl, "Done. Send the PNG as a file, not as a photo, or the message will be lost.", "ok");
    }).catch(function (err) {
      var msg = err && err.message === "too-long" ? "The message doesn't fit in this picture. Shorten it or use a bigger picture."
        : "Something went wrong while hiding the message. Try again, or try another browser.";
      T.status(statusEl, msg, "error");
    }).then(function () { busy = false; updateCapacity(); });
  }

  function chooseHidden(files) {
    var file = files[0];
    if (!file) return;
    revealResult.hidden = true;
    revealOut.value = "";
    hidden = null;
    revealBtn.disabled = true;
    if (file.size > MAX_FILE) { T.status(statusEl, "That file is over 50 MB.", "error"); return; }
    T.status(statusEl, "Reading " + file.name + "…");
    T.readAsArrayBuffer(file).then(function (buf) {
      var bytes = new Uint8Array(buf);
      if (bytes[0] === 0xFF && bytes[1] === 0xD8) {
        throw new Error("jpeg");
      }
      return decodePng(bytes).then(function (px) {
        // Our own decoder handles the PNGs this tool writes. Other files go through the browser.
        return px || loadPixels(file, 0);
      });
    }).then(function (px) {
      hidden = px;
      hidden.name = file.name;
      return revealMessage(px.data, "").then(function (r) {
        if (!r.found) {
          revealInfo.textContent = "";
          T.status(statusEl, "No hidden message found in " + file.name + ". If one was hidden, the picture was probably compressed or converted on the way, which wipes it.", "error");
          return;
        }
        revealBtn.disabled = false;
        if (r.needsPassword) {
          revealInfo.textContent = "This picture holds a message locked with a password.";
          T.status(statusEl, "Found a password-protected message. Type the password and choose Reveal.", "ok");
          revealPw.focus();
          return;
        }
        showMessage(r.text, false);
      });
    }).catch(function (err) {
      var m = err && err.message;
      T.status(statusEl, m === "jpeg" ? "This is a JPEG. This tool hides messages only in PNG files, and saving a picture as JPEG wipes any hidden bits."
        : m === "damaged" ? "There's the start of a hidden message, but the rest is damaged. The picture was probably changed after the message was hidden."
        : m === "version" ? "This picture holds a message in a newer format than this page understands. Reload the page and try again."
        : "This browser can't open that file as a picture.", "error");
    });
  }

  function showMessage(text, encrypted) {
    revealOut.value = text;
    revealInfo.textContent = encrypted ? "Unlocked with your password." : "This message had no password, so anyone with this tool can read it.";
    revealResult.hidden = false;
    T.status(statusEl, "Found a hidden message (" + fmt(enc.encode(text).length) + " bytes).", "ok");
  }

  function reveal() {
    if (!hidden || busy) return;
    busy = true; revealBtn.disabled = true;
    var pw = revealPw.value;
    T.status(statusEl, pw ? "Checking the password…" : "Reading…");
    revealMessage(hidden.data, pw).then(function (r) {
      if (!r.found) { T.status(statusEl, "No hidden message found.", "error"); return; }
      if (r.needsPassword) { T.status(statusEl, "Type the password first.", "error"); revealPw.focus(); return; }
      showMessage(r.text, r.encrypted);
    }).catch(function (err) {
      T.status(statusEl, err && err.message === "wrong-password"
        ? "That password doesn't open this message. Check it and try again. (If the picture was edited, no password will work.)"
        : "The hidden message is damaged and can't be read.", "error");
    }).then(function () { busy = false; revealBtn.disabled = !hidden; });
  }

  modeHide.addEventListener("click", function () { setMode(false); });
  modeReveal.addEventListener("click", function () { setMode(true); });
  T.dropZone($("hm-drop-hide"), chooseCover);
  T.dropZone($("hm-drop-reveal"), chooseHidden);
  message.addEventListener("input", updateCapacity);
  password.addEventListener("input", updateCapacity);
  showPw.addEventListener("change", function () { password.type = showPw.checked ? "text" : "password"; });
  sizeSel.addEventListener("change", function () { if (coverFile) chooseCover([coverFile]); });
  hideBtn.addEventListener("click", hide);
  revealBtn.addEventListener("click", reveal);
  revealPw.addEventListener("keydown", function (e) { if (e.key === "Enter") { e.preventDefault(); reveal(); } });
  $("hm-copy").addEventListener("click", function () { T.copyText(revealOut.value, $("hm-copy")); });
  setMode(false);
  updateCapacity();
})();
