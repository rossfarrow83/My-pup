import { describe, expect, it } from "vitest";
import { compose, isKitten, label, momentKey } from "../src/messages";
import { escalateAfter, fit, inQuiet, plan, type DueRow, type Ping } from "../src/plan";

const T = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const ADA = "11111111-1111-4111-8111-111111111111", BEN = "22222222-2222-4222-8222-222222222222", CAL = "33333333-3333-4333-8333-333333333333";
const OPEN = "2026-12-14T12:00:00Z";
const at = (min: number) => new Date(Date.parse(OPEN) + min * 60_000);
const web = (id: string) => [{ id, platform: "web" as const, endpoint: "https://push.example/" + id, p256dh: "k", auth: "a" }];

function row(user: string, name: string, extra: Partial<DueRow> = {}): DueRow {
  return { trial_id: T, moment_id: "2026-12-14-lunch", kind: "meal", grp: "day", at: OPEN, win_min: 30, user_id: user, first_name: name,
    on_duty: false, local_hour: 12, reminders: true, quiet_from: null, quiet_to: null, pinged: null, subs: web("s-" + name), ...extra };
}
const who = (ps: Ping[]) => ps.map((p) => `${p.user_id === ADA ? "Ada" : p.user_id === BEN ? "Ben" : "Cal"}:${p.stage}`);

describe("who is reminded", () => {
  const rows = [row(ADA, "Ada", { on_duty: true }), row(BEN, "Ben"), row(CAL, "Cal")];

  it("only the person on duty when the moment opens", () => {
    expect(who(plan(rows, at(0), 10))).toEqual(["Ada:duty"]);
    expect(who(plan(rows, at(9), 10))).toEqual(["Ada:duty"]);
  });

  it("the others too once it is still not done after N minutes", () => {
    const ps = plan(rows.map((r) => (r.user_id === ADA ? { ...r, pinged: "duty" } : r)), at(10), 10);
    expect(who(ps)).toEqual(["Ben:escalate", "Cal:escalate"]);
    expect(ps[0].left).toBe(20);
    expect(ps[0].duty_name).toBe("Ada");
  });

  it("nobody twice, and nobody once the window has closed or before it opens", () => {
    const all = rows.map((r) => ({ ...r, pinged: r.on_duty ? "duty" : "escalate" }));
    expect(plan(all, at(15), 10)).toEqual([]);
    expect(plan(rows, at(30), 10)).toEqual([]);
    expect(plan(rows, at(-1), 10)).toEqual([]);
  });

  it("everyone at once when nobody on duty can be reached", () => {
    expect(who(plan([row(ADA, "Ada", { on_duty: true, subs: [] }), row(BEN, "Ben")], at(0), 10))).toEqual(["Ben:escalate"]);
    expect(who(plan([row(ADA, "Ada", { on_duty: true, reminders: false }), row(BEN, "Ben")], at(0), 10))).toEqual(["Ben:escalate"]);
    const none = plan([row(ADA, "Ada"), row(BEN, "Ben")], at(0), 10);
    expect(who(none)).toEqual(["Ada:escalate", "Ben:escalate"]);
    expect(none[0].has_duty).toBe(false);
  });

  it("quiet hours hold back the others but never the person on duty", () => {
    const night = [row(ADA, "Ada", { on_duty: true, local_hour: 2, quiet_from: 22, quiet_to: 7, kind: "night", moment_id: "2026-12-14-night" }),
      row(BEN, "Ben", { local_hour: 2, quiet_from: 22, quiet_to: 7, kind: "night", moment_id: "2026-12-14-night" }),
      row(CAL, "Cal", { local_hour: 2, kind: "night", moment_id: "2026-12-14-night" })];
    expect(who(plan(night, at(0), 10))).toEqual(["Ada:duty"]);
    expect(who(plan(night.map((r) => (r.on_duty ? { ...r, pinged: "duty" } : r)), at(12), 10))).toEqual(["Cal:escalate"]);
  });

  it("nobody who turned live reminders off or has no device", () => {
    expect(who(plan([row(ADA, "Ada", { on_duty: true, pinged: "duty" }), row(BEN, "Ben", { reminders: false }), row(CAL, "Cal", { subs: [] })], at(20), 10))).toEqual([]);
  });

  it("people on duty come first, whichever moment", () => {
    const other = [row(BEN, "Ben", { moment_id: "2026-12-14-afterlunch", on_duty: true }), row(CAL, "Cal", { moment_id: "2026-12-14-afterlunch" })];
    const ps = plan([row(ADA, "Ada"), row(BEN, "Ben"), ...other], at(1), 10);
    expect(ps[0].stage).toBe("duty");
    expect(ps.slice(1).every((p) => p.stage === "escalate")).toBe(true);
  });
});

