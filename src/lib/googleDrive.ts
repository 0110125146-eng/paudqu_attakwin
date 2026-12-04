import { getApps, initializeApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  type User,
} from 'firebase/auth';
import firebaseConfig from '../../firebase-applet-config.json';
import type { ArchiveDoc, DriveFileInfo } from '../types.ts';

export const SCOPES = ['https://www.googleapis.com/auth/drive.file'] as const;

const ROOT_FOLDER_NAME = 'PAUDQU';

const MONTH_NAMES_ID = [
  'Januari',
  'Februari',
  'Maret',
  'April',
  'Mei',
  'Juni',
  'Juli',
  'Agustus',
  'September',
  'Oktober',
  'November',
  'Desember',
];

const env = (import.meta as unknown as { env?: Record<string, string | undefined> }).env || {};
const activeFirebaseConfig = {
  ...firebaseConfig,
  ...(env.VITE_FIREBASE_API_KEY ? { apiKey: env.VITE_FIREBASE_API_KEY } : {}),
  ...(env.VITE_FIREBASE_AUTH_DOMAIN ? { authDomain: env.VITE_FIREBASE_AUTH_DOMAIN } : {}),
  ...(env.VITE_FIREBASE_PROJECT_ID ? { projectId: env.VITE_FIREBASE_PROJECT_ID } : {}),
  ...(env.VITE_FIREBASE_STORAGE_BUCKET ? { storageBucket: env.VITE_FIREBASE_STORAGE_BUCKET } : {}),
  ...(env.VITE_FIREBASE_MESSAGING_SENDER_ID
    ? { messagingSenderId: env.VITE_FIREBASE_MESSAGING_SENDER_ID }
    : {}),
  ...(env.VITE_FIREBASE_APP_ID ? { appId: env.VITE_FIREBASE_APP_ID } : {}),
};

const app = getApps().length ? getApps()[0] : initializeApp(activeFirebaseConfig);
const auth = getAuth(app);

const provider = new GoogleAuthProvider();
for (const scope of SCOPES) {
  provider.addScope(scope);
}

let isSigningIn = false;
let cachedAccessToken: string | null = null;

export function initGoogleDriveAuth(
  onAuthSuccess?: (user: User, token: string) => void,
  onAuthFailure?: () => void,
): () => void {
  return onAuthStateChanged(auth, (user: User | null) => {
    if (user && cachedAccessToken) {
      onAuthSuccess?.(user, cachedAccessToken);
    } else {
      if (!isSigningIn) {
        cachedAccessToken = null;
      }
      if (!isSigningIn) {
        onAuthFailure?.();
      }
    }
  });
}

export async function signInWithGoogleDrive(): Promise<{ user: User; accessToken: string }> {
  try {
    isSigningIn = true;
    const result = await signInWithPopup(auth, provider);
    const credential = GoogleAuthProvider.credentialFromResult(result);
    if (!credential?.accessToken) {
      throw new Error('Gagal mendapatkan token akses Google Drive.');
    }
    cachedAccessToken = credential.accessToken;
    return { user: result.user, accessToken: cachedAccessToken };
  } catch (err: unknown) {
    const code = (err as { code?: string } | null)?.code || '';
    const message = (err as { message?: string } | null)?.message || '';
    if (code === 'auth/unauthorized-domain' || message.includes('unauthorized-domain')) {
      const host = typeof window !== 'undefined' ? window.location.hostname : 'domain-anda';
      throw new Error(
        `Domain "${host}" belum diizinkan di Firebase Auth (${activeFirebaseConfig.projectId}). Untuk Vercel, gunakan cara tanpa login Google: tempel tautan folder Drive di kolom "Tautan Folder 1 Google Drive Sekolah" atau isi GOOGLE_DRIVE_FOLDER_URL di Vercel.`,
      );
    }
    if (code === 'auth/popup-closed-by-user' || message.includes('popup-closed-by-user')) {
      throw new Error('Jendela masuk Google ditutup sebelum proses selesai.');
    }
    if (code === 'auth/popup-blocked' || message.includes('popup-blocked')) {
      throw new Error('Pop-up masuk Google diblokir oleh browser. Izinkan pop-up untuk situs ini lalu coba lagi.');
    }
    throw err;
  } finally {
    isSigningIn = false;
  }
}

export async function signOutGoogleDrive(): Promise<void> {
  cachedAccessToken = null;
  await auth.signOut();
}

export function getDriveAccessToken(): string | null {
  return cachedAccessToken;
}

