#!/bin/sh
URL=https://barid-in-frontend.onrender.com
API=https://YOUR-WEBSITE-ADDRESS   # the public address of the Barid-IN website (same as SITE_URL)
DESK="$HOME/Desktop"; mkdir -p "$DESK"
if [ "$(uname)" = Darwin ]; then
  printf '<?xml version="1.0" encoding="UTF-8"?>\n<plist version="1.0"><dict><key>URL</key><string>%s</string></dict></plist>\n' "$URL" > "$DESK/Barid-IN.webloc"
else
  printf '[Desktop Entry]\nType=Link\nName=Barid-IN\nURL=%s\n' "$URL" > "$DESK/Barid-IN.desktop"
fi

# Start the 30-day free trial on the server. The server keeps the clock, so reinstalling does not reset it.
if [ "$(uname)" = Darwin ]; then
  MID=$(ioreg -rd1 -c IOPlatformExpertDevice | awk -F'"' '/IOPlatformUUID/{print $4}')
else
  MID=$(cat /etc/machine-id 2>/dev/null)
fi
printf 'Work email for trial reminders (optional, press Enter to skip): '
read -r MAIL
case "$MAIL" in
  ""|*[!A-Za-z0-9._+@-]*) EMAILJSON="" ;;
  *@*.*) EMAILJSON=",\"email\":\"$MAIL\"" ;;
  *) EMAILJSON="" ;;
esac
if [ -n "$MID" ]; then
  curl -fsS -m 20 -H 'Content-Type: application/json' -d "{\"machineId\":\"$MID\"$EMAILJSON}" "$API/api/trial/start" >/dev/null 2>&1 \
    || echo "Could not reach the Barid-IN server. Check your internet connection and run this installer again."
fi

if [ "$(uname)" = Darwin ]; then open "$URL"; else xdg-open "$URL"; fi
echo "Barid-IN is on your desktop."
