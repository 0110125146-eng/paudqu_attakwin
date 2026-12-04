import type {
  AcademicYear,
  ArchiveDoc,
  AuthStatusResponse,
  DocType,
  DriveConfig,
  DriveFileInfo,
  GuruProfile,
  ReviewStatus,
  UserRole,
} from '../types.ts';

async function parseJson<T>(res: Response): Promise<T> {
  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) {
    throw new Error(data.error || 'Terjadi kesalahan pada server.');
  }
  return data;
}

export async function getAuthStatus(): Promise<AuthStatusResponse> {
  const res = await fetch('/api/auth/status', { cache: 'no-store' });
  return parseJson<AuthStatusResponse>(res);
}

export async function setupPasscodes(
  guruPassword: string,
  kepsekPassword: string,
  guruName?: string,
): Promise<AuthStatusResponse> {
  const res = await fetch('/api/auth/setup', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ guruPassword, kepsekPassword, guruName }),
  });
  return parseJson<AuthStatusResponse>(res);
}

export async function addGuruAccount(
  name: string,
  password: string,
  kepsekPassword?: string,
): Promise<{ guru: GuruProfile; gurus: GuruProfile[] }> {
  const res = await fetch('/api/auth/gurus', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name, password, kepsekPassword }),
  });
  return parseJson<{ guru: GuruProfile; gurus: GuruProfile[] }>(res);
}

export async function loginRole(
  role: UserRole,
  password: string,
  guruId?: string,
): Promise<{ token: string; role: UserRole; actorName: string }> {
  const res = await fetch('/api/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ role, password, guruId }),
  });
  return parseJson<{ token: string; role: UserRole; actorName: string }>(res);
}

export async function fetchDocs(token: string): Promise<ArchiveDoc[]> {
  const res = await fetch('/api/docs', {
    headers: { Authorization: `Bearer ${token}` },
  });
  const data = await parseJson<{ docs: ArchiveDoc[] }>(res);
  return data.docs;
}

export async function uploadDoc(
  token: string,
  file: File,
  title: string,
): Promise<ArchiveDoc> {
  const fd = new FormData();
  fd.append('file', file);
  if (title.trim()) fd.append('title', title.trim());

  const res = await fetch('/api/docs', {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
    body: fd,
  });
  const data = await parseJson<{ doc: ArchiveDoc }>(res);
  return data.doc;
}

export async function groupDoc(
  token: string,
  id: string,
  type: DocType,
  year: AcademicYear,
): Promise<ArchiveDoc> {
  const res = await fetch(`/api/docs/${encodeURIComponent(id)}/group`, {
    method: 'PATCH',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ type, year }),
  });
  const data = await parseJson<{ doc: ArchiveDoc }>(res);
  return data.doc;
}

export interface ReviewDocResponse {
  doc: ArchiveDoc;
  driveSync?: {
    attempted?: boolean;
    ok?: boolean;
    folderPath?: string;
    error?: string;
  };
}

export async function reviewDoc(
  token: string,
  id: string,
  status: ReviewStatus,
  note: string,
): Promise<ReviewDocResponse> {
  const res = await fetch(`/api/docs/${encodeURIComponent(id)}/review`, {
    method: 'PATCH',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ status, note }),
  });
  return parseJson<ReviewDocResponse>(res);
}

export async function markApprovalsRead(token: string, docId?: string): Promise<void> {
  const res = await fetch('/api/docs/notifications/read', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(docId ? { docId } : {}),
  });
  await parseJson<{ ok: boolean }>(res);
}

export async function fetchDriveConfig(token: string): Promise<DriveConfig | null> {
  const res = await fetch('/api/drive/config', {
    cache: 'no-store',
    headers: { Authorization: `Bearer ${token}` },
  });
  const data = await parseJson<{ config: DriveConfig | null }>(res);
  return data.config;
}

export async function saveDriveConfig(
  token: string,
  config: Omit<DriveConfig, 'updatedAt'>,
): Promise<DriveConfig> {
  const res = await fetch('/api/drive/config', {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(config),
  });
  const data = await parseJson<{ config: DriveConfig }>(res);
  return data.config;
}

export async function updateDocDriveInfo(
  token: string,
  docId: string,
  driveInfo: DriveFileInfo,
): Promise<ArchiveDoc> {
  const res = await fetch(`/api/docs/${encodeURIComponent(docId)}/drive`, {
    method: 'PATCH',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(driveInfo),
  });
  const data = await parseJson<{ doc: ArchiveDoc }>(res);
  return data.doc;
}

export async function fetchFileBlob(
  token: string,
  fileId: string,
  inline = false,
): Promise<Blob> {
  const res = await fetch(
    `/api/files/${encodeURIComponent(fileId)}${inline ? '?mode=inline' : ''}`,
    {
      headers: { Authorization: `Bearer ${token}` },
    },
  );
  if (!res.ok) {
    const err = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(err.error || 'Berkas tidak dapat diunduh. Periksa koneksi lalu coba lagi.');
  }
  return res.blob();
}
