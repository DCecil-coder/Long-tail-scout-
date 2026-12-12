#!/usr/bin/env bash
# Publish ./public to the gh-pages branch (GitHub Pages, free). Needs: gh auth login. Usage: scripts/deploy-gh-pages.sh
set -euo pipefail
repo=$(git config --get remote.origin.url); tmp=$(mktemp -d)
cp -r public/. "$tmp"/ && touch "$tmp/.nojekyll" && cd "$tmp"
git init -q -b gh-pages && git add -A && git commit -qm "Deploy Long Tail Scout (static)"
git remote add origin "$repo" && git push -f origin gh-pages
echo "Live at https://$(echo "$repo" | sed -E 's#.*github.com[/:]([^/]+)/(.*)#\1.github.io/\2#; s#\.git$##')/"
