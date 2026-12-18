#!/usr/bin/env bash
# Cron entry point for the readiness/backup/disk/TLS/5xx checks.
set -euo pipefail

ENV_FILE="${OPS_ENV_FILE:-/etc/servis360/ops.env}"
if [ -r "$ENV_FILE" ]; then
  set -a
  # shellcheck disable=SC1090
  . "$ENV_FILE"
  set +a
fi

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"
exec ./scripts/ops-check.sh
