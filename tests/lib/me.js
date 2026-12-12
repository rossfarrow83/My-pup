/* Me in sections (the meGroups flag; docs/me-groups.md). With the flag on, Me's cards sit in five sections that open and
   close (only the first is open at first), some options sit behind "More ..." disclosures, and the badges show six at a
   time with "See all". With the flag off there are no sections and every helper here does nothing, so a suite that uses
   them runs either way (TR_FLAGS='{"meGroups":true}' runs any suite with the flag on, tests/lib/ready.js).

   openMeFor(page, selector)  before a suite looks for, reads or clicks something on Me: waits (up to 5 s) for it to be
                              drawn, then opens whatever hides it, as a person would, by clicking: its section's button,
                              a "More ..." disclosure round it, "See all" badges. Returns false if it is not on the page.
                              { inner: true } also opens the "More ..." disclosures inside it (to read a whole card).
   openAllMe(page)            every section, every "More" disclosure and all badges open.
   meStructure(page)          what tests/me-groups.js and tests/all-flags.js check: the sections, their h2s and buttons,
                              the cards and their headings, the contents list, "Start over" and the footer.
   meHeights(page)            Me's height as it is, with everything closed and with everything open (px, and the screen
                              height), leaving it as it was. */
async function openMeFor(p, sel, { timeout = 5000, inner = false } = {}) {
  if (!(await p.waitForSelector(sel, { state: 'attached', timeout }).catch(() => null))) return false;
  return p.evaluate(([s, inner]) => {
    const el = document.querySelector(s); if (!el) return false;
    if (inner) for (const d of el.querySelectorAll('details.me-more:not([open])')) d.querySelector(':scope > summary').click();
    const body = el.closest('.me-sec-body');
    if (body && body.hasAttribute('hidden')) { const b = document.querySelector(`[aria-controls="${body.id}"]`); if (b) b.click(); }
    for (let d = el.closest('details.me-more'); d; d = d.parentElement && d.parentElement.closest('details.me-more')) if (!d.open) d.querySelector(':scope > summary').click();
    const few = el.closest('#badges.me-badges-few');
    if (few && el.closest('.shelf')) { const b = few.querySelector('[data-me-badges]'); if (b) b.click(); }
    return true;
  }, [sel, inner]);
}
async function openAllMe(p) {
  await p.evaluate(() => {
    for (const b of document.querySelectorAll('#view .me-sec-btn[aria-expanded="false"]')) b.click();
    for (const d of document.querySelectorAll('#view details.me-more:not([open])')) d.querySelector(':scope > summary').click();
    const all = document.querySelector('#badges.me-badges-few [data-me-badges]'); if (all) all.click();
  });
}
async function meStructure(p) {
  return p.evaluate(() => {
    const v = document.getElementById('view');
    const vis = (e) => !e.closest('[hidden]');
    const root = v.querySelector(':scope > .me-secs');
    const secs = [...v.querySelectorAll(':scope > .me-secs > .me-sec')].filter(vis);
    const cards = [...v.querySelectorAll('.card')].filter((c) => !c.parentElement.closest('.card'));
    const head = (c) => c.querySelector('h1, h2, h3, h4, h5, h6');
    const name = (c) => c.id || c.className;
    const top = [...v.children];
    const note = top.findIndex((e) => e.matches('p.note'));
    return {
      grouped: !!root,
      sections: secs.map((s) => s.id.replace(/^me-sec-/, '')),
      /* each section: one h2, holding its disclosure button, which names and controls the section's body */
      sectionHeads: secs.map((s) => {
        const h2 = s.querySelectorAll('h2'), b = h2[0] && h2[0].querySelector('button[aria-expanded][aria-controls]'), body = b && document.getElementById(b.getAttribute('aria-controls'));
        return { id: s.id, h2: h2.length, first: s.firstElementChild && s.firstElementChild.tagName, button: !!b, body: !!body && s.contains(body), open: !!b && b.getAttribute('aria-expanded') === 'true', hidden: !!body && body.hasAttribute('hidden'), name: b ? b.textContent.trim().replace(/\s+/g, ' ') : '', status: (s.querySelector('.me-sec-st') || {}).textContent || '' };
      }),
      h2: [...v.querySelectorAll('h2')].filter(vis).length,
      cards: cards.length,
      /* every card in a section ("Start over" apart), every card's own heading an h3, no h1 or h2 inside a card */
      outside: cards.filter((c) => c.id !== 'me-start' && !c.closest('.me-sec-body')).map(name),
      notH3: cards.filter((c) => !head(c) || head(c).tagName !== 'H3').map((c) => name(c) + ':' + (head(c) ? head(c).tagName : 'none')),
      bigInside: cards.filter((c) => c.querySelector('h1, h2')).map(name),
      emptySections: secs.filter((s) => !s.querySelector('.me-sec-body > .card')).map((s) => s.id),
      /* "Start over" is the last card, straight after the sections, and the footer (note, links, version) after it */
      startOverLast: !!root && !!root.nextElementSibling && root.nextElementSibling.id === 'me-start' && !!root.nextElementSibling.querySelector('[data-act="reset"]') && cards[cards.length - 1] === root.nextElementSibling,
      afterFooter: note < 0 ? ['no footer'] : top.slice(note).filter((e) => e.matches('.card, section, .me-secs')).map(name),
      toc: [...v.querySelectorAll('.me-toc li')].filter(vis).map((li) => { const a = li.querySelector('a[href]'); return a ? a.dataset.meToc : ''; }),
      tocHrefs: [...v.querySelectorAll('.me-toc li')].filter(vis).every((li) => { const a = li.querySelector('a[href]'); return a && !!document.getElementById(a.getAttribute('href').slice(1)); }),
    };
  });
}
async function meHeights(p) {
  return p.evaluate(() => {
    const v = document.getElementById('view');
    const was = [...document.querySelectorAll('#view .me-sec-btn')].map((b) => [b.dataset.meSec, b.getAttribute('aria-expanded') === 'true']);
    const folds = [...document.querySelectorAll('#view details.me-more')].map((d) => [d, d.open]);
    const few = document.querySelector('#badges.me-badges-few');
    const out = { now: v.scrollHeight, screen: v.clientHeight };
    if (!window.TR || !TR.meSecAll) return Object.assign(out, { closed: out.now, open: out.now });
    TR.meSecAll(false); out.closed = v.scrollHeight;
    TR.meSecAll(true); for (const [d] of folds) d.open = true; if (few) few.classList.remove('me-badges-few'); out.open = v.scrollHeight;
    for (const [s, o] of was) TR.meSecOpen(s, o);
    for (const [d, o] of folds) d.open = o;
    if (few) few.classList.add('me-badges-few');
    return out;
  });
}
module.exports = { openMeFor, openAllMe, meStructure, meHeights };
