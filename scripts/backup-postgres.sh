#!/usr/bin/env bash
set -euo pipefail
umask 077

root=${RELAY_ROOT:-"$HOME/relay"}
release=${1:-"$root/current"}
backup_dir="$root/backups"
mkdir -p "$backup_dir"
compose=(docker compose --project-name relay-production --env-file "$root/.env" --env-file "$release/images.env" -f "$release/compose.production.yml")

archive="relay-$(date -u +%Y%m%dT%H%M%SZ)-$$.dump"
temporary=$(mktemp "$backup_dir/.dump.XXXXXXXX")
trap 'rm -f -- "$temporary"' EXIT
"${compose[@]}" exec -T postgres pg_dump --username relay --dbname relay --format custom > "$temporary"
"${compose[@]}" exec -T postgres pg_restore --list < "$temporary" > /dev/null
mv -- "$temporary" "$backup_dir/$archive"
(
  cd "$backup_dir"
  sha256sum "$archive" > "$archive.sha256"
)

# The host role can write to this optional private backup destination.
if [[ -n ${RELAY_BACKUP_S3:-} ]]; then
  [[ $RELAY_BACKUP_S3 == s3://* ]] || { echo "RELAY_BACKUP_S3 must be an S3 URI." >&2; exit 1; }
  aws s3 cp "$backup_dir/$archive" "${RELAY_BACKUP_S3%/}/$archive" --only-show-errors
  aws s3 cp "$backup_dir/$archive.sha256" "${RELAY_BACKUP_S3%/}/$archive.sha256" --only-show-errors
fi
find "$backup_dir" -maxdepth 1 -type f \( -name 'relay-*.dump' -o -name 'relay-*.dump.sha256' \) -mtime +14 -delete
printf 'Backup saved: %s\n' "$archive"
