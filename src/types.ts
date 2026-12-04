export type UserRole = 'Guru' | 'Kepala Sekolah';
export type DocType = 'RPPM' | 'RPPH' | 'Laporan' | 'Worksheet';
export type AcademicYear = '2026/2027' | '2025/2026' | '2024/2025' | '2023/2024';
export type ReviewStatus = 'Disetujui' | 'Perlu Catatan';
export type ViewKey = 'home' | 'upload' | 'grp' | 'find' | 'review';

export interface GuruProfile {
  id: string;
  name: string;
}

export interface AuthStatusResponse {
  configured: boolean;
  kepsekConfigured: boolean;
  hasDefaultGuru: boolean;
  gurus: GuruProfile[];
}

export const TYPES: DocType[] = ['RPPM', 'RPPH', 'Laporan', 'Worksheet'];
export const YEARS: AcademicYear[] = ['2026/2027', '2025/2026', '2024/2025', '2023/2024'];
export const OK_EXT = [
  'pdf',
  'doc',
  'docx',
  'xls',
  'xlsx',
  'ppt',
  'pptx',
  'csv',
  'txt',
  'png',
  'jpg',
  'jpeg',
];
export const MAX_BYTES = 100 * 1024 * 1024;

export interface ReviewHistoryEntry {
  status: ReviewStatus;
  note: string;
  at: number;
  by: string;
  seenByGuru?: boolean;
}

export interface DriveFileInfo {
  fileId: string;
  webViewLink: string;
  folderPath: string;
  syncedAt: number;
  syncedByEmail: string;
}

export interface DriveConfig {
  rootFolderId: string;
  rootFolderUrl: string;
  ownerEmail: string;
  sharedAnyone: boolean;
  sharedEmails: string[];
  updatedAt: number;
  webhookConfigured?: boolean;
}

export interface ArchiveDoc {
  id: string;
  title: string;
  type: DocType | null;
  year: AcademicYear | null;
  size: number;
  status: ReviewStatus | null;
  note: string;
  fileId: string;
  fileName: string;
  fileType: string;
  by: string;
  summary: string;
  ts: number;
  history: ReviewHistoryEntry[];
  drive?: DriveFileInfo | null;
}

export function formatKb(n: number): string {
  return n >= 1e6 ? `${(n / 1e6).toFixed(1)} MB` : `${Math.round(n / 1e3)} KB`;
}

export function formatDateTime(ms: number): string {
  if (!ms) return '-';
  return new Date(ms).toLocaleString('id-ID', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function typeClass(t: DocType | null): string {
  if (t === 'RPPM') return 'c-rppm';
  if (t === 'RPPH') return 'c-rpph';
  if (t === 'Laporan') return 'c-laporan';
  if (t === 'Worksheet') return 'c-worksheet';
  return 'c-none';
}
