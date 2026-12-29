#!/usr/bin/env bash
set -euo pipefail

# Installs a lightweight Linux `pdfcraft-open://` URL handler so your dashboard's
# "Open in App" button caches PDFs on disk and opens them natively in PdfCraft Desktop
# (100% offline, instant launch, remembers page/scroll natively).
#
# Prerequisite: install the native PdfCraft desktop app (AppImage, .deb, .rpm, or Flatpak)
# from https://github.com/storytold/pdfcraft/releases

BIN_DIR="$HOME/.local/bin"
APP_DIR="$HOME/.local/share/applications"
LIB_DIR="$HOME/.local/share/pdfcraft-library"
HANDLER_PATH="$BIN_DIR/pdfcraft-open-handler"
DESKTOP_PATH="$APP_DIR/pdfcraft-open.desktop"

mkdir -p "$BIN_DIR" "$APP_DIR" "$LIB_DIR"

cat <<'EOF' > "$HANDLER_PATH"
#!/usr/bin/env bash
set -euo pipefail

RAW_URI="${1:-}"
if [ -z "$RAW_URI" ]; then
  exit 1
fi

LIB_DIR="$HOME/.local/share/pdfcraft-library"
mkdir -p "$LIB_DIR"

PARSED="$(python3 - "$RAW_URI" <<'PY'
import sys, urllib.parse, re
u = urllib.parse.urlparse(sys.argv[1])
qs = urllib.parse.parse_qs(u.query)
url = (qs.get("url") or [""])[0]
name = (qs.get("name") or ["document.pdf"])[0]
doc_id = (qs.get("id") or [""])[0]
safe_name = re.sub(r'[\\/:*?"<>|\x00-\x1f]+', "_", name).strip() or "document.pdf"
if not safe_name.lower().endswith(".pdf"):
    safe_name += ".pdf"
prefix = re.sub(r'[^a-zA-Z0-9_-]+', "", doc_id)[:24]
final_name = f"{prefix}-{safe_name}" if prefix else safe_name
print(url)
print(final_name)
PY
)"

PDF_URL="$(printf '%s\n' "$PARSED" | sed -n '1p')"
FILE_NAME="$(printf '%s\n' "$PARSED" | sed -n '2p')"
TARGET_PATH="$LIB_DIR/$FILE_NAME"

# Download once into local library; reopens work 100% offline even when server is down
if [ ! -s "$TARGET_PATH" ]; then
  if [ -z "$PDF_URL" ]; then
    exit 1
  fi
  TMP_FILE="${TARGET_PATH}.tmp.$$"
  curl -fsSL -o "$TMP_FILE" "$PDF_URL"
  mv "$TMP_FILE" "$TARGET_PATH"
fi

if command -v pdfcraft >/dev/null 2>&1; then
  nohup pdfcraft "$TARGET_PATH" >/dev/null 2>&1 &
elif [ -x "$HOME/.local/bin/pdfcraft.AppImage" ]; then
  nohup "$HOME/.local/bin/pdfcraft.AppImage" "$TARGET_PATH" >/dev/null 2>&1 &
elif command -v flatpak >/dev/null 2>&1 && flatpak list --app | grep -qi pdfcraft; then
  APP_ID="$(flatpak list --app --columns=application | grep -i pdfcraft | head -n 1)"
  nohup flatpak run "$APP_ID" "$TARGET_PATH" >/dev/null 2>&1 &
else
  # Fall back to system default PDF viewer if PdfCraft binary isn't installed yet
  nohup xdg-open "$TARGET_PATH" >/dev/null 2>&1 &
fi
EOF

chmod +x "$HANDLER_PATH"

cat <<EOF > "$DESKTOP_PATH"
[Desktop Entry]
Type=Application
Name=PdfCraft Library Opener
Exec=$HANDLER_PATH %u
Terminal=false
NoDisplay=true
MimeType=x-scheme-handler/pdfcraft-open;
EOF

if command -v update-desktop-database >/dev/null 2>&1; then
  update-desktop-database "$APP_DIR" >/dev/null 2>&1 || true
fi
if command -v xdg-mime >/dev/null 2>&1; then
  xdg-mime default pdfcraft-open.desktop x-scheme-handler/pdfcraft-open
fi

echo "Installed pdfcraft-open:// handler."
echo "Cached PDFs live in: $LIB_DIR"
echo "If PdfCraft desktop isn't installed yet, download it from:"
echo "  https://github.com/storytold/pdfcraft/releases"
