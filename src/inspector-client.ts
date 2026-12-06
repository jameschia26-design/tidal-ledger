export const inspectorOrigin = 'http://127.0.0.1:8765';
export function isInspectorOrigin(origin: string) { return origin === inspectorOrigin; }

export async function inspectBackup(file: File) {
  if (!isInspectorOrigin(window.location.origin)) throw new Error('Open the local inspector at http://127.0.0.1:8765 before selecting a backup.');
  if (file.size > 100 * 1024 * 1024) throw new Error('Backup exceeds 100 MiB upload limit.');
  const response = await fetch('/inspect', { method: 'POST', headers: { 'Content-Type': 'application/octet-stream' }, body: file });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || 'Inspection failed');
  return data;
}
