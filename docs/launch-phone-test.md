# Launch morning: the 10-minute phone test (iPhone, Safari)

A check, in plain steps, that Pawprentice works on a real iPhone at its new address. No technical knowledge needed.
Do it once the site is live at **https://pawprentice.com** (`docs/launch.md`, launch day step 12).

**You need:** an iPhone with Safari, Wi-Fi, an email inbox you can open on the iPhone, and about 10 minutes.
Have a pen ready, or the Notes app, to write down the number of any step that looks wrong.

**If something looks wrong:** don't stop to fix it. Take a screenshot (press the side button and volume up together),
write down the step number, and carry on with the next step if you can.

---

### 1. Open the site

Open Safari and type **pawprentice.com** in the address bar, then Go.

**What you should see:** the Pawprentice page loads within a few seconds. The address bar shows a padlock and
`pawprentice.com` (not a github.io address). No error message, no blank white page.

### 2. Add it to your home screen

Tap the Share button (the square with an arrow pointing up, at the bottom of Safari), scroll down, tap **Add to Home
Screen**, then **Add**. Close Safari and tap the new Pawprentice icon on your home screen.

**What you should see:** an icon with the Pawprentice picture and a short name under it. Tapping it opens Pawprentice
full screen, without Safari's address bar.

*From here on, use the home-screen icon, unless a step says otherwise.*

### 3. The first minute

Follow what the app asks: meet your practice puppy (tap or stroke it), a few questions about you, and the first job.
You can skip any of them.

**What you should see:** "Meet your practice puppy", then "A bit about you", then a first job. Each takes a few
seconds. At the end you land on the **Road** (the main screen with your steps). The puppy moves when you touch it.
Nothing is cut off at the edges of the screen, and the buttons are easy to tap.

### 4. One lesson

Tap **Learn** at the bottom. Open the first lesson and go through it to the end.

**What you should see:** the lesson's cards one after another, text easy to read, pictures loaded. At the end the
lesson shows as done (a tick), and the Road moves on to the next step.

### 5. One game day

Tap **Puppy** at the bottom and start the practice day with your puppy. Play until the day ends (a few minutes at
most; you can tap through quickly).

**What you should see:** the puppy in its room, things happening during the day for you to respond to, and at the end a
summary of how the day went. No freezing, no blank screen.

### 6. Create an account (email link)

Tap **Me** at the bottom. Find **Save your progress online**. Type your email address and tap **Email me a sign-in
link**.

**What you should see:** "We've emailed a sign-in link to (your address)". Within a minute or two an email arrives (check
the spam folder too). It comes from Pawprentice.

Then:
- **If the email has a 6-digit code:** go back to the Pawprentice app, type the code in the box under "Code from the
  email" and tap **Sign in with the code**.
- **If it only has a link:** tap the link. It opens in Safari (not the home-screen app; that is normal on iPhone). Carry
  on in that Safari window for steps 7 and 8.

**What you should see:** "Signed in. Your progress saves online by itself." and your progress from steps 3 to 5 is
still there.

*If there is no "Save your progress online" card at all, accounts are not switched on yet: write down "6: no account
card" and skip to step 9.*

### 7. Sign out and back in

Still on **Me**, tap **Sign out on this device**. Then sign in again with the same email (as in step 6).

**What you should see:** after signing out, a message that you are signed out and your progress is still on this
phone. After signing in again, "Signed in" and the same progress as before (the lesson from step 4 still done).

### 8. The paywall and a TEST payment

**Only do the payment part if the payment page clearly says "Test mode" (step 8c). Never type a real card.**

a. Find something locked (it has a padlock) on the Road or in Learn and tap it.

**What you should see:** a screen about the monthly plan: **$6.99 a month**, and **$3 a month more for a second
person**. It also says what stays free.

b. Tap the button to subscribe.

**What you should see:** a Stripe payment page opens.

c. Look at the top of the Stripe page.

**What you should see:** the words **Test mode** (or "Test" in an orange or yellow label). **If you do not see "Test
mode", stop here, do not type any card, close the page and write down "8: no test mode".**

d. Only if it says Test mode: card number **4242 4242 4242 4242**, any future expiry date (for example 12/30), any
three digits for the security code (CVC), any name and postcode. Tap to pay.

**What you should see:** the payment goes through (this is a test: no money moves), and you come back to Pawprentice
with the locked part now open.

*If the locked screen or the subscribe button does not appear, payments are not switched on yet: write down "8: no
paywall" and go on.*

### 9. Offline

Go back to the home-screen app. Swipe down from the top-right corner of the iPhone and turn on **Airplane mode**. Close
the app (swipe it away), then open it again from its home-screen icon.

**What you should see:** Pawprentice opens as normal, with your progress. You can open a lesson you have already
opened and read it. Some things that need the internet (signing in, paying) say you are offline rather than breaking.

Turn **Airplane mode off** again.

### 10. Done: send your results

Send one message (email or chat) with:
- "Phone test done", the iPhone model and iOS version (Settings, General, About: "iOS Version"),
- for each step that looked wrong: **the step number** and **the screenshot**, and one line on what you expected,
- "All fine" if nothing looked wrong.

---

**For the developer reading the results:** steps 6 to 8 need accounts and payments switched on (`docs/switch-on.md`),
with Stripe in test mode for step 8 (never live keys for this test). Step 1's address and padlock depend on the custom
domain and Enforce HTTPS (`docs/launch.md` steps 5 and 6). Step 9 depends on the service worker (`npm run sw:check`).
