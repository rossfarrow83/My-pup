# Reviewer guide

Thank you for reviewing Pawprentice. This guide says what we are asking you to check, how to record your decisions, and what "approve" means. It takes about ten minutes to read.

## What Pawprentice is

Pawprentice (a working name) is a short, game-like course for people who are about to get a puppy. They match a breed to their life, look after a simulated puppy for a few days, take twelve short lessons, and pass a three-part test (theory questions, spotting hazards in a room, and reading a dog's warning signs). The people using it are adults with no special knowledge, mostly in the UK.

Everything people read in the app was written from desk research. None of it has been checked by a vet, a behaviourist or a lawyer yet. Nothing goes live until the people qualified to check it have approved it. That is what you are doing.

## What you will receive

- **index.html**: start here. It lists the packs, which reviewer each pack needs, and how many items there are.
- **A pack for each area** (for example Toilet training, Feeding and food dangers, The law in Scotland). Open it in any web browser. Each item is shown as it appears in the app: the card text, or the question with its options, the right answer marked, and the explanation people see afterwards.
- **A matching sheet for each pack** (a CSV file that opens in Excel, Numbers or Google Sheets), and one sheet with every item for your role (`for-vet.csv`, `for-legal.csv` and so on). Use whichever you prefer: the pack or the sheet.
- **A sources report**: every source the content names, and the claims that give no source.

Each item has an **id** (like `lessons/lesson-5/cards/l5-c2`), its current **status**, and tags for the **reviewer needed**: Vet, Behaviourist, Legal or Native speaker. Review the items tagged with your role. Items marked **Blocks launch** must be approved before the app can go live.

## What to check

For every item tagged with your role, ask:

1. **Is it true?** Correct today, for the place it is about, and not misleading by what it leaves out.
2. **Is it safe?** Could someone following it hurt their dog, themselves or someone else, or delay getting help when they need it?
3. **Is the right answer right, and are the wrong answers wrong?** In questions, check that only one option is right, and that the explanation is correct.
4. **Is it fair to the source?** If it quotes a study, a figure or an organisation, does the source really say that? Suggest a link if you know one.
5. **Is it clear?** Plain words, no jargon, nothing a first-time owner could misread.

What each reviewer looks at most closely:

- **Vet**: health, food and poisons, vaccination, neutering, breeds and their health problems, when to call the vet, the hazards in the room, and the costs of care. Check that nothing could delay someone calling a vet.
- **Behaviourist**: toilet training, sleep and the first nights, being left alone, play, training methods (reward-based only), body language and warning signs, children and dogs, and what the simulated puppy does when it is looked after well or badly. Check that the consequences in the trial and games are realistic and not frightening for the sake of it.
- **Legal**: the rules for each place (each place has its own pack), the law lessons, the law questions in the test, the handover checklists, the meet-up code of conduct and how partners are vetted. Check that each rule is current, correctly stated for that place, and marked *Checked* or *To check* correctly. Only review places whose law you know; for any other, say so in the comment.
- **Native speaker**: labels, titles, badges and short wording, and (for a translation) every item: does it read naturally, is it correct and is it kind?

You do not need to rewrite anything. Tell us what is wrong and, if you can, what it should say.

## How to record your decisions

### In the pack (easiest)

1. Open the pack in a web browser (Chrome, Edge, Safari or Firefox).
2. Fill in your name and role in the yellow box at the top. Tick **Only items for my role** to hide the rest.
3. For each item choose **Approve**, **Change needed** or **Reject**, and add a comment. A comment is required for Change and Reject.
4. Press **Download my review**. It saves a CSV file. Email that file back to us.

Your choices are kept in that browser on that computer until you download them, so you can stop and come back. Use the same browser each time.

### In the sheet

1. Open the sheet in Excel, Numbers or Google Sheets.
2. Fill in these columns only: **decision** (`approve`, `change` or `reject`), **comment**, **suggested_source** (a web address, optional), **reviewer_name**, **reviewer_role** (`vet`, `behaviourist`, `legal` or `native`) and **review_date** (like 2026-12-20).
3. Leave every other column as it is, especially **id** and **version**. They tell us exactly which wording you reviewed.
4. Leave a row's decision empty if you did not review it.
5. Save as **CSV UTF-8** (in Excel: File, Save As, "CSV UTF-8 (Comma delimited)") and email it back.

## What your decision means

- **Approve** means: as written, this is accurate, safe and suitable for a general audience of people preparing for a puppy, within your area of expertise, as at the review date. You would be comfortable seeing it in the app. You are approving the exact wording and version you saw; if we change the wording later, it comes back to you before it can count as approved again.
- **Change needed** means: it is nearly right, but something must change before it goes live. Say what is wrong and, if you can, what it should say.
- **Reject** means: it is wrong, unsafe or should not be in the app. Say why.

If an item is outside your expertise, leave the decision empty and say so in the comment, or skip it.

An item needs approval from every reviewer it is tagged for. An item tagged Vet and Legal is only approved once both of you have approved it.

## What we record, and privacy

Pawprentice's code and content are kept in a public repository. When we record your review there, we store only your **initials and role** (for example "AB (vet)"), the date, your decision and your comment. Your full name is not stored there. Please do not put your own or anyone else's personal details in comments, because comments are stored in the same place. Your name and contact details stay in our private records and in our agreement with you.

## Liability and scope

These points are not legal advice; they are what we ask every reviewer to agree in writing (in your engagement letter or our email confirming the work) before you start:

- **The app gives general information, not professional advice.** It tells users to see their own vet, a qualified behaviourist, or the official source for their area. Your review does not create a vet-client, behaviourist-client or lawyer-client relationship with any user of the app.
- **Your review checks the wording we send you, as at the review date.** You are not responsible for wording we change afterwards, for items you did not approve, or for items outside your expertise.
- **For legal review:** approve only the places whose law you are qualified to advise on, and say in the comment which law and date you checked against. Laws change; each rule shows when it was last checked, and we will ask for a re-check when a law changes or a year has passed. Approval confirms that the general statement is accurate and not misleading. It is not advice to any user about their own situation, and the app says so.
- **Pawprentice is the publisher** and is responsible for what it publishes. Your engagement letter sets out your fee, any limit on your liability, and whether your professional indemnity insurance covers this kind of work. Please check that with your insurer or professional body if you are unsure.
- **Credit:** we will only name you or your practice in the app with your written permission. By default you are credited by role only ("reviewed by a vet").

## Questions

Ask us any time, by email or phone. If something looks dangerous, tell us straight away; do not wait until you have finished the pack.
