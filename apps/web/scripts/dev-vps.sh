#!/usr/bin/env bash
# Local dev on production data: opens an SSH tunnel to the VPS Postgres (read-only role, see .env.local)
# and runs next dev. The tunnel closes when the dev server stops. The SSH target (user@host) is
# VPS_SSH, from the environment or .env.local.
set -euo pipefail
cd "$(dirname "$0")/.."
PORT="${PORT:-3301}"
VPS_SSH="${VPS_SSH:-$(grep -E '^VPS_SSH=' .env.local 2>/dev/null | cut -d= -f2- || true)}"
[ -n "$VPS_SSH" ] || { echo 'Set VPS_SSH=user@host in apps/web/.env.local' >&2; exit 1; }
if ! nc -z localhost 15432 2>/dev/null; then
  ssh -f -N -o ExitOnForwardFailure=yes -o ControlPath=none -o ServerAliveInterval=20 \
    -L 15432:172.30.70.10:5432 "$VPS_SSH"
  OPENED=1
fi
trap '[ "${OPENED:-}" = 1 ] && pkill -f "15432:172.30.70.10:5432" || true' EXIT
exec_env=$(grep -E '^DATABASE_URL=' .env.local)
# Fixtures in .env.local are for offline dev; here the VPS data must win.
env "$exec_env" AAVE_MARKETS_FIXTURE= MORPHO_VAULTS_FIXTURE= bunx next dev --port "$PORT"
