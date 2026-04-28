#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

if command -v pwsh >/dev/null 2>&1; then
  exec pwsh -File "$SCRIPT_DIR/build-installers.ps1" "$@"
fi

echo "PowerShell Core (pwsh) is required to run build-installers.ps1 on macOS/Linux." >&2
exit 1
