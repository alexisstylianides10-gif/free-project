#!/bin/sh
# Installs the JARVIS agent for the person running this. It needs no administrator password.
# Usage: curl -fsSL https://YOUR-JARVIS/mac.sh | sh -s -- https://YOUR-JARVIS PAIRING-CODE
set -eu
server="${1:?The JARVIS address is missing}"
code="${2:-}"
[ "$(uname -s)" = Darwin ] || { echo "This is for Macs."; exit 1; }
dir=$(mktemp -d)
trap 'rm -rf "$dir"' EXIT
echo "Downloading the JARVIS agent..."
curl -fsSL "$server/jarvis-agent-mac-$(uname -m)" -o "$dir/jarvis-agent"
chmod +x "$dir/jarvis-agent"
# This script arrives on standard input, so the agent is given the keyboard instead.
"$dir/jarvis-agent" pair "$code" "$server" </dev/tty
