# Life scenarios: review summary for the behaviourist (and vet)

Plan item B2, "Ten new life scenarios". This is the reviewer-facing summary of `www/content/en/sim/scenarios.json` (and the existing cards in `events.json` it builds on). **Everything here is draft.** The scenarios show up in the content review tool as draft items in the pack "The puppy simulation (sim2)", for the behaviourist and the vet (`npm run review:export`).

How to read it:

- Each scenario is a short run of decision cards ("beats"). The player picks one option per card. Grades (best, good, poor, harmful) are never shown during play; the "why" is shown afterwards, with a link to the lesson.
- **S** numbers are sources from the design spec (`trial-run-business/docs/simulation-spec.md`, section 2; listed in `www/content/en/sim/sources.json`). **GA** marks a game assumption: a number or rule we chose, which we would like you to check.
- "Carry-forward" effects are what poor handling leaves for later in the game (for example noise sensitivity makes later bangs, the doorbell and traffic more worrying). They run from 0 to 1, and each poor choice adds a little, more for a sensitive puppy.
- Welfare rules the game keeps: the puppy is never shown hurt or dying; punishment (telling off) is never graded above poor and never helps; crying at night is answered with comfort; "Phone the vet" is on every screen and never costs points; fireworks are shown gently (worry stops at a tucked tail).
- In the full game (the quick trial of three key days at 8, 10 and 13 weeks) the scenarios come up by themselves. In the practice room a player can try any scenario that has come up in their trial, on its own, with a puppy of the right age.

## The rules for every scenario

Game assumptions. While a gentle scenario (fireworks) is on, the puppy's worry is capped: body language goes no further than a tucked tail (rung 5) and no exposure peaks above 60, so young players never see a terrified puppy. Real fear can be much stronger. Carry-forward values run from 0 to 1; a choice's value is scaled by 0.5 + the puppy's sensitivity (0.5 to 1.5), so a sensitive puppy is affected more. The debrief lists a carry-forward effect from 0.1.

## The ten scenarios

### 1. First vet visit

Getting there calmly, and helping it cope with being examined.

**Good handling.** Carry it in, sit away from other dogs, bring tiny treats, and ask the vet to go slowly with breaks. Practise gentle handling at home first.

**What poor handling leads to.** Being held down for a first exam can make later vet visits harder.

Lesson: L7-health. Sources: S13, S28, S31, S67, S68. Builds on existing card(s): firstVet.

**When it comes up.** firstVet (existing): trial day 1, between 14:00 and 16:00. Practice room: 56 days old, from 13:00.

| Card | Option | Grade | Why (shown to the player) | Carry-forward |
|---|---|---|---|---|
| First vet visit (existing card) | Carry it in, sit away from other dogs, bring treats, and ask about vaccines, worming, fleas and insurance | best | Carrying keeps it off the floor before vaccines and treats make the visit pleasant (S13). The vet sets the vaccine schedule (S28-S32). |  |
|  | Let it walk about the waiting room to meet the other dogs | poor | Before vaccines, keep the puppy off the floor in public places, and never force greetings (S13, S31). | +0.1 vet visits (scaled by sensitivity) |
| In the consulting room (15 min later) | Stay close, feed tiny treats, and ask the vet to go slowly with short breaks | best | Short touches paired with treats, stopping when it is worried, make handling easier next time (S67, S68). Most vets are happy to go slowly. | -0.1 vet visits |
|  | Let the vet get on with it while you feed treats | good | Treats help, but going slowly with breaks helps more when it is wriggling (S67). |  |
|  | Hold it firmly so the vet can be quick | poor | Pushing on when a puppy is worried makes handling harder next time (S68). Ask for breaks instead. | +0.3 vet visits (scaled by sensitivity) |

**Game assumptions and questions.**

- The exam comes 15 minutes into the 60-minute visit; the practice room starts at 13:00 at 8 weeks.
  - **Question:** Is a first check at 8 weeks, with ears, mouth and heart, a fair picture of what happens?
- Exam intensity 1 (slow, with breaks) to 3 (held down); 6 seconds of ear handling with treats, or 60 seconds held still without.
  - **Question:** Is asking the vet to go slowly realistic advice for owners? What should an owner do if their puppy is very worried on the table?
