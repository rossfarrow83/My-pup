/* Pawprentice QR helper: window.TRQR.svg(text, sizePx) returns an SVG string for a QR code.
   Used by the certificate to link to verify.html?code=...
   Needs the vendored generator loaded first:
     <script src="vendor/qrcode-generator.js"></script>
     <script src="js/qr.js"></script>
   The SVG uses black on white whatever the page theme, with the standard four-module quiet zone, so phone cameras read it. */
(function () {
  "use strict";
  var esc = function (s) {
    return String(s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; });
  };

  function svg(text, sizePx, opts) {
    var gen = window.qrcode;
    if (typeof gen !== "function") throw new Error("TRQR: load vendor/qrcode-generator.js before js/qr.js");
    text = String(text == null ? "" : text);
    if (!text) throw new Error("TRQR: nothing to encode");
    opts = opts || {};
    var size = Math.max(64, Math.round(Number(sizePx) || 160));
    var quiet = 4;
    // Type 0 picks the smallest version that fits; M recovers from about 15% damage (a smudged printout).
    var prev = gen.stringToBytes;
    gen.stringToBytes = gen.stringToBytesFuncs["UTF-8"];
    var qr;
    try {
      qr = gen(0, opts.level || "M");
      qr.addData(text, "Byte");
      qr.make();
    } finally {
      gen.stringToBytes = prev;
    }
    var n = qr.getModuleCount(), total = n + quiet * 2, d = "";
    for (var r = 0; r < n; r++) {
      for (var c = 0; c < n; c++) {
        if (!qr.isDark(r, c)) continue;
        // Join runs of dark modules on a row into one rectangle to keep the path short.
        var start = c;
        while (c + 1 < n && qr.isDark(r, c + 1)) c++;
        d += "M" + (start + quiet) + " " + (r + quiet) + "h" + (c - start + 1) + "v1h-" + (c - start + 1) + "z";
      }
    }
    var label = opts.label || ("QR code: " + text);
    return '<svg xmlns="http://www.w3.org/2000/svg" width="' + size + '" height="' + size + '" viewBox="0 0 ' + total + " " + total +
      '" shape-rendering="crispEdges" role="img" aria-label="' + esc(label) + '">' +
      '<rect width="' + total + '" height="' + total + '" fill="#FFFFFF"/>' +
      '<path fill="#000000" d="' + d + '"/></svg>';
  }

  window.TRQR = { svg: svg };
})();
