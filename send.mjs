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
import { due, upcoming, jitter, MAX_TRIES } from "./plan.mjs";

const cfg = JSON.parse(readFileSync(new URL("./config.json", import.meta.url), "utf8"));
const STAY = Number(process.env.STAY ?? 50);     // minutes a run will wait for the next notification
const BRANCH = process.env.STATE_BRANCH || "state";
// GitHub stops a job after 6 hours. A run that would have to wait past LIFE minutes of its own age starts a fresh run
// in its place first (the same STAY) and ends. With the usual STAY of 50 that never happens.
const LIFE = Number(process.env.LIFE || 320), BORN = Date.now();
// For tests only: NOW="2026-12-05T08:30:00-05:00" starts the clock there and makes every wait pass at once;
// DRY=ok|fail|gone sends nothing and pretends the phones answered that way.
const DRY = process.env.DRY || "";
let skew = process.env.NOW ? Date.parse(process.env.NOW) - Date.now() : 0;
const now = () => Date.now() + skew;
const mode = process.env.FORCE === "1" ? "test" : process.env.FORCE === "check" ? "check" : "";

const { VAPID_PUBLIC, VAPID_PRIVATE, VAPID_SUBJECT, PUSH_SUBSCRIPTIONS, GITHUB_TOKEN, GITHUB_REPOSITORY } = process.env;
if (!PUSH_SUBSCRIPTIONS) { console.log("No phone has turned reminders on yet (PUSH_SUBSCRIPTIONS is empty). Nothing sent."); process.exit(0); }
if (!DRY && (!VAPID_PUBLIC || !VAPID_PRIVATE)) { console.error("Missing VAPID_PUBLIC or VAPID_PRIVATE."); process.exit(1); }
let subs; try { subs = [].concat(JSON.parse(PUSH_SUBSCRIPTIONS)); } catch { console.error("PUSH_SUBSCRIPTIONS is not JSON."); process.exit(1); }
if (!DRY) webpush.setVapidDetails(VAPID_SUBJECT || "https://example.com", VAPID_PUBLIC, VAPID_PRIVATE);
const sleep = (ms) => new Promise((r) => setTimeout(r, Math.max(0, ms)));
const wait = (ms) => process.env.NOW ? void (skew += Math.max(0, ms)) : sleep(ms);      // the wait for a notification's time

// true if at least one phone took it; "gone" if every phone has dropped its subscription (trying again cannot help)
async function push(payload) {
  if (DRY) { console.log(`(dry: ${DRY})`); return DRY === "ok" ? true : DRY === "gone" ? "gone" : false; }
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
  return { kind: "check", hour: at, which, apps: cfg.apps, minutes: cfg.nagMinutes, tag: `post-${slot}-check`, replaces: `post-${slot}`, title: `Did you post? ${which}`, body: `${cfg.nagMinutes} minutes gone. Tick them off: ${cfg.apps.join(" · ")}` };
}

// the time in config.timezone: the date, and minutes since midnight
function clock(at = now()) {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-CA", { timeZone: cfg.timezone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" }).formatToParts(new Date(at)).map((x) => [x.type, x.value]));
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
// GitHub's API now and then answers 5xx or drops the connection: try a few times before giving up on the run
async function api(path, init = {}) {
  for (let i = 0; ; i++) {
    try {
      const r = await fetch(`https://api.github.com/repos/${GITHUB_REPOSITORY}${path ? "/" + path : ""}`, { ...init, headers: { Authorization: `Bearer ${GITHUB_TOKEN}`, Accept: "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28" } });
      if (r.status < 500 || i >= 4) return r;
      console.error(`GitHub answered ${r.status} for ${path.split("?")[0]}, trying again`);
    } catch (e) { if (i >= 4) throw e; console.error(`GitHub: ${e.message}, trying again`); }
    await sleep(3000 * (i + 1));
  }
}
async function load() {
  const r = await api(`contents/state.json?ref=${BRANCH}&t=${Date.now()}`);
  if (r.status === 404) return { sha: null, s: {} };
  if (!r.ok) throw new Error(`reading the record: ${r.status}`);
  const j = await r.json();
  let s = {}; try { s = JSON.parse(Buffer.from(j.content, "base64").toString("utf8")) || {}; } catch { console.error("The record was not readable: starting it again."); }
  return { sha: j.sha, s };
}
let conflicts = 0;
async function save(st, message) {      // false: another run changed the record first, so read it again
  const put = () => api("contents/state.json", { method: "PUT", body: JSON.stringify({ message, branch: BRANCH, content: Buffer.from(JSON.stringify(st.s, null, 1) + "\n").toString("base64"), ...(st.sha ? { sha: st.sha } : {}) }) });
  let r = await put();
  if (r.status === 404) {               // the branch is gone: make it again from the main branch
    const repo = await (await api("")).json(), head = await (await api(`git/ref/heads/${repo.default_branch}`)).json();
    if (!head.object) throw new Error(`the "${BRANCH}" branch is missing and could not be made again`);
    await api("git/refs", { method: "POST", body: JSON.stringify({ ref: `refs/heads/${BRANCH}`, sha: head.object.sha }) });
    console.log(`Made the "${BRANCH}" branch again.`); st.sha = null; r = await put();
  }
  if (r.status === 409 || r.status === 422) {
    if (++conflicts > 25) throw new Error(`writing the record: ${r.status} every time, ${(await r.text()).slice(0, 200)}`);
    await sleep(1000 + Math.random() * 1500); return false;
  }
  if (!r.ok) throw new Error(`writing the record: ${r.status} ${(await r.text()).slice(0, 200)}`);
  st.sha = (await r.json()).content.sha; return true;
}
// GitHub switches a repository's timers off after 60 days without activity. Switching this one "on" again each day resets that.
const keepAlive = async () => { try { const r = await api("actions/workflows/remind.yml/enable", { method: "PUT" }); console.log(`Timer kept on: ${r.status}`); } catch (e) { console.error(`Timer keep-on failed: ${e.message}`); } };