- Being held down adds 0.3 (scaled by sensitivity) to vet worry; a slow exam takes 0.1 away.
  - **Question:** Does one rough first exam plausibly make later visits harder, and by roughly how much?

### 2. Fireworks and loud noises

An evening of bangs outside, and how to help it feel safe.

**Good handling.** Get ready before the bangs start: curtains closed, background sound, a cosy den, and you at home. Stay calm, let it choose where to be, and pair each bang with something good.

**What poor handling leads to.** Being made to face the bangs, or told off for being worried, can make loud noises harder later.

Lesson: L8-socialisation. Sources: S59, S60. New in this change. Shown gently.

**When it comes up.** fireworksPrep: key day 3 (13 weeks) (trial day 3 in a live trial), between 20:15 and 20:45. Practice room: 91 days old, from 19:00.

| Card | Option | Grade | Why (shown to the player) | Carry-forward |
|---|---|---|---|---|
| Fireworks tonight | Close the curtains, put the radio on, set up a cosy den with a chew, and stay home with it | best | A safe den, closed curtains and background sound help, and so does staying home on the big nights (S59, S60). |  |
|  | Plan to take it outside to watch, so it gets used to them | harmful | Never take a puppy to fireworks. Sound practice starts at the lowest volume, never with the real thing up close (S59, S60). |  |
|  | Carry on as normal; it will probably be fine | poor | Getting ready before the bangs start makes the evening much easier (S59, S60). |  |
| Bangs outside (40 min later) | Stay calm and close by, let it hide in the den if it wants, and drop a treat near it after each bang | best | Letting it choose a safe spot and pairing the bangs with something good helps it cope (S59, S60). Calm comfort is fine here. | -0.05 loud noises |
|  | Phone the vet for advice on helping it through the evening | good (phone the vet) | Always fine. Your vet can advise, and can help more if a dog is very frightened by noises (S60). |  |
|  | Carry it to the window to show it there is nothing to fear | poor | Holding a worried puppy close to what worries it makes fear more likely, not less (S13, S60). | +0.2 loud noises (scaled by sensitivity) |
|  | Tell it to stop being silly | harmful | Telling off a worried puppy adds stress and never takes the fear away (S54). | +0.3 loud noises (scaled by sensitivity) |

**Game assumptions and questions.**

- Shown gently for young players: worry is capped at a tucked tail (rung 5) and exposure peaks at 60 for three hours from the first card. The bangs last 90 minutes.
  - **Question:** Is the capped presentation still honest enough to teach that fireworks can frighten dogs badly?
- Bangs from inside a prepared den are intensity 1, unprepared 2, at the window or outside 3 (forced).
  - **Question:** Is the den, curtains, background sound and staying home advice complete? Anything to add (for example a walk earlier in the day, food puzzles)?
- Calm comfort lowers stress in the game. Whether comforting a frightened dog affects fear is listed in the spec as not found (spec 2.2).
  - **Question:** Are you happy for the game to say calm comfort is fine during fireworks?
- Outside to watch +0.25, carried to the window +0.2, told off +0.3 (each scaled by sensitivity); a calm evening -0.05. Noise sensitivity then adds up to 20 to later peaks for bangs, the doorbell, appliances and traffic.
  - **Question:** Is it fair to spread noise sensitivity to the doorbell, appliances and traffic?

### 3. Car travel

Getting used to the car before a real journey.

**Good handling.** Start in the parked car with treats, then a slow five-minute drive, always restrained, and build up. Clean up calmly if it is sick, and keep the next trips short.

**What poor handling leads to.** A long or bumpy first journey can make it worried in the car, and more likely to be sick next time.

Lesson: L10-travel. Sources: S64, S65, S66. Builds on existing card(s): carJourney, carSickOnce.

**When it comes up.** carPractice: key day 3 (13 weeks) (trial day 3 in a live trial), between 08:45 and 09:15; carJourney (existing): key day 3 (13 weeks) (trial day 3 in a live trial), between 14:00 and 16:00. Practice room: 91 days old, from 08:00.

