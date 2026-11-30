/* Shared helpers for the free tools on getnoxium.app (/free-tools/).
   Everything runs in this browser tab. Nothing here sends a file, a password or any text anywhere:
   no fetch, no XHR, no uploads. Each tool's own script lives next to this one. */
(function () {
  "use strict";

  function bytes(n) {
    if (!isFinite(n)) return "";
    if (n < 1024) return n + " B";
    var units = ["KB", "MB", "GB"];
    var i = -1;
    do { n /= 1024; i++; } while (n >= 1024 && i < units.length - 1);
    return (n >= 100 ? n.toFixed(0) : n >= 10 ? n.toFixed(1) : n.toFixed(2)) + " " + units[i];
  }

  function baseName(name) {
    var dot = name.lastIndexOf(".");
    return dot > 0 ? name.slice(0, dot) : name;
  }

  function extension(name) {
    var dot = name.lastIndexOf(".");
    return dot > 0 ? name.slice(dot + 1).toLowerCase() : "";
  }

  // Saves a Blob as a file. Revokes the object URL afterwards so nothing stays in memory.
  function download(blob, name) {
    var url = URL.createObjectURL(blob);
    var a = document.createElement("a");
    a.href = url;
    a.download = name;
    a.rel = "noopener";
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 30000);
  }

  // Wires a <label class="drop-zone"> that contains an <input type="file">: click, keyboard and
  // drag and drop. onFiles receives an array of File objects.
  function dropZone(zone, onFiles) {
    var input = zone.querySelector('input[type="file"]');
    input.addEventListener("change", function () {
      if (input.files && input.files.length) onFiles(Array.prototype.slice.call(input.files));
      input.value = "";
    });
    ["dragenter", "dragover"].forEach(function (type) {
      zone.addEventListener(type, function (e) { e.preventDefault(); zone.classList.add("is-over"); });
    });
    ["dragleave", "dragend", "drop"].forEach(function (type) {
      zone.addEventListener(type, function () { zone.classList.remove("is-over"); });
    });
    zone.addEventListener("drop", function (e) {
      e.preventDefault();
      var files = e.dataTransfer && e.dataTransfer.files;
      if (!files || !files.length) return;
      var list = Array.prototype.slice.call(files);
      onFiles(input.multiple ? list : list.slice(0, 1));
    });
  }

  function status(el, message, kind) {
    el.textContent = message || "";
    el.classList.toggle("is-ok", kind === "ok");
    el.classList.toggle("is-error", kind === "error");
  }

  // Unbiased random integer in [0, max) from the Web Crypto API.
  function randomInt(max) {
    if (max <= 0) return 0;
    var limit = Math.floor(0x100000000 / max) * max;
    var buf = new Uint32Array(1);
    do { crypto.getRandomValues(buf); } while (buf[0] >= limit);
    return buf[0] % max;
  }

  function copyText(text, button) {
    function done() {
      if (!button) return;
      var label = button.getAttribute("data-label") || button.textContent;
      button.setAttribute("data-label", label);
      button.textContent = "Copied";
      setTimeout(function () { button.textContent = label; }, 1400);
    }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(done, function () {});
    }
  }

  // Loads one of the self-hosted libraries in /assets/tools/vendor/ on demand.
  var loading = {};
  function loadScript(src) {
    if (!loading[src]) {
      loading[src] = new Promise(function (resolve, reject) {
        var s = document.createElement("script");
        s.src = src;
        s.async = true;
        s.onload = resolve;
        s.onerror = function () { delete loading[src]; reject(new Error("Couldn't load " + src)); };
        document.head.appendChild(s);
      });
    }
    return loading[src];
  }

  function readAsArrayBuffer(file) {
    if (file.arrayBuffer) return file.arrayBuffer();
    return new Promise(function (resolve, reject) {
      var r = new FileReader();
      r.onload = function () { resolve(r.result); };
      r.onerror = function () { reject(r.error); };
      r.readAsArrayBuffer(file);
    });
  }

  window.NoxTools = {
    bytes: bytes,
    baseName: baseName,
    extension: extension,
    download: download,
    dropZone: dropZone,
    status: status,
    randomInt: randomInt,
    copyText: copyText,
    loadScript: loadScript,
    readAsArrayBuffer: readAsArrayBuffer,
  };
})();
