import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'fs';
import { join } from 'path';
import { randomBytes } from 'crypto';

export interface Session {
  session_id: string;
  agent: string;
  intent: string;
  files: string[];
  scope?: string;
  started_at: string;
  estimated_duration?: string;
  completed?: boolean;
  summary?: string;
  files_changed?: string[];
}

export interface CoordState {
  sessions: Session[];
}

const STATE_DIR = '.git-coord';
const STATE_FILE = 'state.json';

function getStatePath(): string {
  // Walk up to find .git root, place state there
  let dir = process.cwd();
  while (dir !== '/') {
    if (existsSync(join(dir, '.git'))) {
      return join(dir, STATE_DIR, STATE_FILE);
    }
    dir = join(dir, '..');
  }
  // Fallback to cwd
  return join(process.cwd(), STATE_DIR, STATE_FILE);
}

function readState(): CoordState {
  const path = getStatePath();
  try {
    const data = readFileSync(path, 'utf-8');
    return JSON.parse(data);
  } catch {
    return { sessions: [] };
  }
}

function writeState(state: CoordState): void {
  const path = getStatePath();
  const dir = join(path, '..');
  if (!existsSync(dir)) {
    mkdirSync(dir, { recursive: true });
  }
  writeFileSync(path, JSON.stringify(state, null, 2));
}

function generateId(): string {
  return randomBytes(6).toString('hex');
}

function isExpired(session: Session): boolean {
  if (session.completed) return true;
  if (!session.estimated_duration) return false;

  const started = new Date(session.started_at).getTime();
  const durationMs = parseDuration(session.estimated_duration);
  // Expire at 3x estimated duration (generous buffer)
  return Date.now() > started + durationMs * 3;
}

function parseDuration(d: string): number {
  const match = d.match(/^(\d+)(m|h|min|hr|hour)$/i);
  if (!match) return 60 * 60 * 1000; // default 1h
  const num = parseInt(match[1]);
  const unit = match[2].toLowerCase();
  if (unit === 'h' || unit === 'hr' || unit === 'hour') return num * 60 * 60 * 1000;
  return num * 60 * 1000;
}

function findOverlaps(session: Session, others: Session[]): Session[] {
  return others.filter(other => {
    if (other.completed || other.session_id === session.session_id) return false;

    // Check file overlap
    const fileOverlap = session.files.some(f =>
      other.files.some(of => f === of || f.startsWith(of + '/') || of.startsWith(f + '/'))
    );
    if (fileOverlap) return true;

    // Check scope overlap
    if (session.scope && other.scope && session.scope === other.scope) return true;

    return false;
  });
}

export function register(
  agent: string,
  intent: string,
  files: string[],
  scope?: string,
  estimated_duration?: string,
): { session_id: string; conflicts: Session[] } {
  const state = readState();

  // Clean expired sessions
  state.sessions = state.sessions.filter(s => !isExpired(s));

  const session: Session = {
    session_id: generateId(),
    agent,
    intent,
    files,
    scope,
    started_at: new Date().toISOString(),
    estimated_duration,
  };

  const conflicts = findOverlaps(session, state.sessions);

  state.sessions.push(session);
  writeState(state);

  return { session_id: session.session_id, conflicts };
}

export function check(files: string[], scope?: string): Session[] {
  const state = readState();
  state.sessions = state.sessions.filter(s => !isExpired(s));
  writeState(state);

  return state.sessions.filter(s => {
    if (s.completed) return false;

    const fileOverlap = files.some(f =>
      s.files.some(sf => f === sf || f.startsWith(sf + '/') || sf.startsWith(f + '/'))
    );
    if (fileOverlap) return true;

    if (scope && s.scope && scope === s.scope) return true;

    return false;
  });
}

export function active(): Session[] {
  const state = readState();
  state.sessions = state.sessions.filter(s => !isExpired(s));
  writeState(state);
  return state.sessions.filter(s => !s.completed);
}

export function complete(
  session_id: string,
  summary?: string,
  files_changed?: string[],
): boolean {
  const state = readState();
  const session = state.sessions.find(s => s.session_id === session_id);
  if (!session) return false;

  session.completed = true;
  session.summary = summary;
  session.files_changed = files_changed;
  writeState(state);
  return true;
}
