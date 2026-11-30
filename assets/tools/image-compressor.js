/* Image compressor (/free-tools/image-compressor).
   Re-encodes JPEG, PNG and WebP photos with the browser's own canvas encoder: by quality, or to a
   target file size (a binary search on quality), with an optional resize. Runs entirely in the
   browser: the photos are read locally and never sent anywhere. */
(function () {
  "use strict";
  var T = window.NoxTools;
  var MAX = 80 * 1024 * 1024;
  var CANVAS_PIXELS = 16777216; // common mobile browser limit; bigger photos are scaled to fit

  var $ = function (id) { return document.getElementById(id); };

  // ---------- Pure helpers (also exercised by the tests) ----------
  var TYPES = { jpeg: "image/jpeg", png: "image/png", webp: "image/webp" };
  var EXT = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" };
  var LABEL = { "image/jpeg": "JPEG", "image/png": "PNG", "image/webp": "WebP" };

  function sniffType(bytes) {
    if (bytes[0] === 0xFF && bytes[1] === 0xD8 && bytes[2] === 0xFF) return "image/jpeg";
    if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4E && bytes[3] === 0x47) return "image/png";
    if (bytes.length > 12 && String.fromCharCode(bytes[0], bytes[1], bytes[2], bytes[3]) === "RIFF" &&
        String.fromCharCode(bytes[8], bytes[9], bytes[10], bytes[11]) === "WEBP") return "image/webp";
    if (bytes.length > 12 && String.fromCharCode(bytes[4], bytes[5], bytes[6], bytes[7]) === "ftyp") return "image/heif";
    return "";
  }

  // The output type for a format choice ("jpeg", "webp" or "keep").
  function outputType(choice, inputType) {
    if (choice === "keep") return EXT[inputType] ? inputType : "image/jpeg";
    return TYPES[choice] || "image/jpeg";
  }

  // Fits (w, h) inside maxW x maxH (0 or empty = no limit), keeping the aspect ratio. Never enlarges.
  function fitWithin(w, h, maxW, maxH) {
    var s = 1;
    if (maxW > 0 && w > maxW) s = Math.min(s, maxW / w);
    if (maxH > 0 && h > maxH) s = Math.min(s, maxH / h);
    var round = Math.round;
    if (w * s * h * s > CANVAS_PIXELS) { s = Math.min(s, Math.sqrt(CANVAS_PIXELS / (w * h))); round = Math.floor; }
    if (s >= 1) return { w: w, h: h, scaled: false };
    return { w: Math.max(1, round(w * s)), h: Math.max(1, round(h * s)), scaled: true };
  }

  function outName(name, type) {
    var dot = name.lastIndexOf(".");
    var base = dot > 0 ? name.slice(0, dot) : name;
    return base + "-compressed." + (EXT[type] || "jpg");
  }

  function percentSaved(before, after) {
    if (!before) return 0;
    return Math.round((1 - after / before) * 100);
  }

  // Finds the highest quality whose file fits in targetBytes, using at most `tries` encodes.
  // encode(q) returns a Promise of a Blob. Resolves { blob, quality, met }; when even the lowest
  // quality is too big, met is false and blob is the smallest file it made.
  function searchQuality(encode, targetBytes, tries) {
    tries = tries || 8;
    var LOW = 0.05, HIGH = 0.95;
    var used = 0, best = null, smallest = null;
    function run(q) {
      used++;
      return Promise.resolve(encode(q)).then(function (blob) {
        var r = { blob: blob, quality: q };
        if (!smallest || blob.size < smallest.blob.size) smallest = r;
        if (blob.size <= targetBytes && (!best || q > best.quality)) best = r;
        return blob.size <= targetBytes;
      });
    }
    return run(HIGH).then(function (fits) {
      if (fits) return null;
      var lo = LOW, hi = HIGH;
      function step() {
        if (used >= tries - 1) return null;
        var mid = Math.round(((lo + hi) / 2) * 1000) / 1000;
        return run(mid).then(function (ok) {
          if (ok) lo = mid; else hi = mid;
          return step();
        });
      }
      return step().then(function () {
        if (!best && used < tries) return run(LOW);
      });
    }).then(function () {
      if (best) return { blob: best.blob, quality: best.quality, met: true };
      return { blob: smallest.blob, quality: smallest.quality, met: false };
    });
  }

  function parseNumber(v) {
    var n = parseInt(String(v).replace(/[^0-9]/g, ""), 10);
    return isFinite(n) && n > 0 ? n : 0;
  }

  if (window.__NOX_TEST__) {
    window.__noxTest = { sniffType: sniffType, outputType: outputType, fitWithin: fitWithin, outName: outName, percentSaved: percentSaved, searchQuality: searchQuality, parseNumber: parseNumber };
  }

  // ---------- Decoding and encoding (browser only) ----------
  function decodeWithImg(blob) {
    return new Promise(function (resolve, reject) {
      var url = URL.createObjectURL(blob);
      var img = new Image();
      img.onload = function () {
        resolve({ source: img, w: img.naturalWidth, h: img.naturalHeight, done: function () { URL.revokeObjectURL(url); } });
      };
      img.onerror = function () { URL.revokeObjectURL(url); reject(new Error("decode")); };
      img.src = url;
    });
  }

  function decode(blob) {
    if (typeof createImageBitmap !== "function") return decodeWithImg(blob);
    return createImageBitmap(blob).then(function (bmp) {
      return { source: bmp, w: bmp.width, h: bmp.height, done: function () { if (bmp.close) bmp.close(); } };
    }, function () { return decodeWithImg(blob); });
  }

  // Draws the photo once at the output size, then encodes that canvas as often as needed.
  function makeCanvas(decoded, w, h, type) {
    var canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    var ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("This browser couldn't draw the photo at that size. Try a smaller maximum width.");
    if (type === "image/jpeg") {
      ctx.fillStyle = "#ffffff"; // JPEG has no transparency; see-through areas turn white
      ctx.fillRect(0, 0, w, h);
    }
    ctx.drawImage(decoded.source, 0, 0, w, h);
    return canvas;
  }

  function encoder(canvas, type) {
    return function (quality) {
      return new Promise(function (resolve, reject) {
        canvas.toBlob(function (blob) {
          if (!blob || !blob.size) reject(new Error("This browser couldn't save the photo at that size. Try a smaller maximum width."));
          else resolve(blob);
        }, type, quality);
      });
    };
  }

  // ---------- UI ----------
  var zone = $("ic-drop"), statusEl = $("ic-status"), list = $("ic-list"), results = $("ic-results");
  var quality = $("ic-quality"), qualityOut = $("ic-quality-value"), target = $("ic-target");
  var resize = $("ic-resize"), maxW = $("ic-max-width"), maxH = $("ic-max-height");
  var qualityField = $("ic-quality-field"), targetField = $("ic-target-field"), resizeFields = $("ic-resize-fields");
  var formatHelp = $("ic-format-help");
  var downloadAll = $("ic-download-all"), redo = $("ic-redo"), clear = $("ic-clear");
  var formatButtons = { jpeg: $("ic-fmt-jpeg"), webp: $("ic-fmt-webp"), keep: $("ic-fmt-keep") };
  var modeButtons = { quality: $("ic-mode-quality"), target: $("ic-mode-target") };
  var state = { format: "jpeg", mode: "quality" };
  var items = [];
  var queue = Promise.resolve();
  var running = 0;
  var webpWorks = null; // learned from the first WebP encode

  function q() {
    var v = parseFloat(quality.value);
    return isFinite(v) ? Math.min(1, Math.max(0.05, v)) : 0.8;
  }

  function settings() {
    return {
      format: state.format,
      mode: state.mode,
      quality: q(),
      target: parseNumber(target.value) * 1024,
      maxW: resize.checked ? parseNumber(maxW.value) : 0,
      maxH: resize.checked ? parseNumber(maxH.value) : 0,
    };
  }

  function press(group, key) {
    Object.keys(group).forEach(function (k) { group[k].setAttribute("aria-pressed", k === key ? "true" : "false"); });
  }

  function refreshControls() {
    press(formatButtons, state.format);
    press(modeButtons, state.mode);
    qualityField.hidden = state.mode !== "quality";
    targetField.hidden = state.mode !== "target";
    resizeFields.hidden = !resize.checked;
    qualityOut.textContent = Math.round(q() * 100) + "%";
    formatHelp.textContent = state.format === "jpeg"
      ? "JPEG opens everywhere. Transparent areas turn white."
      : state.format === "webp"
        ? "WebP is usually smaller than JPEG at the same quality and keeps transparency. Older apps may not open it."
        : "Keeps each photo's format. PNG is lossless, so for PNGs only resizing makes them smaller.";
  }

  function settingsChanged() {
    refreshControls();
    if (items.length && !running) T.status(statusEl, "Settings changed. Press \"Compress again\" to apply them to the list.");
  }

  var steps = document.querySelectorAll(".tool-steps li");
  function step(n) {
    Array.prototype.forEach.call(steps, function (li) {
      if (li.getAttribute("data-step") === String(n)) li.setAttribute("aria-current", "step");
      else li.removeAttribute("aria-current");
    });
  }

  function summary() {
    var done = items.filter(function (i) { return i.out; }).length;
    var failed = items.filter(function (i) { return i.failed; }).length;
    var waiting = items.length - done - failed;
    results.hidden = items.length === 0;
    downloadAll.disabled = done === 0;
    redo.disabled = running > 0 || items.length === 0;
    step(!items.length ? 1 : waiting ? 2 : 3);
    if (!items.length) { T.status(statusEl, ""); return; }
    if (waiting) { T.status(statusEl, "Compressing… " + done + " of " + items.length + " done."); return; }
    var before = 0, after = 0;
    items.forEach(function (i) { if (i.out) { before += i.file.size; after += i.pick().size; } });
    var msg = done + (done === 1 ? " photo" : " photos") + " done";
    if (done) msg += ": " + T.bytes(before) + " → " + T.bytes(after) + " (" + Math.max(0, percentSaved(before, after)) + "% smaller)";
    if (failed) msg += ". " + failed + " couldn't be compressed";
    T.status(statusEl, msg + ".", failed && !done ? "error" : "ok");
  }

  function button(label, primary) {
    var b = document.createElement("button");
    b.type = "button";
    b.className = primary ? "btn btn-primary" : "btn btn-outline";
    b.textContent = label;
    return b;
  }

  function addRow(file) {
    var li = document.createElement("li");
    var wrap = document.createElement("span");
    var name = document.createElement("span");
    name.className = "tool-file-name";
    name.textContent = file.name;
    var meta = document.createElement("span");
    meta.className = "tool-file-meta";
    wrap.appendChild(name);
    wrap.appendChild(document.createElement("br"));
    wrap.appendChild(meta);
    var actions = document.createElement("span");
    actions.className = "tool-actions";
    li.appendChild(wrap);
    li.appendChild(actions);
    list.appendChild(li);
    var item = { file: file, li: li, meta: meta, actions: actions, out: null, outName: "", bigger: false, failed: false };
    item.pick = function () { return item.bigger ? item.file : item.out; };
    return item;
  }

  function showActions(item) {
    item.actions.replaceChildren ? item.actions.replaceChildren() : (item.actions.innerHTML = "");
    if (!item.out) return;
    if (item.bigger) {
      var orig = button("Keep the original", true);
      orig.setAttribute("aria-label", "Download the original " + item.file.name);
      orig.addEventListener("click", function () { T.download(item.file, item.file.name); });
      var anyway = button("Download anyway", false);
      anyway.setAttribute("aria-label", "Download the bigger " + item.outName);
      anyway.addEventListener("click", function () { T.download(item.out, item.outName); });
      item.actions.appendChild(orig);
      item.actions.appendChild(anyway);
    } else {
      var dl = button("Download", false);
      dl.setAttribute("aria-label", "Download " + item.outName);
      dl.addEventListener("click", function () { T.download(item.out, item.outName); });
      item.actions.appendChild(dl);
    }
  }

  function compress(file, bytes, s) {
    var inType = sniffType(bytes);
    if (inType === "image/heif") throw new Error("This is a HEIC/HEIF photo. Convert it to JPG first with our HEIC to JPG converter.");
    if (!inType) throw new Error("Not a JPEG, PNG or WebP image.");
    var type = outputType(s.format, inType);
    if (type === "image/webp" && webpWorks === false) type = "image/jpeg";
    return decode(file).catch(function () {
      throw new Error("This browser couldn't open that image.");
    }).then(function (decoded) {
      var size = fitWithin(decoded.w, decoded.h, s.maxW, s.maxH);
      function encodeAs(t) {
        var canvas = makeCanvas(decoded, size.w, size.h, t);
        var enc = encoder(canvas, t);
        var lossless = t === "image/png";
        var job = lossless
          ? enc().then(function (blob) { return { blob: blob, quality: null, met: s.mode !== "target" || !s.target || blob.size <= s.target }; })
          : s.mode === "target" && s.target
            ? searchQuality(enc, s.target, 8)
            : enc(s.quality).then(function (blob) { return { blob: blob, quality: s.quality, met: true }; });
        return job.then(function (r) {
          canvas.width = 0;
          canvas.height = 0;
          return r;
        });
      }
      return encodeAs(type).then(function (r) {
        // Some browsers (Safari) can't write WebP and silently hand back a PNG: fall back to JPEG.
        if (type === "image/webp") {
          webpWorks = r.blob.type === "image/webp";
          if (!webpWorks) return encodeAs("image/jpeg").then(function (j) { j.webpFallback = true; return j; });
        }
        return r;
      }).then(function (r) {
        decoded.done();
        r.type = r.webpFallback ? "image/jpeg" : (r.blob.type && EXT[r.blob.type] ? r.blob.type : type);
        r.inType = inType;
        r.w = size.w;
        r.h = size.h;
        r.origW = decoded.w;
        r.origH = decoded.h;
        return r;
      }, function (err) { decoded.done(); throw err; });
    });
  }

  function describe(item, r, s) {
    var file = item.file;
    var parts = [];
    var pct = percentSaved(file.size, r.blob.size);
    if (item.bigger) {
      parts.push("Compressed copy would be " + T.bytes(r.blob.size) + ", bigger than the original " + T.bytes(file.size) + ". Keep the original, or try a lower quality or a smaller size");
    } else {
      parts.push(T.bytes(file.size) + " → " + T.bytes(r.blob.size) + " (" + pct + "% smaller)");
    }
    parts.push(LABEL[r.type] + (r.quality != null ? " at " + Math.round(r.quality * 100) + "%" : ""));
    parts.push(r.w + " × " + r.h + " px" + (r.w !== r.origW ? " (was " + r.origW + " × " + r.origH + ")" : ""));
    var text = parts.join(" · ") + ".";
    if (s.mode === "target" && s.target && !r.met) {
      text += " Couldn't reach " + T.bytes(s.target) + (r.type === "image/png"
        ? ": PNG ignores quality, so choose JPEG or WebP, or resize."
        : " even at the lowest quality. Resize the photo to go smaller.");
    }
    if (r.webpFallback) text += " This browser can't save WebP, so it's a JPEG.";
    return text;
  }

  function process(item) {
    running++;
    item.out = null;
    item.failed = false;
    item.bigger = false;
    item.meta.textContent = "Compressing…";
    showActions(item);
    summary();
    var s = settings();
    var file = item.file;
    var work = file.size > MAX
      ? Promise.reject(new Error("Over 80 MB. Choose a smaller file."))
      : T.readAsArrayBuffer(file).then(function (buf) { return compress(file, new Uint8Array(buf), s); });
    return work.then(function (r) {
      item.out = r.blob;
      item.outName = outName(file.name, r.type);
      item.bigger = r.blob.size >= file.size;
      item.meta.textContent = describe(item, r, s);
    }).catch(function (err) {
      item.failed = true;
      item.meta.textContent = (err && err.message) || "Couldn't compress this file.";
    }).then(function () {
      showActions(item);
      running--;
      summary();
    });
  }

  function enqueue(item) {
    queue = queue.then(function () { return process(item); });
  }

  function handle(files) {
    files.forEach(function (file) {
      var item = addRow(file);
      item.meta.textContent = "Waiting…";
      items.push(item);
      enqueue(item);
    });
    summary();
  }

  T.dropZone(zone, handle);
  Object.keys(formatButtons).forEach(function (k) {
    formatButtons[k].addEventListener("click", function () { state.format = k; settingsChanged(); });
  });
  Object.keys(modeButtons).forEach(function (k) {
    modeButtons[k].addEventListener("click", function () { state.mode = k; settingsChanged(); });
  });
  quality.addEventListener("input", refreshControls);
  [quality, target, resize, maxW, maxH].forEach(function (el) { el.addEventListener("change", settingsChanged); });
  refreshControls();

  downloadAll.addEventListener("click", function () {
    var ready = items.filter(function (i) { return i.out; });
    ready.forEach(function (item, k) {
      setTimeout(function () {
        if (item.bigger) T.download(item.file, item.file.name);
        else T.download(item.out, item.outName);
      }, k * 400);
    });
    var kept = ready.filter(function (i) { return i.bigger; }).length;
    var msg = "Saving " + ready.length + (ready.length === 1 ? " file" : " files") + ".";
    if (kept) msg += " " + kept + (kept === 1 ? " is the original, because compressing made it bigger." : " are originals, because compressing made them bigger.");
    if (ready.length > 1) msg += " If your browser asks, allow this page to download several files.";
    T.status(statusEl, msg, "ok");
  });

  redo.addEventListener("click", function () {
    if (running) return;
    items.forEach(function (item) { item.meta.textContent = "Waiting…"; enqueue(item); });
  });

  clear.addEventListener("click", function () {
    if (running) { T.status(statusEl, "Wait for the list to finish, then clear it."); return; }
    items.forEach(function (item) { item.li.remove(); });
    items = [];
    if (list.replaceChildren) list.replaceChildren();
    summary();
  });
})();
