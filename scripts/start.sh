#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
npm ci --no-fund --no-audit --ignore-scripts
npm run build
exec node server/main.js
