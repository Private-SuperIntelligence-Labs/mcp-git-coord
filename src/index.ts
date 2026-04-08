#!/usr/bin/env node

import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';
import { register, check, active, complete } from './state.js';
import { analyzeConflicts, resolveConflict } from './merge.js';
import { scanMiFiles, checkMiStatus, setupProject } from './mi.js';

const server = new McpServer({
  name: 'git-coord',
  version: '0.2.0',
});

// --- coord_register ---
server.tool(
  'coord_register',
  'Register your intent before starting work. Returns any conflicts with other active sessions.',
  {
    agent: z.string().describe('Identifier for this agent/developer (e.g. "claude-pj", "cursor-alex")'),
    intent: z.string().describe('What you plan to do (e.g. "Refactoring auth middleware")'),
    files: z.array(z.string()).describe('Files or directories you plan to modify'),
    scope: z.string().optional().describe('Logical scope (e.g. "auth", "billing", "onboarding")'),
    estimated_duration: z.string().optional().describe('How long you expect this to take (e.g. "30m", "2h")'),
  },
  async ({ agent, intent, files, scope, estimated_duration }) => {
    const result = register(agent, intent, files, scope, estimated_duration);

    let text = `Registered session ${result.session_id}.\n`;
    if (result.conflicts.length === 0) {
      text += 'No conflicts detected. Proceed.';
    } else {
      text += `\n⚠️ ${result.conflicts.length} conflict(s) detected:\n`;
      for (const c of result.conflicts) {
        const overlap = c.files.filter(f => files.some(mf => f === mf || f.startsWith(mf + '/') || mf.startsWith(f + '/')));
        text += `\n  Agent: ${c.agent}\n`;
        text += `  Intent: ${c.intent}\n`;
        text += `  Overlapping files: ${overlap.join(', ')}\n`;
        text += `  Started: ${c.started_at}\n`;
      }
      text += '\nConsider using coord_plan to find a non-overlapping approach, or ask the user.';
    }

    return { content: [{ type: 'text' as const, text }] };
  },
);

// --- coord_check ---
server.tool(
  'coord_check',
  'Check if specific files or scopes have active work by other agents.',
  {
    files: z.array(z.string()).optional().describe('Files or directories to check'),
    scope: z.string().optional().describe('Logical scope to check'),
  },
  async ({ files, scope }) => {
    const sessions = check(files || [], scope);

    let text: string;
    if (sessions.length === 0) {
      text = 'No active sessions on these files/scopes.';
    } else {
      text = `${sessions.length} active session(s):\n`;
      for (const s of sessions) {
        text += `\n  Session: ${s.session_id}\n`;
        text += `  Agent: ${s.agent}\n`;
        text += `  Intent: ${s.intent}\n`;
        text += `  Files: ${s.files.join(', ')}\n`;
        text += `  Started: ${s.started_at}\n`;
      }
    }

    return { content: [{ type: 'text' as const, text }] };
  },
);

// --- coord_active ---
server.tool(
  'coord_active',
  'List all active sessions in the repo.',
  {},
  async () => {
    const sessions = active();

    let text: string;
    if (sessions.length === 0) {
      text = 'No active sessions.';
    } else {
      text = `${sessions.length} active session(s):\n`;
      for (const s of sessions) {
        text += `\n  Session: ${s.session_id} (${s.agent})\n`;
        text += `  Intent: ${s.intent}\n`;
        text += `  Files: ${s.files.join(', ')}\n`;
        text += `  Scope: ${s.scope || '—'}\n`;
        text += `  Started: ${s.started_at}\n`;
      }
    }

    return { content: [{ type: 'text' as const, text }] };
  },
);

// --- coord_complete ---
server.tool(
  'coord_complete',
  'Mark your session as done.',
  {
    session_id: z.string().describe('Your session ID from coord_register'),
    summary: z.string().optional().describe('Brief summary of what was done'),
    files_changed: z.array(z.string()).optional().describe('Actual files that were modified'),
  },
  async ({ session_id, summary, files_changed }) => {
    const ok = complete(session_id, summary, files_changed);
    const text = ok
      ? `Session ${session_id} marked complete.`
      : `Session ${session_id} not found.`;

    return { content: [{ type: 'text' as const, text }] };
  },
);

