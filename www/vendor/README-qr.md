# Vendored: qrcode-generator

| | |
|---|---|
| File | `www/vendor/qrcode-generator.js` |
| Package | [qrcode-generator](https://www.npmjs.com/package/qrcode-generator) on npm, `dist/qrcode.js` |
| Version | 2.0.4 |
| Author | Kazuhiko Arase |
| Source | https://github.com/kazuhikoarase/qrcode-generator |
| Licence | MIT (the notice is kept in the header of the file) |
| SHA-256 | `79ec86f82856005b1c887905cfccfcfbec3821ca61c7fd5a952faa5f778f791c` |

Copied unchanged from the npm package (installed with `npm install --no-save`, so it is not a dependency in `package.json`). It defines a global `qrcode` function.

Use it through `www/js/qr.js`, which adds `window.TRQR.svg(text, sizePx)` and returns an SVG string (UTF-8 text, error correction level M, four-module quiet zone):

```html
<script src="vendor/qrcode-generator.js"></script>
<script src="js/qr.js"></script>
<script>
  el.innerHTML = TRQR.svg("https://example.org/verify.html?code=ABC123", 160);
</script>
```

To update: `npm install --no-save qrcode-generator@<version>` in a scratch folder, copy `dist/qrcode.js` over this file, and update the version and SHA-256 above. Then run `node tests/pages.js`.

"QR Code" is a registered trademark of DENSO WAVE INCORPORATED.

## MIT licence

Copyright (c) 2009 Kazuhiko Arase

Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.
