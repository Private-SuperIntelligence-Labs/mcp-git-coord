# mcp-git-coord

[![npm](https://img.shields.io/npm/v/mcp-git-coord)](https://www.npmjs.com/package/mcp-git-coord)

Stop AI agents from stepping on each other — and from blindly destroying each other's work during merges.

## Who this is for

Teams where multiple developers use AI coding tools (Claude Code, Cursor, Codex) on the same repo at the same time.

## What it does

Two things:

1. **Prevents overlap** — detects conflicting work *before* code is written, not at merge time.
2. **Safe merge resolution** — when conflicts exist, walks the human through each one with context about *why* it happened and *who* caused it. Never resolves conflicts without approval.

## Install

```bash
npm install -g mcp-git-coord
```

Or paste this into Claude Code, Cursor, or any AI coding tool and it will set itself up:

```
Install mcp-git-coord by following the instructions at https://raw.githubusercontent.com/OperatingSystem-1/mcp-git-coord/main/llms-full.txt
```

<details>
<summary>Manual setup</summary>

Add to your MCP server config (`.claude/settings.json` for Claude Code, `.cursor/mcp.json` for Cursor):

```json
{
  "mcpServers": {
    "git-coord": {
      "command": "npx",
      "args": ["-y", "mcp-git-coord"]
    }
  }
}
```

Add to your project's `CLAUDE.md` (or `.cursorrules`):

```markdown
## Coordination

Before starting work, always:
1. Call `coord_register` with your intent and the files you plan to modify
2. If conflicts are returned, call `coord_plan` to find a non-overlapping approach
3. If no plan is possible, ask the user before proceeding
4. When done, call `coord_complete` with a summary

Before merging, always:
1. Call `coord_merge_check` with the target branch
2. If conflicts exist, present each one to the user with the TL;DR
3. Do NOT resolve any conflict without explicit user approval
4. Use `coord_merge_resolve` for each file after the user decides
```

</details>

## How it works

`mcp-git-coord` is an MCP server. Every MCP-compatible AI coding tool can connect to it.

### Coordination

**1. Agent registers intent before starting work**

```
Agent → coord_register("Refactoring auth middleware", files: ["src/auth/middleware.ts"])
Server → "Registered. No conflicts."
```

**2. Another agent checks before touching the same files**

```
Agent → coord_register("Adding rate limiting to auth", files: ["src/auth/middleware.ts"])
Server → "⚠️ Conflict: cursor-alex is refactoring auth middleware in the same file."
```

**3. Agent plans around the conflict or asks the human**

```
Agent → coord_plan(my_intent, conflict)
Server → "Start with non-overlapping files. Defer auth/middleware.ts until their session completes."
```

**4. Agent marks work done when finished**

```
Agent → coord_complete(session_id, summary: "Added rate limiting to auth endpoints")
```

### Merge conflict resolution

**5. Before merging, agent checks for conflicts with full team context**

```
Agent → coord_merge_check(target_branch: "dev")
Server →
  "2 file(s) have conflicting changes.
   Team activity that contributed:
     - claude-pj: 'Refactoring auth middleware'
     - cursor-alex: 'Adding rate limiting to auth endpoints'

   [1] src/auth/middleware.ts
       Ours:   +15/-3 lines (e.g. "export function authMiddleware(config: AuthConfig)")
       Theirs: +8/-2 lines (e.g. "const rateLimiter = new RateLimiter(100)")
       Why:    cursor-alex was working on: 'Adding rate limiting to auth endpoints'

   Ask the user: resolve all automatically, or walk through each conflict interactively?"
```

**6. Human walks through each conflict**

The agent presents each conflict one at a time. For each file, the human sees:
- What we changed and why
- What they changed and why
- Which team member's work caused it

Then chooses:
- **Keep ours** — discard their changes to this file
- **Accept theirs** — discard our changes to this file
- **Custom** — provide a manual resolution

```
Agent → coord_merge_resolve(file: "src/auth/middleware.ts", strategy: "theirs")
Server → "Accepted their version of src/auth/middleware.ts."
```

No conflict is resolved without the human saying so.

## Tools

### Coordination

| Tool | What it does |
|------|-------------|
| `coord_register` | Register intent + files. Returns conflicts immediately. |
| `coord_check` | Check if files or scopes have active work. |
| `coord_active` | List all active sessions in the repo. |
| `coord_complete` | Mark session as done. |
| `coord_plan` | Given a conflict, suggest a non-overlapping approach. |

### Merge resolution

| Tool | What it does |
|------|-------------|
| `coord_merge_check` | Analyze conflicts with target branch. Returns human-readable summaries with team context. |
| `coord_merge_resolve` | Resolve a single conflict: keep ours, accept theirs, or apply custom content. |

## Why this matters

AI agents working in silos resolve merge conflicts by guessing. They delete code they don't understand, silently drop features other people built, and produce merges that compile but are wrong.

This server gives agents the context they need — *who* changed *what* and *why* — and puts the human in control of every resolution decision.

## Development

```bash
git clone https://github.com/OperatingSystem-1/mcp-git-coord
cd mcp-git-coord
npm install
npm run dev
```

## License

MIT

---

<a href="https://mitosislabs.ai">
  <img src="assets/mitosis-logo.svg" alt="Mitosis Labs" width="40" />
</a>

Open sourced by [Mitosis Labs](https://mitosislabs.ai) — autonomous AI agents that persist, reproduce, and evolve.
