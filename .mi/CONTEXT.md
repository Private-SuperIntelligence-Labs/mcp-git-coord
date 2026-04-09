# mcp-git-coord — Project Context

> MCP server for AI agent coordination + .mi context intelligence.
> npm package: `mcp-git-coord` (v0.2.0)
> Repo: github.com/OperatingSystem-1/mcp-git-coord

---

## Architecture

Single MCP server process, 10 tools, stdio transport. No external dependencies beyond git.

```
src/
├── index.ts   — MCP server entry. Registers all 10 tools. Stdio transport.
├── state.ts   — Coordination state. Sessions stored in .git-coord/state.json at git root.
├── merge.ts   — Merge conflict analysis. Dry-run via git merge-tree. Hunk overlap detection.
└── mi.ts      — .mi context intelligence. Scan, status check, project setup with hook generation.
```

**State persistence:** `.git-coord/state.json` at repo root (gitignored). Sessions have: agent, intent, files, scope, timestamps, estimated_duration. Auto-expire at 3x estimated duration.

**Build:** TypeScript → `dist/`. `npm run build` (tsc). `npm run dev` (tsx). Entry: `dist/index.js` with shebang.

---

## Tools — 3 groups

### Coordination (state.ts)
| Tool | Input | Core logic |
|------|-------|------------|
| `coord_register` | agent, intent, files, scope?, duration? | `register()` — creates session, finds overlaps via file path prefix matching |
| `coord_check` | files?, scope? | `check()` — filters active sessions by file/scope overlap |
| `coord_active` | — | `active()` — returns all non-expired, non-completed sessions |
| `coord_complete` | session_id, summary?, files_changed? | `complete()` — marks session done |
| `coord_plan` | my_intent, my_files, conflict_intent, conflict_files | Pure logic — splits files into overlapping vs safe, suggests deferral |

### Merge (merge.ts)
| Tool | Input | Core logic |
|------|-------|------------|
| `coord_merge_check` | target_branch | `analyzeConflicts()` — git merge-base → diff both sides → hunk overlap → cross-reference sessions for human-readable "why" |
| `coord_merge_resolve` | file, strategy, manual_content? | `resolveConflict()` — git checkout --ours/--theirs/write manual content + git add |

### Context Intelligence (mi.ts)
| Tool | Input | Core logic |
|------|-------|------------|
| `mi_scan` | — | `scanMiFiles()` — walks repo, finds .mi/*.md, returns path/size/mtime |
| `mi_status` | — | `checkMiStatus()` — for each .mi file, git log --since to find source changes after last .mi update |
| `mi_setup` | path? | `setupProject()` — finds dirs with 3+ source files, creates .mi/CONTEXT.md scaffolds, generates 4 hook scripts, updates .claude/settings.json |

---

## Hook Generation (mi.ts → generateHooks)

`mi_setup` installs 4 bash scripts in `.claude/hooks/` and registers them in `.claude/settings.json`:

| Hook | Event | Matcher | What it does |
|------|-------|---------|-------------|
| `mi-session-start.sh` | SessionStart | — | Lists .mi files, injects additionalContext |
| `mi-read-context.sh` | PreToolUse | Read | Walks up from file dir to find .mi/, reminds agent |
| `mi-doc-reminder.sh` | PostToolUse | Edit\|Write | Walks up from file dir to find .mi/, reminds to update |
| `mi-stop-check.sh` | Stop | — | `find -newer` to detect stale .mi files + lists changed source files, emits MANDATORY instruction for agent to read and update affected .mi docs (skipping unrelated ones) |

**Settings merge:** `generateHooks` reads existing `.claude/settings.json`, appends hooks only if not already present (checks command string), writes back. Does not clobber existing hooks.

---

## Key Decisions

- **File overlap detection** uses prefix matching (`f.startsWith(of + '/')`) — works for directories and individual files.
- **Hunk overlap** in merge.ts parses `@@ -start,count @@` from git diff output, checks if any ranges intersect.
- **Session expiry** at 3x estimated_duration — generous buffer so sessions don't expire mid-work.
- **mi_setup candidate selection** — directories with 3+ source files OR 1+ source files with subdirectories. Max depth 3. Skips node_modules, dist, .git, etc.
- **Hook scripts use `jq`** for JSON output — requires jq on the system (standard on most dev machines).
- **No .mi gitignore by default** — teams can choose to track .mi files (shared context) or gitignore them (personal context).

---

## Distribution

- npm package: `mcp-git-coord`
- `bin.mcp-git-coord` → `dist/index.js`
- `files` array: dist/, assets/, llms-full.txt, README.md
- `llms-full.txt` — plain-text install instructions for AI tools to self-install

---

## What's NOT in this project

- No Claude Code skills directory (no `/mi:setup-project` slash command yet — tool is invoked directly as `mi_setup`)
- No WebSocket or HTTP transport — stdio only
- No persistence for .mi metadata — staleness is computed on-the-fly from git log
- No automatic .mi content generation via LLM — scaffolds are file listings + git history, humans/agents fill in architecture
