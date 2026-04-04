# mcp-git-coord

An MCP server that coordinates multiple AI coding agents working on the same codebase.

## The problem

When multiple developers use AI coding tools (Claude Code, Cursor, Codex) on the same repo simultaneously, their agents have no awareness of each other. Two agents can spend 30 minutes making conflicting changes to the same files, only to discover the conflict at merge time.

## What this does

`mcp-git-coord` is an MCP server that gives AI agents shared awareness. When an agent starts working, it registers what it's doing. Before making changes, it checks if anyone else is touching the same area. If there's overlap, the agent can plan around it or ask the human.

### How it works

1. **Register intent** — Agent announces: "I'm modifying the auth middleware in `src/auth/`"
2. **Check conflicts** — Before editing, agent asks: "Is anyone else working on these files?"
3. **Coordinate** — If overlap detected: agent sees what the other is doing and adjusts, or flags to the human
4. **Complete** — Agent marks work as done, freeing the area for others

### The key insight

Conflict detection at commit time is too late. By then both agents have done the work. This system detects overlap at **intent time** — before code is written.

## Architecture

```
Developer A (Claude Code)     Developer B (Cursor)     Developer C (Codex)
        │                            │                         │
        └──── MCP Protocol ──────────┼─────── MCP Protocol ───┘
                                     │
                              ┌──────┴──────┐
                              │  mcp-git-   │
                              │  coord      │
                              │  server     │
                              └──────┬──────┘
                                     │
                              ┌──────┴──────┐
                              │  Shared     │
                              │  State      │
                              │  (file/db)  │
                              └─────────────┘
```

### State backends

- **File-based** (default): `.git-coord/state.json` in the repo root. Works for small teams, no infrastructure needed.
- **Redis**: For larger teams or cross-repo coordination. Set `COORD_BACKEND=redis` and `COORD_REDIS_URL`.

## MCP Tools

### `coord_register`
Register what you're about to work on.

```json
{
  "intent": "Refactoring auth middleware to support JWT refresh tokens",
  "files": ["src/auth/middleware.ts", "src/auth/jwt.ts", "src/auth/types.ts"],
  "scope": "auth",
  "estimated_duration": "30m"
}
```

Returns: `{ "session_id": "abc123", "conflicts": [] }` or `{ "session_id": "abc123", "conflicts": [{ "session_id": "def456", "agent": "cursor-alex", "intent": "...", "overlapping_files": [...] }] }`

### `coord_check`
Check if specific files or directories have active work.

```json
{
  "files": ["src/auth/middleware.ts"],
  "scope": "auth"
}
```

Returns active sessions touching those files/scopes.

### `coord_active`
List all active sessions in the repo.

Returns: all registered sessions with intent, files, agent, start time, estimated duration.

### `coord_complete`
Mark your session as done.

```json
{
  "session_id": "abc123",
  "summary": "Refactored auth middleware, added refresh token support",
  "files_changed": ["src/auth/middleware.ts", "src/auth/jwt.ts"]
}
```

### `coord_plan`
Given a conflict, get a suggested plan to work around it.

```json
{
  "my_intent": "Add rate limiting to auth endpoints",
  "conflict": { "session_id": "def456", "intent": "Refactoring auth middleware", "files": ["src/auth/middleware.ts"] }
}
```

Returns: suggested approach to avoid stepping on each other's work.

## Usage

### Claude Code

Add to your `.claude/settings.json`:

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

Add to your MCP configuration:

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

### CLAUDE.md integration

Add to your project's `CLAUDE.md`:

```markdown
## Coordination

Before starting work, always:
1. Call `coord_register` with your intent and the files you plan to modify
2. If conflicts are returned, call `coord_plan` to find a non-overlapping approach
3. If no plan is possible, ask the user before proceeding
4. When done, call `coord_complete` with a summary
```

## Install

```bash
npm install -g mcp-git-coord
# or
npx mcp-git-coord
```

## Development

```bash
git clone https://github.com/OperatingSystem-1/mcp-git-coord
cd mcp-git-coord
npm install
npm run dev
```

## License

MIT
