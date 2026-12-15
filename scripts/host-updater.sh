#!/usr/bin/env bash
# Host Watcher Script for MOPH-ERP Waiting Time Dashboard
# Checks data/.update-request written by the web UI and safely executes:
#   git pull --ff-only && docker compose up -d --build
#
# Install once on the Linux host (e.g. via crontab -e):
#   * * * * * /home/admins/MOPH-ERP/scripts/host-updater.sh >> /home/admins/MOPH-ERP/data/updater.log 2>&1

set -euo pipefail

PROJECT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
DATA_DIR="${PROJECT_DIR}/data"
TRIGGER_FILE="${DATA_DIR}/.update-request"
STATUS_FILE="${DATA_DIR}/update-status.json"
LOCK_FILE="/tmp/moph-erp-host-updater.lock"

# Exit quietly if no update was requested
if [[ ! -f "${TRIGGER_FILE}" ]]; then
  exit 0
fi

# Prevent overlapping runs
exec 9>"${LOCK_FILE}"
if ! flock -n 9; then
  exit 0
fi

write_status() {
  local status="$1"
  local sha="$2"
  local message="$3"
  local now_iso
  now_iso="$(date -u +"%Y-%m-%dT%H:%M:%SZ")"
  # Escape double quotes and newlines for valid JSON
  local safe_msg
  safe_msg="$(printf '%s' "${message}" | tr '\r\n' '  ' | sed 's/\\/\\\\/g; s/"/\\"/g' | cut -c1-400)"
  cat > "${STATUS_FILE}.tmp" <<EOF
{
  "status": "${status}",
  "currentSha": "${sha}",
  "updatedAt": "${now_iso}",
  "message": "${safe_msg}"
}
EOF
  chmod 644 "${STATUS_FILE}.tmp"
  mv "${STATUS_FILE}.tmp" "${STATUS_FILE}"
}

cd "${PROJECT_DIR}"
rm -f "${TRIGGER_FILE}"

CURRENT_SHA="$(git rev-parse --short HEAD 2>/dev/null || echo 'unknown')"
echo "[$(date '+%Y-%m-%d %H:%M:%S')] Update requested. Current SHA=${CURRENT_SHA}"
write_status "RUNNING" "${CURRENT_SHA}" "กำลังรัน git pull && docker compose up -d --build..."

if OUTPUT="$(git pull --ff-only 2>&1 && docker compose up -d --build 2>&1)"; then
  NEW_SHA="$(git rev-parse --short HEAD 2>/dev/null || echo "${CURRENT_SHA}")"
  echo "[$(date '+%Y-%m-%d %H:%M:%S')] Update SUCCESS. New SHA=${NEW_SHA}"
  write_status "SUCCESS" "${NEW_SHA}" "อัปเดตสำเร็จ (${CURRENT_SHA} -> ${NEW_SHA})"
else
  echo "[$(date '+%Y-%m-%d %H:%M:%S')] Update FAILED: ${OUTPUT}"
  write_status "FAILED" "${CURRENT_SHA}" "อัปเดตล้มเหลว: ${OUTPUT}"
  exit 1
fi
