#!/bin/sh
# Check the app we're about to install, before replacing a working copy.
set -eu
dir=release/mac
if [ "$(node -p 'process.arch')" = arm64 ]; then dir=release/mac-arm64; fi
app="$dir/Boojy Notes.app"
config="$app/Contents/Resources/app-update.yml"
if [ ! -s "$config" ]; then
  echo "Missing $config. Use pnpm build:mac for a local app with automatic updates." >&2
  exit 1
fi
# A valid ad hoc signature alone cannot establish trust for Mac updates.
codesign --verify --deep --strict -R='anchor apple generic' "$app"
