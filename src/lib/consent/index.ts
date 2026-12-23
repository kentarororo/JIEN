export const NOTICE_VERSION = 1;

export type Decision = {
  owner: string;
  version: number;
  sync: boolean;
  ai: boolean;
  time: string;
  revision: string;
  previous: string | null;
  pending: boolean;
  conflict: boolean;
};

export function parseDecision(raw: string | null, owner: string): Decision | null {
  if (!raw || !owner) return null;
  try {
    const value = JSON.parse(raw);
    return value?.owner === owner && value.version === NOTICE_VERSION
      && typeof value.sync === 'boolean' && typeof value.ai === 'boolean'
      && (!value.ai || value.sync)
      && typeof value.pending === 'boolean' && typeof value.conflict === 'boolean'
      && typeof value.time === 'string' && new Date(value.time).toISOString() === value.time
      && typeof value.revision === 'string' && value.revision.length === 36
      && (value.previous === null || typeof value.previous === 'string')
      ? value : null;
  } catch {
    return null;
  }
}

export function permitsSync(choice: Decision | null): choice is Decision & { sync: true } {
  return Boolean(choice?.sync && !choice.pending && !choice.conflict);
}

export function choiceStatus(choice: Decision | null) {
  if (!choice || choice.conflict) return 'Sync and AI off · Review choices';
  if (choice.pending) return 'Sync and AI paused · Update pending';
  if (!choice.sync) return 'On this device · AI off';
  return choice.ai ? 'Sync and AI allowed' : 'Sync allowed · AI off';
}
