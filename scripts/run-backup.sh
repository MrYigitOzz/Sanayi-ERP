#!/usr/bin/env bash
# Cron entry point. Loads the root-only backup configuration and starts the
# backup from the repository directory so relative document/key paths work.
set -euo pipefail

ENV_FILE="${BACKUP_ENV_FILE:-/etc/servis360/backup.env}"
if [ -r "$ENV_FILE" ]; then
  set -a
  # shellcheck disable=SC1090
  . "$ENV_FILE"
  set +a
fi

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"
exec ./scripts/backup.sh
