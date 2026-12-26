PAWPRENTICE - DEMO WITH SAMPLE DATA
===================================

This folder is a demo of the Pawprentice app with every feature switched on. Everything in it is sample data.
The content is a draft that has not yet been reviewed by a vet. Nothing you type is sent anywhere: the demo
answers every call to the database, the Workers and payments itself, in the browser, and its pages may only
load their own files.

OPEN IT
-------
You need Node.js (version 18 or later; nothing else to install). In a terminal, in this folder:

    node serve.mjs

then open http://localhost:8080/ in a browser (Chrome, Edge, Firefox or Safari).
Another port: node serve.mjs 8090. Stop it with Ctrl+C.

(Opening site/index.html straight from the folder does not work: browsers do not run the app's modules from a
file. Any static server pointed at the site/ folder works too, for example: npx serve site)

PRESENT IT
----------
Every page has a dark banner at the top. "Demo tour" in it opens the presenter panel:
- stops for the key moments: the first run, the realistic puppy game mid-day (the redrawn puppy and game room), a
  lesson card, a draft lesson clip playing (English only), the theory test, the certificate, shared households, the
  companion, meet-ups, expert Q&A, a partner's cohort and a council's dashboard in the partner portal, and the admin
  console's insights, pilot trends and data retention;
- new on 25 December 2026: the adult rescue dog and an older dog with a grey muzzle (draft art), a game open in
  another tab, large text at 24 px and a busy service said plainly (these three are simulated, and say so), and the
  topic guide pages made from the lessons (drafts, not published: every demo page is hidden from search engines);
- a language switch (English, German, Welsh; German and Welsh are drafts);
- "Reset demo", which clears what the demo saved in this browser and goes back to the first run.

SOUND: the stops (not the first run) switch the app's sound on, with sound captions, so the puppy's noises, the room
sounds and the interface sounds play after your first tap or click. Turn it off in Me, Settings ("Sound and
vibration"), or mute the computer. The lesson clips have their own sound (a synthetic voice) and play only when you
press Watch (the "Watch a lesson clip" stop presses it for you).

You are signed in as a sample person who is also an admin and runs three sample organisations. Names, places,
organisations and figures are all made up.

WHAT IS IN HERE
---------------
README.txt   this file
serve.mjs    a small static server (Node only), serving site/ to this computer only
site/        the demo itself

Built from the Pawprentice repository with: npm run demo:zip (docs/demo.md).
