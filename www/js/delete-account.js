/* delete-account.html: deleting an account on the web (Google Play's account deletion requirement).
   The person signs in with the same magic link or code as the app (TRCloud, js/cloud.js), types DELETE, and
   TRCloud.deleteAccount() runs delete_my_account, the same deletion path as the app and the admin console
   (delete_user_data in supabase/migrations/0005_admin.sql). The page's address must be in Supabase's Redirect URLs. */
(function () {
  "use strict";
  var $ = function (id) { return document.getElementById(id); };
  var raw = window.TR_CONFIG || {};
  var EMAIL_RE = /^[^\s@<>()",;:]+@[^\s@<>()",;:]+\.[^\s@<>()",;:.]{2,}$/;
  var support = typeof raw.supportEmail === "string" && EMAIL_RE.test(raw.supportEmail.trim()) ? raw.supportEmail.trim() : "";
  Array.prototype.forEach.call(document.querySelectorAll(".support-email"), function (a) {
    if (support) { a.href = "mailto:" + support; a.textContent = support; } else { a.removeAttribute("href"); a.textContent = "our support address"; }
  });

  var cloud = window.TRCloud;
  var msg = $("web-msg"), signin = $("signin"), confirm = $("confirm");
  var email = "", sent = false, busy = false;
  function say(text, good) { msg.textContent = text || ""; msg.hidden = !text; msg.className = good ? "ok" : "alert"; msg.setAttribute("role", good ? "status" : "alert"); }
  function show(user) {
    signin.hidden = !!user; confirm.hidden = !user; $("deleted").hidden = true;
    if (user) { $("who").textContent = user.email || ""; $("typed").value = ""; $("delete-btn").disabled = true; }
    $("email-field").hidden = sent; $("code-field").hidden = !sent; $("restart").hidden = !sent;
    $("signin-btn").textContent = sent ? "Sign in with the code" : "Email me a link";
  }

  if (!cloud || !cloud.enabled) { $("web-off").hidden = false; return; }
  cloud.init().then(function (r) {
    if (r && r.linkError) say(r.linkError.message);
    show(r && r.ok ? r.user : null);
  });

  signin.addEventListener("submit", function (ev) {
    ev.preventDefault();
    if (busy) return; busy = true; say("");
    var p;
    if (!sent) {
      email = $("email").value.trim();
      p = cloud.signIn(email).then(function (r) {
        if (!r.ok) return say(r.error.message);
        sent = true; $("sent-msg").textContent = "We emailed " + email + "."; show(null); $("code").focus();
      });
    } else {
      p = cloud.verifyCode(email, $("code").value).then(function (r) {
        if (!r.ok) return say(r.error.message);
        sent = false; show(r.user || cloud.user()); $("typed").focus();
      });
    }
    p.finally(function () { busy = false; });
  });
  $("restart").addEventListener("click", function () { sent = false; say(""); show(null); $("email").focus(); });
  $("typed").addEventListener("input", function () { $("delete-btn").disabled = $("typed").value.trim().toUpperCase() !== "DELETE"; });
  $("signout").addEventListener("click", function () { cloud.signOut().then(function () { show(null); }); });
  confirm.addEventListener("submit", function (ev) {
    ev.preventDefault();
    if (busy || $("typed").value.trim().toUpperCase() !== "DELETE") return;
    busy = true; say(""); $("delete-btn").disabled = true; $("delete-btn").textContent = "Deleting…";
    cloud.deleteAccount().then(function (r) {
      if (!r.ok) { say(r.error.message); $("delete-btn").disabled = false; return; }
      confirm.hidden = true; signin.hidden = true; $("deleted").hidden = false; $("deleted").focus();
    }).finally(function () { busy = false; $("delete-btn").textContent = "Delete my account"; });
  });
  if (typeof cloud.onChange === "function") cloud.onChange(function (u) { if (!$("deleted").hidden) return; if (u) show(u); });
})();
