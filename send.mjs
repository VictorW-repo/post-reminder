// Sends the "time to post" notifications to the phones that turned reminders on.
//
// GitHub starts this every 5 minutes, but its timer is not dependable: on 2026-12-04/05 it started 2 of 16 hourly runs
// and the 6 PM and 9 PM reminders never went out. So a run does not trust that another one is coming:
//   - it keeps a record of what was sent today (state.json on the "state" branch) and sends whatever is due and not
//     sent yet, however late the run started (plan.mjs says what is due);
//   - if the next notification is less than STAY minutes away it stays and waits for it, instead of hoping GitHub
//     starts another run at the right moment. Only one run waits at a time (the "lease" in the record).
// The record is changed with the file's version id, so two runs can never both send the same notification.
//
//   node send.mjs              (what GitHub runs)
//   FORCE=1 node send.mjs      (sends the reminder now, for a test; the record is not touched)
//   FORCE=check node send.mjs  (sends only the 30-minute follow-up now)
// Needs: VAPID_PUBLIC, VAPID_PRIVATE, VAPID_SUBJECT (an https address), PUSH_SUBSCRIPTIONS (one subscription or a list, JSON),
// and for the record GITHUB_TOKEN + GITHUB_REPOSITORY (the workflow gives both).
import { readFileSync } from "node:fs";
import webpush from "web-push";
import { due, upcoming, MAX_TRIES } from "./plan.mjs";

const cfg = JSON.parse(readFileSync(new URL("./config.json", import.meta.url), "utf8"));
const STAY = Number(process.env.STAY ?? 50);     // minutes a run will wait for the next notification
const mode = process.env.FORCE === "1" ? "test" : process.env.FORCE === "check" ? "check" : "";

const { VAPID_PUBLIC, VAPID_PRIVATE, VAPID_SUBJECT, PUSH_SUBSCRIPTIONS, GITHUB_TOKEN, GITHUB_REPOSITORY } = process.env;
if (!PUSH_SUBSCRIPTIONS) { console.log("No phone has turned reminders on yet (PUSH_SUBSCRIPTIONS is empty). Nothing sent."); process.exit(0); }
if (!VAPID_PUBLIC || !VAPID_PRIVATE) { console.error("Missing VAPID_PUBLIC or VAPID_PRIVATE."); process.exit(1); }
let subs; try { subs = [].concat(JSON.parse(PUSH_SUBSCRIPTIONS)); } catch { console.error("PUSH_SUBSCRIPTIONS is not JSON."); process.exit(1); }
webpush.setVapidDetails(VAPID_SUBJECT || "https://example.com", VAPID_PUBLIC, VAPID_PRIVATE);
const sleep = (ms) => new Promise((r) => setTimeout(r, Math.max(0, ms)));

// true if at least one phone took it; "gone" if every phone has dropped its subscription (trying again cannot help)
async function push(payload) {
  let sent = 0, gone = 0;
  for (const s of subs) {
    for (let i = 0; i < 3; i++) {
      try { const r = await webpush.sendNotification(s, JSON.stringify(payload), { TTL: 3 * 3600, urgency: "high" }); console.log("sent:", r.statusCode); sent++; break; }
      catch (e) {
        console.error("failed:", e.statusCode ?? "", String(e.body ?? e.message).slice(0, 200));
        if (e.statusCode === 404 || e.statusCode === 410) { gone++; break; }
        await sleep(5000);
      }
    }
  }
  return sent > 0 ? true : gone === subs.length ? "gone" : false;
}

// what a notification says: which post of the day it is and the part of the day, then the apps
const ORD = ["First", "Second", "Third", "Fourth", "Fifth", "Sixth"];
function payload(slot, kind) {
  const at = cfg.hours[slot], part = at < 11 ? "Morning" : at < 14 ? "Midday" : at < 17 ? "Afternoon" : at < 20 ? "Evening" : "Night";
  const which = `${slot === cfg.hours.length - 1 ? "Last" : ORD[slot] ?? `Post ${slot + 1}`} post`;
  if (kind === "r") return { title: `${which} of the day`, body: `${part} round, ${slot + 1} of ${cfg.hours.length}. ${cfg.apps.join(" · ")}`, tag: `post-${slot}` };
  // The follow-up. The sender can't see which boxes are ticked (they live on the phone), so it always sends this and the
  // app on the phone decides what to show: a heavy reminder naming what is still unticked, or a short "all posted".
  // (An iPhone has to show something for every push it gets.) title/body are for a phone running an older copy of the app.
  return { kind: "check", hour: at, which, apps: cfg.apps, minutes: cfg.nagMinutes, tag: `post-${slot}`, title: `Did you post? ${which}`, body: `${cfg.nagMinutes} minutes gone. Tick them off: ${cfg.apps.join(" · ")}` };
}

