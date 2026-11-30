/* Photo metadata remover (/free-tools/photo-metadata-remover).
   Cuts EXIF, XMP, IPTC and text metadata out of JPEG, PNG and WebP files without re-encoding the
   image. Runs entirely in the browser: the file is read locally and never sent anywhere. */
(function () {
  "use strict";
  var T = window.NoxTools;
  var EXIFR = "/assets/tools/vendor/exifr-7.1.3.full.umd.js";
  var MAX = 50 * 1024 * 1024;

  var $ = function (id) { return document.getElementById(id); };
  var zone = $("mr-drop"), statusEl = $("mr-status"), result = $("mr-result");
  var found = $("mr-found"), summary = $("mr-summary"), check = $("mr-check");
  var keepOrientation = $("mr-keep-orientation");
  var steps = document.querySelectorAll(".tool-steps li");
  var current = null; // { name, type, cleaned: Blob }

  function step(n) {
    steps.forEach(function (li) {
      if (li.getAttribute("data-step") === String(n)) li.setAttribute("aria-current", "step");
      else li.removeAttribute("aria-current");
    });
  }

  // ---------- JPEG ----------
  // Keeps SOI, APP0 (JFIF), APP2 ICC_PROFILE, APP14 (Adobe color transform), tables and frame
  // markers; drops every other APPn segment (EXIF, XMP, IPTC, MPF extra images...) and comments.
  // Everything from the first SOS marker on is copied unchanged.
  function startsWith(bytes, offset, text) {
    for (var i = 0; i < text.length; i++) {
      if (bytes[offset + i] !== text.charCodeAt(i)) return false;
    }
    return true;
  }

  function jpegOrientation(bytes) {
    var i = 2;
    while (i + 4 < bytes.length && bytes[i] === 0xFF) {
      var marker = bytes[i + 1];
      if (marker === 0xDA) break;
      var len = (bytes[i + 2] << 8) | bytes[i + 3];
      if (marker === 0xE1 && startsWith(bytes, i + 4, "Exif\0\0")) {
        var t = i + 10, little = bytes[t] === 0x49;
        var u16 = function (o) { return little ? bytes[t + o] | (bytes[t + o + 1] << 8) : (bytes[t + o] << 8) | bytes[t + o + 1]; };
        var u32 = function (o) { return little ? (bytes[t + o] | (bytes[t + o + 1] << 8) | (bytes[t + o + 2] << 16) | (bytes[t + o + 3] << 24)) >>> 0 : ((bytes[t + o] << 24) | (bytes[t + o + 1] << 16) | (bytes[t + o + 2] << 8) | bytes[t + o + 3]) >>> 0; };
        var ifd = u32(4), count = u16(ifd);
        for (var e = 0; e < count; e++) {
          var entry = ifd + 2 + e * 12;
          if (u16(entry) === 0x0112) return u16(entry + 8);
        }
        return 1;
      }
      i += 2 + len;
    }
    return 1;
  }

  // A minimal EXIF block holding only the Orientation tag (big-endian TIFF).
  function orientationSegment(value) {
    var tiff = [0x4D, 0x4D, 0x00, 0x2A, 0, 0, 0, 8, 0, 1, 0x01, 0x12, 0, 3, 0, 0, 0, 1, 0, value, 0, 0, 0, 0, 0, 0];
    var payload = [0x45, 0x78, 0x69, 0x66, 0, 0].concat(tiff);
    var len = payload.length + 2;
    return [0xFF, 0xE1, len >> 8, len & 0xFF].concat(payload);
  }

  function cleanJpeg(bytes) {
    if (bytes[0] !== 0xFF || bytes[1] !== 0xD8) throw new Error("This doesn't look like a JPEG file.");
    var out = [new Uint8Array([0xFF, 0xD8])];
    var orientation = keepOrientation.checked ? jpegOrientation(bytes) : 1;
    var insertedOrientation = false;
    var i = 2;
    while (i < bytes.length) {
      if (bytes[i] !== 0xFF) throw new Error("The JPEG structure is damaged, so it can't be cleaned safely.");
      var marker = bytes[i + 1];
      if (marker === 0xFF) { i++; continue; } // fill byte
      if (marker === 0xD9) { out.push(bytes.subarray(i, i + 2)); break; }
      if ((marker >= 0xD0 && marker <= 0xD7) || marker === 0x01) { out.push(bytes.subarray(i, i + 2)); i += 2; continue; }
      var len = (bytes[i + 2] << 8) | bytes[i + 3];
      var end = i + 2 + len;
      if (end > bytes.length) throw new Error("The JPEG file is cut short, so it can't be cleaned safely.");
      var keep = true;
      if (marker >= 0xE1 && marker <= 0xEF) {
        keep = (marker === 0xE2 && startsWith(bytes, i + 4, "ICC_PROFILE\0")) || (marker === 0xEE && startsWith(bytes, i + 4, "Adobe"));
      } else if (marker === 0xFE) {
        keep = false; // comment
      }
      if (marker !== 0xE0 && !insertedOrientation && orientation > 1 && orientation <= 8) {
        out.push(new Uint8Array(orientationSegment(orientation)));
        insertedOrientation = true;
      }
      if (keep) out.push(bytes.subarray(i, end));
      if (marker === 0xDA) { out.push(bytes.subarray(end)); break; } // start of scan: copy the rest as is
      i = end;
    }
    return new Blob(out, { type: "image/jpeg" });
  }

  // ---------- PNG ----------
  var PNG_DROP = { tEXt: 1, zTXt: 1, iTXt: 1, eXIf: 1, tIME: 1 };

  function cleanPng(bytes) {
    var sig = [0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A];
    for (var s = 0; s < 8; s++) if (bytes[s] !== sig[s]) throw new Error("This doesn't look like a PNG file.");
    var view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    var out = [bytes.subarray(0, 8)];
    var i = 8;
    while (i + 12 <= bytes.length) {
      var len = view.getUint32(i);
      var type = String.fromCharCode(bytes[i + 4], bytes[i + 5], bytes[i + 6], bytes[i + 7]);
      var end = i + 12 + len;
      if (end > bytes.length) throw new Error("The PNG file is cut short, so it can't be cleaned safely.");
      if (!PNG_DROP[type]) out.push(bytes.subarray(i, end));
      i = end;
      if (type === "IEND") break;
    }
    return new Blob(out, { type: "image/png" });
  }

  // ---------- WebP ----------
  function cleanWebp(bytes) {
    if (!startsWith(bytes, 0, "RIFF") || !startsWith(bytes, 8, "WEBP")) throw new Error("This doesn't look like a WebP file.");
    var view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    var chunks = [];
    var i = 12;
    while (i + 8 <= bytes.length) {
      var fourcc = String.fromCharCode(bytes[i], bytes[i + 1], bytes[i + 2], bytes[i + 3]);
      var size = view.getUint32(i + 4, true);
      var end = i + 8 + size + (size & 1);
      if (i + 8 + size > bytes.length) throw new Error("The WebP file is cut short, so it can't be cleaned safely.");
      if (fourcc !== "EXIF" && fourcc !== "XMP ") {
        var chunk = bytes.slice(i, Math.min(end, bytes.length));
        if (fourcc === "VP8X") chunk[8] &= ~0x0C; // clear the EXIF (0x08) and XMP (0x04) flags
        chunks.push(chunk);
      }
      i = end;
    }
    var total = 4 + chunks.reduce(function (n, c) { return n + c.length; }, 0);
    var header = new Uint8Array(12);
    header.set([0x52, 0x49, 0x46, 0x46], 0);
    new DataView(header.buffer).setUint32(4, total, true);
    header.set([0x57, 0x45, 0x42, 0x50], 8);
    return new Blob([header].concat(chunks), { type: "image/webp" });
  }

  // exifr doesn't read WebP, so hand it the TIFF structure inside the WebP's EXIF chunk.
  function webpExif(bytes) {
    var view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    var i = 12;
    while (i + 8 <= bytes.length) {
      var fourcc = String.fromCharCode(bytes[i], bytes[i + 1], bytes[i + 2], bytes[i + 3]);
      var size = view.getUint32(i + 4, true);
      if (fourcc === "EXIF") {
        var start = i + 8;
        if (startsWith(bytes, start, "Exif\0\0")) start += 6;
        return bytes.slice(start, i + 8 + size);
      }
      i += 8 + size + (size & 1);
    }
    return null;
  }

  function sniff(bytes) {
    if (bytes[0] === 0xFF && bytes[1] === 0xD8) return "jpeg";
    if (bytes[0] === 0x89 && startsWith(bytes, 1, "PNG")) return "png";
    if (startsWith(bytes, 0, "RIFF") && startsWith(bytes, 8, "WEBP")) return "webp";
    if (startsWith(bytes, 4, "ftyp")) return "heic";
    return "";
  }

  // ---------- Reading metadata (exifr) ----------
  function fmtCoord(v) { return Math.abs(v).toFixed(5) + "°"; }

  function describe(meta) {
    var rows = [];
    if (!meta) return rows;
    if (typeof meta.latitude === "number" && typeof meta.longitude === "number") {
      rows.push(["Location (GPS)", fmtCoord(meta.latitude) + (meta.latitude >= 0 ? " N, " : " S, ") + fmtCoord(meta.longitude) + (meta.longitude >= 0 ? " E" : " W"), true]);
    }
    if (meta.GPSAltitude != null) rows.push(["Altitude", Math.round(meta.GPSAltitude) + " m", true]);
    var date = meta.DateTimeOriginal || meta.CreateDate || meta.ModifyDate;
    if (date) rows.push(["Date taken", date instanceof Date ? date.toLocaleString() : String(date)]);
    var camera = [meta.Make, meta.Model].filter(Boolean).join(" ");
    if (camera) rows.push(["Camera", camera]);
    if (meta.LensModel) rows.push(["Lens", meta.LensModel]);
    if (meta.Software) rows.push(["Software", meta.Software]);
    if (meta.HostComputer) rows.push(["Device", meta.HostComputer]);
    if (meta.Artist || meta.creator) rows.push(["Author", [].concat(meta.Artist || meta.creator).join(", ")]);
    if (meta.Copyright) rows.push(["Copyright", String(meta.Copyright)]);
    if (meta.ImageDescription || meta.description) rows.push(["Description", String(meta.ImageDescription || meta.description)]);
    if (meta.OwnerName || meta.CameraOwnerName) rows.push(["Owner name", String(meta.OwnerName || meta.CameraOwnerName), true]);
    if (meta.BodySerialNumber || meta.SerialNumber) rows.push(["Serial number", String(meta.BodySerialNumber || meta.SerialNumber), true]);
    var known = { latitude: 1, longitude: 1 };
    var other = Object.keys(meta).filter(function (k) { return !known[k]; }).length;
    rows.push(["Fields in total", String(other)]);
    return rows;
  }

  function readMeta(blob) {
    return T.loadScript(EXIFR).then(function () {
      return T.readAsArrayBuffer(blob);
    }).then(function (buf) {
      return window.exifr.parse(buf, { tiff: true, exif: true, gps: true, xmp: true, iptc: true, icc: false, ifd1: true, mergeOutput: true });
    }).catch(function () { return null; });
  }

  function render(rows) {
    found.innerHTML = "";
    rows.forEach(function (r) {
      var div = document.createElement("div");
      var dt = document.createElement("dt");
      var dd = document.createElement("dd");
      dt.textContent = r[0];
      dd.textContent = r[1];
      if (r[2]) dd.className = "is-flag";
      div.appendChild(dt);
      div.appendChild(dd);
      found.appendChild(div);
    });
  }

  function handle(files) {
    var file = files[0];
    if (!file) return;
    result.hidden = true;
    check.textContent = "";
    if (file.size > MAX) { T.status(statusEl, "That file is over 50 MB. Choose a smaller photo.", "error"); return; }
    T.status(statusEl, "Reading " + file.name + "…");
    T.readAsArrayBuffer(file).then(function (buf) {
      var bytes = new Uint8Array(buf);
      var kind = sniff(bytes);
      if (kind === "heic") throw new Error("This is a HEIC photo, which this tool can't clean yet. On iPhone, use Share › Options and turn off Location, as described below.");
      if (!kind) throw new Error("This file isn't a JPEG, PNG or WebP photo.");
      var cleaned = kind === "jpeg" ? cleanJpeg(bytes) : kind === "png" ? cleanPng(bytes) : cleanWebp(bytes);
      current = { name: file.name, kind: kind, cleaned: cleaned };
      var source = kind === "webp" ? (webpExif(bytes) ? new Blob([webpExif(bytes)]) : new Blob([])) : file;
      return readMeta(source).then(function (meta) {
        var rows = describe(meta);
        $("mr-file-name").textContent = file.name;
        if (!meta || rows.length <= 1) {
          summary.textContent = "No EXIF, GPS or XMP data found. The clean copy also drops any text and comment blocks.";
          render([]);
        } else {
          var hasGps = rows.some(function (r) { return r[0] === "Location (GPS)"; });
          summary.textContent = hasGps
            ? "This photo includes the place it was taken. Anyone with the file can see it on a map."
            : "No GPS location, but the photo carries other details about when and how it was taken.";
          render(rows);
        }
        summary.textContent += " Clean copy: " + T.bytes(cleaned.size) + " (original " + T.bytes(file.size) + ").";
        T.status(statusEl, "");
        result.hidden = false;
        step(2);
        if (kind !== "webp") return readMeta(cleaned);
        return T.readAsArrayBuffer(cleaned).then(function (b) {
          var left = webpExif(new Uint8Array(b));
          return left ? readMeta(new Blob([left])) : null;
        });
      }).then(function (after) {
        var left = after && (after.latitude != null || after.Make || after.Model || after.DateTimeOriginal || after.Software);
        check.textContent = left
          ? "Check: some metadata is still readable in the clean copy. Please email us the details so we can fix it."
          : "Check: we read the clean copy back. It has no GPS location, date, camera or software data.";
      });
    }).catch(function (err) {
      T.status(statusEl, err.message || "Something went wrong reading that file.", "error");
    });
  }

  T.dropZone(zone, handle);
  $("mr-download").addEventListener("click", function () {
    if (!current) return;
    var ext = current.kind === "jpeg" ? (T.extension(current.name) === "jpeg" ? "jpeg" : "jpg") : current.kind;
    T.download(current.cleaned, T.baseName(current.name) + "-clean." + ext);
    step(3);
    T.status(statusEl, "Saved. Share the clean copy, not the original.", "ok");
  });
  $("mr-reset").addEventListener("click", function () {
    current = null;
    result.hidden = true;
    T.status(statusEl, "");
    step(1);
    zone.querySelector("input").click();
  });
  keepOrientation.addEventListener("change", function () {
    if (current) T.status(statusEl, "Choose the photo again to apply this.", "");
  });
})();
