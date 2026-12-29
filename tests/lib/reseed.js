/* Puts a save in place for the next load of the page, then reloads it. Writing localStorage from the page and then
   reloading is not enough: the app saves its progress as the page is hidden (the first session's "welcome back" time,
   onboarding2 on as shipped: features/onboarding2/home.js), which writes the old progress back over it. Here the save
   is written after the old page has gone, before the app starts. save: an object (stored as JSON) or null (removed). */
module.exports = async function reloadWith(p, save, key = 'trialrun.v1') {
  await p.evaluate(([k, v]) => sessionStorage.setItem('__reseed', JSON.stringify([k, v])), [key, save == null ? null : JSON.stringify(save)]);
  await p.context().addInitScript(() => {
    const r = sessionStorage.getItem('__reseed'); if (!r) return;
    sessionStorage.removeItem('__reseed');
    const [k, v] = JSON.parse(r); if (v == null) localStorage.removeItem(k); else localStorage.setItem(k, v);
  });
  await p.reload();
};
