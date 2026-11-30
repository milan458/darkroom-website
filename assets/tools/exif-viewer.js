/* EXIF viewer (/free-tools/exif-viewer).
   Shows every metadata field in a photo (EXIF, GPS, XMP, IPTC, ICC), grouped and in plain words, using
   the self-hosted exifr library (/assets/tools/vendor/). Runs entirely in the browser: the photo is
   read locally and never sent anywhere. The map link only opens if the visitor clicks it. */
(function () {
  "use strict";
  var T = window.NoxTools;
  var EXIFR = "/assets/tools/vendor/exifr-7.1.3.full.umd.js";
  var MAX = 100 * 1024 * 1024;

  var $ = function (id) { return document.getElementById(id); };

  // ---------- Pure helpers (also exercised by the tests) ----------
  function startsWith(bytes, offset, text) {
    for (var i = 0; i < text.length; i++) {
      if (bytes[offset + i] !== text.charCodeAt(i)) return false;
    }
    return true;
  }

  function sniff(bytes) {
    if (bytes[0] === 0xFF && bytes[1] === 0xD8) return "jpeg";
    if (bytes[0] === 0x89 && startsWith(bytes, 1, "PNG")) return "png";
    if (startsWith(bytes, 0, "RIFF") && startsWith(bytes, 8, "WEBP")) return "webp";
    if (startsWith(bytes, 0, "II*\0") || startsWith(bytes, 0, "MM\0*")) return "tiff";
    if (startsWith(bytes, 4, "ftyp")) return startsWith(bytes, 8, "avif") ? "avif" : "heic";
    return "";
  }

  var FORMAT_NAME = { jpeg: "JPEG", png: "PNG", webp: "WebP", tiff: "TIFF", heic: "HEIC/HEIF", avif: "AVIF" };

  // exifr doesn't read WebP, so hand it the TIFF structure inside the WebP's EXIF chunk
  // (same approach as the photo metadata remover). Also reports whether an XMP chunk exists.
  function webpChunks(bytes) {
    var view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    var out = { exif: null, xmp: null };
    var i = 12;
    while (i + 8 <= bytes.length) {
      var fourcc = String.fromCharCode(bytes[i], bytes[i + 1], bytes[i + 2], bytes[i + 3]);
      var size = view.getUint32(i + 4, true);
      var end = Math.min(i + 8 + size, bytes.length);
      if (fourcc === "EXIF" && !out.exif) {
        var start = i + 8;
        if (startsWith(bytes, start, "Exif\0\0")) start += 6;
        out.exif = bytes.slice(start, end);
      } else if (fourcc === "XMP " && !out.xmp) {
        out.xmp = bytes.slice(i + 8, end);
      }
      i += 8 + size + (size & 1);
    }
    return out;
  }

  function dmsToDecimal(dms, ref) {
    var v;
    if (typeof dms === "number") v = dms;
    else if (dms && dms.length) v = (Number(dms[0]) || 0) + (Number(dms[1]) || 0) / 60 + (Number(dms[2]) || 0) / 3600;
    else return null;
    if (!isFinite(v)) return null;
    if (ref === "S" || ref === "W" || ref === "South" || ref === "West") v = -Math.abs(v);
    return v;
  }

  // Returns { lat, lng } from exifr's output (grouped by block or merged), or null.
  function gpsFrom(meta) {
    if (!meta) return null;
    var g = meta.gps || meta;
    var lat = typeof g.latitude === "number" ? g.latitude : dmsToDecimal(g.GPSLatitude, g.GPSLatitudeRef);
    var lng = typeof g.longitude === "number" ? g.longitude : dmsToDecimal(g.GPSLongitude, g.GPSLongitudeRef);
    if (lat == null || lng == null || !isFinite(lat) || !isFinite(lng)) return null;
    if (Math.abs(lat) > 90 || Math.abs(lng) > 180) return null;
    return { lat: lat, lng: lng };
  }

  function round(n, digits) {
    var f = Math.pow(10, digits);
    return Math.round(n * f) / f;
  }

  function toDms(v, pos, neg) {
    var a = Math.abs(v);
    var d = Math.floor(a);
    var mFloat = (a - d) * 60;
    var m = Math.floor(mFloat);
    var s = (mFloat - m) * 60;
    if (s >= 59.95) { s = 0; m++; }
    if (m >= 60) { m = 0; d++; }
    return d + "° " + m + "′ " + s.toFixed(1) + "″ " + (v < 0 ? neg : pos);
  }

  function formatGps(gps) {
    return {
      decimal: gps.lat.toFixed(6) + ", " + gps.lng.toFixed(6),
      dms: toDms(gps.lat, "N", "S") + ", " + toDms(gps.lng, "E", "W"),
      mapUrl: "https://www.openstreetmap.org/?mlat=" + round(gps.lat, 6) + "&mlon=" + round(gps.lng, 6) +
        "#map=16/" + round(gps.lat, 6) + "/" + round(gps.lng, 6),
    };
  }

  function pad(n) { return (n < 10 ? "0" : "") + n; }

  // exifr turns EXIF date strings into Dates in local time; show the clock time exactly as recorded.
  function formatDate(d) {
    if (!isDate(d) || isNaN(d.getTime())) return String(d);
    return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate()) + " " +
      pad(d.getHours()) + ":" + pad(d.getMinutes()) + ":" + pad(d.getSeconds());
  }

  function isDate(v) { return Object.prototype.toString.call(v) === "[object Date]"; }

  function formatNumber(n) {
    if (Number.isInteger(n)) return String(n);
    return String(Math.round(n * 10000) / 10000);
  }

  function formatValue(v) {
    if (v == null) return "";
    if (isDate(v)) return formatDate(v);
    if (typeof v === "number") return formatNumber(v);
    if (typeof v === "boolean") return v ? "Yes" : "No";
    if (typeof v === "string") {
      var s = v.replace(/\0+$/, "").trim();
      return s.length > 400 ? s.slice(0, 400) + "…" : s;
    }
    if (ArrayBuffer.isView(v)) {
      if (v.length !== undefined && v.length <= 8) return Array.prototype.map.call(v, formatNumber).join(", ");
      return "Binary data, " + v.byteLength + " bytes";
    }
    if (Array.isArray(v)) {
      if (v.length > 16) return v.length + " values";
      return v.map(formatValue).join(", ");
    }
    if (typeof v === "object") {
      if (v.value !== undefined && Object.keys(v).length <= 2) return formatValue(v.value); // XMP {lang, value}
      var parts = [];
      Object.keys(v).forEach(function (k) { parts.push(k + ": " + formatValue(v[k])); });
      var text = parts.join("; ");
      return text.length > 400 ? text.slice(0, 400) + "…" : text;
    }
    return String(v);
  }

  function exposureTime(t) {
    if (typeof t !== "number" || t <= 0) return formatValue(t);
    if (t >= 1) return formatNumber(round(t, 1)) + " s";
    return "1/" + Math.round(1 / t) + " s";
  }

  // Merges exifr's grouped output into one lookup (first block that has a key wins), so the
  // friendly groups can find a field wherever it was stored (EXIF, XMP or IPTC).
  function flatten(meta) {
    var flat = {};
    Object.keys(meta || {}).forEach(function (block) {
      var b = meta[block];
      if (!b || typeof b !== "object" || isDate(b) || Array.isArray(b) || ArrayBuffer.isView(b)) return;
      Object.keys(b).forEach(function (k) { if (flat[k] === undefined) flat[k] = b[k]; });
    });
    return flat;
  }

  function present(v) {
    if (v == null) return false;
    if (typeof v === "string") return v.replace(/\0+$/, "").trim() !== "";
    return true;
  }

  // Builds the readable groups. Each row is [label, text, flagged].
  function groupMeta(meta) {
    var f = flatten(meta);
    var groups = [];
    function group(title, rows) {
      rows = rows.filter(function (r) { return r && present(r[1]); });
      if (rows.length) groups.push({ title: title, rows: rows });
    }
    function row(label, key, fmt, flag) {
      var v = f[key];
      if (!present(v)) return null;
      return [label, fmt ? fmt(v, f) : formatValue(v), !!flag];
    }
    function first(label, keys, flag) {
      for (var i = 0; i < keys.length; i++) {
        var r = row(label, keys[i], null, flag);
        if (r) return r;
      }
      return null;
    }

    var gps = gpsFrom(meta) || gpsFrom(f);
    var gpsText = gps ? formatGps(gps) : null;
    group("Location", [
      gpsText ? ["Coordinates", gpsText.decimal, true] : null,
      gpsText ? ["In degrees", gpsText.dms, true] : null,
      row("Altitude", "GPSAltitude", function (v) {
        var below = f.GPSAltitudeRef === 1 || /below/i.test(String(f.GPSAltitudeRef));
        return (below ? "-" : "") + formatNumber(round(Number(v), 1)) + " m" + (below ? " (below sea level)" : "");
      }, true),
      row("Accuracy", "GPSHPositioningError", function (v) { return "± " + formatNumber(round(Number(v), 1)) + " m"; }, true),
      row("Facing", "GPSImgDirection", function (v) {
        var ref = String(f.GPSImgDirectionRef || "");
        return formatNumber(round(Number(v), 1)) + "°" + (/^M/.test(ref) ? " (magnetic north)" : /^T/.test(ref) ? " (true north)" : "");
      }),
      row("Speed", "GPSSpeed", function (v) {
        var unit = { K: "km/h", M: "mph", N: "knots" }[String(f.GPSSpeedRef || "K").charAt(0)] || "";
        return formatNumber(round(Number(v), 2)) + " " + unit;
      }),
      first("Place name", ["Sub-location", "Sublocation", "Location", "City", "State", "Province-State", "Country", "Country-PrimaryLocationName"], true),
    ]);

    group("Camera & lens", [
      row("Make", "Make"),
      row("Model", "Model"),
      first("Lens", ["LensModel", "Lens"]),
      row("Lens maker", "LensMake"),
      row("Focal length", "FocalLength", function (v) { return formatNumber(round(Number(v), 2)) + " mm"; }),
      row("35 mm equivalent", "FocalLengthIn35mmFormat", function (v) { return formatValue(v) + " mm"; }),
      first("Camera serial number", ["BodySerialNumber", "SerialNumber", "InternalSerialNumber"], true),
      row("Lens serial number", "LensSerialNumber", null, true),
      first("Camera owner", ["CameraOwnerName", "OwnerName"], true),
    ]);

    var offset = f.OffsetTimeOriginal || f.OffsetTime;
    group("Date & time", [
      row("Taken", "DateTimeOriginal", function (v) { return formatValue(v) + (offset ? " (UTC" + offset + ")" : ""); }),
      row("Digitized", "CreateDate"),
      row("Modified", "ModifyDate", function (v) { return formatValue(v) + (f.OffsetTime ? " (UTC" + f.OffsetTime + ")" : ""); }),
      f.GPSDateStamp || f.GPSTimeStamp
        ? ["GPS clock (UTC)", [formatValue(f.GPSDateStamp), Array.isArray(f.GPSTimeStamp) ? f.GPSTimeStamp.map(function (n) { return pad(Math.floor(n)); }).join(":") : formatValue(f.GPSTimeStamp)].filter(Boolean).join(" ")]
        : null,
      first("Date created (XMP/IPTC)", ["DateCreated", "DateTimeCreated"]),
    ]);

    group("Exposure", [
      row("Shutter speed", "ExposureTime", exposureTime),
      row("Aperture", "FNumber", function (v) { return "f/" + formatNumber(round(Number(v), 1)); }),
      first("ISO", ["ISO", "ISOSpeedRatings", "PhotographicSensitivity"]),
      row("Exposure compensation", "ExposureCompensation", function (v) { return formatNumber(round(Number(v), 2)) + " EV"; }),
      row("Exposure program", "ExposureProgram"),
      row("Exposure mode", "ExposureMode"),
      row("Metering", "MeteringMode"),
      row("Flash", "Flash"),
      row("White balance", "WhiteBalance"),
      row("Scene type", "SceneCaptureType"),
    ]);

    group("Software & device", [
      row("Software", "Software"),
      row("Device", "HostComputer"),
      row("Created with", "CreatorTool"),
      first("Author", ["Artist", "creator", "By-line", "Creator"], true),
      first("Copyright", ["Copyright", "rights", "CopyrightNotice"]),
      first("Description", ["ImageDescription", "description", "Caption-Abstract", "UserComment"], true),
      row("Rating", "Rating"),
    ]);

    group("Image", [
      first("Width", ["ExifImageWidth", "ImageWidth", "PixelXDimension"]),
      first("Height", ["ExifImageHeight", "ImageHeight", "PixelYDimension"]),
      row("Orientation", "Orientation"),
      row("Color space", "ColorSpace"),
      row("Color profile", "ProfileDescription"),
    ]);

    var raw = [];
    var count = 0;
    Object.keys(meta || {}).forEach(function (block) {
      var b = meta[block];
      if (!b || typeof b !== "object" || isDate(b) || Array.isArray(b) || ArrayBuffer.isView(b)) return;
      var rows = Object.keys(b).filter(function (k) { return present(b[k]); }).map(function (k) { return [k, formatValue(b[k])]; });
      if (rows.length) { raw.push({ block: block, rows: rows }); count += rows.length; }
    });
    var personal = groups.some(function (g) { return g.title !== "Image"; });
    return { groups: groups, raw: raw, count: count, gps: gps, gpsText: gpsText, personal: personal };
  }

  var BLOCK_NAME = {
    ifd0: "Main image (IFD0)", exif: "EXIF", gps: "GPS", interop: "Interoperability", ifd1: "Thumbnail (IFD1)",
    iptc: "IPTC", icc: "Color profile (ICC)", jfif: "JFIF", ihdr: "PNG header", xmp: "XMP", makerNote: "Maker note",
  };
  function blockName(b) { return BLOCK_NAME[b] || ("XMP (" + b + ")"); }

  var PARSE_OPTIONS = {
    tiff: true, ifd0: true, exif: true, gps: true, interop: true, ifd1: true, xmp: true, iptc: true, icc: true,
    jfif: true, ihdr: true, makerNote: false, userComment: true, multiSegment: true,
    mergeOutput: false, translateKeys: true, translateValues: true, reviveValues: true, sanitize: true,
  };

  var SIMPLE_OPTIONS = { tiff: true, exif: true, gps: true, xmp: true, iptc: true, icc: false, ifd1: false, mergeOutput: false };

  if (window.__NOX_TEST__) {
    window.__noxTest = { sniff: sniff, webpChunks: webpChunks, dmsToDecimal: dmsToDecimal, gpsFrom: gpsFrom, formatGps: formatGps, formatDate: formatDate, formatValue: formatValue, exposureTime: exposureTime, groupMeta: groupMeta, PARSE_OPTIONS: PARSE_OPTIONS };
  }

  // ---------- UI ----------
  var zone = $("ev-drop"), statusEl = $("ev-status"), result = $("ev-result");
  var summaryEl = $("ev-summary"), groupsEl = $("ev-groups"), rawEl = $("ev-raw-body"), rawCount = $("ev-raw-count");
  var gpsBox = $("ev-gps"), gpsDecimal = $("ev-gps-decimal"), gpsDms = $("ev-gps-dms"), mapLink = $("ev-map");
  var removeHelp = $("ev-remove-help");
  var steps = document.querySelectorAll(".tool-steps li");
  var currentGps = "";

  function step(n) {
    Array.prototype.forEach.call(steps, function (li) {
      if (li.getAttribute("data-step") === String(n)) li.setAttribute("aria-current", "step");
      else li.removeAttribute("aria-current");
    });
  }

  function clear(el) {
    if (el.replaceChildren) el.replaceChildren(); else el.innerHTML = "";
  }

  function kvList(rows) {
    var dl = document.createElement("dl");
    dl.className = "tool-kv";
    rows.forEach(function (r) {
      var div = document.createElement("div");
      var dt = document.createElement("dt");
      var dd = document.createElement("dd");
      dt.textContent = r[0];
      dd.textContent = r[1];
      if (r[2]) dd.className = "is-flag";
      div.appendChild(dt);
      div.appendChild(dd);
      dl.appendChild(div);
    });
    return dl;
  }

  function render(view) {
    clear(groupsEl);
    view.groups.forEach(function (g) {
      if (g.title === "Location" && view.gps) {
        g = { title: g.title, rows: g.rows.filter(function (r) { return r[0] !== "Coordinates" && r[0] !== "In degrees"; }) };
        if (!g.rows.length) return;
        g.title = "More location details";
      }
      var section = document.createElement("div");
      var h = document.createElement("h3");
      h.className = "tool-label";
      h.textContent = g.title;
      section.appendChild(h);
      section.appendChild(kvList(g.rows));
      groupsEl.appendChild(section);
    });
    clear(rawEl);
    view.raw.forEach(function (b) {
      var p = document.createElement("p");
      p.className = "tool-label";
      p.textContent = blockName(b.block) + " · " + b.rows.length;
      rawEl.appendChild(p);
      rawEl.appendChild(kvList(b.rows));
    });
    rawCount.textContent = String(view.count);
  }

  function showGps(view) {
    if (!view.gps) {
      gpsBox.hidden = true;
      currentGps = "";
      mapLink.setAttribute("href", "#");
      return;
    }
    currentGps = view.gpsText.decimal;
    gpsDecimal.textContent = view.gpsText.decimal;
    gpsDms.textContent = view.gpsText.dms;
    mapLink.setAttribute("href", view.gpsText.mapUrl);
    gpsBox.hidden = false;
  }

  function parse(kind, bytes) {
    return T.loadScript(EXIFR).then(function () {
      if (!window.exifr) throw new Error("The metadata reader didn't load. Reload the page and try again.");
      var notes = [];
      var input = bytes.buffer.byteLength === bytes.byteLength ? bytes.buffer : bytes.slice().buffer;
      if (kind === "webp") {
        var chunks = webpChunks(bytes);
        if (chunks.xmp) notes.push("This WebP also has an XMP block, which this viewer doesn't break down.");
        if (!chunks.exif) return { meta: null, notes: notes };
        input = chunks.exif.slice().buffer;
      }
      var done = function (meta) { return { meta: meta || null, notes: notes }; };
      return window.exifr.parse(input, PARSE_OPTIONS).then(done, function (err) {
        if (/unknown file format/i.test(String(err && err.message))) throw new Error("This file format isn't supported.");
        // A damaged or unusual block can trip the full read; try again with the core blocks only.
        return window.exifr.parse(input, SIMPLE_OPTIONS).then(done, function () {
          throw new Error("The metadata in this file couldn't be read. It may be damaged.");
        });
      });
    });
  }

  function handle(files) {
    var file = files[0];
    if (!file) return;
    result.hidden = true;
    if (file.size > MAX) { T.status(statusEl, "That file is over 100 MB. Choose a smaller photo.", "error"); return; }
    T.status(statusEl, "Reading " + file.name + "…");
    T.readAsArrayBuffer(file).then(function (buf) {
      var bytes = new Uint8Array(buf);
      var kind = sniff(bytes);
      if (!kind) throw new Error("This file isn't a JPEG, HEIC, PNG, WebP or TIFF photo.");
      return parse(kind, bytes).then(function (res) {
        var view = groupMeta(res.meta);
        $("ev-file-name").textContent = file.name;
        $("ev-file-info").textContent = FORMAT_NAME[kind] + ", " + T.bytes(file.size);
        var text;
        if (!view.count) {
          text = "No EXIF, GPS, XMP or IPTC metadata found in this file. It may have been removed already, for example by a messaging app.";
        } else if (view.gps) {
          text = "This photo records where it was taken. Anyone who gets the original file can see the spot on a map.";
        } else if (!view.personal) {
          text = "No location, date or camera details found, only technical fields such as the image size or color profile.";
        } else {
          text = "No GPS location in this file, but it carries other details about the photo, listed below.";
        }
        if (view.count) text += " " + view.count + (view.count === 1 ? " field" : " fields") + " in total.";
        if (res.notes.length) text += " " + res.notes.join(" ");
        summaryEl.textContent = text;
        showGps(view);
        render(view);
        removeHelp.textContent = kind === "heic" || kind === "avif" || kind === "tiff"
          ? "The metadata remover takes JPEG, PNG and WebP. For a " + FORMAT_NAME[kind] + " file, convert it to JPG first, or on iPhone share it with Options › Location turned off."
          : "The metadata remover saves a copy without this data, and it runs in your browser too.";
        T.status(statusEl, "");
        result.hidden = false;
        step(2);
      });
    }).catch(function (err) {
      T.status(statusEl, (err && err.message) || "Something went wrong reading that file.", "error");
    });
  }

  T.dropZone(zone, handle);
  $("ev-copy").addEventListener("click", function () {
    if (currentGps) T.copyText(currentGps, $("ev-copy"));
  });
  mapLink.addEventListener("click", function (e) {
    if (!currentGps && e && e.preventDefault) e.preventDefault();
  });
  $("ev-remove").addEventListener("click", function () { step(3); });
  $("ev-reset").addEventListener("click", function () {
    result.hidden = true;
    currentGps = "";
    T.status(statusEl, "");
    step(1);
    zone.querySelector("input").click();
  });
})();
