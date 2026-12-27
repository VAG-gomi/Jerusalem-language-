#!/bin/sh
# Jerusalem installer: needs Node 18+. Copies language to ~/.jerusalem
set -e
command -v node >/dev/null || { echo "Install Node 18+ first"; exit 1; }
mkdir -p "$HOME/.jerusalem"
cp -r . "$HOME/.jerusalem/"
echo "Jerusalem installed. Run: node ~/.jerusalem/src/cli.mjs --run examples/program.jerusalem"
