#!/usr/bin/env node

import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';
import { register, check, active, complete } from './state.js';

const server = new McpServer({
  name: 'git-coord',
  version: '0.1.0',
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

// Start
async function main() {
  const transport = new StdioServerTransport();
  await server.connect(transport);
}

main().catch(console.error);