export function extractDriveFolderId(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  if (/^[a-zA-Z0-9_-]{10,128}$/.test(trimmed)) return trimmed;
  try {
    const parsed = new URL(trimmed);
    const folderMatch = parsed.pathname.match(/\/folders\/([a-zA-Z0-9_-]{10,128})/);
    if (folderMatch?.[1]) return folderMatch[1];
    const idParam = parsed.searchParams.get('id');
    if (idParam && /^[a-zA-Z0-9_-]{10,128}$/.test(idParam)) return idParam;
  } catch {
    // ignore invalid URL
  }
  return '';
}

function escapeDriveQuery(val: string): string {
  return val.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
}

async function driveJson<T>(
  url: string,
  accessToken: string,
  init: RequestInit = {},
): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: {
      Authorization: `Bearer ${accessToken}`,
      ...(init.headers || {}),
    },
  });
  const data = (await res.json().catch(() => ({}))) as T & {
    error?: { message?: string; code?: number };
  };
  if (!res.ok) {
    if (res.status === 401) {
      cachedAccessToken = null;
      throw new Error('Sesi Google Drive berakhir. Silakan hubungkan kembali Google Drive.');
    }
    throw new Error(data.error?.message || `Gagal mengakses Google Drive (${res.status}).`);
  }
  return data;
}

interface DriveFileNode {
  id: string;
  name: string;
  webViewLink?: string;
  parents?: string[];
}

async function getFolderById(
  accessToken: string,
  folderId: string,
): Promise<DriveFileNode | null> {
  try {
    const file = await driveJson<DriveFileNode & { trashed?: boolean }>(
      `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(folderId)}?fields=id,name,webViewLink,trashed`,
      accessToken,
    );
    if (file.trashed) return null;
    return file;
  } catch {
    return null;
  }
}

async function findOrCreateFolder(
  accessToken: string,
  name: string,
  parentId?: string,
): Promise<DriveFileNode> {
  const parentFilter = parentId ? ` and '${escapeDriveQuery(parentId)}' in parents` : " and 'root' in parents";
  const q = `mimeType = 'application/vnd.google-apps.folder' and trashed = false and name = '${escapeDriveQuery(name)}'${parentFilter}`;
  const searchUrl = `https://www.googleapis.com/drive/v3/files?q=${encodeURIComponent(q)}&fields=files(id,name,webViewLink)&pageSize=1`;

  const found = await driveJson<{ files?: DriveFileNode[] }>(searchUrl, accessToken);
  if (found.files && found.files.length > 0) {
    return found.files[0];
  }

  return driveJson<DriveFileNode>(
    'https://www.googleapis.com/drive/v3/files?fields=id,name,webViewLink',
    accessToken,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name,
        mimeType: 'application/vnd.google-apps.folder',
        ...(parentId ? { parents: [parentId] } : {}),
      }),
    },
  );
}

export function getDocYearMonthLabels(doc: Pick<ArchiveDoc, 'year' | 'ts'>): {
  yearLabel: string;
  monthLabel: string;
  folderPath: string;
} {
  const dt = new Date(doc.ts || Date.now());
  const calYear = dt.getFullYear();
  const monthIdx = dt.getMonth();
  const monthNum = String(monthIdx + 1).padStart(2, '0');
  const monthName = MONTH_NAMES_ID[monthIdx] || 'Bulan';
  const yearLabel = doc.year ? doc.year.replace('/', '-') : String(calYear);
  const monthLabel = `${monthNum} - ${monthName} ${calYear}`;
  return {
    yearLabel,
    monthLabel,
    folderPath: `PAUDQU / ${yearLabel} / ${monthLabel}`,
  };
}

export async function ensureArchiveFolderHierarchy(
  accessToken: string,
  yearLabel: string,
  monthLabel: string,
  preferredRootId?: string,
): Promise<{ rootFolder: DriveFileNode; yearFolder: DriveFileNode; monthFolder: DriveFileNode }> {
  let baseFolder: DriveFileNode | null = null;
  if (preferredRootId) {
    baseFolder = await getFolderById(accessToken, preferredRootId);
  }
  const paudquFolder = baseFolder
    ? await findOrCreateFolder(accessToken, ROOT_FOLDER_NAME, baseFolder.id)
    : await findOrCreateFolder(accessToken, ROOT_FOLDER_NAME);

  const yearFolder = await findOrCreateFolder(accessToken, yearLabel, paudquFolder.id);
  const monthFolder = await findOrCreateFolder(accessToken, monthLabel, yearFolder.id);
  return { rootFolder: baseFolder ?? paudquFolder, yearFolder, monthFolder };
}

