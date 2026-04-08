#!/usr/bin/env bash
# PostToolUse hook: remind to update .mi docs when source files change.
FILE=$(jq -r '.tool_input.file_path // .tool_response.filePath // empty' 2>/dev/null)
[ -z "$FILE" ] && exit 0
DIR=$(dirname "$FILE")
while [ "$DIR" != "/" ] && [ "$DIR" != "." ]; do
  if [ -d "$DIR/.mi" ]; then
    MI_FILES=$(ls "$DIR/.mi/"*.md 2>/dev/null | xargs -I{} basename {} | paste -sd', ' -)
    if [ -n "$MI_FILES" ]; then
      REL_DIR=$(echo "$DIR" | sed "s|$(pwd)/||")
      MSG="You modified a file under ${REL_DIR}. Update the .mi context docs (${MI_FILES}) if your change affects what they document."
      jq -n --arg msg "$MSG" '{"hookSpecificOutput":{"hookEventName":"PostToolUse","additionalContext":$msg}}'
      exit 0
    fi
  fi
  DIR=$(dirname "$DIR")
done
exit 0