// --- coord_plan ---
server.tool(
  'coord_plan',
  'Given a conflict, suggest how to work around it without overlapping.',
  {
    my_intent: z.string().describe('What you want to do'),
    my_files: z.array(z.string()).describe('Files you want to modify'),
    conflict_intent: z.string().describe('What the other agent is doing'),
    conflict_files: z.array(z.string()).describe('Files the other agent is modifying'),
  },
  async ({ my_intent, my_files, conflict_intent, conflict_files }) => {
    const overlapping = my_files.filter(f =>
      conflict_files.some(cf => f === cf || f.startsWith(cf + '/') || cf.startsWith(f + '/'))
    );
    const safe = my_files.filter(f => !overlapping.includes(f));

    let text = `Conflict analysis:\n`;
    text += `  Your intent: ${my_intent}\n`;
    text += `  Their intent: ${conflict_intent}\n`;
    text += `  Overlapping files: ${overlapping.join(', ')}\n`;
    text += `  Safe files (no overlap): ${safe.join(', ') || 'none'}\n\n`;

    if (safe.length > 0 && overlapping.length < my_files.length) {
      text += `Suggestion: Start with the non-overlapping files (${safe.join(', ')}). `;
      text += `Defer changes to ${overlapping.join(', ')} until the other session completes. `;
      text += `Use coord_check to poll for completion.`;
    } else {
      text += `All target files overlap. Options:\n`;
      text += `  1. Wait for the other session to complete (check with coord_active)\n`;
      text += `  2. Coordinate with the other developer to split the work\n`;
      text += `  3. Proceed anyway and resolve conflicts at merge time\n\n`;
      text += `Ask the user which approach they prefer.`;
    }

    return { content: [{ type: 'text' as const, text }] };
  },
);

// --- coord_merge_check ---
server.tool(
  'coord_merge_check',
  'Before merging, analyze conflicts with the target branch. Returns human-readable summaries using team context from coordination sessions. ALWAYS call this before merging — never resolve conflicts blindly.',
  {
    target_branch: z.string().describe('Branch to merge into (e.g. "dev", "main", "origin/dev")'),
  },
  async ({ target_branch }) => {
    const analysis = analyzeConflicts(target_branch);

    let text = `Merge analysis: current branch → ${analysis.target_branch}\n\n`;

    if (!analysis.has_conflicts) {
      text += `No conflicts. ${analysis.clean_files.length} file(s) changed, all merge cleanly.\n`;
      text += `\n${analysis.team_context}`;
      return { content: [{ type: 'text' as const, text }] };
    }

    text += `${analysis.team_context}\n\n`;
    text += `--- CONFLICTS (${analysis.conflicting_files.length}) ---\n`;

    for (let i = 0; i < analysis.conflicting_files.length; i++) {
      const c = analysis.conflicting_files[i];
      text += `\n[${i + 1}] ${c.file}\n`;
      text += `    Ours:   ${c.ours_preview}\n`;
      text += `    Theirs: ${c.theirs_preview}\n`;
      text += `    Why:    ${c.context}\n`;
    }

    if (analysis.clean_files.length > 0) {
      text += `\n--- CLEAN (${analysis.clean_files.length}) ---\n`;
      text += analysis.clean_files.map(f => `  ${f}`).join('\n');
    }

    text += '\n\nAsk the user: resolve all automatically, or walk through each conflict interactively?';
    text += '\nUse coord_merge_resolve for each conflict. Do NOT resolve conflicts without user approval.';

    return { content: [{ type: 'text' as const, text }] };
  },
);

