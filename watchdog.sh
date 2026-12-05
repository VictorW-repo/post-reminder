#!/bin/zsh
# Runs on the Mac every 10 minutes (launchd: ~/Library/LaunchAgents/com.postreminder.watchdog.plist).
# If no reminder run is alive on GitHub, it starts one. That is the second way the sender gets restarted, next to
# GitHub's own timer, which is not dependable. It writes to ~/Library/Logs/post-reminder-watchdog.log only when it acts.
export PATH=/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin
repo=VictorW-repo/post-reminder; log=~/Library/Logs/post-reminder-watchdog.log
alive=$(gh run list -R $repo --workflow remind.yml --limit 15 --json status --jq '[.[] | select(.status != "completed")] | length' 2>/dev/null) || exit 0   # offline or GitHub down: try again next time
[[ "$alive" == <-> ]] || exit 0
if (( alive == 0 )); then
  if gh workflow run remind.yml -R $repo -f what=run -f stay=720 >/dev/null 2>&1; then echo "$(date '+%Y-%m-%d %H:%M') no run was alive: started one" >> $log
  else echo "$(date '+%Y-%m-%d %H:%M') no run was alive and starting one failed" >> $log; fi
fi
