/* HEIC to JPG converter (/free-tools/heic-to-jpg).
   Turns iPhone HEIC/HEIF photos into JPGs inside the browser. It first asks the browser to decode the
   photo itself (Safari 17 and later can); only if that fails does it load the self-hosted heic2any
   library (/assets/tools/vendor/). The photo is read locally and never sent anywhere. */
(function () {
  "use strict";
  var T = window.NoxTools;
  var HEIC2ANY = "/assets/tools/vendor/heic2any-0.0.4.min.js";
  var MAX = 80 * 1024 * 1024;
  // Many mobile browsers refuse canvases above about 16.7 million pixels; a bigger photo is retried
  // at that size instead of failing.
  var CANVAS_PIXELS = 16777216;

  var $ = function (id) { return document.getElementById(id); };

  // ---------- Pure helpers (also exercised by the tests) ----------
  function str4(bytes, o) { return String.fromCharCode(bytes[o], bytes[o + 1], bytes[o + 2], bytes[o + 3]); }
  function u16(bytes, o) { return (bytes[o] << 8) | bytes[o + 1]; }
  function u32(bytes, o) { return ((bytes[o] << 24) >>> 0) + ((bytes[o + 1] << 16) | (bytes[o + 2] << 8) | bytes[o + 3]); }

  var HEIF_BRANDS = { heic: 1, heix: 1, hevc: 1, hevx: 1, heim: 1, heis: 1, hevm: 1, hevs: 1, mif1: 1, msf1: 1, mif2: 1 };

  // Reads the brands from the ftyp box. Returns null if the file doesn't start with one.
  function ftypBrands(bytes) {
    if (bytes.length < 16 || str4(bytes, 4) !== "ftyp") return null;
    var size = u32(bytes, 0);
    if (size < 16 || size > bytes.length) size = Math.min(bytes.length, 64);
    var brands = [str4(bytes, 8)];
    for (var o = 16; o + 4 <= size; o += 4) brands.push(str4(bytes, o));
    return brands;
  }

  function sniff(bytes) {
    if (bytes[0] === 0xFF && bytes[1] === 0xD8 && bytes[2] === 0xFF) return "jpeg";
    if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4E && bytes[3] === 0x47) return "png";
    if (bytes.length > 12 && str4(bytes, 0) === "RIFF" && str4(bytes, 8) === "WEBP") return "webp";
    var brands = ftypBrands(bytes);
    if (brands) {
      if (brands[0] === "avif" || brands[0] === "avis") return "avif";
      for (var i = 0; i < brands.length; i++) if (HEIF_BRANDS[brands[i]]) return "heif";
      if (brands.indexOf("avif") !== -1) return "avif";
    }
    return "";
  }

  // Walks the boxes in [start, end) and calls fn(type, payloadStart, boxEnd) for each.
  function boxes(bytes, start, end, fn) {
    var o = start;
    while (o + 8 <= end) {
      var size = u32(bytes, o), type = str4(bytes, o + 4), head = 8;
      if (size === 1) {
        if (o + 16 > end) return;
        size = u32(bytes, o + 8) * 4294967296 + u32(bytes, o + 12);
        head = 16;
      } else if (size === 0) {
        size = end - o;
      }
      if (size < head || o + size > end) return;
      if (fn(type, o + head, o + size) === false) return;
      o += size;
    }
  }

  var IMAGE_ITEMS = { hvc1: 1, av01: 1, grid: 1, iden: 1, iovl: 1, jpeg: 1, avc1: 1, unci: 1, j2k1: 1, vvc1: 1 };

  // Parses the HEIF "meta" box: the primary item, every item's type and hidden flag, and which items
  // are thumbnails, auxiliary images (depth, HDR gain maps) or tiles of another image. From that it
  // lists the top-level images in the order libheif (inside heic2any) returns them: by item ID,
  // skipping hidden items, thumbnails, auxiliary images and tiles.
  function heifInfo(bytes) {
    var info = { primary: null, items: [], topLevel: [], primaryIndex: -1 };
    var meta = null;
    boxes(bytes, 0, bytes.length, function (type, start, end) {
      if (type === "meta") { meta = [start + 4, end]; return false; }
    });
    if (!meta) return info;
    var notTop = {};
    boxes(bytes, meta[0], meta[1], function (type, start, end) {
      var version = bytes[start];
      if (type === "pitm") {
        info.primary = version === 0 ? u16(bytes, start + 4) : u32(bytes, start + 4);
      } else if (type === "iinf") {
        var first = start + 4 + (version === 0 ? 2 : 4);
        boxes(bytes, first, end, function (t, s) {
          if (t !== "infe") return;
          var v = bytes[s], flags = (bytes[s + 1] << 16) | (bytes[s + 2] << 8) | bytes[s + 3];
          if (v < 2) return;
          var id = v === 2 ? u16(bytes, s + 4) : u32(bytes, s + 4);
          var typeAt = s + 4 + (v === 2 ? 2 : 4) + 2;
          info.items.push({ id: id, type: str4(bytes, typeAt), hidden: !!(flags & 1) });
        });
      } else if (type === "iref") {
        var wide = version !== 0;
        boxes(bytes, start + 4, end, function (refType, s, e) {
          var from = wide ? u32(bytes, s) : u16(bytes, s);
          var p = s + (wide ? 4 : 2);
          var count = u16(bytes, p);
          p += 2;
          if (refType === "thmb" || refType === "auxl") notTop[from] = true;
          if (refType === "dimg") {
            for (var k = 0; k < count && p + (wide ? 4 : 2) <= e; k++) {
              notTop[wide ? u32(bytes, p) : u16(bytes, p)] = true;
              p += wide ? 4 : 2;
            }
          }
        });
      }
    });
    info.topLevel = info.items
      .filter(function (it) { return IMAGE_ITEMS[it.type] && !it.hidden && !notTop[it.id]; })
      .map(function (it) { return it.id; })
      .sort(function (a, b) { return a - b; });
    info.primaryIndex = info.primary == null ? -1 : info.topLevel.indexOf(info.primary);
    return info;
  }

  // Picks the primary image from heic2any's list of decoded images.
  function pickPrimary(results, info) {
    if (!Array.isArray(results)) return results;
    if (info && info.primaryIndex >= 0 && results.length === info.topLevel.length) return results[info.primaryIndex];
    return results[0];
  }

  // "IMG_0001.HEIC" -> "IMG_0001.jpg", made unique within one batch.
  function uniqueName(name, used) {
    var dot = name.lastIndexOf(".");
    var base = dot > 0 ? name.slice(0, dot) : name;
    var out = base + ".jpg", n = 2;
    while (used[out.toLowerCase()]) out = base + " (" + n++ + ").jpg";
    used[out.toLowerCase()] = true;
    return out;
  }

  // Scales (w, h) down so that w * h fits in maxPixels, keeping the aspect ratio.
  function fitPixels(w, h, maxPixels) {
    if (w * h <= maxPixels) return { w: w, h: h, scaled: false };
    var s = Math.sqrt(maxPixels / (w * h));
    return { w: Math.max(1, Math.floor(w * s)), h: Math.max(1, Math.floor(h * s)), scaled: true };
  }

  if (window.__NOX_TEST__) {
    window.__noxTest = { sniff: sniff, ftypBrands: ftypBrands, heifInfo: heifInfo, pickPrimary: pickPrimary, uniqueName: uniqueName, fitPixels: fitPixels };
  }

  // ---------- Decoding and encoding (browser only) ----------
  function decodeWithImg(blob) {
    return new Promise(function (resolve, reject) {
      var url = URL.createObjectURL(blob);
      var img = new Image();
      img.onload = function () {
        resolve({ source: img, w: img.naturalWidth, h: img.naturalHeight, done: function () { URL.revokeObjectURL(url); } });
      };
      img.onerror = function () { URL.revokeObjectURL(url); reject(new Error("not decodable")); };
      img.src = url;
    });
  }

  // Lets the browser decode the photo itself. Safari 17 and later decode HEIC; most others don't.
  function decodeNative(blob) {
    var viaImg = function () { return decodeWithImg(blob); };
    if (typeof createImageBitmap !== "function") return viaImg();
    return createImageBitmap(blob).then(function (bmp) {
      if (!bmp.width || !bmp.height) throw new Error("empty");
      return { source: bmp, w: bmp.width, h: bmp.height, done: function () { if (bmp.close) bmp.close(); } };
    }, viaImg);
  }

  function drawToJpeg(source, w, h, quality) {
    return new Promise(function (resolve, reject) {
      var canvas = document.createElement("canvas");
      canvas.width = w;
      canvas.height = h;
      var ctx = canvas.getContext("2d");
      if (!ctx) { reject(new Error("canvas")); return; }
      ctx.fillStyle = "#ffffff"; // JPG has no transparency; see-through areas turn white
      ctx.fillRect(0, 0, w, h);
      ctx.drawImage(source, 0, 0, w, h);
      canvas.toBlob(function (blob) {
        canvas.width = 0;
        canvas.height = 0;
        if (blob && blob.size) resolve(blob); else reject(new Error("canvas"));
      }, "image/jpeg", quality);
    });
  }

  function encodeJpeg(decoded, quality) {
    return drawToJpeg(decoded.source, decoded.w, decoded.h, quality).then(function (blob) {
      return { blob: blob, w: decoded.w, h: decoded.h, scaled: false };
    }, function () {
      var fit = fitPixels(decoded.w, decoded.h, CANVAS_PIXELS);
      if (!fit.scaled) throw new Error("This browser couldn't draw the photo. Try a desktop browser.");
      return drawToJpeg(decoded.source, fit.w, fit.h, quality).then(function (blob) {
        return { blob: blob, w: fit.w, h: fit.h, scaled: true };
      });
    });
  }

  function viaLibrary(file, bytes, quality) {
    return T.loadScript(HEIC2ANY).then(function () {
      if (typeof window.heic2any !== "function") throw new Error("The HEIC decoder didn't load. Reload the page and try again.");
      return window.heic2any({ blob: file, toType: "image/jpeg", quality: quality, multiple: true });
    }).then(function (results) {
      var blob = pickPrimary(results, heifInfo(bytes));
      if (!blob || !blob.size) throw new Error("empty");
      return { blob: blob, w: 0, h: 0, scaled: false, library: true };
    }, function (err) {
      if (err && err.message && /HEIC decoder/.test(err.message)) throw err;
      throw new Error("This HEIC file couldn't be decoded. It may be damaged, or use a variant the decoder doesn't support.");
    });
  }

  function convert(file, bytes, kind, quality) {
    return decodeNative(file).then(function (decoded) {
      return encodeJpeg(decoded, quality).then(function (out) {
        decoded.done();
        return out;
      }, function (err) { decoded.done(); throw err; });
    }, function () {
      if (kind !== "heif") throw new Error("This browser can't read that image.");
      return viaLibrary(file, bytes, quality);
    });
  }

  // ---------- UI ----------
  var zone = $("hj-drop"), statusEl = $("hj-status"), list = $("hj-list"), results = $("hj-results");
  var quality = $("hj-quality"), qualityOut = $("hj-quality-value");
  var downloadAll = $("hj-download-all"), redo = $("hj-redo"), clear = $("hj-clear");
  var items = [];
  var usedNames = {};
  var queue = Promise.resolve();
  var running = 0;

  function q() {
    var v = parseFloat(quality.value);
    return isFinite(v) ? Math.min(1, Math.max(0.3, v)) : 0.9;
  }

  function showQuality() { qualityOut.textContent = Math.round(q() * 100) + "%"; }

  function setItem(item, text, kind) {
    item.meta.textContent = text;
    item.meta.className = "tool-file-meta" + (kind === "error" ? " is-error" : kind === "ok" ? " is-ok" : "");
    item.button.disabled = !item.out;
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
    downloadAll.disabled = done === 0;
    redo.disabled = running > 0 || items.length === 0;
    results.hidden = items.length === 0;
    step(!items.length ? 1 : waiting ? 2 : 3);
    if (!items.length) { T.status(statusEl, ""); return; }
    if (waiting) {
      T.status(statusEl, "Converting… " + done + " of " + items.length + " done.");
    } else {
      var msg = done + (done === 1 ? " photo" : " photos") + " converted";
      if (failed) msg += ", " + failed + " couldn't be";
      T.status(statusEl, msg + ".", failed && !done ? "error" : "ok");
    }
  }

  function addRow(file) {
    var li = document.createElement("li");
    var name = document.createElement("span");
    name.className = "tool-file-name";
    name.textContent = file.name;
    var meta = document.createElement("span");
    meta.className = "tool-file-meta";
    var button = document.createElement("button");
    button.type = "button";
    button.className = "btn btn-outline";
    button.textContent = "Download";
    button.disabled = true;
    var wrap = document.createElement("span");
    wrap.appendChild(name);
    wrap.appendChild(document.createElement("br"));
    wrap.appendChild(meta);
    li.appendChild(wrap);
    li.appendChild(button);
    list.appendChild(li);
    var item = { file: file, li: li, meta: meta, button: button, out: null, failed: false, outName: uniqueName(file.name, usedNames) };
    button.setAttribute("aria-label", "Download " + item.outName);
    button.addEventListener("click", function () {
      if (item.out) T.download(item.out, item.outName);
    });
    return item;
  }

  function process(item) {
    running++;
    item.out = null;
    item.failed = false;
    setItem(item, "Converting…");
    summary();
    var file = item.file;
    var level = q();
    var work = file.size > MAX
      ? Promise.reject(new Error("Over 80 MB. Choose a smaller file."))
      : T.readAsArrayBuffer(file).then(function (buf) {
        var bytes = new Uint8Array(buf);
        var kind = sniff(bytes);
        if (kind === "jpeg") return { passthrough: true };
        if (kind === "avif") throw new Error("This is an AVIF image, not HEIC.");
        if (!kind) throw new Error("Not a HEIC, HEIF or other photo this tool can read.");
        return convert(file, bytes, kind, level);
      });
    return work.then(function (res) {
      if (res.passthrough) {
        item.out = file;
        item.outName = file.name;
        item.button.setAttribute("aria-label", "Download " + file.name);
        setItem(item, "Already a JPG, so it's kept as it is (" + T.bytes(file.size) + ").", "ok");
      } else {
        item.out = res.blob;
        var text = "JPG ready: " + T.bytes(res.blob.size) + " (was " + T.bytes(file.size) + ")";
        if (res.w) text += ", " + res.w + " × " + res.h + " px";
        if (res.scaled) text += ". Scaled down because this browser can't draw a photo that large";
        setItem(item, text + ".", "ok");
      }
    }).catch(function (err) {
      item.failed = true;
      setItem(item, (err && err.message) || "Couldn't convert this file.", "error");
    }).then(function () {
      running--;
      summary();
    });
  }

  function enqueue(item) {
    queue = queue.then(function () { return process(item); });
    return queue;
  }

  function handle(files) {
    if (!files.length) return;
    files.forEach(function (file) {
      var item = addRow(file);
      items.push(item);
      setItem(item, "Waiting…");
    });
    summary();
    files.forEach(function (_, k) { enqueue(items[items.length - files.length + k]); });
  }

  T.dropZone(zone, handle);
  quality.addEventListener("input", showQuality);
  quality.addEventListener("change", function () {
    showQuality();
    if (items.length) T.status(statusEl, "New quality: press \"Convert again\" to redo the list, or add more photos.");
  });
  showQuality();

  downloadAll.addEventListener("click", function () {
    var ready = items.filter(function (i) { return i.out; });
    ready.forEach(function (item, k) {
      setTimeout(function () { T.download(item.out, item.outName); }, k * 400);
    });
    if (ready.length > 1) T.status(statusEl, "Saving " + ready.length + " files. If your browser asks, allow this page to download several files.", "ok");
  });

  redo.addEventListener("click", function () {
    if (running) return;
    items.forEach(function (item) {
      if (item.out === item.file) return; // JPGs that were kept as they are
      setItem(item, "Waiting…");
      enqueue(item);
    });
  });

  clear.addEventListener("click", function () {
    if (running) { T.status(statusEl, "Wait for the conversion to finish, then clear the list."); return; }
    items.forEach(function (item) { item.li.remove(); });
    items = [];
    usedNames = {};
    if (list.replaceChildren) list.replaceChildren();
    summary();
  });
})();
