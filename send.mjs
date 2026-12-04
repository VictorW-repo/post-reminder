// Sends the "time to post" notification to the phones that turned reminders on.
// Run every hour (the GitHub workflow does): it sends only in the hours listed in config.json, in config.timezone,
// after waiting a random few minutes so the reminders don't land on the dot every day.
//   node send.mjs            (sends if this hour is a reminder hour)
//   FORCE=1 node send.mjs    (sends the reminder now, for a test)
//   FORCE=check node send.mjs  (sends only the 30-minute follow-up now)
// Needs: VAPID_PUBLIC, VAPID_PRIVATE, VAPID_SUBJECT (an https address), PUSH_SUBSCRIPTIONS (one subscription or a list, JSON).
import { readFileSync } from "node:fs";
import webpush from "web-push";

const cfg = JSON.parse(readFileSync(new URL("./config.json", import.meta.url), "utf8"));
const hour = Number(new Intl.DateTimeFormat("en-US", { timeZone: cfg.timezone, hour: "numeric", hourCycle: "h23" }).format(new Date()));
const mode = process.env.FORCE === "1" ? "test" : process.env.FORCE === "check" ? "check" : "";   // "check": only the 30-minute follow-up, now
let slot = cfg.hours.indexOf(hour);
if (slot < 0 && !mode) { console.log(`${hour}:00 in ${cfg.timezone} is not a reminder hour (${cfg.hours.join(", ")}). Nothing sent.`); process.exit(0); }
if (slot < 0) slot = Math.max(0, cfg.hours.filter((h) => h <= hour).length - 1);   // a test outside the reminder hours stands in for the latest round

const { VAPID_PUBLIC, VAPID_PRIVATE, VAPID_SUBJECT, PUSH_SUBSCRIPTIONS } = process.env;
if (!PUSH_SUBSCRIPTIONS) { console.log("No phone has turned reminders on yet (PUSH_SUBSCRIPTIONS is empty). Nothing sent."); process.exit(0); }
if (!VAPID_PUBLIC || !VAPID_PRIVATE) { console.error("Missing VAPID_PUBLIC or VAPID_PRIVATE."); process.exit(1); }
let subs; try { subs = [].concat(JSON.parse(PUSH_SUBSCRIPTIONS)); } catch { console.error("PUSH_SUBSCRIPTIONS is not JSON."); process.exit(1); }
webpush.setVapidDetails(VAPID_SUBJECT || "https://example.com", VAPID_PUBLIC, VAPID_PRIVATE);
const wait = (min) => new Promise((r) => setTimeout(r, min * 60000));
async function push(payload) {
  let failed = 0;
  for (const s of subs) {
    try { const r = await webpush.sendNotification(s, JSON.stringify(payload), { TTL: 3 * 3600, urgency: "high" }); console.log("sent:", r.statusCode); }
    catch (e) { failed++; console.error("failed:", e.statusCode ?? "", String(e.body ?? e.message).slice(0, 200)); }
  }
  return failed < subs.length;
}

// what the notification says: which post of the day it is and the part of the day, then the apps
const ORD = ["First", "Second", "Third", "Fourth", "Fifth", "Sixth"];
const at = cfg.hours[slot], part = at < 11 ? "Morning" : at < 14 ? "Midday" : at < 17 ? "Afternoon" : at < 20 ? "Evening" : "Night";
const which = `${slot === cfg.hours.length - 1 ? "Last" : ORD[slot] ?? `Post ${slot + 1}`} post`;
let ok = true;
if (mode !== "check") {
  if (!mode && cfg.jitterMinutes) { const m = Math.floor(Math.random() * cfg.jitterMinutes); console.log(`Waiting ${m} min.`); await wait(m); }
  const title = `${which} of the day`, body = `${part} round, ${slot + 1} of ${cfg.hours.length}. ${cfg.apps.join(" · ")}`;
  console.log(`${title} | ${body}`);
  ok = await push({ title, body, tag: `post-${slot}` });
}
// The follow-up, cfg.nagMinutes later. The sender can't see which boxes are ticked (they live on the phone), so it always
// sends this, and the app on the phone decides what to show: a heavy reminder naming what is still unticked, or a short
// "all posted" when nothing is. (An iPhone has to show something for every push it gets.) title/body are for a phone
// still running an older copy of the app.
if (mode !== "test" && cfg.nagMinutes) {
  if (!mode) { console.log(`Waiting ${cfg.nagMinutes} min for the follow-up.`); await wait(cfg.nagMinutes); }
  console.log(`Follow-up for ${which}`);
  ok = (await push({ kind: "check", hour: at, which, apps: cfg.apps, minutes: cfg.nagMinutes, tag: `post-${slot}`, title: `Did you post? ${which}`, body: `${cfg.nagMinutes} minutes gone. Tick them off: ${cfg.apps.join(" · ")}` })) && ok;
}
process.exit(ok ? 0 : 1);
