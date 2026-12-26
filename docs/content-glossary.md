# Content glossary (UK English)

The terms Pawprentice uses in its English content, and the ones it does not. `npm run content:lint` reads the table
below and reports every "instead of" term it finds in `www/content/en/` (a warning for the editor, in
`docs/content-lint-report.md`). Change the table here and the check follows. See `docs/content-lint.md`.

The app is written in British English for UK owners. The US edition (`usEdition` flag, `docs/i18n/us-edition.md`)
turns British spellings into American ones when it loads, from its own reviewed list; it does not change these terms,
so the English content should use the British term every time.

How to read the table: **Use** is the preferred term. **Instead of** lists the terms to replace, separated by commas;
each is matched as a whole word or phrase, in any case, with a space or a hyphen in the middle (so "house training"
also finds "house-training"). Change a term only where the meaning is the same: a quoted title, a name or a published
source keeps its own words (see "Names kept as written").

| Use | Instead of | Note |
|---|---|---|
| toilet training | house training, housetraining, house train, potty training, potty train | the noun and the verb ("toilet train"); "house-trained" about an adult dog is fine |
| vet, vets | veterinarian, veterinarians | "veterinary surgeon" only where the legal title is meant |
| lead | leash, leashes | "on lead", "off lead", "loose lead" |
| puppy farm | puppy mill, puppy mills | |
| worming | deworming, de-worming | |
| poo | poop | |
| wee | pee | |
| garden | backyard, back yard | |
| pavement | sidewalk, sidewalks | |
| flat | apartment, apartments | |
| holiday | vacation, vacations | |
| postcode | zip code, zip codes | |
| pet shop | pet store, pet stores | |
| car park | parking lot, parking lots | |
| rubbish, bin | trash, trash can | |
| mobile phone, phone | cell phone, cellphone | |
| email | e-mail | |
| check-up | checkup, checkups | |
| in season | in heat | a female dog's season |
| kennel cough | canine cough | |

## Names kept as written

Names of organisations, laws and published titles keep their own spelling and words, even where it is American. The
check skips these (and the US edition's own keep list in `content/en/us-edition.json`):

- American Veterinary Society of Animal Behavior
- American Kennel Club
- American Veterinary Medical Association
- Cats Protection: To pee or not to pee
