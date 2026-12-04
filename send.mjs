// Sends the "time to post" notification to the phones that turned reminders on.
// Run every hour (the GitHub workflow does): it sends only in the hours listed in config.json, in config.timezone,
// after waiting a random few minutes so the reminders don't land on the dot every day.
//   node send.mjs            (sends if this hour is a reminder hour)
//   FORCE=1 node send.mjs    (sends now, for a test)
// Needs: VAPID_PUBLIC, VAPID_PRIVATE, VAPID_SUBJECT (an https address), PUSH_SUBSCRIPTIONS (one subscription or a list, JSON).
import { readFileSync } from "node:fs";
import webpush from "web-push";

const cfg = JSON.parse(readFileSync(new URL("./config.json", import.meta.url), "utf8"));
const hour = Number(new Intl.DateTimeFormat("en-US", { timeZone: cfg.timezone, hour: "numeric", hourCycle: "h23" }).format(new Date()));
const slot = cfg.hours.indexOf(hour), force = process.env.FORCE === "1";
if (slot < 0 && !force) { console.log(`${hour}:00 in ${cfg.timezone} is not a reminder hour (${cfg.hours.join(", ")}). Nothing sent.`); process.exit(0); }

const { VAPID_PUBLIC, VAPID_PRIVATE, VAPID_SUBJECT, PUSH_SUBSCRIPTIONS } = process.env;
if (!PUSH_SUBSCRIPTIONS) { console.log("No phone has turned reminders on yet (PUSH_SUBSCRIPTIONS is empty). Nothing sent."); process.exit(0); }
if (!VAPID_PUBLIC || !VAPID_PRIVATE) { console.error("Missing VAPID_PUBLIC or VAPID_PRIVATE."); process.exit(1); }
let subs; try { subs = [].concat(JSON.parse(PUSH_SUBSCRIPTIONS)); } catch { console.error("PUSH_SUBSCRIPTIONS is not JSON."); process.exit(1); }

if (!force && cfg.jitterMinutes) { const wait = Math.floor(Math.random() * cfg.jitterMinutes * 60); console.log(`Waiting ${Math.round(wait / 60)} min.`); await new Promise((r) => setTimeout(r, wait * 1000)); }

webpush.setVapidDetails(VAPID_SUBJECT || "https://example.com", VAPID_PUBLIC, VAPID_PRIVATE);
// what the notification says: which post of the day it is and the part of the day, then the apps
const ORD = ["First", "Second", "Third", "Fourth", "Fifth", "Sixth"];
const at = slot < 0 ? hour : cfg.hours[slot], part = at < 11 ? "Morning" : at < 14 ? "Midday" : at < 17 ? "Afternoon" : at < 20 ? "Evening" : "Night";
const which = slot < 0 ? "Test" : slot === cfg.hours.length - 1 ? "Last" : ORD[slot] ?? `Post ${slot + 1}`;
const title = slot < 0 ? "Test: time to post" : `${which} post of the day`;
const body = `${part} round${slot < 0 ? "" : `, ${slot + 1} of ${cfg.hours.length}`}. ${cfg.apps.join(" · ")}`;
const payload = JSON.stringify({ title, body, tag: `post-${slot}` });
console.log(`${title} | ${body}`);
let failed = 0;
for (const s of subs) {
  try { const r = await webpush.sendNotification(s, payload, { TTL: 3 * 3600, urgency: "high" }); console.log("sent:", r.statusCode); }
  catch (e) { failed++; console.error("failed:", e.statusCode ?? "", String(e.body ?? e.message).slice(0, 200)); }
}
process.exit(failed === subs.length ? 1 : 0);