// starts a fresh run of this workflow with the same STAY; true if GitHub took the request
async function successor() {
  if (DRY && process.env.RELAUNCH !== "real") { console.log("(dry: a fresh run would be started here)"); return true; }
  const repo = await (await api("")).json();
  const r = await api("actions/workflows/remind.yml/dispatches", { method: "POST", body: JSON.stringify({ ref: repo.default_branch || "main", inputs: { what: "run", stay: String(STAY) } }) });
  if (!r.ok) console.error(`Could not start a fresh run: ${r.status} ${(await r.text()).slice(0, 200)}`);
  return r.ok;
}

// after a hand-over: has the fresh run put its own name on the wait? (looks for 4 minutes)
async function taken() {
  if (DRY && process.env.RELAUNCH !== "real") return true;
  for (let i = 0; i < 24; i++) { await sleep(10000); const L = (await load()).s.lease; if (L && L.run !== me && !L.free) return true; }
  return false;
}
// is the run that holds the wait still going? null when GitHub can't say: its wait is then trusted until it runs out
async function alive(run) {
  if (!/^\d+$/.test(String(run))) return null;
  try { const r = await api(`actions/runs/${run}`); return r.ok ? (await r.json()).status !== "completed" : null; } catch { return null; }
}

const me = process.env.GITHUB_RUN_ID || `local-${process.pid}`;
let ok = true;
for (;;) {
  const st = await load(), t = clock();
  if (st.s.day !== t.day) st.s = { day: t.day, sent: {} };
  if (st.s.keptOn !== t.day && !DRY) { await keepAlive(); st.s.keptOn = t.day; if (!(await save(st, `${hhmm(t.min)} timer kept on`))) continue; }
  if (!st.s.sent || typeof st.s.sent !== "object") st.s.sent = {};
  const sent = st.s.sent;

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
      if (res === "gone") break;
      await sleep(DRY ? 0 : 60000);      // the phones' service did not answer: try again in a minute (up to MAX_TRIES)
    }
    continue;
  }

  // what comes next: something later today, or tomorrow's first reminder (counted in minutes from today's midnight)
  const nx = upcoming(cfg, t.day, sent, t.min) ?? { at: 1440 + cfg.hours[0] * 60 + jitter(cfg, clock(now() + 86400000).day, 0) };
  const away = nx.at - t.min, label = hhmm(nx.at % 1440);
  if (away > STAY) { console.log(`${hhmm(t.min)}: next is at ${label}, more than ${STAY} min away. Leaving it to a later run.`); break; }
  const L = st.s.lease;
  if (L && L.run !== me && !L.free && L.until > now() && (await alive(L.run)) !== false) { console.log(`${hhmm(t.min)}: run ${L.run} is already waiting for ${label}.`); break; }
  const until = Math.round(now() + away * 60000 + 120000);      // the wait is this run's until then; if it dies, another takes over
  const left = LIFE - (Date.now() - BORN) / 60000;      // minutes this run may still live
  const tight = away + (cfg.nagMinutes || 0) + 10 > left;      // it cannot see this one and its follow-up through
  if (tight && left <= 12) {                            // out of time: hand the wait to a fresh run
    // the wait stays on the record (the app reads it to know the sender is alive) but is marked free to take
    st.s.lease = { run: me, until, free: true };
    if (!(await save(st, `${hhmm(t.min)} run ${me} hands over to a fresh run`))) continue;
    if ((await successor()) && (await taken())) { console.log(`${hhmm(t.min)}: handed over to a fresh run.`); break; }
    console.error("The fresh run has not taken over: trying again."); await sleep(DRY ? 0 : 30000); continue;
  }
  if (!L || L.run !== me || Math.abs(L.until - until) > 90000) {
    st.s.lease = { run: me, until };
    if (!(await save(st, `${hhmm(t.min)} run ${me} waits for ${label}`))) continue;
    console.log(`${hhmm(t.min)}: waiting ${Math.ceil(away)} min for ${label}.`);
  }
  // wait in steps of half an hour at most and look at the clock again each time (a clock change in the night, a run near
  // the end of its life), and never past the point where this run has to hand over
  await wait(Math.min(away, 30, tight ? left - 10 : Infinity) * 60000 + 300);
}
process.exit(ok ? 0 : 1);