// --- coord_merge_resolve ---
server.tool(
  'coord_merge_resolve',
  'Resolve a single merge conflict. Present the TL;DR to the user first and let them choose: keep ours, accept theirs, or provide custom resolution.',
  {
    file: z.string().describe('The conflicting file path'),
    strategy: z.enum(['ours', 'theirs', 'manual']).describe('"ours" = keep our version, "theirs" = accept their version, "manual" = apply custom content'),
    manual_content: z.string().optional().describe('Custom file content (only for strategy "manual")'),
  },
  async ({ file, strategy, manual_content }) => {
    const result = resolveConflict(file, strategy, manual_content);

    return {
      content: [{
        type: 'text' as const,
        text: result.ok ? result.message : `Error: ${result.message}`,
      }],
    };
  },
);

// --- mi_scan ---
server.tool(
  'mi_scan',
  'List all .mi context files in the project. Shows which directories have context docs, their size, and last modified time.',
  {},
  async () => {
    const result = scanMiFiles();

    let text: string;
    if (result.files.length === 0) {
      text = 'No .mi context files found in this project.\n\nUse mi_setup to create them — this scans your codebase and generates context scaffolds that save tokens by preventing redundant exploration.';
    } else {
      text = `${result.files.length} .mi context file(s) across ${result.directories.length} directory(ies):\n`;
      for (const f of result.files) {
        text += `\n  ${f.path} (${f.sizeLines} lines, updated ${f.lastModified.split('T')[0]})`;
      }
      text += '\n\nRead the relevant ones before working in those directories.';
    }

    return { content: [{ type: 'text' as const, text }] };
  },
);

// --- mi_status ---
server.tool(
  'mi_status',
  'Check which .mi context files might be stale — source files changed but context docs not updated.',
  {},
  async () => {
    const entries = checkMiStatus();

    if (entries.length === 0) {
      return { content: [{ type: 'text' as const, text: 'No .mi context files found. Use mi_setup to create them.' }] };
    }

    let text = 'Context file status:\n';
    let staleCount = 0;

    for (const e of entries) {
      if (e.staleReason) {
        staleCount++;
        text += `\n  ⚠️  ${e.miFile}\n      ${e.staleReason}\n`;
      } else {
        text += `\n  ✓  ${e.miFile} — up to date\n`;
      }
    }

    if (staleCount > 0) {
      text += `\n${staleCount} file(s) may need updating. Read the stale ones, check if your changes affect what they document, and update accordingly.`;
    } else {
      text += '\nAll context files are up to date.';
    }

    return { content: [{ type: 'text' as const, text }] };
  },
);

// --- mi_setup ---
server.tool(
  'mi_setup',
  'Set up .mi context files for the project. Scans the codebase, creates .mi/ directories with scaffold context docs in each meaningful subdirectory, and installs Claude Code hooks for automatic context reminders. Run this once when onboarding a project.',
  {
    path: z.string().optional().describe('Project root path (defaults to git root)'),
  },
  async ({ path }) => {
    const result = setupProject(path);

    let text = '';

    if (result.created.length > 0) {
      text += `Created ${result.created.length} context file(s):\n`;
      for (const f of result.created) {
        text += `  + ${f}\n`;
      }
    }

    if (result.skipped.length > 0) {
      text += `\nSkipped ${result.skipped.length} directory(ies) (already have .mi/):\n`;
      for (const s of result.skipped) {
        text += `  · ${s}\n`;
      }
    }

    if (result.hooks.length > 0) {
      text += `\nInstalled ${result.hooks.length} hook(s):\n`;
      for (const h of result.hooks) {
        text += `  + ${h}\n`;
      }
    }

    text += '\nNext steps:\n';
    text += '1. Review each generated CONTEXT.md and fill in the _TODO_ sections\n';
    text += '2. Delete context files for directories that don\'t need them\n';
    text += '3. The hooks will remind you to read and update .mi docs automatically\n';

    if (result.created.length === 0 && result.skipped.length === 0) {
      text = 'No directories found that need .mi context files. The project may be too small, or all directories already have them.';
    }

    return { content: [{ type: 'text' as const, text }] };
  },
);

// Start
async function main() {
  const transport = new StdioServerTransport();
  await server.connect(transport);
}

main().catch(console.error);
