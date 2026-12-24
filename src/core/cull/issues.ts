// Culling in the gallery: the problems the check found in a clip, the ones that
// count (lasting about a second or more in all), and the totals the Filters panel shows. The checks are hints:
// nothing here marks or changes a clip. Pure; tested.
import type { CullInfo, CullIssue, CullIssueKind } from '../../shared/types.js';
import { cullStatus } from './parts.js';

/** The problems in the order they are listed, with their names. */
export const ISSUES: Array<[CullIssueKind, string]> = [
  ['blur', 'Blurry'], ['shaky', 'Shaky'], ['dark', 'Too dark'], ['bright', 'Blown out'], ['black', 'Black'], ['frozen', 'Frozen'],
];
export const issueName = (k: CullIssueKind): string => ISSUES.find(([id]) => id === k)?.[1] ?? k;

/** A problem counts for a clip when it lasts this long in all (s). */
export const MIN_ISSUE_S = 1;

export interface ClipIssue { kind: CullIssueKind; seconds: number; spans: CullIssue[] }

/** The problems that count in a checked clip, in list order (none when not checked). */
export function clipIssues(info: CullInfo | undefined): ClipIssue[] {
  const found = info?.scan?.issues ?? [];
  return ISSUES.flatMap(([kind]) => {
    const spans = found.filter((x) => x.kind === kind);
    const seconds = spans.reduce((a, x) => a + Math.max(0, x.to - x.from), 0);
    return spans.length && seconds >= MIN_ISSUE_S - 1e-6 ? [{ kind, seconds, spans }] : [];
  });
}

export interface CullCounts {
  total: number; keep: number; reject: number; none: number; checked: number;
  issues: Record<CullIssueKind, number>;
}

/** The totals for some videos: marks, how many are checked, and how many have each problem. */
export function cullCounts(infos: ReadonlyArray<CullInfo | undefined>): CullCounts {
  const issues = Object.fromEntries(ISSUES.map(([k]) => [k, 0])) as Record<CullIssueKind, number>;
  const c: CullCounts = { total: infos.length, keep: 0, reject: 0, none: 0, checked: 0, issues };
  for (const info of infos) {
    const st = cullStatus(info);
    if (st === 'keep') c.keep++; else if (st === 'reject') c.reject++; else c.none++;
    if (info?.scan) c.checked++;
    for (const i of clipIssues(info)) issues[i.kind]++;
  }
  return c;
}

/** Does a clip have any of `kinds` (counting as clipIssues does)? */
export const hasIssue = (info: CullInfo | undefined, kinds: readonly CullIssueKind[]): boolean =>
  clipIssues(info).some((i) => kinds.includes(i.kind));
