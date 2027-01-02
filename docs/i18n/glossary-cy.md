# Welsh (Cymraeg) glossary and style

For the Welsh translation in `www/content/cy/`. Every Welsh item is a **draft**: a native speaker must read it all
before it goes to the public (see `docs/i18n/welsh.md` for the review packs and what is left). The decisions marked
**Confirm** are the ones we most want a native speaker to check first.

## Style

- **Clear, modern, standard Welsh**, in the spirit of the Welsh Government's and the Welsh Language Commissioner's
  guidance on clear Welsh (Cymraeg Clir): short sentences, everyday words, no archaic forms, English loanwords only
  where they are the normal word (crât, microsglodyn). Spelling follows the standard written language, not one dialect.
- **"Chi", throughout.** Welsh-medium public services use "chi", and our readers are adults about to take on a dog;
  "chi" is also the safe choice when we do not know their age. Imperatives use the "chi" form (Dewiswch, Gwiriwch,
  Rhowch gynnig arni). **Confirm:** the puppy's own voice ("Through your puppy's eyes", the puppy talking in the room)
  also says "chi". "Ti" might feel warmer there; we kept one register so the app never switches mid-screen.
- **Verbnouns for buttons** where the English uses a verb ("Start" = Dechrau, "Save" = Cadw, "Share" = Rhannu), as most
  Welsh interfaces do. Headings and titles are sentence case.
- **Dog commands** are short verbnouns a family would use: Eistedd (sit), Gorwedd (down), Dod (come), Pawen (paw). The marker word "Yes!" is "Ie!". **Confirm:** many Welsh-speaking households train in English; the lessons
  say that what matters is using the same word every time.
- **Typography:** curly apostrophe ’ as in the English (i’r, a’r, ’n). Numbers stay as digits. Times use the 12-hour
  clock with "yb" / "yh" (7yh) in examples; dates come from `Intl` with `cy-GB`.
- **Brand.** "Pawprentice" is a working name and stays in English, like other brand names. If a Welsh name is wanted for
  the Wales pilot, it goes in `brand.json`, not in the wording.

## Numbers, plurals and mutations

Welsh uses the singular noun after a number, and numbers mutate the next word: soft after *dau/dwy* (2 bwynt),
aspirate after *tri* and *chwe* (3 phwynt, 6 phwynt). `Intl.PluralRules("cy")` has six categories, which line up with
this: **zero** (0), **one** (1), **two** (2), **few** (3), **many** (6) and **other** (4, 5, 7 to 10, 11 and up...).

- **Plural keys** (an object with `zero`, `one`, `two`, `few`, `many`, `other`) give every form. Write `{count}` as
  digits and mutate the noun as the spoken number would: `"two": "{count} bwynt"`, `"few": "{count} phwynt"`,
  `"many": "{count} phwynt"`, `"other": "{count} pwynt"`. `tests/cy.js` checks every plural key has all six forms and
  that 0, 1, 2, 3, 6, 7 and 11 pick the right one. **Confirm:** the zero form uses the digit ("0 pwynt"); "dim
  pwyntiau" may read better in some places.
