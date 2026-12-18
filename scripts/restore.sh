#!/usr/bin/env bash
# Restore a Servis360 backup into a separate database for verification.
#
# Usage:
#   scripts/restore.sh backups/servis360-20261209T030000Z.tar.gz.enc
#
# Environment:
#   RESTORE_DB=oto_servis_restore       target database name
#   RESTORE_DOCUMENTS_DIR=./data/documents-restored
#   RESTORE_KEYS_DIR=                   optional target for the Data Protection key ring
#   BACKUP_ENCRYPTION_PASSPHRASE_FILE=... required for .enc archives
#
# This script never overwrites the live database. To promote a verified restore,
# stop the API, rename the restored database and restore the documents directory
# and the Data Protection key ring during a maintenance window. Without the key
# ring, MFA secrets and the stored-password vault cannot be decrypted.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

ARCHIVE="${1:-}"
[ -n "$ARCHIVE" ] || { echo "usage: $0 <backup.tar.gz|backup.tar.gz.enc>" >&2; exit 1; }
[ -f "$ARCHIVE" ] || { echo "archive not found: $ARCHIVE" >&2; exit 1; }

TARGET_DB="${RESTORE_DB:-oto_servis_restore}"
DOCS_TARGET="${RESTORE_DOCUMENTS_DIR:-$ROOT/data/documents-restored}"
KEYS_TARGET="${RESTORE_KEYS_DIR:-}"
DB_USER="${POSTGRES_USER:-oto_servis}"
PASSPHRASE_FILE="${BACKUP_ENCRYPTION_PASSPHRASE_FILE:-}"
STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
WORK="$(mktemp -d "${TMPDIR:-/tmp}/servis360-restore.XXXXXX")"
cleanup() { rm -rf "$WORK"; }
trap cleanup EXIT

case "$ARCHIVE" in
  *.enc)
    [ -n "$PASSPHRASE_FILE" ] && [ -s "$PASSPHRASE_FILE" ] || { echo "passphrase file required for encrypted archives" >&2; exit 1; }
    openssl enc -d -aes-256-cbc -pbkdf2 -md sha256 -iter 200000 -in "$ARCHIVE" -pass "file:$PASSPHRASE_FILE" | tar -xz -C "$WORK"
    ;;
  *.tar.gz|*.tgz)
    tar -xzf "$ARCHIVE" -C "$WORK"
    ;;
  *)
    echo "unsupported archive type: $ARCHIVE" >&2; exit 1
    ;;
esac

echo "[restore] verifying checksums"
( cd "$WORK" && sha256sum -c SHA256SUMS )

echo "[restore] restoring database into $TARGET_DB"
docker compose exec -T db psql -U "$DB_USER" -d postgres -v ON_ERROR_STOP=1 \
  -c "DROP DATABASE IF EXISTS \"$TARGET_DB\";" \
  -c "CREATE DATABASE \"$TARGET_DB\";"
docker compose exec -T db pg_restore -U "$DB_USER" -d "$TARGET_DB" --no-owner --exit-on-error < "$WORK/database.dump"

if [ -d "$WORK/documents" ]; then
  echo "[restore] restoring documents into $DOCS_TARGET"
  mkdir -p "$DOCS_TARGET"
  cp -a "$WORK/documents/." "$DOCS_TARGET/"
fi

if [ -d "$WORK/keys" ]; then
  if [ -n "$KEYS_TARGET" ]; then
    echo "[restore] restoring data-protection keys into $KEYS_TARGET"
    mkdir -p "$KEYS_TARGET"
    cp -a "$WORK/keys/." "$KEYS_TARGET/"
  else
    echo "[restore] WARNING: archive contains data-protection keys; set RESTORE_KEYS_DIR to restore them" >&2
  fi
fi

echo "[restore] row counts"
docker compose exec -T db psql -U "$DB_USER" -d "$TARGET_DB" -At \
  -c "select 'businesses=' || count(*) from \"Businesses\";" \
  -c "select 'users=' || count(*) from \"Users\";" \
  -c "select 'work_orders=' || count(*) from \"WorkOrders\";" \
  -c "select 'documents=' || count(*) from \"WorkOrderDocuments\";"

echo "[restore] completed at $STAMP into database $TARGET_DB"
