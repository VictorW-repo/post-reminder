// The public half of the signing key (safe to publish) and what the page shows. Keep in step with ../config.json.
window.REMINDER = {
  publicKey: "BJXAaEkxYnnfgZvJlP30mCAn0zUgp5o1dXD9Jyn6WNeAAiHvLGamA_XhiPLQwCfUkSoivB73woFMDwieLPC_Hs8",
  hours: [9, 12, 15, 18, 21],
  apps: ["Break the Loop", "Snug", "PunchIQ", "Personal brand video IG", "Oil rig videos"],
  // The sender's own record of what it is waiting for. The app reads it to show when the next reminder comes and to
  // warn when the sender has stopped. Only right while one run on GitHub waits day and night (the STAY variable is 720).
  repo: "VictorW-repo/post-reminder"
};