| Card | Option | Grade | Why (shown to the player) | Carry-forward |
|---|---|---|---|---|
| Getting used to the car | Sit with it in the parked car for a few minutes with treats, engine off, then a slow five-minute drive with it in its crate | best | Start with short, slow, gentle journeys of no more than five minutes, and build up (S64, S65). Dogs should be restrained in cars (S66). | -0.1 car journeys |
|  | Pop it loose on the back seat for a quick spin round town to see how it goes | poor | A first trip should be short and slow, and dogs should be restrained in cars (S64, S66). | +0.15 car journeys (scaled by sensitivity) |
|  | Skip it; the trip this afternoon will do | poor | A little practice first makes the real journey much easier (S64). |  |
| A car journey (existing card) | Restrained in a crate; a short trip first, then build up | best | Start with short, slow, gentle journeys (S64, S65). Restrain dogs in vehicles (S66). | -0.05 car journeys |
|  | On the back seat for the full hour | harmful | Long first trips can make a puppy sick and worried (S65), and dogs must be restrained in cars (S66). | +0.25 car journeys (scaled by sensitivity) |

**Game assumptions and questions.**

- Parked car then five minutes is intensity 1; loose on the back seat for 15 minutes is 3, with no way to retreat.
  - **Question:** Is a crate the best example of restraint for a 13-week-old, or should the card name a harness and seat belt too?
- A loose spin +0.15, the long first journey +0.25, longer trips straight after sickness +0.2 (scaled by sensitivity); practice -0.1 and a short trip -0.05. Each unit adds 20 to later car peaks and 0.3 to the chance of car sickness on a long trip.
  - **Question:** Is the 50% chance of sickness on a long first journey (carJourney) plus this extra reasonable for a 13-week-old?
- Practice at 08:45 to 09:15 on key day 3, the journey at 14:00 to 16:00 (an hour later in the practice room).

### 4. Grooming and handling

Nails, brushing, and a puppy that wriggles.

**Good handling.** A few seconds at a time with tiny treats, one nail if it is relaxed, and stop as soon as it moves away, mouths or looks worried. Build up over days.

**What poor handling leads to.** Holding on through its worry can make grooming, nail trims and vet checks harder later.

Lesson: L9-reading. Sources: S67, S68. New in this change.

**When it comes up.** groomingStart: key day 3 (13 weeks) (trial day 3 in a live trial), between 12:15 and 13:00. Practice room: 91 days old, from 11:30.

| Card | Option | Grade | Why (shown to the player) | Carry-forward |
|---|---|---|---|---|
| Nails and brushing | A few seconds at a time: touch a paw, treat, let go. Trim one nail if it is relaxed, and brush a little | best | Start where it is comfortable, pair touch with tiny treats and build up slowly (S67, S68). | -0.1 grooming and having its paws held |
|  | Hold it still and do all the nails in one go | poor | Stop if it moves away, mouths or looks worried; pushing on makes handling harder (S68). | +0.25 grooming and having its paws held (scaled by sensitivity) |
| Wriggling (10 min later) | Stop, let it go, and try again another day with shorter sessions | best | Mouthing and pulling away mean it has had enough. Stopping in time keeps the next session easy (S68, S35). | -0.05 grooming and having its paws held |
|  | Hold on and finish; it needs to learn | poor | Pushing on when a puppy shows worry lowers its tolerance and adds stress (S68). | +0.15 grooming and having its paws held (scaled by sensitivity) |
|  | Tell it off for mouthing | harmful | Mouthing here is a signal, not naughtiness. Telling off adds fear and teaches it to skip the warning next time (S35, S54). | +0.2 grooming and having its paws held (scaled by sensitivity) |

**Game assumptions and questions.**

- Good handling: 5 seconds of paws and 8 of body with treats, stopping if worried. Poor: 60 seconds of paws and of being held still without treats.
  - **Question:** Is one nail at a time sensible advice for a first session at 13 weeks?
