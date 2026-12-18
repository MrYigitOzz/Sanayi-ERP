#!/usr/bin/env bash
# Servis360 encrypted backup for the Docker Compose deployment.
#
# Required for production:
#   BACKUP_ENCRYPTION_PASSPHRASE_FILE=/etc/servis360/backup-passphrase
# Optional:
#   BACKUP_DIR=/var/backups/servis360
#   BACKUP_RETENTION_DAYS=14
#   BACKUP_RCLONE_REMOTE=offsite:servis360
#
# The archive contains the PostgreSQL custom-format dump, the private document
# volume and the data-protection key ring. The key ring is required to read
# encrypted document metadata and stored MFA secrets, so it must be backed up
# together with the database but kept access-controlled.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

BACKUP_DIR="${BACKUP_DIR:-$ROOT/backups}"
RETENTION_DAYS="${BACKUP_RETENTION_DAYS:-14}"
PASSPHRASE_FILE="${BACKUP_ENCRYPTION_PASSPHRASE_FILE:-}"
RCLONE_REMOTE="${BACKUP_RCLONE_REMOTE:-}"
DB_USER="${POSTGRES_USER:-oto_servis}"
DB_NAME="${POSTGRES_DB:-oto_servis}"
STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
WORK="$BACKUP_DIR/.work-$STAMP"
ARCHIVE="$BACKUP_DIR/servis360-$STAMP.tar.gz"

umask 077
mkdir -p "$BACKUP_DIR" "$WORK"
cleanup() { rm -rf "$WORK"; }
trap cleanup EXIT

echo "[backup] dumping database"
docker compose exec -T db pg_dump -U "$DB_USER" -d "$DB_NAME" -Fc > "$WORK/database.dump"
test -s "$WORK/database.dump" || { echo "[backup] pg_dump produced an empty file" >&2; exit 1; }

echo "[backup] copying private documents and key ring"
[ -d data/documents ] && cp -a data/documents "$WORK/documents"
[ -d data/keys ] && cp -a data/keys "$WORK/keys"

cat > "$WORK/MANIFEST.txt" <<EOF
Servis360 backup
created_at=$STAMP
database=$DB_NAME
postgres_user=$DB_USER
host=$(hostname)
compose_project=${COMPOSE_PROJECT_NAME:-$(basename "$ROOT")}
EOF

( cd "$WORK" && find . -type f ! -name SHA256SUMS -print0 | sort -z | xargs -0 sha256sum > SHA256SUMS )

echo "[backup] creating archive"
tar -C "$WORK" -czf "$ARCHIVE" .

if [ -n "$PASSPHRASE_FILE" ]; then
  [ -s "$PASSPHRASE_FILE" ] || { echo "[backup] passphrase file is missing or empty: $PASSPHRASE_FILE" >&2; exit 1; }
  echo "[backup] encrypting archive"
  openssl enc -aes-256-cbc -pbkdf2 -md sha256 -iter 200000 -salt -in "$ARCHIVE" -out "$ARCHIVE.enc" -pass "file:$PASSPHRASE_FILE"
  rm -f "$ARCHIVE"
  ARCHIVE="$ARCHIVE.enc"
else
  echo "[backup] WARNING: BACKUP_ENCRYPTION_PASSPHRASE_FILE is not set; archive is unencrypted" >&2
fi

sha256sum "$ARCHIVE" > "$ARCHIVE.sha256"

OFFSITE="false"
if [ -n "$RCLONE_REMOTE" ]; then
  echo "[backup] uploading to $RCLONE_REMOTE"
  rclone copy "$ARCHIVE" "$RCLONE_REMOTE"
  rclone copy "$ARCHIVE.sha256" "$RCLONE_REMOTE"
  OFFSITE="true"
else
  echo "[backup] WARNING: BACKUP_RCLONE_REMOTE is not set; backup stays on this host" >&2
fi

# Written only after the archive (and optional offsite copy) succeeded. The
# monitoring script uses its mtime, so a failed upload is not reported as a
# fresh successful backup just because a local archive file exists.
STATUS_FILE="${BACKUP_STATUS_FILE:-$BACKUP_DIR/.last-success}"
{
  printf 'created_at=%s\n' "$STAMP"
  printf 'archive=%s\n' "$(basename "$ARCHIVE")"
  printf 'bytes=%s\n' "$(wc -c < "$ARCHIVE" | tr -d ' ')"
  printf 'offsite=%s\n' "$OFFSITE"
} > "$STATUS_FILE.tmp"
mv "$STATUS_FILE.tmp" "$STATUS_FILE"

find "$BACKUP_DIR" -maxdepth 1 -type f -name 'servis360-*' -mtime +"$RETENTION_DAYS" -delete

echo "[backup] complete: $ARCHIVE"
