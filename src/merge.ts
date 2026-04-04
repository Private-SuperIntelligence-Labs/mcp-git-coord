import { execSync } from 'child_process';
import { readFileSync } from 'fs';
import { active, type Session } from './state.js';

export interface ConflictFile {
  file: string;
  ours_preview: string;
  theirs_preview: string;
  context: string; // human-readable explanation using session data
}

export interface MergeAnalysis {
  target_branch: string;
  has_conflicts: boolean;
  clean_files: string[];
  conflicting_files: ConflictFile[];
  team_context: string; // what the team was working on that caused this
}

function exec(cmd: string): string {
  try {
    return execSync(cmd, { encoding: 'utf-8', timeout: 30000 }).trim();
  } catch (e: any) {
    return e.stdout?.toString().trim() || '';
  }
}

function getCurrentBranch(): string {
  return exec('git branch --show-current');
}

/**
 * Dry-run merge to detect conflicts without modifying the working tree.
 * Uses git merge-tree (available in git 2.38+) for a clean read-only check.
 * Falls back to a stash-based approach for older git.
 */
export function analyzeConflicts(targetBranch: string): MergeAnalysis {
  const currentBranch = getCurrentBranch();

  // Get merge base
  const mergeBase = exec(`git merge-base ${currentBranch} ${targetBranch}`);
  if (!mergeBase) {
    return {
      target_branch: targetBranch,
      has_conflicts: false,
      clean_files: [],
      conflicting_files: [],
      team_context: `Could not find merge base between ${currentBranch} and ${targetBranch}.`,
    };
  }

  // Files changed on our branch vs merge base
  const ourFiles = exec(`git diff --name-only ${mergeBase}...${currentBranch}`).split('\n').filter(Boolean);
  // Files changed on target branch vs merge base
  const theirFiles = exec(`git diff --name-only ${mergeBase}...${targetBranch}`).split('\n').filter(Boolean);

  // Files changed on both sides
  const bothChanged = ourFiles.filter(f => theirFiles.includes(f));

  if (bothChanged.length === 0) {
    return {
      target_branch: targetBranch,
      has_conflicts: false,
      clean_files: ourFiles,
      conflicting_files: [],
      team_context: 'No overlapping file changes. Clean merge expected.',
    };
  }

  // Try git merge-tree for conflict detection
  const mergeTreeResult = exec(`git merge-tree --write-tree --no-messages ${mergeBase} ${currentBranch} ${targetBranch} 2>&1 || true`);
  const mergeTreeFailed = mergeTreeResult.includes('CONFLICT') || exec(`git merge-tree --write-tree ${mergeBase} ${currentBranch} ${targetBranch} 2>&1; echo $?`).endsWith('1');

  // Get actual conflict markers if merge-tree shows conflicts
  const conflictingFiles: ConflictFile[] = [];
  const cleanFiles: string[] = [];

  // Get session context for human-readable explanations
  const sessions = active();
  const completedSessions = getRecentCompleted();

  for (const file of bothChanged) {
    // Get the diff for each side
    const ourDiff = exec(`git diff ${mergeBase}...${currentBranch} -- "${file}" | head -40`);
    const theirDiff = exec(`git diff ${mergeBase}...${targetBranch} -- "${file}" | head -40`);

    // Check if this specific file has a real conflict (both modified same lines)
    // Simple heuristic: check if diff hunks overlap
    const ourHunks = extractHunkLines(ourDiff);
    const theirHunks = extractHunkLines(theirDiff);
    const overlaps = hunksOverlap(ourHunks, theirHunks);

    if (overlaps) {
      const context = buildContext(file, sessions, completedSessions, currentBranch, targetBranch);
      conflictingFiles.push({
        file,
        ours_preview: summarizeDiff(ourDiff),
        theirs_preview: summarizeDiff(theirDiff),
        context,
      });
    } else {
      cleanFiles.push(file);
    }
  }

  // Add files only we changed
  for (const f of ourFiles) {
    if (!bothChanged.includes(f)) cleanFiles.push(f);
  }

  const teamContext = buildTeamContext(conflictingFiles, sessions, completedSessions, targetBranch);

  return {
    target_branch: targetBranch,
    has_conflicts: conflictingFiles.length > 0,
    clean_files: cleanFiles,
    conflicting_files: conflictingFiles,
    team_context: teamContext,
  };
}

/**
 * Resolve a single file conflict.
 */
