#!/bin/zsh
# Publishes the app: stamps a new build id into docs/index.html and docs/version.json (so phones reload themselves),
# commits and pushes.   ./publish.sh "what changed"
cd "$(dirname "$0")" || exit 1
build=$(date +%Y%m%d-%H%M%S)
sed -i '' -E "s/window\.BUILD = \"[^\"]*\";/window.BUILD = \"$build\";/" docs/index.html
printf '{ "build": "%s" }\n' "$build" > docs/version.json
node check.mjs || exit 1      # the phone's settings and the sender's must agree
git add -A && git commit -q -m "${1:-Update}

Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>" && git push -q && echo "published build $build"
