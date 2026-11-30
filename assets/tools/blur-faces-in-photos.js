/* Blur faces in photos (/free-tools/blur-faces-in-photos).
   You draw boxes over faces, plates or screens; each box is blurred, pixelated or filled solid. The
   effect is applied to the actual pixels of the saved image (nothing is layered on top), and the
   saved file is drawn fresh from pixels, so it carries no EXIF, GPS or camera data. No face
   detection, no models, no uploads: everything happens in this browser tab. */
(function () {
  "use strict";

  var MAX_PIXELS = 16777216; // 4096 × 4096, the canvas limit on iPhone and iPad

  // ---------- Pure helpers (also tested in node) ----------
  function clamp(v, lo, hi) { return v < lo ? lo : v > hi ? hi : v; }

  // Rectangle from two corner points, clipped to the image and rounded to whole pixels.
  function normRect(x1, y1, x2, y2, W, H) {
    var x = Math.round(clamp(Math.min(x1, x2), 0, W)), y = Math.round(clamp(Math.min(y1, y2), 0, H));
    var r = Math.round(clamp(Math.max(x1, x2), 0, W)), b = Math.round(clamp(Math.max(y1, y2), 0, H));
    return { x: x, y: y, w: r - x, h: b - y };
  }

  // Keeps a box inside the image with at least 1 × 1 pixel.
  function clampRect(rc, W, H) {
    var w = clamp(Math.round(rc.w), 1, W), h = clamp(Math.round(rc.h), 1, H);
    return { x: clamp(Math.round(rc.x), 0, W - w), y: clamp(Math.round(rc.y), 0, H - h), w: w, h: h };
  }

  // Index of the topmost region under the point, or -1.
  function hitTest(regions, px, py) {
    for (var i = regions.length - 1; i >= 0; i--) {
      var r = regions[i];
      if (px >= r.x && px <= r.x + r.w && py >= r.y && py <= r.y + r.h) return i;
    }
    return -1;
  }

  // Arrow-key change: move by (dx, dy), or with resize=true grow/shrink width and height.
  function nudge(rc, dx, dy, resize, W, H) {
    if (resize) return clampRect({ x: rc.x, y: rc.y, w: Math.min(rc.w + dx, W - rc.x), h: Math.min(rc.h + dy, H - rc.y) }, W, H);
    return clampRect({ x: rc.x + dx, y: rc.y + dy, w: rc.w, h: rc.h }, W, H);
  }

  // Strength 1–10 → pixels, relative to the box so a face is hidden whatever the photo's size.
  function effectSize(effect, strength, w, h) {
    var m = Math.min(w, h), s = clamp(strength, 1, 10);
    if (effect === "pixelate") return Math.max(4, Math.round(m * (0.06 + 0.024 * s))); // block size: about 12 to 3 blocks across
    if (effect === "blur") return Math.max(4, Math.round(m * (0.05 + 0.025 * s)));      // blur radius
    return 0;
  }

  // Replaces each block with its average color. Many different originals give the same blocks,
  // so the detail inside a block is gone for good.
  function pixelateData(d, w, h, block) {
    block = Math.max(1, block | 0);
    for (var by = 0; by < h; by += block) {
      var bh = Math.min(block, h - by);
      for (var bx = 0; bx < w; bx += block) {
        var bw = Math.min(block, w - bx), r = 0, g = 0, b = 0, a = 0, n = bw * bh, x, y, o;
        for (y = by; y < by + bh; y++) for (x = bx, o = (y * w + bx) * 4; x < bx + bw; x++, o += 4) { r += d[o]; g += d[o + 1]; b += d[o + 2]; a += d[o + 3]; }
        r = Math.round(r / n); g = Math.round(g / n); b = Math.round(b / n); a = Math.round(a / n);
        for (y = by; y < by + bh; y++) for (x = bx, o = (y * w + bx) * 4; x < bx + bw; x++, o += 4) { d[o] = r; d[o + 1] = g; d[o + 2] = b; d[o + 3] = a; }
      }
    }
    return d;
  }

  // One horizontal and one vertical box-blur pass with edge clamping (sliding window, O(n)).
  function boxPass(src, dst, w, h, r, horizontal) {
    var len = horizontal ? w : h, lines = horizontal ? h : w, step = horizontal ? 4 : w * 4, div = 2 * r + 1;
    for (var l = 0; l < lines; l++) {
      var base = horizontal ? l * w * 4 : l * 4;
      for (var c = 0; c < 4; c++) {
        var sum = 0, i;
        for (i = -r; i <= r; i++) sum += src[base + clamp(i, 0, len - 1) * step + c];
        for (i = 0; i < len; i++) {
          dst[base + i * step + c] = Math.round(sum / div);
          sum += src[base + Math.min(i + r + 1, len - 1) * step + c] - src[base + Math.max(i - r, 0) * step + c];
        }
      }
    }
  }

  function boxBlurData(d, w, h, radius, passes) {
    var r = Math.max(1, radius | 0), tmp = new Uint8ClampedArray(d.length);
    for (var p = 0; p < (passes || 3); p++) {
      boxPass(d, tmp, w, h, r, true);
      boxPass(tmp, d, w, h, r, false);
    }
    return d;
  }

  // Strong blur: first average into blocks (throws the fine detail away), then three box-blur passes
  // so it looks smooth. A plain light blur can sometimes be partly undone; this can't be.
  function strongBlurData(d, w, h, radius) {
    pixelateData(d, w, h, Math.max(2, Math.round(radius / 2)));
    return boxBlurData(d, w, h, radius, 3);
  }

  function fillData(d, rgb) {
    for (var o = 0; o < d.length; o += 4) { d[o] = rgb[0]; d[o + 1] = rgb[1]; d[o + 2] = rgb[2]; d[o + 3] = 255; }
    return d;
  }

  // Applies every region to a 2D context, in order, changing its pixels.
  function applyRegions(ctx, regions) {
    regions.forEach(function (r) {
      if (r.w < 1 || r.h < 1) return;
      var img = ctx.getImageData(r.x, r.y, r.w, r.h), d = img.data;
      if (r.effect === "box") fillData(d, [0, 0, 0]);
      else if (r.effect === "pixelate") pixelateData(d, r.w, r.h, effectSize("pixelate", r.strength, r.w, r.h));
      else strongBlurData(d, r.w, r.h, effectSize("blur", r.strength, r.w, r.h));
      ctx.putImageData(img, r.x, r.y);
    });
  }

  if (window.__NOX_TEST__) {
    window.__noxTest = { normRect: normRect, clampRect: clampRect, hitTest: hitTest, nudge: nudge, effectSize: effectSize,
      pixelateData: pixelateData, boxBlurData: boxBlurData, strongBlurData: strongBlurData, fillData: fillData, applyRegions: applyRegions };
  }

  // ---------- Page ----------
  var T = window.NoxTools;
  var $ = function (id) { return document.getElementById(id); };
  if (!T || !$("bf-canvas")) return;
  var MAX_FILE = 50 * 1024 * 1024;
  var NAMES = { blur: "Blur", pixelate: "Pixelate", box: "Solid box" };

  var zone = $("bf-drop"), statusEl = $("bf-status"), editor = $("bf-editor");
  var view = $("bf-canvas"), viewCtx = null;
  var strength = $("bf-strength"), strengthLabel = $("bf-strength-label"), strengthField = $("bf-strength-field");
  var list = $("bf-regions"), countEl = $("bf-count");
  var format = $("bf-format"), quality = $("bf-quality"), qualityField = $("bf-quality-field"), qualityValue = $("bf-quality-value");
  var effectBtns = { blur: $("bf-effect-blur"), pixelate: $("bf-effect-pixelate"), box: $("bf-effect-box") };
  var steps = document.querySelectorAll(".tool-steps li");

  var src = null, work = null, workCtx = null; // original pixels and the redacted copy, both full size
  var W = 0, H = 0, fileName = "";
  var regions = [], selected = -1, undoStack = [];
  var effect = "blur";
  var drag = null, rafPending = false, pendingSnap = null;

  function step(n) {
    Array.prototype.forEach.call(steps, function (li) {
      if (li.getAttribute("data-step") === String(n)) li.setAttribute("aria-current", "step");
      else li.removeAttribute("aria-current");
    });
  }

  function snapshot() { return JSON.stringify({ regions: regions, selected: selected }); }
  function pushUndo(snap) {
    undoStack.push(snap || snapshot());
    if (undoStack.length > 60) undoStack.shift();
  }

  function cssVar(name, fallback) {
    try { return getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback; } catch (e) { return fallback; }
  }

  // Redraws the redacted copy (only when the boxes change) and the on-screen view with outlines.
  function render(effectsChanged) {
    if (!work) return;
    if (effectsChanged !== false) {
      workCtx.clearRect(0, 0, W, H);
      workCtx.drawImage(src, 0, 0);
      applyRegions(workCtx, regions);
    }
    viewCtx.clearRect(0, 0, W, H);
    viewCtx.drawImage(work, 0, 0);
    var box = view.getBoundingClientRect();
    var px = box.width ? W / box.width : 1; // image pixels per CSS pixel
    var accent = cssVar("--safelight", "#ff453a");
    function outline(r, isSel, dashed) {
      viewCtx.setLineDash(dashed ? [6 * px, 4 * px] : []);
      viewCtx.lineWidth = 4 * px;
      viewCtx.strokeStyle = "rgba(0,0,0,0.75)";
      viewCtx.strokeRect(r.x, r.y, r.w, r.h);
      viewCtx.lineWidth = 2 * px;
      viewCtx.strokeStyle = isSel ? accent : "#ffffff";
      viewCtx.strokeRect(r.x, r.y, r.w, r.h);
    }
    regions.forEach(function (r, i) { outline(r, i === selected, false); });
    if (drag && drag.mode === "draw" && drag.rect) outline(drag.rect, true, true);
    viewCtx.setLineDash([]);
  }

  function scheduleRender() {
    if (rafPending) return;
    rafPending = true;
    (window.requestAnimationFrame || function (f) { return setTimeout(f, 16); })(function () { rafPending = false; render(true); });
  }

  function describe(r, i) { return "Box " + (i + 1) + ": " + NAMES[r.effect] + ", " + r.w + " × " + r.h + " px"; }

  function renderList() {
    list.innerHTML = "";
    regions.forEach(function (r, i) {
      var li = document.createElement("li");
      var pick = document.createElement("button");
      pick.type = "button";
      pick.className = "bf-pick";
      pick.textContent = describe(r, i);
      pick.setAttribute("aria-pressed", i === selected ? "true" : "false");
      pick.addEventListener("click", function () { select(i); view.focus(); });
      var rm = document.createElement("button");
      rm.type = "button";
      rm.className = "btn btn-outline btn-sm bf-remove";
      rm.textContent = "Remove";
      rm.setAttribute("aria-label", "Remove box " + (i + 1));
      rm.addEventListener("click", function () { removeRegion(i); });
      li.appendChild(pick);
      li.appendChild(rm);
      list.appendChild(li);
    });
    countEl.textContent = regions.length ? regions.length + (regions.length === 1 ? " box" : " boxes") + ". Each one is applied to the saved photo."
      : "No boxes yet. Drag across a face, a number plate or a screen, or use Add box in center.";
    $("bf-undo").disabled = !undoStack.length;
    $("bf-clear").disabled = !regions.length;
    syncControls();
  }

  function syncControls() {
    var cur = selected >= 0 ? regions[selected] : null;
    if (cur) effect = cur.effect; // new boxes follow what the controls show
    var e = effect;
    Object.keys(effectBtns).forEach(function (k) { effectBtns[k].setAttribute("aria-pressed", k === e ? "true" : "false"); });
    if (cur) strength.value = String(cur.strength);
    strengthField.hidden = e === "box";
    strengthLabel.textContent = e === "pixelate" ? "Block size" : "Blur strength";
    var size = cur ? effectSize(e, cur.strength, cur.w, cur.h) : 0;
    $("bf-strength-value").textContent = strength.value + " of 10" + (size ? " (" + (e === "pixelate" ? "blocks " : "radius ") + size + " px)" : "");
  }

  function select(i) {
    selected = i;
    renderList();
    render(false);
    if (i >= 0) T.status(statusEl, describe(regions[i], i) + " selected. Arrow keys move it; Shift and arrow keys resize it.");
  }

  function addRegion(rc) {
    pushUndo();
    regions.push({ x: rc.x, y: rc.y, w: rc.w, h: rc.h, effect: effect, strength: Number(strength.value) || 6 });
    selected = regions.length - 1;
    renderList();
    render(true);
    step(2);
    T.status(statusEl, describe(regions[selected], selected) + " added.");
  }

  function removeRegion(i) {
    pushUndo();
    regions.splice(i, 1);
    selected = regions.length ? Math.min(i, regions.length - 1) : -1;
    renderList();
    render(true);
    T.status(statusEl, "Box removed.");
  }

  // CSS pixel position of a pointer event → image pixels.
  function toImage(e) {
    var b = view.getBoundingClientRect();
    return { x: (e.clientX - b.left) * W / b.width, y: (e.clientY - b.top) * H / b.height };
  }

  function onPointerDown(e) {
    if (!work || (e.button !== undefined && e.button !== 0)) return;
    e.preventDefault();
    view.focus();
    var p = toImage(e);
    var hit = hitTest(regions, p.x, p.y);
    if (hit >= 0) {
      selected = hit;
      drag = { mode: "move", start: p, orig: { x: regions[hit].x, y: regions[hit].y }, snap: snapshot(), moved: false };
      renderList();
      render(false);
    } else {
      drag = { mode: "draw", start: p, rect: null };
    }
    if (view.setPointerCapture && e.pointerId !== undefined) { try { view.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ } }
  }

  function onPointerMove(e) {
    if (!drag) return;
    var p = toImage(e);
    if (drag.mode === "draw") {
      drag.rect = normRect(drag.start.x, drag.start.y, p.x, p.y, W, H);
      render(false);
    } else {
      var r = regions[selected];
      var moved = clampRect({ x: drag.orig.x + p.x - drag.start.x, y: drag.orig.y + p.y - drag.start.y, w: r.w, h: r.h }, W, H);
      if (moved.x !== r.x || moved.y !== r.y) { r.x = moved.x; r.y = moved.y; drag.moved = true; scheduleRender(); }
    }
  }

  function onPointerUp() {
    if (!drag) return;
    var d = drag;
    drag = null;
    if (d.mode === "draw") {
      var b = view.getBoundingClientRect(), minSize = Math.max(4, 8 * W / (b.width || W));
      if (d.rect && d.rect.w >= minSize && d.rect.h >= minSize) addRegion(d.rect);
      else { selected = -1; renderList(); render(false); }
    } else if (d.moved) {
      pushUndo(d.snap);
      renderList();
      render(true);
      T.status(statusEl, describe(regions[selected], selected) + " moved.");
    }
  }

  function onKey(e) {
    if ((e.key === "z" || e.key === "Z") && (e.metaKey || e.ctrlKey)) { e.preventDefault(); undo(); return; }
    if (selected < 0 || !work) return;
    if (e.key === "Delete" || e.key === "Backspace") { e.preventDefault(); removeRegion(selected); return; }
    if (e.key === "Escape") { select(-1); T.status(statusEl, "No box selected."); return; }
    var dirs = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
    var dir = dirs[e.key];
    if (!dir) return;
    e.preventDefault();
    var stepPx = Math.max(1, Math.round(Math.min(W, H) / (e.altKey ? 400 : 50)));
    var r = regions[selected];
    var next = nudge(r, dir[0] * stepPx, dir[1] * stepPx, e.shiftKey, W, H);
    if (next.x === r.x && next.y === r.y && next.w === r.w && next.h === r.h) return;
    pushUndo();
    r.x = next.x; r.y = next.y; r.w = next.w; r.h = next.h;
    renderList();
    scheduleRender();
    T.status(statusEl, describe(r, selected) + ", at " + r.x + ", " + r.y + ".");
  }

  function undo() {
    if (!undoStack.length) return;
    var s = JSON.parse(undoStack.pop());
    regions = s.regions;
    selected = s.selected;
    renderList();
    render(true);
    T.status(statusEl, "Undone.");
  }

  function setEffect(name) {
    effect = name;
    if (selected >= 0 && regions[selected].effect !== name) {
      pushUndo();
      regions[selected].effect = name;
      render(true);
    }
    renderList();
  }

  function loadImage(file) {
    var opts = { imageOrientation: "from-image" };
    var viaBitmap = typeof createImageBitmap === "function"
      ? createImageBitmap(file, opts).then(function (b) { return { src: b, w: b.width, h: b.height }; })
      : Promise.reject(new Error("no-bitmap"));
    return viaBitmap.catch(function () {
      // Older browsers: an <img> also follows the EXIF rotation in current Safari, Chrome and Firefox.
      return new Promise(function (resolve, reject) {
        var url = URL.createObjectURL(file);
        var img = new Image();
        img.onload = function () { resolve({ src: img, w: img.naturalWidth, h: img.naturalHeight, url: url }); };
        img.onerror = function () { URL.revokeObjectURL(url); reject(new Error("decode")); };
        img.src = url;
      });
    });
  }

  function handle(files) {
    var file = files[0];
    if (!file) return;
    if (file.size > MAX_FILE) { T.status(statusEl, "That file is over 50 MB. Choose a smaller photo.", "error"); return; }
    T.status(statusEl, "Opening " + file.name + "…");
    loadImage(file).then(function (im) {
      var scale = im.w * im.h > MAX_PIXELS ? Math.sqrt(MAX_PIXELS / (im.w * im.h)) : 1;
      W = Math.max(1, Math.floor(im.w * scale)); H = Math.max(1, Math.floor(im.h * scale));
      src = document.createElement("canvas");
      src.width = W; src.height = H;
      src.getContext("2d").drawImage(im.src, 0, 0, W, H);
      if (im.src.close) im.src.close();
      if (im.url) URL.revokeObjectURL(im.url);
      work = document.createElement("canvas");
      work.width = W; work.height = H;
      workCtx = work.getContext("2d", { willReadFrequently: true });
      view.width = W; view.height = H;
      viewCtx = view.getContext("2d");
      fileName = file.name;
      regions = []; selected = -1; undoStack = [];
      editor.hidden = false;
      zone.hidden = true;
      $("bf-file-name").textContent = file.name + " · " + W + " × " + H + " px" + (scale < 1 ? " (scaled down from " + im.w + " × " + im.h + " so phones can handle it)" : "");
      renderList();
      render(true);
      step(2);
      T.status(statusEl, "Photo open. Drag across each face or detail you want to hide.");
    }).catch(function () {
      var heic = /\.(heic|heif)$/i.test(file.name);
      T.status(statusEl, heic ? "This browser can't open HEIC photos. Convert it to JPG first (see the link below the box)."
        : "This browser can't open that file as a photo. Try a JPEG, PNG or WebP.", "error");
    });
  }

  function save() {
    if (!work) return;
    var type = format.value === "png" ? "image/png" : "image/jpeg";
    var out = work;
    if (type === "image/jpeg") {
      // JPEG has no transparency: put the photo on white so transparent areas don't turn black.
      out = document.createElement("canvas");
      out.width = W; out.height = H;
      var c = out.getContext("2d");
      c.fillStyle = "#ffffff";
      c.fillRect(0, 0, W, H);
      c.drawImage(work, 0, 0);
    }
    out.toBlob(function (blob) {
      if (!blob) { T.status(statusEl, "This browser couldn't save the photo. Try PNG, or another browser.", "error"); return; }
      var name = T.baseName(fileName) + "-redacted." + (type === "image/png" ? "png" : "jpg");
      T.download(blob, name);
      step(3);
      T.status(statusEl, "Saved " + name + " (" + T.bytes(blob.size) + ", " + W + " × " + H + " px). It has no location, date or camera data. Check it before you share it.", "ok");
    }, type, type === "image/jpeg" ? Number(quality.value) / 100 : undefined);
  }

  function updateFormat() {
    qualityField.hidden = format.value === "png";
    qualityValue.textContent = quality.value + "%";
  }

  T.dropZone(zone, handle);
  view.addEventListener("pointerdown", onPointerDown);
  view.addEventListener("pointermove", onPointerMove);
  view.addEventListener("pointerup", onPointerUp);
  view.addEventListener("pointercancel", onPointerUp);
  view.addEventListener("keydown", onKey);
  Object.keys(effectBtns).forEach(function (k) { effectBtns[k].addEventListener("click", function () { setEffect(k); }); });
  strength.addEventListener("input", function () {
    if (selected >= 0) {
      if (!pendingSnap) pendingSnap = snapshot();
      regions[selected].strength = Number(strength.value);
      scheduleRender();
    }
    syncControls();
  });
  strength.addEventListener("change", function () {
    if (pendingSnap) { pushUndo(pendingSnap); pendingSnap = null; renderList(); }
  });
  $("bf-add").addEventListener("click", function () {
    if (!work) return;
    var s = Math.max(8, Math.round(Math.min(W, H) * 0.3));
    addRegion(clampRect({ x: (W - s) / 2, y: (H - s) / 2, w: s, h: s }, W, H));
    view.focus();
  });
  $("bf-undo").addEventListener("click", undo);
  $("bf-clear").addEventListener("click", function () {
    if (!regions.length) return;
    pushUndo();
    regions = []; selected = -1;
    renderList();
    render(true);
    T.status(statusEl, "All boxes cleared. Undo brings them back.");
  });
  $("bf-download").addEventListener("click", save);
  $("bf-reset").addEventListener("click", function () {
    src = work = workCtx = null;
    regions = []; selected = -1; undoStack = [];
    editor.hidden = true;
    zone.hidden = false;
    T.status(statusEl, "");
    step(1);
    zone.querySelector("input").click();
  });
  format.addEventListener("change", updateFormat);
  quality.addEventListener("input", updateFormat);
  window.addEventListener("resize", function () { if (work) render(false); });
  updateFormat();
})();
