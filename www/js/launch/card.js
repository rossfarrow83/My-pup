/* The "Share my place" picture for join.html (launch kit; docs/launch-kit.md): a square PNG drawn on a canvas in the
   browser, nothing sent anywhere to make it. It shows the plate, the brand, one line (the place, or "joined"), the
   tagline and the invite link. The only personal detail it can carry is a first name the person types for it. */
const W = 1080, H = 1080;

/* Words into lines no wider than max. */
function wrap(g, text, max) {
  const lines = []; let ln = "";
  for (const w of String(text).split(/\s+/)) { const t = ln ? ln + " " + w : w; if (g.measureText(t).width > max && ln) { lines.push(ln); ln = w; } else ln = t; }
  if (ln) lines.push(ln);
  return lines;
}

/* o: { line, tagline, cta, link, brand, letter } (all text). Resolves to the canvas. */
export async function placeCanvas(o) {
  const c = document.createElement("canvas"); c.width = W; c.height = H;
  const g = c.getContext("2d");
  const disp = "'Bricolage Grotesque', 'Trebuchet MS', sans-serif", body = "'Atkinson Hyperlegible', Verdana, sans-serif";
  try { await Promise.all([document.fonts.load("800 80px 'Bricolage Grotesque'"), document.fonts.load("700 34px 'Atkinson Hyperlegible'")]); } catch (e) { /* system fonts */ }
  g.fillStyle = "#E9EEE8"; g.fillRect(0, 0, W, H);
  g.fillStyle = "#DDEFE4"; g.fillRect(0, 0, W, 300);
  /* the plate */
  g.fillStyle = "#FDFDFB"; g.strokeStyle = "#17201B"; g.lineWidth = 8;
  g.beginPath(); if (g.roundRect) g.roundRect(80, 80, 150, 150, 20); else g.rect(80, 80, 150, 150); g.fill(); g.stroke();
  g.fillStyle = "#C8202F"; g.font = `800 120px ${disp}`; g.textAlign = "center"; g.textBaseline = "middle"; g.fillText(o.letter || "L", 155, 160);
  g.textAlign = "left"; g.fillStyle = "#17201B"; g.font = `700 56px ${disp}`; g.fillText(o.brand || "", 270, 155);
  /* the line */
  g.font = `800 84px ${disp}`; g.textBaseline = "alphabetic";
  const lines = wrap(g, o.line, W - 160).slice(0, 5);
  lines.forEach((l, i) => g.fillText(l, 80, 430 + i * 96));
  let y = 430 + lines.length * 96 + 20;
  g.font = `400 38px ${body}`; g.fillStyle = "#55635B";
  for (const l of wrap(g, o.tagline || "", W - 160).slice(0, 2)) { g.fillText(l, 80, y); y += 50; }
  /* the link */
  g.fillStyle = "#1B7A4B"; g.fillRect(0, H - 200, W, 200);
  g.fillStyle = "#FFFFFF"; g.font = `700 40px ${body}`; g.fillText(o.cta || "", 80, H - 120);
  g.font = `400 34px ${body}`;
  const link = String(o.link || "").replace(/^https?:\/\//, "");
  let shown = link; while (shown.length > 8 && g.measureText(shown).width > W - 160) shown = shown.slice(0, -2);
  g.fillText(shown === link ? link : shown + "…", 80, H - 62);
  return c;
}

/* The canvas as a PNG: { blob, url }: the blob for the share sheet, a data: URL to show and download (join.html's
   Content Security Policy allows images from data: but not blob:). */
export async function toPng(c) {
  let blob = null; try { blob = await new Promise((r) => c.toBlob(r, "image/png")); } catch (e) { blob = null; }
  return { blob, url: c.toDataURL("image/png") };
}
