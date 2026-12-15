#!/usr/bin/env bash
# Host Watcher Script for MOPH-ERP Waiting Time Dashboard
# Checks data/.update-request written by the web UI and safely executes:
#   1) git pull --ff-only
#   2) sync missing keys from .env.example -> .env (non-destructive; never overwrites existing values)
#   3) docker compose up -d --build
#
# Install once on the Linux host (e.g. via crontab -e):
#   * * * * * /path/to/MOPH-ERP/scripts/host-updater.sh >> /path/to/MOPH-ERP/data/updater.log 2>&1
#
# Optional manual env sync:
#   ./scripts/host-updater.sh --sync-env

set -euo pipefail

PROJECT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
DATA_DIR="${PROJECT_DIR}/data"
TRIGGER_FILE="${DATA_DIR}/.update-request"
STATUS_FILE="${DATA_DIR}/update-status.json"
LOCK_FILE="/tmp/moph-erp-host-updater.lock"

sync_env_missing_keys() {
  local env_example="${PROJECT_DIR}/.env.example"
  local env_file="${PROJECT_DIR}/.env"

  if [[ ! -f "${env_example}" ]]; then
    return 0
  fi

  if [[ ! -f "${env_file}" ]]; then
    cp "${env_example}" "${env_file}"
    echo "[$(date '+%Y-%m-%d %H:%M:%S')] Created .env from .env.example"
    return 0
  fi

  local added_keys=()
  local pending_lines=()

  while IFS= read -r raw_line || [[ -n "${raw_line}" ]]; do
    # Strip trailing CR if file has CRLF
    local line="${raw_line%$'\r'}"
    # Skip blank lines and comments
    if [[ -z "${line}" || "${line}" =~ ^[[:space:]]*# ]]; then
      continue
    fi
    # Match KEY=VALUE lines
    if [[ "${line}" =~ ^([A-Za-z_][A-Za-z0-9_]*)= ]]; then
      local key="${BASH_REMATCH[1]}"
      if ! grep -Eq "^[[:space:]]*${key}=" "${env_file}"; then
        added_keys+=("${key}")
        pending_lines+=("${line}")
      fi
    fi
  done < "${env_example}"

  if [[ ${#pending_lines[@]} -gt 0 ]]; then
    {
      echo ""
      echo "# Added automatically from .env.example on $(date '+%Y-%m-%d %H:%M:%S')"
      for pline in "${pending_lines[@]}"; do
        echo "${pline}"
      done
    } >> "${env_file}"
    echo "[$(date '+%Y-%m-%d %H:%M:%S')] Synced ${#added_keys[@]} new key(s) into .env: ${added_keys[*]}"
  fi
}

# Allow manual "--sync-env" invocation from CLI
if [[ "${1:-}" == "--sync-env" ]]; then
  sync_env_missing_keys
  exit 0
fi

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
write_status "RUNNING" "${CURRENT_SHA}" "กำลังรัน git pull, sync .env และ docker compose up -d --build..."

if PULL_OUT="$(git pull --ff-only 2>&1)"; then
  sync_env_missing_keys
  if BUILD_OUT="$(docker compose up -d --build 2>&1)"; then
    NEW_SHA="$(git rev-parse --short HEAD 2>/dev/null || echo "${CURRENT_SHA}")"
    echo "[$(date '+%Y-%m-%d %H:%M:%S')] Update SUCCESS. New SHA=${NEW_SHA}"
    write_status "SUCCESS" "${NEW_SHA}" "อัปเดตสำเร็จ (${CURRENT_SHA} -> ${NEW_SHA})"
  else
    echo "[$(date '+%Y-%m-%d %H:%M:%S')] Build FAILED: ${BUILD_OUT}"
    write_status "FAILED" "${CURRENT_SHA}" "Build ล้มเหลว: ${BUILD_OUT}"
    exit 1
  fi
else
  echo "[$(date '+%Y-%m-%d %H:%M:%S')] Git Pull FAILED: ${PULL_OUT}"
  write_status "FAILED" "${CURRENT_SHA}" "Git Pull ล้มเหลว: ${PULL_OUT}"
  exit 1
fi
