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

/* o: { line, tagline, cta, link, brand } (all text), mark and colours (brand.json: mark, colours.light), welsh (the Welsh
   learner plate, D). Resolves to the canvas. Without the mark (brand.json not loaded) the plate is left out. */
export async function placeCanvas(o) {
  const c = document.createElement("canvas"); c.width = W; c.height = H;
  const g = c.getContext("2d");
  const C = Object.assign({ paper: "#FBF4EA", surface: "#FFFCF7", ink: "#2B201A", muted: "#6A5A4F", green: "#1C7150", "on-green": "#FFFFFF", "green-soft": "#E1F0E4" }, o.colours || {});
  const disp = "'Bricolage Grotesque', 'Trebuchet MS', sans-serif", body = "'Atkinson Hyperlegible', Verdana, sans-serif";
  try { await Promise.all([document.fonts.load("800 80px 'Bricolage Grotesque'"), document.fonts.load("700 34px 'Atkinson Hyperlegible'")]); } catch (e) { /* system fonts */ }
  g.fillStyle = C.paper; g.fillRect(0, 0, W, H);
  g.fillStyle = C["green-soft"]; g.fillRect(0, 0, W, 300);
  /* the plate: the brand's mark (the paw L-plate), as core/mark.js draws it */
  const M = o.mark;
  if (M && M.paths && typeof Path2D === "function") {
    g.save(); g.translate(80, 80); g.scale(2.5, 2.5); g.translate(-3, -5);
    const box = new Path2D(M.paths.box); g.fillStyle = M.plate; g.strokeStyle = M.outline; g.lineWidth = 4; g.fill(box); g.stroke(box);
    g.fillStyle = M.learner; g.fill(new Path2D(o.welsh && M.paths.learnerD ? M.paths.learnerD : M.paths.learner), "evenodd");
    g.restore();
  }
  g.textAlign = "left"; g.textBaseline = "middle"; g.fillStyle = C.ink; g.font = `700 56px ${disp}`; g.fillText(o.brand || "", 270, 155);
  /* the line */
  g.font = `800 84px ${disp}`; g.textBaseline = "alphabetic";
  const lines = wrap(g, o.line, W - 160).slice(0, 5);
  lines.forEach((l, i) => g.fillText(l, 80, 430 + i * 96));
  let y = 430 + lines.length * 96 + 20;
  g.font = `400 38px ${body}`; g.fillStyle = C.muted;
  for (const l of wrap(g, o.tagline || "", W - 160).slice(0, 2)) { g.fillText(l, 80, y); y += 50; }
  /* the link */
  g.fillStyle = C.green; g.fillRect(0, H - 200, W, 200);
  g.fillStyle = C["on-green"]; g.font = `700 40px ${body}`; g.fillText(o.cta || "", 80, H - 120);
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