- **Plain keys with a number** (where the English has no plural key yet) use a label and a colon ("Rhediad: {st}
  diwrnod"), "{n} o {m}" ("3 o 10"), or the digit with the plain singular noun ("{xp} pwynt", "{n} diwrnod"). The last
  is only wrong where the number mutates the noun: after 2 (2 bwynt, 2 ddiwrnod) and after 3 and 6 for p, t, c
  (3 phwynt, 6 phwynt). Those keys are listed in `docs/i18n/welsh.md` and become plural keys when the English has them.
- **Words in the middle of a sentence** ("Bwydo: efydd") are written so a label never has to mutate: a colon, or the
  label as a quoted name.
- **Names** (the puppy's, a household member's, an organisation's) are not mutated, which is the usual modern practice.

## Terms

| English | Welsh | Notes |
|---|---|---|
| learner owner | perchennog sy’n dysgu | Literally "owner who is learning". **Confirm** against "perchennog dysgwr". |
| L-plate | plât D | The Welsh learner plate is D for *dysgwr*; the app's metaphor carries straight over. The drawn plate shows **D** in Welsh (top bar, certificate, share card, kitten record): the letter is the wording key `mark.learner_letter`, and `core/mark.js` draws it. **Confirm** the D reads well at the plate's small sizes. |
| P-plate | plât P | There is no official Welsh P-plate (P-plates are voluntary in Great Britain). We kept P so "plât D → plât P" reads as progress. **Confirm** whether P reads naturally, or whether something like "plât P (wedi pasio)" is needed once. |
| "the road to your P-plate" | y ffordd at eich plât P | |
| Road (tab), stop | Y Ffordd, arhosfan (fem.; pl. arosfannau) | Tabs: Y Ffordd, Ci bach, Dysgu, Fi. |
| puppy / dog | ci bach / ci | pl. cŵn bach, cŵn. |
| prepared buyer record (certificate) | Cofnod paratoi’r prynwr | **Confirm**. |
| certificate, check code | tystysgrif, cod gwirio | |
| trial (quick, live) | treial (cyflym, byw) | |
| moments (in the live trial) | adegau gofal | "Care moments", clearer than "eiliadau". |
| household | aelwyd | "teulu" is warmer but excludes flatmates. |
| on duty, hand-over | ar ddyletswydd, trosglwyddo | |
| breed matcher | paru bridiau | |
| breeder, rescue (centre), rehoming | bridiwr, canolfan achub, ailgartrefu | |
| backer, founding backer, credits (Kickstarter) | cefnogwr, cefnogwr sefydlu, credydau | `strings-backers.json`, behind the `backers` flag. Draft, like the rest. **Confirm** "cefnogwr sefydlu" and "Aelwyd sefydlu" (the Founding household tier). |
| vet, veterinary practice | milfeddyg, practis milfeddygol | |
| behaviourist, trainer | ymddygiadwr, hyfforddwr | **Confirm** "ymddygiadwr". |
| lead, collar, harness, muzzle | tennyn, coler, harnais, mwsel | |
| crate, bed, bowl | crât, gwely, powlen | |
| microchip | microsglodyn | |
| vaccination, booster | brechiad, brechiad atgyfnerthu | |
| neutering, spaying | ysbaddu | |
| insurance, excess | yswiriant, tâl-dros-ben | |
| treat(s) | danteithyn (danteithion) | |
| wee, poo, toilet training | pi-pi, baw, hyfforddiant tŷ bach | Plain family words. **Confirm** register. |
| accident (toilet) | damwain | |
| nap | cyntun | |
| chew(ing) | cnoi | |
| socialisation | cymdeithasoli | |
| body language, warning sign | iaith y corff, arwydd rhybudd | |
| "Spot the hazards" | Gweld y peryglon | Test part 2. |
| "Reading your dog" | Deall eich ci | Test part 3. "Darllen eich ci" is a calque. |
| step in | ymyrryd | |
| skill levels bronze / silver / gold | efydd / arian / aur | |
| streak, badge, points | rhediad, bathodyn, pwyntiau | **Confirm** "rhediad" for a daily streak. |
| lesson, card, question, practice | gwers, cerdyn, cwestiwn, ymarfer | |
| dodgy advert | hysbyseb amheus | |
| pass (payments) | tocyn (Tocyn Dysgwr, Tocyn Aelwyd) | "Pas" is also used; **confirm**. Kickstarter rewards and older text only, since December 2026. |
| monthly plan / + second person (payments, December 2026) | cynllun misol / cynllun misol + ail berson | Draft, **needs native review**: "{price} y mis", "+{price} y mis ar gyfer ail berson", "Tanysgrifiad misol. Canslo unrhyw bryd.", "Rheoli tanysgrifiad" and the subscription waiver in `strings-payments.json`; gift wording in `strings-referrals.json`; the pilot survey's E8 and E9, and E10's two plan options (legal item P142). |
| puppy prep circles, meet-up | cylchoedd paratoi am gi bach, cyfarfod | |
| report a concern | rhoi gwybod am bryder | |
| sign in / sign out | mewngofnodi / allgofnodi | Standard Welsh software terms. |
| partner portal | porth partneriaid | |
| grooming, groomer | trin côt, triniwr cŵn | |
| upset stomach | problem stumog | |
| kitten / cat | cath fach / cath | Feminine: "y gath fach", "ei chath fach", "hi", "iddi"; pl. cathod bach. |
| litter tray, litter, scoop | hambwrdd tŷ bach (pl. hambyrddau), sbwriel cath, sgŵp sbwriel | **Confirm** "sbwriel cath" (cat litter) against "gwasarn". |
| scratching post, wand toy, hiding box, carrier | postyn crafu, tegan gwialen, bocs cuddio, cawell cario | |
| slow blink, stroke, groom (itself), crouch | amrantu’n araf, mwytho, ymolchi, cwrcwd | |
| zoomies | rasio gwyllt | **Confirm.** |
| kitten farm | fferm cathod bach | As "fferm cŵn bach". |
| types of insurance cover | damweiniau yn unig, cyfnod cyfyngedig, budd uchaf, oes | **Confirm** with an insurer's Welsh documents if any. |
| excess, co-payment, pre-existing condition | tâl dros ben, cyd-daliad, cyflwr sy’n bodoli eisoes | |
| Financial Conduct Authority | yr Awdurdod Ymddygiad Ariannol | The FCA's own Welsh name. |
| email greeting | Helo {name}, / Helo, | "Annwyl" is formal letter style; **confirm** for service emails. |
| unsubscribe, email preferences | dad-danysgrifio, dewisiadau e-bost | |
| onions | winwns | North Wales: nionod. **Confirm** which to use, or "winwns (nionod)". |
| key day (simulation) | diwrnod allweddol | The days of the puppy simulation that are played in full. |
| careful carer (simulation benchmark) | gofalwr gofalus | Result lines compare the player with it: "cystal â gofalwr gofalus". |
| What if? (simulation replay) | Beth petai? | |
| kitchen, living room, garden, hall (simulation rooms) | cegin, lolfa, gardd, cyntedd | Lowercase in the data: they sit mid-sentence. Feminine nouns mutate after "y": "yn y gegin", "yn yr ardd". |

## Names and places

- **Organisations** keep their own names when they have no official Welsh form: Kennel Club, The Puppy Contract,
  Cats Protection, International Cat Care, PDSA, Battersea, Dogs Trust, RSPCA, Blue Cross, Action Fraud, Animal Behaviour and Training Council. Welsh forms are
  used where they exist or read naturally: Coleg Milfeddygol Brenhinol (RCVS), Cymdeithas Milfeddygol Prydain (BVA),
  GIG (NHS), TAW (VAT). **Confirm** the RCVS and BVA forms.
- **Laws:** Deddf Lles Anifeiliaid 2006, Cyfraith Lucy, Cod Ymarfer Cymru ar gyfer Lles Cŵn.
- **Breeds:** Welsh names where they are in use (Milgi, Ci Tarw Ffrengig, Daeargi Tarw Swydd Stafford); English names
  kept for Labrador Retriever, Cockapoo, Border Collie, Cavalier King Charles Spaniel and Dachshund (Dachshund Bach).
  **Confirm.**
- **Sample names** are Welsh: puppies Bisged, Picl, Mot, Bran, Mali, Pupur, Cadi, Seren, Gelert, Taffi; people Twm and
  Megan in the cohort samples. **Examples** are Welsh places: CF10 for a postcode district, Llyfrgell Ganolog Caerdydd
  for a meet-up venue, Abertawe and Gwynedd for an area.
- **Countries and regions** use their Welsh names (Lloegr, Yr Alban, Gogledd Iwerddon, Yr Almaen, Y Swistir...); Swiss
  cantons keep their own names (Canton Zürich).

**The demo's banner and presenter panel** (`scripts/demo/strings.json`, `docs/demo.md`; December 2026): a draft for
the native-speaker reviewer, not in `www/content` because the app never loads it. "Demo gyda data enghreifftiol.
Cynnwys drafft, heb ei adolygu gan filfeddyg eto. Nid yw dim a roddwch yn cael ei anfon i unman." Also "Taith y demo",
"Ailosod y demo", "Porth partneriaid", "Consol gweinyddu", "Holi ac ateb gydag arbenigwyr". To check.

**Invite-only sign-up** (`strings-signup.json`, `config.js` `signupMode: "invite"`, `docs/invite-signup.md`; December
2026): a draft for the native-speaker reviewer. "Cod gwahoddiad" for the invite code, "Creu fy nghyfrif" for the button
(nasal mutation after "fy"), "rhestr aros" as elsewhere, "ffôn" for the phone. Formal "chi" as in the rest of the app.
To check.

**The EU withdrawal function** (`strings-withdrawal.json`, `emails/withdrawal_ack.json`, the `withdrawalButton` flag,
`docs/withdrawal.md`; December 2026): a draft for the native-speaker reviewer. "Tynnu’n ôl o’r contract" as in
`strings-payments.json`, "Cadarnhau tynnu’n ôl yma" for the confirmation button, "Tynnu’n ôl wedi dod i law" for the
result, "cyfeirnod" for the reference, "cydnabyddiaeth" for the acknowledgement. Formal "chi" as in the rest of the app.
The function is an EU rule, so Welsh is shown only to someone in an EU market who chose Welsh; the English wording is
the one the lawyer reviews (P173). To check.
**Payment Links** (`strings-paylinks.json`, `paymentLinks` flag, `docs/launch-by-hand.md`; December 2026): a draft for
the native-speaker reviewer. "Cynllun" for the plan as in `strings-payments.json`, "ei droi ymlaen â llaw" for switched
on by hand, "Adfer pryniannau" and "Fi" as the button and tab are named, "tudalen filio Stripe" (soft mutation after the
feminine "tudalen") for Stripe's billing page. Formal "chi". To check.
