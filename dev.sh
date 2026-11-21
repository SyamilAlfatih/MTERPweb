#!/usr/bin/env bash
set -euo pipefail
set -m

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
BACKEND_DIR="$ROOT_DIR/mterp-backend"
FRONTEND_DIR="$ROOT_DIR/mterp-web"

if [[ ! -d "$BACKEND_DIR" || ! -d "$FRONTEND_DIR" ]]; then
  echo "Error: Expected 'mterp-backend' and 'mterp-web' directories in $ROOT_DIR" >&2
  exit 1
fi

CYAN='\033[0;36m'
MAGENTA='\033[0;35m'
RESET='\033[0m'

prefix_logs() {
  local label="$1"
  local color="$2"
  while IFS= read -r line || [[ -n "$line" ]]; do
    printf "%b[%s]%b %s\n" "$color" "$label" "$RESET" "$line"
  done
}

PIDS=()

cleanup() {
  trap - INT TERM EXIT
  echo ""
  echo "Stopping backend and frontend dev servers..."
  for pid in "${PIDS[@]:-}"; do
    if kill -0 "$pid" 2>/dev/null; then
      kill -TERM -"$pid" 2>/dev/null || kill -TERM "$pid" 2>/dev/null || true
    fi
  done
  wait 2>/dev/null || true
}

trap cleanup INT TERM EXIT

export FORCE_COLOR=1

echo "Starting backend (mterp-backend) and frontend (mterp-web)..."

npm --prefix "$BACKEND_DIR" run dev > >(prefix_logs "backend" "$CYAN") 2>&1 &
PIDS+=($!)

npm --prefix "$FRONTEND_DIR" run dev > >(prefix_logs "frontend" "$MAGENTA") 2>&1 &
PIDS+=($!)

wait -n "${PIDS[@]}"