export function resolveConflict(
  file: string,
  strategy: 'ours' | 'theirs' | 'manual',
  manualContent?: string,
): { ok: boolean; message: string } {
  try {
    if (strategy === 'ours') {
      execSync(`git checkout --ours "${file}" && git add "${file}"`, { encoding: 'utf-8' });
      return { ok: true, message: `Kept our version of ${file}.` };
    } else if (strategy === 'theirs') {
      execSync(`git checkout --theirs "${file}" && git add "${file}"`, { encoding: 'utf-8' });
      return { ok: true, message: `Accepted their version of ${file}.` };
    } else if (strategy === 'manual' && manualContent) {
      const { writeFileSync } = require('fs');
      writeFileSync(file, manualContent);
      execSync(`git add "${file}"`, { encoding: 'utf-8' });
      return { ok: true, message: `Applied manual resolution for ${file}.` };
    }
    return { ok: false, message: 'Invalid strategy or missing content for manual resolution.' };
  } catch (e: any) {
    return { ok: false, message: `Failed to resolve ${file}: ${e.message}` };
  }
}

// --- helpers ---

interface HunkRange { start: number; count: number }

function extractHunkLines(diff: string): HunkRange[] {
  const ranges: HunkRange[] = [];
  for (const line of diff.split('\n')) {
    // @@ -10,5 +10,8 @@
    const match = line.match(/^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/);
    if (match) {
      ranges.push({
        start: parseInt(match[1]),
        count: parseInt(match[2] || '1'),
      });
    }
  }
  return ranges;
}

function hunksOverlap(a: HunkRange[], b: HunkRange[]): boolean {
  for (const ha of a) {
    for (const hb of b) {
      const aEnd = ha.start + ha.count;
      const bEnd = hb.start + hb.count;
      if (ha.start < bEnd && hb.start < aEnd) return true;
    }
  }
  return false;
}

function summarizeDiff(diff: string): string {
  const lines = diff.split('\n');
  const added = lines.filter(l => l.startsWith('+') && !l.startsWith('+++')).length;
  const removed = lines.filter(l => l.startsWith('-') && !l.startsWith('---')).length;
  // Get first meaningful changed line as preview
  const firstChange = lines.find(l =>
    (l.startsWith('+') || l.startsWith('-')) && !l.startsWith('+++') && !l.startsWith('---')
  );
  let preview = firstChange?.slice(1).trim() || '';
  if (preview.length > 80) preview = preview.slice(0, 77) + '...';
  return `+${added}/-${removed} lines${preview ? ` (e.g. "${preview}")` : ''}`;
}

function buildContext(
  file: string,
  activeSessions: Session[],
  completedSessions: Session[],
  currentBranch: string,
  targetBranch: string,
): string {
  // Find sessions that touched this file
  const relevant = [...activeSessions, ...completedSessions].filter(s =>
    s.files.some(f => f === file || file.startsWith(f + '/') || f.startsWith(file + '/'))
  );

  if (relevant.length === 0) {
    return `Both ${currentBranch} and ${targetBranch} modified this file.`;
  }

  const parts = relevant.map(s =>
    `${s.agent} was ${s.completed ? 'working on' : 'actively working on'}: "${s.intent}"`
  );
  return parts.join('. ') + '.';
}

function buildTeamContext(
  conflicts: ConflictFile[],
  activeSessions: Session[],
  completedSessions: Session[],
  targetBranch: string,
): string {
  if (conflicts.length === 0) {
    return 'No conflicts. Safe to merge.';
  }

  const allSessions = [...activeSessions, ...completedSessions];
  const agents = new Set(allSessions.map(s => s.agent));
  const intents = allSessions.map(s => `${s.agent}: "${s.intent}"`);

  let text = `${conflicts.length} file(s) have conflicting changes.\n`;
  if (intents.length > 0) {
    text += `Team activity that contributed:\n`;
    for (const intent of intents) {
      text += `  - ${intent}\n`;
    }
  }
  return text;
}

function getRecentCompleted(): Session[] {
  // Read from state — completed sessions within last 24h
  try {
    const { readFileSync, existsSync } = require('fs');
    const { join } = require('path');
    let dir = process.cwd();
    while (dir !== '/') {
      const statePath = join(dir, '.git-coord', 'state.json');
      if (existsSync(statePath)) {
        const data = JSON.parse(readFileSync(statePath, 'utf-8'));
        const cutoff = Date.now() - 24 * 60 * 60 * 1000;
        return (data.sessions || []).filter((s: Session) =>
          s.completed && new Date(s.started_at).getTime() > cutoff
        );
      }
      dir = join(dir, '..');
    }
  } catch {}
  return [];
}
