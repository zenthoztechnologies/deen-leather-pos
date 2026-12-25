import { api, apiFile } from './auth';

/* The owner's files in Google Drive. All calls need the internet and the owner's sign-in. */

export interface DriveItem {
  id: string;
  name: string;
  type: string;
  size: number | null;
  modified: string | null;
  folder: boolean;
  /** Made by the system: cannot be renamed, moved or deleted. */
  system: boolean;
  /** Backups and product photos: look, but don't change. */
  managed: boolean;
}
export interface DriveList {
  folder: string | null;
  managed: boolean;
  next: string | null;
  items: DriveItem[];
}

const post = (path: string, body: unknown) =>
  api(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

/** One folder (the main one without an id), or everything with "find" in its name. */
export const listDrive = (at: { folder?: string | null; find?: string; page?: string | null }) => {
  const params = new URLSearchParams();
  for (const [k, v] of Object.entries(at)) if (v) params.set(k, v);
  return api<DriveList>(`/api/drive?${params}`);
};
export const driveSpace = () => api<{ used: number; limit: number | null }>('/api/drive/space');
export const createFolder = (name: string, parent: string | null) => post('/api/drive/folder', { name, parent });
export const renameItem = (id: string, name: string) => post('/api/drive/change', { id, name });
export const moveItem = (id: string, parent: string | null) => post('/api/drive/change', { id, parent });
export const deleteItem = (id: string) => post('/api/drive/delete', { id });
export const openItem = (id: string) => apiFile(`/api/drive/file?id=${id}`);

export const MAX_UPLOAD = 25_000_000;
export const uploadTo = (file: File, parent: string | null) =>
  api(`/api/drive/upload?${new URLSearchParams({ name: file.name, ...(parent && { parent }) })}`, {
    method: 'POST',
    body: file,
    signal: AbortSignal.timeout(300_000),
  });

export const fileSize = (bytes: number) => {
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  const i = bytes < 1 ? 0 : Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)));
  const n = bytes / 1024 ** i;
  return `${n < 10 && i > 0 ? n.toFixed(1).replace(/\.0$/, '') : Math.round(n)} ${units[i]}`;
};
