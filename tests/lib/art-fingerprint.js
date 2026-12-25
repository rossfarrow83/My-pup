/* Fingerprints of the redrawn puppy's and kitten's drawings (features/art2), so a suite can prove they are unchanged
   by later work (tests/adultdog.js: adding the adult dog must not change a single puppy or kitten drawing).
   puppy(page) and kitten(page) run in a page that has the art loaded and return { group: sha256 } for:
     puppy   the art's data (every size's parts, pivots and metrics, the pattern tiles), the rig's drawing of every
             clip in every size and coat pattern (live and still, reduced motion), the still bodies, the share card,
             and every front-on face for three looks; and the stylesheets
     kitten  every kitten pose in every pattern, every face, the card and the stylesheet
   Drawings number their pattern ids and kittens as they are made (pr12p, data-k2="7"); those numbers are blanked first.
   The expected values are in tests/fixtures/art2-fingerprint.json, written before the adult dog was added. To write
   them again after a deliberate change to the puppy or kitten art: node tests/adultdog.js --write-fingerprint. */
const NORM = (s) => s.replace(/\bpr\d+(p?)\b/g, 'prN$1').replace(/data-k2="\d+"/g, 'data-k2="N"');

async function inPage(p, kind) {
  return p.evaluate(async ({ kind, NORM }) => {
    const norm = new Function('s', 'return (' + NORM + ')(s)');
    const sha = async (s) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)))].map((x) => x.toString(16).padStart(2, '0')).join('');
    const out = {};
    const LOOKS = [{ name: 'Biscuit', coat: '#C9A26B', ear: 'drop', size: 'M', ex: 3 }, { name: 'Pip', coat: '#2B2B2B', ear: 'bat', size: 'S', patch: true, ex: 5, collar: '#C8202F' }, { name: 'Max', coat: '#E3C078', ear: 'rose', size: 'L', ex: 2, bandana: '#2F6B4F' }];
    if (kind === 'puppy') {
      const rig = await import('/js/app/features/pupanim/rig.js'), st = await import('/js/app/features/pupanim/states.js');
      const pst = await import('/js/app/features/pupanim/style.js'), a2s = await import('/js/app/features/art2/style.js');
      const A = TR.art2;
      out.art = await sha(JSON.stringify(A.ART));
      const svgs = [];
      for (const b of LOOKS) for (const pat of ['solid', 'twoTone', 'merle', 'brindle', 'spots']) for (const clip of st.CLIPS) {
        svgs.push(rig.puppySvg(b, 'x', { pose: clip, pattern: pat, reduced: false }));
        svgs.push(rig.puppySvg(b, '', { pose: clip, pattern: pat, reduced: true, still: true }));
      }
      out.rig = await sha(norm(svgs.join('\n')));
      const still = [];
      for (const b of LOOKS) for (const pose of ['stand', 'walk', 'sit', 'lie', 'bow', 'sniff', 'happy', 'down', 'paw']) { still.push(A.body(b, pose)); still.push(rig.puppyBody(b, pose)); }
      out.still = await sha(norm(still.join('\n')));
      out.card = await sha(norm(LOOKS.map((b) => A.card(b, 'sit')).join('\n')));
      const faces = [];
      for (const b of LOOKS) for (const m of A.FACE_MOODS) faces.push(A.face(b, m));
      out.faces = await sha(faces.join('\n'));
      out.css = await sha(pst.CSS + '\n' + a2s.CSS);
    } else {
      const K = TR.art2Kitten, ks = await import('/js/app/features/art2/kitten-style.js');
      const bodies = [];
      for (const pat of ['tabby', 'solid', 'tux', 'tortie']) for (const pose of K.KIT_POSES) bodies.push(K.body({ coat: '#8E949A', pattern: pat, name: 'Mog' }, pose));
      out.bodies = await sha(norm(bodies.join('\n')));
      out.faces = await sha(K.KIT_MOODS.map((m) => K.face({ coat: '#9C7B5B', name: 'Mog' }, m)).join('\n'));
      out.card = await sha(norm(K.card({ coat: '#9C7B5B', name: 'Mog' }, 'sit')));
      out.css = await sha(ks.KIT_CSS);
    }
    return out;
  }, { kind, NORM: NORM.toString() });
}
module.exports = { puppy: (p) => inPage(p, 'puppy'), kitten: (p) => inPage(p, 'kitten') };
