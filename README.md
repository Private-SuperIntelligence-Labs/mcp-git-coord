# mcp-git-coord

Stop AI agents from stepping on each other.

## Who this is for

Teams where multiple developers use AI coding tools (Claude Code, Cursor, Codex) on the same repo at the same time.

## What it does

Detects overlapping work **before** code is written, not at merge time.

When Developer A's agent starts modifying `src/auth/middleware.ts`, Developer B's agent knows — and either works around it or asks the human.

## How it works

`mcp-git-coord` is an MCP server. Every MCP-compatible AI coding tool can connect to it.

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

Shared state lives in `.git-coord/state.json` in the repo root (gitignored). No infrastructure needed.

## Setup

### Install

```bash
npm install -g mcp-git-coord
```

### Claude Code

Add to `.claude/settings.json`:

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

### Cursor

Add to MCP configuration:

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

### Tell agents to use it

Add to your project's `CLAUDE.md` (or equivalent):

```markdown
## Coordination

Before starting work, always:
1. Call `coord_register` with your intent and the files you plan to modify
2. If conflicts are returned, call `coord_plan` to find a non-overlapping approach
3. If no plan is possible, ask the user before proceeding
4. When done, call `coord_complete` with a summary
```

## Tools

| Tool | What it does |
|------|-------------|
| `coord_register` | Register intent + files. Returns conflicts immediately. |
| `coord_check` | Check if files or scopes have active work. |
| `coord_active` | List all active sessions in the repo. |
| `coord_complete` | Mark session as done. |
| `coord_plan` | Given a conflict, suggest a non-overlapping approach. |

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

Open sourced by [Mitosis Labs](https://mitosislabs.ai) — the operating system for autonomous AI agents.
