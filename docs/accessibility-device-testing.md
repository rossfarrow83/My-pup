# Testing Pawprentice with a screen reader on a real phone

A step-by-step script for checking Pawprentice with **VoiceOver** on an iPhone and **TalkBack** on an Android phone.
You do not need to be technical, and you do not need to have used a screen reader before. Our automated checks
(`docs/accessibility.md`) cover a lot, but only a person on a real phone can tell us what a screen reader actually
says and whether the app makes sense when you cannot see it.

Allow about two hours per phone, with breaks. It is fine to stop and carry on another day: the app remembers where
you were.

## What you need

- An iPhone (iOS 17 or later) and an Android phone (Android 12 or later). If you only have one, do that one.
- Pawprentice on each phone: the app (from the TestFlight or Play test link you were sent) or the website in Safari
  (iPhone) or Chrome (Android). If you have both, do the app first and repeat part F on the website.
- Headphones, or a quiet room. The screen reader talks a lot.
- This page, printed or open on another device, and the results table at the end (copy it into a document or a
  spreadsheet, or print it).
- If you can, a second person to sit with you and write down what you hear while you use the phone.

**Before you start:** if Pawprentice has been used on the phone before, open **Me**, scroll to the bottom and choose
**Start again from scratch**, so you see the first-run screens. (Or delete the app and install it again.)

## How to write down what happens