describe("timing", () => {
  it("quiet hours wrap past midnight; equal or missing means none", () => {
    expect(inQuiet(23, 22, 7)).toBe(true);
    expect(inQuiet(3, 22, 7)).toBe(true);
    expect(inQuiet(7, 22, 7)).toBe(false);
    expect(inQuiet(12, 9, 17)).toBe(true);
    expect(inQuiet(17, 9, 17)).toBe(false);
    expect(inQuiet(3, 5, 5)).toBe(false);
    expect(inQuiet(3, null, 7)).toBe(false);
  });
  it("escalation is never later than half the window", () => {
    expect(escalateAfter(30, 10)).toBe(10);
    expect(escalateAfter(10, 10)).toBe(5);
    expect(escalateAfter(30, NaN)).toBe(10);
    expect(escalateAfter(30, 0)).toBe(0);
  });
  it("a run sends to at most MAX_SENDS devices, but always at least one person", () => {
    const p = (n: number) => ({ subs: new Array(n).fill(web("x")[0]) }) as Ping;
    expect(fit([p(2), p(2), p(2)], 5).length).toBe(2);
    expect(fit([p(9)], 5).length).toBe(1);
  });
});

describe("wording", () => {
  const base = { trial_id: T, user_id: BEN, kind: "meal", left: 12, win: 30, subs: [] } as unknown as Ping;
  it("uses the moment's label from live-schedule.json and the brand name", () => {
    expect(momentKey("2026-12-14-afterbreakfast")).toBe("afterbreakfast");
    expect(label("2026-12-14-breakfast", "meal")).toBe("Breakfast");
    const m = compose({ ...base, moment_id: "2026-12-14-breakfast", stage: "duty", duty_name: "Ben", has_duty: true });
    /* route (and cat, when the ping has one) were added for the apps' notifications (0027, docs/notifications.md):
       tapping the reminder opens the trial screen. */
    expect(m).toEqual({ title: "Pawprentice: Breakfast", body: "Your turn. You have 12 minutes.", tag: "trialrun-2026-12-14-breakfast", url: "./#trial", route: "trial", ttl: 720 });
  });
  it("tells the others whose turn it is, by first name only", () => {
    expect(compose({ ...base, moment_id: "2026-12-14-lunch", stage: "escalate", duty_name: "Ada", has_duty: true }).body).toBe("Ada’s turn, and it is not done yet. 12 minutes left.");
    expect(compose({ ...base, moment_id: "2026-12-14-lunch", stage: "escalate", duty_name: null, has_duty: false }).body).toBe("Nobody is on duty for this. 12 minutes left.");
  });
  it("the night trip says the puppy is awake, as the app's own reminder does", () => {
    const m = compose({ ...base, kind: "night", moment_id: "2026-12-15-night", stage: "duty", duty_name: "Ben", has_duty: true });
    expect(m.title).toBe("Pawprentice: " + label("2026-12-15-night", "night"));
    expect(m.body).toBe("Your turn. The puppy is awake and crying. You have 12 minutes.");
  });
  it("a kitten's moments use the kitten routine's labels (cat-live-schedule.json), and its night says no puppy is crying", () => {
    expect(isKitten("2026-12-14-litter1", "litter") && isKitten("2026-12-15-zoomies", "night") && !isKitten("2026-12-14-breakfast", "meal")).toBe(true);
    expect(label("2026-12-14-litter1", "litter")).toBe("Morning litter check");
    expect(label("2026-12-14-play2", "play")).toBe("Afternoon play");
    expect(label("2026-12-15-vet", "vet")).toBe("First vet visit");
    expect(compose({ ...base, kind: "litter", moment_id: "2026-12-14-litter1", stage: "duty", duty_name: "Ben", has_duty: true }).title).toBe("Pawprentice: Morning litter check");
    const z = compose({ ...base, kind: "night", moment_id: "2026-12-15-zoomies", stage: "duty", duty_name: "Ben", has_duty: true });
    expect(z.title).toBe("Pawprentice: Night zoomies");
    expect(z.body).toBe("Your turn. You have 12 minutes.");
  });
});
