#!/usr/bin/env bash
# End-to-end restore drill. Verifies that a backup can be decrypted, that every
# file checksum matches and that PostgreSQL can restore it. The temporary
# database is dropped afterwards; the live database is never touched.
#
# Usage: scripts/restore-test.sh backups/servis360-20261209T030000Z.tar.gz.enc
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

ARCHIVE="${1:-}"
[ -n "$ARCHIVE" ] || { echo "usage: $0 <backup.tar.gz|backup.tar.gz.enc>" >&2; exit 1; }

TEST_DB="oto_servis_restore_test_$(date -u +%H%M%S)"
export RESTORE_DB="$TEST_DB"
export RESTORE_DOCUMENTS_DIR="$(mktemp -d "${TMPDIR:-/tmp}/servis360-docs.XXXXXX")"
export RESTORE_KEYS_DIR="$(mktemp -d "${TMPDIR:-/tmp}/servis360-keys.XXXXXX")"
DB_USER="${POSTGRES_USER:-oto_servis}"

cleanup() {
  docker compose exec -T db psql -U "$DB_USER" -d postgres -c "DROP DATABASE IF EXISTS \"$TEST_DB\";" >/dev/null 2>&1 || true
  rm -rf "$RESTORE_DOCUMENTS_DIR" "$RESTORE_KEYS_DIR"
}
trap cleanup EXIT

scripts/restore.sh "$ARCHIVE"

# A backup without the Data Protection key ring cannot decrypt MFA secrets or
# the stored-password vault, so a restore drill must prove the keys came back.
[ -n "$(ls -A "$RESTORE_KEYS_DIR")" ] || {
  echo "[restore-test] FAIL: archive did not restore the data-protection key ring" >&2
  exit 1
}

echo "[restore-test] PASS: backup is restorable (database $TEST_DB, documents $RESTORE_DOCUMENTS_DIR, keys $RESTORE_KEYS_DIR)"
