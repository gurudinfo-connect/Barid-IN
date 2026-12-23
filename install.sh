#!/bin/sh
set -eu
# This is a cloud shortcut only; for Windows use the official Setup.exe.
URL=https://barid-in-frontend.onrender.com/login
SITE=https://barid-in-website.onrender.com/install
DESK="$HOME/Desktop"
mkdir -p "$DESK"
if [ "$(uname)" = Darwin ]; then
  printf '%s\n' '<?xml version="1.0" encoding="UTF-8"?>' '<plist version="1.0"><dict><key>URL</key><string>https://barid-in-frontend.onrender.com/login</string></dict></plist>' > "$DESK/Barid-IN.webloc"
  open "$URL"
else
  printf '%s\n' '[Desktop Entry]' 'Version=1.0' 'Type=Link' 'Name=Barid-IN (Cloud)' "URL=$URL" > "$DESK/Barid-IN.desktop"
  xdg-open "$URL" || true
fi
printf 'Barid-IN Cloud Desktop opens the live online tool.\nFor setup instructions: %s\n' "$SITE"
printf 'Obtain your individual company login from the Barid-IN team.\n' > "$DESK/Barid-IN-FIRST-LOGIN.txt"
