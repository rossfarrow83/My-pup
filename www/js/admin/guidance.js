/* Escalation guidance shown in the admin console beside every report and concern. A DRAFT for safeguarding and legal
   review (docs/moderation-policy.md has the same list); check every number and address before launch. */
export const ESCALATION = [
  {
    id: "danger",
    title: "Someone is in danger now, or a crime is happening",
    steps: [
      "Call the police on 999 (UK), 112 (Ireland and the EU), 911 (US) or 111 (New Zealand). Do not wait for a second opinion.",
      "If the person who reported is still at risk, tell them to call 999 themselves and to leave.",
      "Hide the meet-up and suspend the people involved while it is looked into.",
      "Record what you did with \"Record an escalation\", with the police reference."
    ]
  },
  {
    id: "police",
    title: "A crime has happened, but nobody is in danger now",
    steps: [
      "Tell the person who reported that they can report it to the police on 101 (UK non-emergency) or online.",
      "Keep everything: do not delete the meet-up, the report or the account (hide and suspend instead). The police may ask for it.",
      "Only share personal data with the police when they ask for it in writing (a data protection request), and record that you did."
    ]
  },
  {
    id: "child",
    title: "A child may be at risk (anyone under 18 at a meet-up, or adults trying to contact children)",
    steps: [
      "If a child is in immediate danger, call 999.",
      "Otherwise contact the local council's children's social care (search \"report a child at risk\" and the area), or the NSPCC helpline: 0808 800 5000.",
      "Online sexual contact with a child: report to CEOP (ceop.police.uk).",
      "Do not investigate yourself or contact the adult involved. Ban them from meet-ups, keep the records, and tell the safeguarding lead."
    ]
  },
  {
    id: "adult",
    title: "An adult may be at risk (abuse, exploitation, coercive behaviour)",
    steps: [
      "If they are in danger, call 999.",
      "Otherwise contact the adult safeguarding team at the local council for the area, and tell the safeguarding lead.",
      "Someone in distress or at risk of suicide: Samaritans, 116 123 (free, UK and Ireland, any time)."
    ]
  },
  {
    id: "animal",
    title: "A dog or puppy is being hurt or neglected",
    steps: [
      "England and Wales: RSPCA cruelty line, 0300 1234 999.",
      "Scotland: Scottish SPCA animal helpline, 03000 999 999.",
      "Northern Ireland: the local council's animal welfare service for pets and horses (nidirect.gov.uk), the USPCA (uspca.co.uk), or the PSNI on 101.",
      "A dog in immediate danger (for example in a hot car): call 999."
    ]
  },
  {
    id: "trade",
    title: "Puppy selling, unlicensed breeding or a banned breed",
    steps: [
      "Selling puppies is not allowed at meet-ups: hide the meet-up and warn or suspend the organiser.",
      "Unlicensed breeding or third-party puppy sales (Lucy's Law in England, Wales and Scotland): report to the local council's licensing team.",
      "Scams and rogue sellers: the Citizens Advice consumer service passes reports to Trading Standards.",
      "XL Bully type dogs may not be sold, given away or rehomed in England, Wales or Scotland (check the current rules for Northern Ireland): report offers to the police on 101."
    ]
  },
  {
    id: "data",
    title: "Personal data was exposed (a home address, a phone number, a leak)",
    steps: [
      "Hide the content at once, and tell the person whose data it was.",
      "Tell the data protection lead the same day. A breach that risks people's rights must be reported to the ICO within 72 hours (ico.org.uk)."
    ]
  }
];

/* Short "what to do" notes for each report reason. */
export const REASON_HINTS = {
  unsafe: "Read first. If anyone may be in danger, follow \"Someone is in danger now\" below.",
  home_address: "A home address or a private place breaks the rules. Hide the meet-up; warn or suspend the organiser.",
  contact_details: "Contact details outside the app break the rules. Hide the meet-up if they are in its text; warn the person.",
  under_18: "Possible child at a meet-up. Follow \"A child may be at risk\"; suspend while you check.",
  harassment: "Check for other reports about the same person. Repeated or serious harassment: suspend or ban.",
  dog_welfare: "Follow \"A dog or puppy is being hurt or neglected\" if it is more than a disagreement about training.",
  spam: "Adverts and selling (especially puppies): hide the meet-up and warn; repeat offenders: ban.",
  other: "Read the note. If it is not about meet-ups, dismiss it with a reason and reply by email if there is one."
};
