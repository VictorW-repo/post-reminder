// Stops a publish when the phone's copy of the settings (docs/config.js) and the sender's (config.json) disagree,
// or when the two copies of the app's build id do. publish.sh runs it.   node check.mjs
import { readFileSync, existsSync } from "node:fs";
const at = (f) => new URL(f, import.meta.url);
const cfg = JSON.parse(readFileSync(at("./config.json"), "utf8"));
const window = {}; new Function("window", readFileSync(at("./docs/config.js"), "utf8"))(window);
const R = window.REMINDER ?? {}, bad = [];
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
if (!same(R.hours, cfg.hours)) bad.push(`hours: the app shows ${JSON.stringify(R.hours)}, the sender uses ${JSON.stringify(cfg.hours)}`);
if (!same(R.apps, cfg.apps)) bad.push(`apps: the app shows ${JSON.stringify(R.apps)}, the sender uses ${JSON.stringify(cfg.apps)}`);
if (!same([...cfg.hours].sort((a, b) => a - b), cfg.hours) || cfg.hours.some((h) => !Number.isInteger(h) || h < 0 || h > 21)) bad.push("hours must be whole hours in rising order, the last no later than 21 (so the last round ends before midnight)");
if (cfg.hours.some((h, i) => i && (h - cfg.hours[i - 1]) * 60 <= (cfg.jitterMinutes || 0) + (cfg.nagMinutes || 0))) bad.push("rounds are too close together for the random minutes plus the follow-up");
if (new Set(cfg.apps).size !== cfg.apps.length || cfg.apps.some((a) => !a || a.includes("|"))) bad.push("app names must be different from each other and have no | in them");
if (existsSync(at("./.secrets/vapid.json"))) { const v = JSON.parse(readFileSync(at("./.secrets/vapid.json"), "utf8")); if ((v.publicKey ?? v.public) !== R.publicKey) bad.push("the public key in docs/config.js is not the one in .secrets/vapid.json"); }
const b1 = /window\.BUILD = "([^"]*)"/.exec(readFileSync(at("./docs/index.html"), "utf8"))?.[1], b2 = JSON.parse(readFileSync(at("./docs/version.json"), "utf8")).build;
if (b1 !== b2) bad.push(`build id: index.html has ${b1}, version.json has ${b2}`);
if (bad.length) { console.error("Not publishing:\n- " + bad.join("\n- ")); process.exit(1); }
console.log(`settings agree: ${cfg.hours.length} rounds (${cfg.hours.join(", ")}), ${cfg.apps.length} apps, build ${b1}`);