Each step below has a number (A1, A2...), what to do, and **what you should hear**. The screen reader's exact words
can differ a little between phones and versions ("heading" or "heading level 1", "button" or "double-tap to
activate"). That is fine. What matters is:

- every button says what it does (not just "button", "image" or a file name);
- headings are read as headings;
- after you do something, you hear what happened, and you are not thrown back to the top of the screen;
- nothing important is skipped, and nothing is read over and over.

In the results table, write **Pass**, **Fail** or **Unsure** for each step and phone. For anything that is not a
Pass, write what you heard (as near word for word as you can), and what you expected. A photo or screen recording
helps (iPhone: Control Centre > Screen Recording; Android: Quick Settings > Screen record). Screen recordings
include the screen reader's voice if you turn the microphone on.

## Getting started with VoiceOver (iPhone)

**Turn it on and off.** Before you turn it on, set up a shortcut: **Settings > Accessibility > Accessibility
Shortcut > VoiceOver**. Now **triple-click the side button** (or the Home button on older iPhones) to turn
VoiceOver on, and triple-click again to turn it off. Use this whenever you get stuck.

| To do this | Do this |
| --- | --- |
| Hear what is under your finger | Touch the screen and move your finger slowly |
| Move to the next or previous thing | Swipe right or left with one finger |
| Press the thing you are on | Double-tap anywhere |
| Read the whole screen from the top | Swipe up with two fingers |
| Stop talking | Tap once with two fingers |
| Scroll | Swipe up or down with three fingers |
| Go back | Scrub: move two fingers quickly left and right, like a Z |
| Jump by headings | Turn the rotor (twist two fingers on the screen like a dial) until you hear "Headings", then swipe down or up with one finger |
| Type | Double-tap a text box; the keyboard appears. Touch a letter, then lift your finger to type it (or double-tap it) |

## Getting started with TalkBack (Android)

**Turn it on and off.** Go to **Settings > Accessibility > TalkBack** and turn on **TalkBack shortcut**. Now
**press and hold both volume keys for 3 seconds** to turn TalkBack on, and again to turn it off. (On some Samsung
phones the menu is **Settings > Accessibility > TalkBack**, and the shortcut is the same.)

| To do this | Do this |
| --- | --- |
| Hear what is under your finger | Touch the screen and move your finger slowly |
| Move to the next or previous thing | Swipe right or left with one finger |
| Press the thing you are on | Double-tap anywhere |
| Read the whole screen from the top | Swipe down then right in one movement, then choose "Read from top" (or tap with three fingers on newer phones) |
| Stop talking | Tap once with two fingers |
| Scroll | Swipe up or down with two fingers |
| Go back | Swipe right then left in one movement, or use the phone's Back gesture |
| Jump by headings | Swipe up or down with one finger to choose "Headings" from the reading controls, then swipe down to go to the next heading |
| Type | Double-tap a text box; the keyboard appears. Touch a letter and lift your finger to type it |

Practise for five minutes on the phone's Settings screen before you open Pawprentice.

---

## A. First run

Open Pawprentice with the screen reader on.

| Step | What to do | What you should hear |
| --- | --- | --- |
| A1 | Wait for the app to open. Swipe right through the screen. | "Step 1 of 3", then "Name your puppy, heading", then a sentence about looking after it from eight weeks old. Then a text box called "Puppy's name", then "Next, button" and "No name for now, button". |
| A2 | Jump by headings (rotor or reading controls). | There is one main heading on this screen: "Name your puppy". |
| A3 | Double-tap the "Puppy's name" box and type a name (for example Biscuit). Then find "Next" and double-tap it. | The name is read back as you type. After Next you hear "Pick a look, heading" (or focus lands near it), not the top of the old screen. |
| A4 | Swipe through the puppy looks and choose one. | Each look is read as a button with a description, not "image" or a number alone. After you choose, you hear which one is chosen or selected. |
| A5 | Move on to "Biscuit is home" (step 3 of 3). Swipe through the room. | "Biscuit is home, heading". The bed, bowl and garden door are read. The puppy is read as one thing with its name, not as lots of separate shapes. You hear that the puppy needs a wee, and "Or tap the door". |
| A6 | Find the garden door ("Garden door: take Biscuit out for a wee") and double-tap it. You do not need to drag anything. | A message such as "Nice. That's the first thing every new owner learns." is read out. |
| A7 | Carry on to the Road ("Not now" if asked to save). | "The road to your P-plate, heading". The tabs at the bottom are read as "Road", "Puppy", "Learn", "Me", and the current one is marked (for example "selected" or "current page"). |
| A8 | On the Road, swipe through the stops. | Each stop says its number, name and how far you are, for example "Stop 1 of 10, ...: Next step" or "Coming up". |

## B. A lesson

| Step | What to do | What you should hear |
| --- | --- | --- |
| B1 | Go to the **Learn** tab. | "Learn, heading", then a short description, then the lessons. Each lesson is a heading with its name, and a button to open it. |
| B2 | Open lesson 1. | The lesson's name is read first (for example "Lesson 1 · Is now the right time?"). Then "Lesson 1 of 12 · card 1 of 7". |
| B3 | Swipe through the first card, then find **Next** and double-tap it. | The card's title is read as a heading and then its text. After Next, you hear the new card's title, not the top of the screen. |
| B4 | Keep going to the **Through your puppy's eyes** card. | The text is read. The puppy drawing is not read piece by piece. |
| B5 | On the **Try it** card, answer it (for example sorting items into groups using the buttons, not dragging), then choose **Check**. | Each item and each group button is read clearly. After Check you hear the result ("All right" or "2 of 3 right" and why) without having to search for it. |
| B6 | On the **Quick check** question, choose an answer. | The question is read as a heading and each answer as a button. After choosing, you hear "Correct" or "Not quite" and the reason. The other answers are read as dimmed or unavailable. |
| B7 | Finish the lesson. | "Lesson complete, heading" and how many lessons are done. You may also hear a short message (a "toast") such as a new badge or a stop done: it should be read out once, by itself, without moving you. |

## C. The puppy game (the simulation)

Go to the **Puppy** tab. (If you see "Choose a breed first", use "Try with a Labrador".)

| Step | What to do | What you should hear |
| --- | --- | --- |
| C1 | Swipe through the Puppy tab from the top. | Your puppy's name as a heading, then "Practice week with a Labrador puppy" (or your breed), then the choices. |
| C2 | Choose **Key days** and **Start key day 1**. | You are asked "How long have you got?" with times as buttons (for example "15 min"). |
| C3 | Choose a time. Swipe through the game screen slowly. | The clock and day ("Key day 1"), then buttons for Pause, "What is it doing?", "Puppy log" and "Play settings". The puppy is one button that says what the puppy is doing or needs (for example "Biscuit, sniffing the floor..."). Then the action buttons: "Phone the vet" first, then "Take outside", "Feed", "Yes!", "Reward", "Stroke", "Play", "Train", "More". |
| C4 | If a question card appears ("It ate something" or similar), swipe through it and choose an option, then confirm. | The question is read, then each option. After choosing you hear what happened. |
| C5 | Double-tap **Take outside**. | You hear what happened (for example the puppy going out, or a wee outside). Focus stays on the button bar; you are not sent back to the top. |
| C6 | Leave the phone alone for a minute while the game runs. | New things that happen are read out now and then (for example "Biscuit is sniffing and circling"). The clock is **not** read out every minute. |
| C7 | Double-tap **More**. Then double-tap it again (or go back). | "More, button, collapsed/expanded" (or "expanded"); more actions appear under it (water, crate, tidy...). Closing it brings you back to the More button. |
| C8 | Double-tap **Pause**. | "Paused. Time stands still until you carry on." The button now says "Carry on". |
| C9 | Double-tap **Play settings** (the gear). Swipe through the settings. | The settings are read with their current choice (for example "Need indicators, Auto, selected"), including **Timing help** and **Letter keys** (On, With Alt+Shift, Off). Turning a setting on or off says its new state. |
| C10 | Close the settings, carry on, then choose **Finish the day on your plan**. | "How key day 1 went, heading", then the summary. Each part of the summary is a heading you can jump to. |

## D. The test

Go to the **Road** and open stop 9, **The test**, then its Start button, so you see "The test". (If the stop says to do the next step first, ask the team for a test phone with the earlier stops done.)

| Step | What to do | What you should hear |
| --- | --- | --- |
| D1 | Swipe through the Test screen. | "The test, heading", then "Speed for the timed parts" with the speeds as buttons (Slow, Normal, Fast, **No time limit**), then the three parts with their headings: "Theory questions", "Spot the hazards", "Reading your dog". |
| D2 | Choose **No time limit**. | "No time limit, selected" (or "pressed"). |
| D3 | Start **Theory questions** and answer two or three. | Each question is read as a heading with its number ("question 1 of 20"), then the answers as buttons. After you answer, the next question is read without you being thrown to the top. |
| D4 | Start **Spot the hazards**. Find two or three things that are dangerous for a puppy and double-tap them. | Each object is a button with its name. After a tap you hear "Hazard" or "Safe" with it. With No time limit, nothing about seconds is read. (If you choose a timed speed instead, you hear "30 seconds left" and "10 seconds left", and nothing else about time.) |
| D5 | Start **Reading your dog**. Listen to the first clip. | The clip's title is read as a heading. Each moment of the clip is read as it changes. With No time limit, a **Next moment** button lets you move on in your own time. **Step in now** is a button. |

## E. The certificate

On the **Road**, open the last stop, stop 10, **Your P-plate**, and its certificate button, so you see "Your certificate".

| Step | What to do | What you should hear |
| --- | --- | --- |
| E1 | Swipe through the certificate screen. | "Your certificate, heading" (or "You passed" if you have passed everything). The sample certificate is read in order: what it is, the results, the check code (or that it is issued when you pass). |
| E2 | Find the name box ("Name on the certificate") and type a name. | The label is read before you type. The certificate updates with the name. |
| E3 | Leave the screen and come back. | The name you typed is still there. |

## F. Settings and display

| Step | What to do | What you should hear or see |
| --- | --- | --- |
| F1 | Go to **Me**. Swipe through it. | "Me, heading". Each card has a heading. The speed buttons, "Sound and vibration" and the language menu (if shown) say their current setting. "Support and reporting" is a link near the bottom. |
| F2 | Find the puppy game's **Play settings** in Me, and set **Letter keys** to **Off**. | "Off, selected". (Letter keys matter if you use a keyboard or switch with the phone; with a screen reader alone, just check the setting is read clearly.) |
| F3 | Make text bigger: iPhone **Settings > Accessibility > Display & Text Size > Larger Text** (turn on Larger Accessibility Sizes and drag to the biggest); Android **Settings > Display > Font size** (biggest). Go back to Pawprentice and look at the Road, a lesson and the game. | Nothing is cut off or overlapping. You may need to scroll more; that is fine. (The app uses fixed sizes for some text, so also try iPhone **Zoom** and Android **Display size** and note what happens.) |
| F4 | Turn on dark mode (iPhone **Settings > Display & Brightness > Dark**; Android **Settings > Display > Dark theme**). Look at the Road, a lesson, the game and the certificate. | All text is easy to read; nothing disappears into the background. |
| F5 | Turn on reduced motion (iPhone **Settings > Accessibility > Motion > Reduce Motion**; Android **Settings > Accessibility > Remove animations**). Open the game and a lesson. | Things do not slide, bounce or keep moving. |
| F6 | Messages that pop up at the top (toasts, for example "New badge: ..." or "Stop 1 done") with the screen reader on. | Each one is read out once, without moving where you are. It stays on screen at least five seconds. With **No time limit** chosen, it stays until you next touch the screen. |
| F7 | If you have an account to test with: sign in with the email code. | The code from the email is offered above the keyboard (iPhone) or can be pasted (Android). |

## G. Anything else

Write down anything that was confusing, slow, or annoying, even if it is not "wrong": for example a button you could
not find, a screen that read far too much, or a place where you did not know what had happened.

---

## Results table

Copy this table. Fill in Pass, Fail or Unsure, and notes for anything that is not a Pass.

**Tester:** ______________ **Date:** ____________

**iPhone:** model ______________ iOS version ______ app or website ________

**Android:** model ______________ Android version ______ TalkBack version ______ app or website ________

| Step | iPhone (VoiceOver) | Android (TalkBack) | What you heard, if not a Pass |
| --- | --- | --- | --- |
| A1 Name your puppy screen | | | |
| A2 One main heading | | | |
| A3 Type a name, Next | | | |
| A4 Pick a look | | | |
| A5 Puppy is home, the room | | | |
| A6 Tap the garden door | | | |
| A7 The Road, the tabs | | | |
| A8 The stops | | | |
| B1 Learn | | | |
| B2 Open a lesson | | | |
| B3 Next card | | | |
| B4 Through your puppy's eyes | | | |
| B5 Try it, Check | | | |
| B6 Quick check | | | |
| B7 Lesson complete, messages | | | |
| C1 Puppy tab | | | |
| C2 Start key day 1 | | | |
| C3 The game screen | | | |
| C4 A question card | | | |
| C5 Take outside | | | |
| C6 Game running: not too chatty | | | |
| C7 More | | | |
| C8 Pause and Carry on | | | |
| C9 Play settings, Letter keys | | | |
| C10 End of day summary | | | |
| D1 The test screen | | | |
| D2 No time limit | | | |
| D3 Theory questions | | | |
| D4 Spot the hazards | | | |
| D5 Reading your dog | | | |
| E1 Certificate | | | |
| E2 Name on the certificate | | | |
| E3 Name kept | | | |
| F1 Me | | | |
| F2 Letter keys off | | | |
| F3 Largest text | | | |
| F4 Dark mode | | | |
| F5 Reduced motion | | | |
| F6 Messages (toasts) | | | |
| F7 Email code sign-in | | | |

**Problems found** (one row per problem):

| # | Step | Phone and screen reader | What happened | What you expected | Photo or recording |
| --- | --- | --- | --- | --- | --- |
| 1 | | | | | |
| 2 | | | | | |
| 3 | | | | | |

## When you have finished

Send the filled-in table (and any photos or recordings) to the Pawprentice team. A developer adds each problem to the
conformance table in `docs/accessibility.md` and fixes it; the "Screen readers on phones not tested yet" gap there is
closed once both phones have been through this script with no Fail left open.