- All nails at once +0.25, finishing anyway +0.15, telling off +0.2 (scaled by sensitivity); short sessions -0.1 and -0.05. Each unit lowers paw tolerance by 0.3 and adds 20 to later grooming and vet peaks.
  - **Question:** Should the scenario mention a groomer visit for long-coated breeds (the spec's groomer milestone), or is home handling enough at this age?

### 5. Visitors and children

A lively child visits, and the puppy's early signs of worry.

**Good handling.** Brief visitors before they arrive, give children a job, keep the puppy's bed a no-go zone and its escape route open, and step in at the first yawn, lip lick or turn away. Never leave them alone together.

**What poor handling leads to.** Ignored warning signs can make it warier of children, and quicker to skip straight to a grumble.

Lesson: L9-children. Sources: S12, S13, S35. Builds on existing card(s): visitorsAndChild.

**When it comes up.** visitorsAndChild (existing): key day 2 (10 weeks) (trial day 2 in a live trial), between 10:00 and 13:00. Practice room: 70 days old, from 09:30.

| Card | Option | Grade | Why (shown to the player) | Carry-forward |
|---|---|---|---|---|
| Visitors (existing card) | Brief them: let it come to you, sit on the floor. Give the child a job, like rolling a ball, and keep the puppy's escape route open | best | Let the puppy choose, keep visits short and positive, and never force a greeting (S13). Step in early when you see signals (S35). | -0.05 children |
|  | Let the child pick it up for a cuddle; puppies love children | poor | Being picked up and hugged is a lot for a puppy. Watch for yawning, lip licking and turning away (S35). | +0.15 children (scaled by sensitivity) |
| Into its bed (20 min later) | Step in calmly: call the child away and give them a job, like scattering a few treats on the floor away from the bed | best | Turning away and lip licking are early signs of worry. Step in early and let it rest in its bed (S35). | -0.05 children |
|  | Let them carry on; it is only being stroked | poor | A puppy whose early signals are ignored may skip them next time and go straight to a growl (S35). | +0.2 children (scaled by sensitivity) |
|  | Tell the puppy off for being grumpy | harmful | Never punish warning signs: it teaches a dog to hide them, not to feel better (S35, S54). | +0.3 children (scaled by sensitivity) |

**Game assumptions and questions.**

- The bed moment comes 20 minutes into the visit.
- Letting it carry on adds 0.05 to ladder skipping, telling off 0.1 (S35 describes skipped steps; the sizes are game numbers).
  - **Question:** Is it right to model ignored signals as making later warnings less visible?
- Hug +0.15, carrying on +0.2, telling off +0.3 (scaled by sensitivity); stepping in -0.05. Each unit adds 20 to later peaks with children.
  - **Question:** Is giving the child a job (scatter treats, roll a ball) the advice you would give families with a 10-week-old?

### 6. Being left alone

An errand that takes an hour, and a puppy that has only just started practising.

**Good handling.** Only leave it for as long as it has coped with calmly, with a chew and a quiet goodbye, or ask someone to sit with it. Come back in quietly and greet it once it is calm.

**What poor handling leads to.** A long absence before it is ready, or a big fuss or telling off when you get back, can make being alone harder for a while.

Lesson: L11-alone. Sources: S21, S22, S24, S25, S27. New in this change.

**When it comes up.** aloneErrand: key day 2 (10 weeks) (trial day 2 in a live trial), between 17:30 and 18:15. Practice room: 70 days old, from 17:00, with alone.T = 10.

| Card | Option | Grade | Why (shown to the player) | Carry-forward |
|---|---|---|---|---|
| Popping out | Go out only for as long as it has coped with, after a toilet trip, with a chew and a quiet goodbye; fetch the parcel later | best | Build up from a few minutes, come back while it is still relaxed, and step back if it is worried (S21, S22). | -0.05 being left alone |
|  | Ask a neighbour it has met to sit with it while you go | good | Fine while you build up alone time: it is not left for longer than it can cope with (S21, S25). |  |
|  | Leave it for the hour with a chew; it has to learn | poor | Going far past what it can cope with makes alone time harder, not easier (S21). Build up in small steps. | +0.15 being left alone (scaled by sensitivity) |
| Coming home (1 min later, after you are back) | Say a quiet hello, wait for four paws on the floor, then greet it calmly and take it out to the toilet | best | Low-key comings and goings keep departures and returns ordinary (S21, S24). | -0.05 being left alone |
|  | Make a big fuss of it to say sorry | poor | A big fuss on leaving or coming back makes those moments more exciting and harder for the puppy (S21). | +0.1 being left alone (scaled by sensitivity) |
|  | Tell it off for the crying and the mess | harmful | Telling off after the event teaches nothing about being alone, and harsh responses are linked to more separation problems (S27). | +0.2 being left alone (scaled by sensitivity) |

**Game assumptions and questions.**

- In the practice room the puppy has already built up to 10 minutes alone (a game stand-in for two weeks of practice).
  - **Question:** Is 10 minutes after two weeks a fair picture for a 10-week-old with steady practice?
- The hour +0.15, a big fuss +0.1, telling off +0.2 (scaled by sensitivity); a short absence and a calm return -0.05 each. Each unit raises separation sensitivity by 0.3 and adds 15 to later peaks when alone. A big fuss adds 15 to arousal (spec 3.6.6).
  - **Question:** Is a neighbour sitting with the puppy best, or only good, while alone time is being built up?
- An hour is the example of too long: four hours is too long for a young puppy (S25), and the goal is about 30 minutes (S21).

### 7. Recall in the park

Calling it back on a long line, and time to go home.

**Good handling.** Use a long line in a quiet place, call its name once in a happy voice, make coming back worth it every time, and let it go back to having fun. Never call it to tell it off.

**What poor handling leads to.** Calling again and again, chasing it, or a telling off when it arrives teaches it that its name means trouble.

Lesson: L8-rewards. Sources: S54. New in this change.

**When it comes up.** recallCall: key day 3 (13 weeks) (trial day 3 in a live trial), between 16:30 and 17:15, only once walkOk (walks allowed after the vaccines). Practice room: 91 days old, from 16:00, walks allowed.

| Card | Option | Grade | Why (shown to the player) | Carry-forward |
|---|---|---|---|---|
| Recall in the park | Say its name once in a happy voice, step back a few paces, and give a really good treat when it reaches you; then let it go back to sniffing | best | Reward coming back with something it loves, and let it go again, so coming back never ends the fun. Reward-based training works best (S54). | -0.05 coming back when called |
|  | Call 'come, come, COME!' until it looks up | poor | A cue repeated while it is ignored loses its meaning. Call once, and make it easy to succeed. | +0.1 coming back when called |
|  | Run after it to bring it back | poor | Running after a puppy turns recall into a chasing game. Move away from it instead, so it follows you. | +0.15 coming back when called |
| Time to go home (15 min later) | Call it once, treat, clip the lead on, play for a minute more, then head home | best | If the lead only goes on when the fun ends, coming back starts to mean the end. Mix it up. | -0.05 coming back when called |
|  | Reel it in on the line and go | poor | Fine for safety now and then, but it misses a chance to reward coming back. | +0.05 coming back when called |
|  | Call it, and tell it off for taking so long | harmful | If coming back leads to a telling off, it learns not to come back. Always make arriving good (S54). | +0.25 coming back when called (scaled by sensitivity) |

**Game assumptions and questions.**

- The spec's sources do not cover recall. The rules come from spec 3.6.8 (name then something good builds recall; name then something unpleasant weakens it) and the reward-based principle (S54).
  - **Question:** Please give or confirm a UK source for recall training advice (long line, call once, reward, release).
- A rewarded recall adds 0.15 (then 0.1) to the recall habit through the usual learning rules; repeating the cue or chasing takes 0.05, reeling in 0.03, telling off 0.1. Recall loss takes a further 0.4 per unit.
  - **Question:** Is a long line the right advice for a 13-week-old's first park visits?
- The park visit is a 25-minute quiet walk, and the second card comes 15 minutes in.

### 8. Teething

Sore gums, chewing everything, and a tiny tooth on the rug.

**Good handling.** Put away what it should not chew, offer plenty of suitable chews and swap when it picks up the wrong thing, and make sure it rests. A baby tooth on the floor is normal.

**What poor handling leads to.** Leaving things in reach, or telling it off for chewing, can build a habit of chewing household things.

Lesson: L9-chewing. Sources: S16, S17, S20. Builds on existing card(s): teethingWeek.

**When it comes up.** teethingStart: key day 3 (13 weeks) (trial day 3 in a live trial), between 07:30 and 08:15; teethingWeek (existing): a seeded day between 112 and 126 days old, between 10:00 and 15:00. Practice room: 112 days old, from 07:00.

| Card | Option | Grade | Why (shown to the player) | Carry-forward |
|---|---|---|---|---|
| Sore gums | Put away what it should not chew, offer a few suitable chews, swap when it picks up the wrong thing, and let it nap | best | Chewing is a need while teething, which lasts until about 6 to 7 months. Give it the right things to chew, and enough rest (S16, S17). | -0.05 chewing household things |
|  | Leave things where they are; it will grow out of it | poor | What it practises chewing now is what it will go for later. Keep things out of reach (S16). | +0.15 chewing household things (scaled by sensitivity) |
|  | Tell it off every time it chews the wrong thing | harmful | Chewing is a need while teething, and telling off never takes a need away. Swap for a chew instead (S16, S54). | +0.2 chewing household things (scaled by sensitivity) |
| A tooth on the rug (existing card) | Plenty of suitable chews, swaps for anything it shouldn't have, and more rest | best | A tooth on the floor is normal at this age (S20). Teething lasts until about 6 to 7 months (S16, S20). | -0.05 chewing household things |
|  | Tell it off whenever it chews | poor | Chewing is a need while teething. Give it the right things to chew instead (S16). | +0.2 chewing household things (scaled by sensitivity) |

**Game assumptions and questions.**

- In the full game the first card comes on key day 3 (13 weeks), with chewing raised for eight hours; the model's teething curve starts at 16 weeks (ages.json). S16 gives 3 to 7 months, S20 baby teeth from about 4 months.
  - **Question:** Is it fair to show the start of teething at 13 weeks?
- Leaving things +0.15, telling off +0.2 (scaled by sensitivity); chews and swaps -0.05. Each unit adds 0.4 to the household-chewing habit and takes 0.2 from chewing toys.
  - **Question:** Should the card mention frozen or cold chews? Any to avoid at this age?

### 9. The crate at night

Where the crate goes, and crying in the small hours.

**Good handling.** Keep the crate beside your bed at first and move it gradually. When it cries in the night, answer: a calm, boring trip out, brief comfort, and back to bed.

**What poor handling leads to.** Shutting it away alone, leaving it to cry, or telling it off can make the crate and nights harder.

Lesson: L4-sleep. Sources: S26, S61, S62, S63, S4. New in this change.

**When it comes up.** crateBedtime: key day 2 (10 weeks) (trial day 2 in a live trial), between 21:15 and 21:45, only up to 84 days old. Practice room: 70 days old, from 20:30, with crate.assoc = 0.4.

| Card | Option | Grade | Why (shown to the player) | Carry-forward |
|---|---|---|---|---|
| Bedtime in the crate | Beside your bed, with a soft blanket and something that smells of home, the door open | best | Keep the puppy in your bedroom at first, then move the bed gradually (S61, S63). Do not shut a puppy alone in a crate at night (S26). | -0.05 the crate and nights apart from you |
|  | Shut it in the crate in the kitchen and go to bed; it has to learn | poor | Dogs Trust advises against shutting a puppy alone in a crate at night (S26). Move the bed gradually, a step every few nights (S63). | +0.15 the crate and nights apart from you (scaled by sensitivity) |
| Crying in the night (240 min later) | A calm, quiet trip out to the toilet, then back to bed with a brief, gentle word | best | Distress at night means it needs you: check for the toilet, comfort briefly, and keep it boring (S4, S62). | -0.05 the crate and nights apart from you |
|  | Leave it to cry it out | poor | Do not leave a young puppy to cry it out; it may need the toilet, and it needs to know you are there (S62). | +0.15 the crate and nights apart from you (scaled by sensitivity) |
|  | Get up and play with it until it is tired | poor | Play at night teaches it that waking up is fun. Keep night trips calm and boring (S4). |  |
|  | Tell it to be quiet | harmful | A crying puppy needs comfort, not a telling off. Punishment adds stress and fear (S54, S62). | +0.2 the crate and nights apart from you (scaled by sensitivity) |

**Game assumptions and questions.**

- In the practice room the puppy already likes its crate a little in the day (association 0.4 out of -1 to 1).
- Bedtime card at 21:15 to 21:45 on key day 2, only for puppies up to 12 weeks old (84 days); the crying card four hours later, when the scenario wakes the puppy (one waking a night is typical at this age in the model).
  - **Question:** Is one waking a night at 10 weeks a fair example?
- Shut in the kitchen +0.15, crying it out +0.15, telling off +0.2 (scaled by sensitivity); beside the bed and a calm night trip -0.05 each. Each unit adds 20 stress at bedtime apart from you and takes 0.5 from how it feels about the crate.
  - **Question:** Is a crate beside the bed with the door open the advice you would give, or door closed with you there?

### 10. Rainy-day boredom

A wet day stuck indoors: toilet trips in the rain and a restless puppy.

**Good handling.** Go out with it for every toilet trip, under an umbrella to a sheltered spot. Indoors, short sniffing games and a little training use its brain, then help it nap.

**What poor handling leads to.** Wild games to tire it out, or being left bored all day, can build chewing and mouthing habits.

Lesson: L10-brains. Sources: S6, S17, S18. New in this change.

**When it comes up.** rainyMorning: key day 2 (10 weeks) (trial day 2 in a live trial), between 07:15 and 07:45. Practice room: 70 days old, from 07:00.

| Card | Option | Grade | Why (shown to the player) | Carry-forward |
|---|---|---|---|---|
| A wet day | Go out with it for every toilet trip, under an umbrella to a sheltered spot, and plan short brain games indoors | best | Many dogs dislike rain. Going out with them, to a sheltered spot, helps them go (S6). |  |
|  | Leave the back door open so it can go out when it needs to | poor | Alone in the rain, a puppy often comes back in without going. Go out with it (S6). |  |
|  | Put puppy pads down by the back door for today | poor | Pads teach it to go indoors, which then has to be untaught. Go out with it instead (S6). |  |
| Climbing the walls (210 min later) | Scatter part of its lunch in a towel to sniff out, do two minutes of sit practice, then settle it for a nap | best | Sniffing and short training use its brain. Tired or bored puppies mouth more, so a nap afterwards helps (S17, S18). | -0.05 bored, restless days indoors |
|  | A long, wild game of chase and tug to tire it out | poor | Wild games make a puppy more excited, not calmer, and an overtired puppy mouths more (S17, S18). | +0.2 bored, restless days indoors (scaled by sensitivity) |
|  | Ignore it and get on with your work | poor | A bored puppy finds its own jobs, like the chair leg. Give it something better to do (S17). | +0.2 bored, restless days indoors (scaled by sensitivity) |

**Game assumptions and questions.**

- The spec's sources cover rain and toileting (S6) and overtired mouthing (S17, S18), not brain games. Sniffing games and short training are from lesson 10 (Brains need work too).
  - **Question:** Please confirm or give a source for indoor enrichment advice for a 10-week-old.
- Brain games take 40 from boredom and 10 from arousal; a wild game is 20 minutes of tug and adds 20 arousal; ignoring adds 20 boredom. Pads add 0.1 to the preference for the kitchen floor.
- Wild game +0.2, ignoring +0.2 (scaled by sensitivity); brain games -0.05. Each unit adds 0.3 to the household-chewing habit and 0.2 to mouthing.

## Carry-forward effects

| Effect | What it changes later (game assumption) | What the player is told | Sources |
|---|---|---|---|
| vet visits | How much a rough exam adds to worry at the next visit (peakAdd 20 per unit) and how much it lowers tolerance of being held still (0.2 per unit) are game numbers. | The next vet visit may worry it more. Practise gentle handling at home with tiny treats, and take treats to the vet (S67). | S67, S13 |
| loud noises | Whether one frightening evening raises later noise fear, and by how much, is a game assumption shaped by S57 (non-social fears) and S59/S60. The categories it spreads to (doorbell, appliances, traffic) are a guess. | Bangs and other loud noises may worry it more next time. Sound practice at the lowest volume, built up slowly over weeks while it is relaxed, can help (S59, S60). | S59, S60, S57 |
| car journeys | The link between a hard first journey and later travel worry or sickness (peakAdd 20; carSick chance +0.3 per unit) is a game assumption; S65 supports building up from short trips. | Car journeys may worry it more, and it may be more likely to be sick. Go back to sitting in the parked car with treats, then very short, slow trips (S64, S65). | S64, S65 |
| grooming and having its paws held | The size of the setback (paw tolerance -0.3 per unit, peakAdd 20 for grooming and vet handling) is a game number. | Grooming and nail trims may be harder next time. Go back to a few seconds at a time with tiny treats, and stop before it gets worried (S67, S68). | S67, S68 |
| children | How much one poor meeting raises later wariness of children (peakAdd 20 per unit) is a game assumption; S56 is correlational. | It may be warier of children next time, and quicker to move away or grumble. Keep visits short, give children a job, and step in at the first signs (S35). | S35, S56 |
| being left alone | The rise in separation sensitivity (0.3 per unit) and the extra worry when alone (peakAdd 15) are game numbers. S27 links aversive responses to more separation-related behaviour (correlational). | Being left may be harder for a while. Go back to the last length it coped with calmly and build up again in small steps (S21, S22). | S21, S22, S27 |
| coming back when called | No source in the spec covers recall directly; the rule (name then something good builds it, name then something unpleasant weakens it) is from spec 3.6.8 and the reward-based principle (S54). Sizes are game numbers. | Coming back when called may be weaker. Make its name mean good things again: call once, reward well, and let it go back to playing. | S54 |
| chewing household things | How much a poorly handled teething week shifts chewing habits (household +0.4, toy -0.2 per unit) is a game number. | It may go for household things more often. Keep things it should not chew out of reach, and swap for a suitable chew whenever it picks up the wrong thing (S16). | S16 |
| the crate and nights apart from you | The worry added at bedtime apart from you (20 per unit) and the drop in how it feels about the crate (0.5 per unit) are game numbers. | The crate and nights apart from you may be harder. Keep it close to you at night for now, make the crate a nice place in the day, and answer crying calmly (S26, S62). | S26, S62 |
| bored, restless days indoors | That a bored day builds chewing and mouthing habits (household chewing +0.3, mouthing +0.2 per unit) is a game assumption; S17/S18 support that tired or under-occupied puppies mouth more. | On the next day stuck indoors it may chew and mouth more. Short sniffing games and training, then a nap, help (S17, S18). | S17, S18 |

## Questions for the behaviourist, in short

1. Are the "best" options what you would advise a first-time owner, at these ages (8, 10 and 13 weeks)? Is anything missing or unsafe?
2. Are the poor and harmful options fair examples of common mistakes, and is any graded too harshly or too gently?
3. Is it right that a single poorly handled event makes the next similar event harder (the carry-forward effects), and are the sizes plausible?
4. Fireworks: is the gentle presentation still honest? Are you happy with "calm comfort is fine"?
5. Recall and rainy-day enrichment have no source in the spec: please suggest UK sources (or say the advice needs changing).
6. The crate at night: door open beside the bed, or closed with you there?
7. Anything in the wording that could frighten a young player, or blame an owner?

## What existed before this change

- `events.json` already had: the first vet visit card (`firstVet`), visitors with a lively child (`visitorsAndChild`), a car journey (`carJourney`) with car sickness (`carSick`, `carSickOnce`), a teething card (`teethingWeek`), the first night's bed (`firstNight`), crying behind the gate and night waking (emergent cards). The engine already modelled alone tolerance, handling tolerance, the crate, night waking and socialisation.
- This change adds a second card to the vet visit, the child and the car journey, a first card to teething, and carry-forward effects to the existing cards' poor options. Fireworks, grooming, being left alone, recall, the crate at night and the rainy day are new.

## How it is checked

`tests/sim/scenarios.test.mjs` (engine, many seeds): for every scenario, good handling beats poor handling on its own outcome; the careful carer picks only best or good options, leaves no carry-forward effect and still passes the quick trial; random choices never hold the day up; "Phone the vet" is on every card; fireworks never go past a tucked tail. `tests/sim-scenarios.js` plays three scenarios through the practice-room screens.
