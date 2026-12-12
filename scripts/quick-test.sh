#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
case "${1:-}" in
  '') target=test ;;
  --full) target=test:all ;;
  *) echo 'Usage: ./scripts/quick-test.sh [--full]' >&2; exit 2 ;;
esac
if ! node --input-type=module -e "import 'fastify'; import '@fastify/static'; import 'csv-stringify/sync'; import 'csv-parse/sync'" 2>/dev/null; then
  npm ci --no-audit --no-fund --ignore-scripts
fi
exec npm run "$target"
