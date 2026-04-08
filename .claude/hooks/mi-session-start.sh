#!/usr/bin/env bash
# SessionStart hook: remind the agent about .mi context files.
MI_FILES=$(find "$(pwd)" -name "*.md" -path "*/.mi/*" 2>/dev/null | sort)
[ -z "$MI_FILES" ] && exit 0
COUNT=$(echo "$MI_FILES" | wc -l | tr -d ' ')
LIST=$(echo "$MI_FILES" | sed "s|$(pwd)/||g" | paste -sd', ' -)
MSG="This project has ${COUNT} .mi context files: ${LIST}. Read the relevant ones BEFORE diving into code — they contain pre-built understanding that saves tokens. Update them if your work changes what they document."
jq -n --arg msg "$MSG" '{"hookSpecificOutput":{"hookEventName":"SessionStart","additionalContext":$msg}}'
