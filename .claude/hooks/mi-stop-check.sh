#!/usr/bin/env bash
# Stop hook: check if any .mi docs might be stale.
STALE=""
for MI_DIR in $(find "$(pwd)" -name ".mi" -type d 2>/dev/null); do
  PARENT=$(dirname "$MI_DIR")
  for MI_FILE in "$MI_DIR"/*.md; do
    [ -f "$MI_FILE" ] || continue
    CHANGED=$(find "$PARENT" -newer "$MI_FILE" -name "*.ts" -o -name "*.tsx" -o -name "*.js" -o -name "*.py" -o -name "*.go" 2>/dev/null | grep -v node_modules | grep -v .mi | grep -v dist | head -3)
    if [ -n "$CHANGED" ]; then
      REL_MI=$(echo "$MI_FILE" | sed "s|$(pwd)/||")
      STALE="${STALE}  - ${REL_MI}\n"
    fi
  done
done
[ -z "$STALE" ] && exit 0
MSG="Potentially stale .mi context docs:\n${STALE}Consider updating before ending the session."
jq -n --arg msg "$(echo -e "$MSG")" '{"systemMessage":$msg}'
