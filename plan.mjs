// What is due, given the day's record of what was already sent. No clock, no network: send.mjs feeds it the time.
//
// Times are minutes since midnight in config.timezone. The record ("sent") holds one entry per notification, keyed
// "<slot>r" (the reminder) or "<slot>n" (the follow-up): { at: minute it was sent or null, tries: failed attempts }.
//
// A reminder is due from its hour plus that day's few random minutes, and stays due until half an hour before the next
// round (the last round: for 2.5 hours), so a run that starts late still sends it. The follow-up is due nagMinutes after
// the reminder went out, and is dropped if that falls in the next round.
import { createHash } from "node:crypto";

export const MAX_TRIES = 3;
const LAST_ROUND_MINUTES = 150;
const LATE_GAP = 30;      // a reminder this close to the next round is not sent any more: the next one is about to arrive

// the same few minutes for every run on the same day and round, so two runs agree on when a reminder is due
export const jitter = (cfg, day, slot) => cfg.jitterMinutes ? createHash("sha256").update(`${day}/${slot}`).digest()[0] % cfg.jitterMinutes : 0;
const end = (cfg, slot) => slot + 1 < cfg.hours.length ? cfg.hours[slot + 1] * 60 : cfg.hours[slot] * 60 + LAST_ROUND_MINUTES;
const open = (e) => !e || (e.at == null && (e.tries ?? 0) < MAX_TRIES);

// every notification of the day that has not gone out and still can: [{ slot, kind: "r"|"n", key, at, until }]
export function pending(cfg, day, sent) {
  const out = [];
  cfg.hours.forEach((h, slot) => {
    const until = end(cfg, slot), r = sent[`${slot}r`], n = sent[`${slot}n`];
    if (open(r)) out.push({ slot, kind: "r", key: `${slot}r`, at: h * 60 + jitter(cfg, day, slot), until: until - (slot + 1 < cfg.hours.length ? LATE_GAP : 0) });
    else if (r.at != null && cfg.nagMinutes && open(n) && r.at + cfg.nagMinutes < until) out.push({ slot, kind: "n", key: `${slot}n`, at: r.at + cfg.nagMinutes, until });
  });
  return out;
}
export const due = (cfg, day, sent, now) => pending(cfg, day, sent).filter((e) => e.at <= now && now < e.until).sort((a, b) => a.at - b.at)[0] ?? null;
export const upcoming = (cfg, day, sent, now) => pending(cfg, day, sent).filter((e) => e.at > now).sort((a, b) => a.at - b.at)[0] ?? null;
