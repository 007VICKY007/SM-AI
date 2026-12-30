#!/usr/bin/env bash
set -euo pipefail

BACKUP_DIR="${BACKUP_DIR:-/var/backups/smcc-ai}"
RETENTION_DAYS="${RETENTION_DAYS:-14}"
TIMESTAMP="$(date +%Y%m%d_%H%M%S)"
CONTAINER="${PG_CONTAINER:-smcc-postgres}"
DB_USER="${POSTGRES_USER:-smcc_user}"
DB_NAME="${POSTGRES_DB:-smcc_prod}"

mkdir -p "$BACKUP_DIR"
OUT_FILE="$BACKUP_DIR/${DB_NAME}_${TIMESTAMP}.sql.gz"

echo "[smcc-backup] Dumping $DB_NAME from $CONTAINER -> $OUT_FILE"
docker exec "$CONTAINER" pg_dump -U "$DB_USER" "$DB_NAME" | gzip > "$OUT_FILE"

echo "[smcc-backup] Pruning backups older than $RETENTION_DAYS days"
find "$BACKUP_DIR" -type f -name "*.sql.gz" -mtime +"$RETENTION_DAYS" -delete

echo "[smcc-backup] Done: $(ls -lh "$OUT_FILE")"