export async function uploadBlobToDrive(
  accessToken: string,
  blob: Blob,
  doc: Pick<ArchiveDoc, 'fileName' | 'fileType' | 'year' | 'ts'>,
  syncedByEmail: string,
  preferredRootId?: string,
): Promise<{
  driveInfo: DriveFileInfo;
  rootFolderId: string;
  rootFolderUrl: string;
}> {
  const { yearLabel, monthLabel, folderPath } = getDocYearMonthLabels(doc);
  const { rootFolder, monthFolder } = await ensureArchiveFolderHierarchy(
    accessToken,
    yearLabel,
    monthLabel,
    preferredRootId,
  );

  const metadata = {
    name: doc.fileName || 'dokumen',
    parents: [monthFolder.id],
  };

  const form = new FormData();
  form.append(
    'metadata',
    new Blob([JSON.stringify(metadata)], { type: 'application/json' }),
  );
  form.append(
    'file',
    new Blob([blob], { type: doc.fileType || 'application/octet-stream' }),
    doc.fileName || 'dokumen',
  );

  const res = await fetch(
    'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,webViewLink',
    {
      method: 'POST',
      headers: { Authorization: `Bearer ${accessToken}` },
      body: form,
    },
  );
  const uploaded = (await res.json().catch(() => ({}))) as DriveFileNode & {
    error?: { message?: string };
  };
  if (!res.ok || !uploaded.id) {
    if (res.status === 401) {
      cachedAccessToken = null;
      throw new Error('Sesi Google Drive berakhir. Silakan hubungkan kembali Google Drive.');
    }
    throw new Error(uploaded.error?.message || 'Gagal mengunggah berkas ke Google Drive.');
  }

  return {
    driveInfo: {
      fileId: uploaded.id,
      webViewLink:
        uploaded.webViewLink || `https://drive.google.com/file/d/${uploaded.id}/view`,
      folderPath,
      syncedAt: Date.now(),
      syncedByEmail,
    },
    rootFolderId: rootFolder.id,
    rootFolderUrl:
      rootFolder.webViewLink || `https://drive.google.com/drive/folders/${rootFolder.id}`,
  };
}

export async function moveDriveFileToYearMonth(
  accessToken: string,
  driveFileId: string,
  doc: Pick<ArchiveDoc, 'year' | 'ts' | 'drive'>,
  syncedByEmail: string,
  preferredRootId?: string,
): Promise<{
  driveInfo: DriveFileInfo;
  rootFolderId: string;
  rootFolderUrl: string;
}> {
  const { yearLabel, monthLabel, folderPath } = getDocYearMonthLabels(doc);
  const { rootFolder, monthFolder } = await ensureArchiveFolderHierarchy(
    accessToken,
    yearLabel,
    monthLabel,
    preferredRootId,
  );

  const current = await driveJson<DriveFileNode>(
    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(driveFileId)}?fields=id,parents,webViewLink`,
    accessToken,
  );

  const prevParents = (current.parents || []).filter((p) => p !== monthFolder.id).join(',');
  const query = new URLSearchParams({
    addParents: monthFolder.id,
    fields: 'id,webViewLink',
  });
  if (prevParents) {
    query.set('removeParents', prevParents);
  }

  const moved = await driveJson<DriveFileNode>(
    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(driveFileId)}?${query.toString()}`,
    accessToken,
    { method: 'PATCH' },
  );

  return {
    driveInfo: {
      fileId: moved.id,
      webViewLink:
        moved.webViewLink ||
        doc.drive?.webViewLink ||
        `https://drive.google.com/file/d/${moved.id}/view`,
      folderPath,
      syncedAt: Date.now(),
      syncedByEmail,
    },
    rootFolderId: rootFolder.id,
    rootFolderUrl:
      rootFolder.webViewLink || `https://drive.google.com/drive/folders/${rootFolder.id}`,
  };
}

export async function shareDriveRootFolder(
  accessToken: string,
  folderId: string,
  options: { shareAnyone: boolean; emails: string[] },
): Promise<void> {
  if (options.shareAnyone) {
    await driveJson(
      `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(folderId)}/permissions`,
      accessToken,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          role: 'reader',
          type: 'anyone',
        }),
      },
    );
  }

  for (const rawEmail of options.emails) {
    const email = rawEmail.trim();
    if (!email) continue;
    await driveJson(
      `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(folderId)}/permissions`,
      accessToken,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          role: 'writer',
          type: 'user',
          emailAddress: email,
        }),
      },
    );
  }
}
