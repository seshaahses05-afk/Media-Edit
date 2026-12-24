// The recent Media Edit projects, kept here so menus can show them at once; read again after every open or save.
import { api } from '../api.js';

export interface RecentProject { path: string; name: string; exists: boolean }

let list: RecentProject[] = [];

export function recentProjects(): readonly RecentProject[] { return list; }

export async function refreshRecent(): Promise<readonly RecentProject[]> {
  list = await api.projectRecent().catch(() => list);
  return list;
}
