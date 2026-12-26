#!/usr/bin/env bash
set -euo pipefail

# Downloads and unpacks the official pdfcraft-web WebAssembly release into public/pdfcraft/
# Usage:
#   ./scripts/setup-pdfcraft.sh           # fetches latest release from storytold/pdfcraft
#   ./scripts/setup-pdfcraft.sh v0.12.0   # fetches a specific release tag

REPO="storytold/pdfcraft"
TAG="${1:-latest}"
OUT_DIR="public/pdfcraft"
TMP_DIR="$(mktemp -d)"

cleanup() {
  rm -rf "$TMP_DIR"
}
trap cleanup EXIT

if ! command -v curl >/dev/null 2>&1; then
  echo "Error: curl is required." >&2
  exit 1
fi
if ! command -v unzip >/dev/null 2>&1; then
  echo "Error: unzip is required." >&2
  exit 1
fi

if [ "$TAG" = "latest" ]; then
  API_URL="https://api.github.com/repos/${REPO}/releases/latest"
else
  API_URL="https://api.github.com/repos/${REPO}/releases/tags/${TAG}"
fi

echo "Checking ${API_URL}..."
ASSET_URL="$(curl -fsSL "$API_URL" | python3 -c '
import json, sys
data = json.load(sys.stdin)
for asset in data.get("assets", []):
    name = asset.get("name", "")
    if name.startswith("pdfcraft-web-") and name.endswith(".zip"):
        print(asset["browser_download_url"])
        sys.exit(0)
sys.exit(1)
')"

if [ -z "$ASSET_URL" ]; then
  echo "Error: could not find a pdfcraft-web-*.zip asset for tag '${TAG}'." >&2
  exit 1
fi

echo "Downloading ${ASSET_URL}..."
curl -fsSL -o "${TMP_DIR}/pdfcraft-web.zip" "$ASSET_URL"

mkdir -p "$TMP_DIR/extracted"
unzip -q "${TMP_DIR}/pdfcraft-web.zip" -d "$TMP_DIR/extracted"

# Handle zip archives with or without a single top-level directory
SRC_DIR="$TMP_DIR/extracted"
if [ ! -f "$SRC_DIR/index.html" ]; then
  FOUND_INDEX="$(find "$TMP_DIR/extracted" -maxdepth 2 -name index.html | head -n 1 || true)"
  if [ -z "$FOUND_INDEX" ]; then
    echo "Error: extracted archive does not contain index.html." >&2
    exit 1
  fi
  SRC_DIR="$(dirname "$FOUND_INDEX")"
fi

mkdir -p "$OUT_DIR"
find "$OUT_DIR" -mindepth 1 -not -name "README.md" -exec rm -rf {} +
cp -a "${SRC_DIR}/." "$OUT_DIR/"

echo "Installed pdfcraft-web into ${OUT_DIR}/"
echo "Restart or reload your local dev server, then open any PDF on desktop."