// the time in config.timezone: the date, and minutes since midnight
function clock() {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-CA", { timeZone: cfg.timezone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" }).formatToParts(new Date()).map((x) => [x.type, x.value]));
  return { day: `${p.year}-${p.month}-${p.day}`, min: Number(p.hour) * 60 + Number(p.minute) + Number(p.second) / 60 };
}
const hhmm = (m) => `${Math.floor(m / 60)}:${String(Math.floor(m % 60)).padStart(2, "0")}`;

if (mode) {      // a test: send now, leave the record alone
  const hour = Math.floor(clock().min / 60), slot = Math.max(0, cfg.hours.filter((h) => h <= hour).length - 1);
  const p = payload(slot, mode === "check" ? "n" : "r"); console.log(`test: ${p.title}`);
  process.exit((await push(p)) === true ? 0 : 1);
}

// the day's record, on the "state" branch of this repository
if (!GITHUB_TOKEN || !GITHUB_REPOSITORY) { console.error("Missing GITHUB_TOKEN or GITHUB_REPOSITORY (the record of what was sent lives in the repository)."); process.exit(1); }
const api = (path, init = {}) => fetch(`https://api.github.com/repos/${GITHUB_REPOSITORY}/${path}`, { ...init, headers: { Authorization: `Bearer ${GITHUB_TOKEN}`, Accept: "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28" } });
async function load() {
  const r = await api(`contents/state.json?ref=state&t=${Date.now()}`);
  if (r.status === 404) return { sha: null, s: {} };
  if (!r.ok) throw new Error(`reading the record: ${r.status}`);
  const j = await r.json();
  return { sha: j.sha, s: JSON.parse(Buffer.from(j.content, "base64").toString("utf8")) };
}
async function save(st, message) {      // false: another run changed the record first, so read it again
  const r = await api("contents/state.json", { method: "PUT", body: JSON.stringify({ message, branch: "state", content: Buffer.from(JSON.stringify(st.s, null, 1) + "\n").toString("base64"), ...(st.sha ? { sha: st.sha } : {}) }) });
  if (r.status === 409 || r.status === 422) return false;
  if (!r.ok) throw new Error(`writing the record: ${r.status} ${(await r.text()).slice(0, 200)}`);
  st.sha = (await r.json()).content.sha; return true;
}

const me = process.env.GITHUB_RUN_ID || `local-${process.pid}`;
let ok = true;
for (;;) {
  const st = await load(), t = clock();
  if (st.s.day !== t.day) st.s = { day: t.day, sent: {} };
  const sent = st.s.sent ??= {};

  const e = due(cfg, t.day, sent, t.min);
  if (e) {
    const p = payload(e.slot, e.kind), what = `${p.title} (${e.kind === "r" ? "reminder" : "follow-up"}, due ${hhmm(e.at)})`;
    const tries = sent[e.key]?.tries ?? 0;
    sent[e.key] = { at: Math.round(t.min * 100) / 100, when: hhmm(t.min), tries };      // claim it first: never sent twice
    if (!(await save(st, `${hhmm(t.min)} ${what}`))) continue;
    console.log(`${hhmm(t.min)} sending: ${what}`);
    const res = await push(p);
    if (res !== true) {
      ok = false;
      sent[e.key] = res === "gone" ? { at: null, tries: MAX_TRIES, why: "the phone dropped its subscription" } : { at: null, tries: tries + 1 };
      await save(st, `${hhmm(t.min)} not delivered: ${what}`);
      if (res === "gone") console.error("Every phone has dropped its subscription: open the app and turn reminders on again.");
      break;      // a later run tries again (up to MAX_TRIES)
    }
    continue;
  }

  const nx = upcoming(cfg, t.day, sent, t.min);
  if (!nx) { console.log(`${hhmm(t.min)}: nothing left to send today.`); break; }
  if (nx.at - t.min > STAY) { console.log(`${hhmm(t.min)}: next is at ${hhmm(nx.at)}, more than ${STAY} min away. Leaving it to a later run.`); break; }
  const L = st.s.lease;
  if (L && L.run !== me && L.until > Date.now()) { console.log(`${hhmm(t.min)}: run ${L.run} is already waiting for ${hhmm(nx.at)}.`); break; }
  const ms = (nx.at - t.min) * 60000;
  if (!L || L.run !== me || L.until < Date.now() + ms) {
    st.s.lease = { run: me, until: Date.now() + ms + 120000 };
    if (!(await save(st, `${hhmm(t.min)} run ${me} waits for ${hhmm(nx.at)}`))) continue;
  }
  console.log(`${hhmm(t.min)}: waiting ${Math.ceil(ms / 60000)} min for ${hhmm(nx.at)}.`);
  await sleep(ms + 300);
}
process.exit(ok ? 0 : 1);
