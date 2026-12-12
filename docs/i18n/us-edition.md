# The US edition (en-US)

Behind the `usEdition` flag, off. For English in the United States place only; every other language and place is as
before. Overview, flag behaviour and code: `docs/langs.md`. Data: `www/content/<locale>/us-edition.json`. Everything is
a draft.

## What it changes

- **Spelling** from a reviewed word list (`spelling`: 152 pairs such as colour → color, behaviour → behavior,
  socialisation → socialization, practise → practice, licence → license, cancelled → canceled, mum → mom,
  towards → toward). Each pair is applied as a whole word with its case kept, never by a pattern, to the wording and
  the content (not to ids, links or the titles of cited sources). Phrases on the `keep` list stay as they are: names of
  organisations and titles (Animal Behaviour and Training Council, Association of Pet Behaviour Counsellors, Manual of
  Canine and Feline Behavioural Medicine, World Organisation for Animal Health). Placeholders and markup are never
  touched. `tests/langs.js` runs an independent detector of British spellings over every wording file and the screen.
- **Vocabulary is not changed.** `vocabulary` lists candidates (lead → leash, garden → yard, wee → pee, flat →
  apartment, holiday → vacation, postcode → ZIP code, pavement → sidewalk, rubbish → trash, car park → parking lot,
  fortnight → two weeks, autumn → fall), all `apply: false`: most have other meanings ("lead" the verb, "Loose lead" the
  game, "ears flat"), so a US reader decides sentence by sentence. A decided change can become a wording override.
- **Units.** A figure with a listed metric unit gets its US measure beside it, the metric first: "40 cm (16 in) tall
  or 20 kg (44 lb)". Units: kg → lb, g → oz, cm → in, m → ft, km → mi, °C → °F (rounding in `units`). Only figures
  written in the text; the companion's weight log stays in kg.
- **Dates and numbers**: `lang="en-US"` and Intl en-US, so dates are M/D (3/14/2027).
- **Money**: the app's illustrative cost figures are UK figures and stay in pounds; nothing is converted.
- **Pass prices** (payments flag): the United States sees a price only from a market in `prices.json` whose currency is
  USD and whose places include `us`. There is none, so no price is shown and the paywall says passes are not on sale
  there yet. No price was invented.
- **US rules.** The United States place keeps its three rules (state and city law varies; rabies vaccination in most
  states; city licences), which the research notes mark Checked. The edition adds four, all **To check** with their
  sources, shown under "More for the United States (US edition, to check)":
  1. Bringing a dog in: CDC rules, at least 6 months old, microchipped, a CDC Dog Import Form receipt; more for dogs
     from high-risk rabies countries. Sources: cdc.gov dog importation FAQs and the Dog Import Form instructions.
  2. Dogs imported for sale or rehoming: a USDA APHIS import permit, at least 6 months old, health and vaccination
     requirements (Animal Welfare Act). Sources: APHIS commercial dog import page; Federal Register, 18 August 2014.
  3. Breeders who sell sight unseen generally need a USDA licence under the Animal Welfare Act; four or fewer breeding
     females, selling only their offspring, generally exempt. Sources: Federal Register, 18 September 2013 (retail pet
     stores) and 4 June 2018 (de minimis thresholds).
  4. State, county and city rules differ; no state is listed.

  Researched in December 2026 through web search of the official pages named; the APHIS and eCFR pages themselves
  could not be opened from the build environment, so the wording rests on the search summaries of those pages and the
  Federal Register notices. **That is why every item is To check.** No state law is named: state rules vary and none
  was sourced.

## Owner steps

1. **US lawyer**: read the four rules against the current CDC, APHIS and eCFR (9 CFR parts 1 and 2) text, change or
   approve them through the content review (`law` area, legal); answer P119 to P121.
2. **US English reader**: the spelling list, keep list and units (`app` area, native), the vocabulary candidates, and
   the whole app read through in en-US.
3. **Payments in USD**: decide whether to sell in the United States. If yes, add a market to `prices.json`
   (`currency: "USD"`, `places: ["us"]`, prices from the business plan, reviewed by the accountant), check the
   Worker's handling of a USD market, sales tax and the App Store and Google Play US prices, and settle the refund
   terms (P120). Until then the edition shows no price.
4. Release with `usEdition: true`.

## Limits

- The realistic simulation's English text is bundled in code and keeps British spelling.
- The law questions in the test stay UK-based; the place card already says so for non-UK places.
- German and Welsh readers in the United States get the extra rules in their language (drafts) and no other change.
