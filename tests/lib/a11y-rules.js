/* Shared by tests/a11y.js and tests/lib/a11y-hook.js: the WCAG tags axe checks, and the documented allow-list.
   The allow-list is short and each entry says why it is not a real failure:
   1. target-size and label-content-name-mismatch on an element that is only partly scrolled into view inside its
      scroll container (#view, a list) or the window: axe measures the hidden part as "obscured", or finds no
      visible text. Seen on screen, the same element passes. Only elements that are actually clipped are skipped.
   2. target-size on an element that, at the scroll position axe saw, sits wholly or partly under a sticky bar at the
      bottom of #view (the Road's Next step bar, the simulation's action bar). The bar is in the page after it, so
      scrolling on shows it whole, and keyboard focus scrolls it clear (features/a11y.js, 2.4.11). Its own size is
      checked as usual.
   3. target-size on a thing in the simulation's room (.sim-obj): the puppy walks over them and can partly cover one.
      Every one has an equivalent control on the action bar or in its More menu (feed, water, bin, doors, chew, mat,
      ball, radio, crate, make safe, tidy), which is the "Equivalent" exception of 2.5.8. tests/a11y.js checks those
      controls are at least 24 by 24 px.
   4. target-size on the puppy itself (#sim-pup) for the same reason the other way round: it walks behind room
      things and the action bar, so axe can catch it partly covered. Everything a tap on the puppy does has an
      equivalent control (the action bar's Stroke and Yes! buttons, Pat under More, and "What is it doing?"), and the puppy
      is a keyboard button of its own (P), so 2.5.8's "Equivalent" exception applies. */
const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];

async function falsePositive(p, rule, node) {
  if (rule === 'target-size' && (/^<button class="sim-obj/.test(node.html) || /^<div class="sim-pup[ "][^>]*id="sim-pup"/.test(node.html))) return true;
  if (rule !== 'target-size' && rule !== 'label-content-name-mismatch') return false;
  if (node.target.length !== 1 || typeof node.target[0] !== 'string') return false;
  return p.evaluate(({ sel, rule }) => {
    const el = document.querySelector(sel); if (!el) return false;
    const r = el.getBoundingClientRect();
    if (rule === 'target-size' && r.width >= 24 && r.height >= 24) {
      const under = document.elementFromPoint(r.left + r.width / 2, r.bottom - 2);
      if (under && !el.contains(under) && under.closest('.nextbar, .sim-bar') && el.compareDocumentPosition(under.closest('.nextbar, .sim-bar')) & Node.DOCUMENT_POSITION_FOLLOWING) return true;
      /* the bar can also cover the top of it, with its lower edge showing in #view's bottom padding below the bar */
      for (const bar of document.querySelectorAll('.nextbar, .sim-bar')) {
        if (bar.contains(el) || getComputedStyle(bar).position !== 'sticky' || !(el.compareDocumentPosition(bar) & Node.DOCUMENT_POSITION_FOLLOWING)) continue;
        const b = bar.getBoundingClientRect();
        if (b.height && r.top < b.bottom && r.bottom > b.top && r.left < b.right && r.right > b.left) return true;
      }
    }
    const out = (b) => r.top < b.top - 0.5 || r.bottom > b.bottom + 0.5 || r.left < b.left - 0.5 || r.right > b.right + 0.5;
    if (out({ top: 0, left: 0, bottom: innerHeight, right: innerWidth })) return true;
    for (let a = el.parentElement; a && a !== document.body; a = a.parentElement) {
      const s = getComputedStyle(a);
      if (/(auto|scroll|hidden)/.test(s.overflowY + s.overflowX) && out(a.getBoundingClientRect())) return true;
    }
    return false;
  }, { sel: node.target[0], rule }).catch(() => false);
}

module.exports = { TAGS, falsePositive };
