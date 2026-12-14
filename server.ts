import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import dotenv from 'dotenv';
import express, { type NextFunction, type Request, type Response } from 'express';
import multer from 'multer';

dotenv.config();

type UserRole = 'Guru' | 'Kepala Sekolah';
type DocType = 'RPPM' | 'RPPH' | 'Laporan' | 'Worksheet';
type AcademicYear = '2026/2027' | '2025/2026' | '2024/2025' | '2023/2024';
type ReviewStatus = 'Disetujui' | 'Perlu Catatan';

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

export interface DriveConfigRecord {
  rootFolderId: string;
  rootFolderUrl: string;
  ownerEmail: string;
  sharedAnyone: boolean;
  sharedEmails: string[];
  updatedAt: number;
}

export interface ArchiveDocRecord {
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

interface StoredPasscodeHash {
  salt: string;
  hash: string;
}

interface GuruAccountRecord {
  id: string;
  name: string;
  passcode: StoredPasscodeHash;
  createdAt: number;
}

interface AuthConfigStore {
  guru?: StoredPasscodeHash;
  kepsek?: StoredPasscodeHash;
  gurus?: GuruAccountRecord[];
}

const VALID_TYPES = new Set<string>(['RPPM', 'RPPH', 'Laporan', 'Worksheet']);
const VALID_YEARS = new Set<string>(['2026/2027', '2025/2026', '2024/2025', '2023/2024']);
const VALID_STATUSES = new Set<string>(['Disetujui', 'Perlu Catatan']);
const ALLOWED_EXT = new Set([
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
]);
const SAFE_INLINE_MIME = new Set(['image/png', 'image/jpeg']);
const MAX_FILE_BYTES = process.env.VERCEL ? 4 * 1024 * 1024 : 100 * 1024 * 1024;
const DEFAULT_KEPSEK_PASSCODE = 'kepsek123';
const DEFAULT_DRIVE_FOLDER_ID = '1VW6pnX-6vmpLlvMAtWx0sG1wYf6aVyp-';
const DEFAULT_DRIVE_FOLDER_URL =
  'https://drive.google.com/drive/folders/1VW6pnX-6vmpLlvMAtWx0sG1wYf6aVyp-?usp=drive_link';

function ensureWritableDir(preferred: string, fallback: string): string {
  for (const dir of [preferred, fallback]) {
    try {
      fs.mkdirSync(dir, { recursive: true });
      fs.accessSync(dir, fs.constants.W_OK);
      return dir;
    } catch {
      // Try next candidate directory
    }
  }
  return fallback;
}

const uidSuffix = typeof process.getuid === 'function' ? process.getuid() : 'default';
const UPLOADS_DIR = ensureWritableDir(
  path.resolve(process.cwd(), 'uploads'),
  path.join(os.tmpdir(), `arsip-attakwin-uploads-${uidSuffix}`),
);
const DATA_DIR = ensureWritableDir(
  path.resolve(process.cwd(), 'data'),
  path.join(os.tmpdir(), `arsip-attakwin-data-${uidSuffix}`),
);
const DOCS_FILE = path.join(DATA_DIR, 'documents.json');
const AUTH_FILE = path.join(DATA_DIR, 'auth-config.json');
const DRIVE_CONFIG_FILE = path.join(DATA_DIR, 'drive-config.json');

const stripQuotes = (val: string | undefined): string =>
  (val || '').trim().replace(/^['"]+|['"]+$/g, '');

function normalizeHttpUrl(raw: string): string | null {
  if (!raw || /^MY_/i.test(raw)) return null;
  let candidate = raw.replace(/\s+/g, '').replace(/\/+$/, '');
  if (/^[a-zA-Z0-9-]+\.supabase\.(co|in|net)(\/.*)?$/i.test(candidate)) {
    candidate = `https://${candidate}`;
  }
  try {
    const parsed = new URL(candidate);
    if ((parsed.protocol === 'http:' || parsed.protocol === 'https:') && parsed.hostname) {
      return parsed.origin;
    }
  } catch {
    // Invalid URL format
  }
  return null;
}

const RAW_SUPABASE_URL = stripQuotes(process.env.SUPABASE_URL);
const SUPABASE_URL = normalizeHttpUrl(RAW_SUPABASE_URL) || '';
const SUPABASE_SERVICE_ROLE_KEY = stripQuotes(process.env.SUPABASE_SERVICE_ROLE_KEY);
const SUPABASE_BUCKET = stripQuotes(process.env.SUPABASE_STORAGE_BUCKET) || 'arsip-attakwin';

const RUNTIME_SESSION_SECRET = (() => {
  const envSecret = stripQuotes(process.env.SESSION_SECRET);
  if (envSecret) {
    return crypto
      .createHmac('sha256', 'arsip-attakwin-session-env-v1')
      .update(envSecret)
      .digest('hex');
  }
  const deterministicSeedParts = [
    SUPABASE_SERVICE_ROLE_KEY,
    SUPABASE_URL,
    stripQuotes(process.env.GURU_PASSCODE || process.env.GURU_PASSWORD || process.env.PASSCODE_GURU),
    stripQuotes(
      process.env.KEPSEK_PASSCODE || process.env.KEPSEK_PASSWORD || process.env.PASSCODE_KEPSEK,
    ),
    stripQuotes(process.env.VERCEL_PROJECT_ID),
  ].filter(Boolean);

  const deterministicSeed =
    deterministicSeedParts.length > 0
      ? deterministicSeedParts.join('|')
      : `default|${DEFAULT_KEPSEK_PASSCODE}|${stripQuotes(process.env.VERCEL_URL) || 'local'}`;

  return crypto
    .createHmac('sha256', 'arsip-attakwin-session-v2')
    .update(deterministicSeed)
    .digest('hex');
})();

function initSupabaseClient(): SupabaseClient | null {
  if (!RAW_SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) {
    return null;
  }
  if (!SUPABASE_URL) {
    console.warn(
      'SUPABASE_URL is not a valid http/https URL; falling back to local storage.',
    );
    return null;
  }
  try {
    return createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
  } catch (err) {
    console.warn('Failed to initialize Supabase client; falling back to local storage:', err);
    return null;
  }
}

const supabase: SupabaseClient | null = initSupabaseClient();

interface SessionRequest extends Request {
  sessionRole?: UserRole;
  sessionActor?: string;
}

function resolveInsideUploads(filename: string): string | null {
  if (!/^[a-zA-Z0-9._-]+$/.test(filename)) {
    return null;
  }
  const resolved = path.resolve(UPLOADS_DIR, filename);
  if (!resolved.startsWith(UPLOADS_DIR + path.sep)) {
    return null;
  }
  return resolved;
}

function hashPasscode(plain: string): StoredPasscodeHash {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(plain, salt, 64).toString('hex');
  return { salt, hash };
}

function verifyScryptHash(plain: string, stored: StoredPasscodeHash): boolean {
  const derived = crypto.scryptSync(plain, stored.salt, 64);
  const expected = Buffer.from(stored.hash, 'hex');
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

function verifyConstantTimeString(input: string, expected: string): boolean {
  const a = Buffer.from(input, 'utf8');
  const b = Buffer.from(expected, 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

let bucketVerified = false;

async function ensureSupabaseBucket(): Promise<void> {
  if (!supabase || bucketVerified) return;
  const { error: getErr } = await supabase.storage.getBucket(SUPABASE_BUCKET);
  if (!getErr) {
    bucketVerified = true;
    return;
  }
  if (/fetch failed/i.test(getErr.message)) {
    const host = (() => {
      try {
        return new URL(SUPABASE_URL).hostname;
      } catch {
        return SUPABASE_URL || '(kosong)';
      }
    })();
    throw new Error(
      `Tidak dapat terhubung ke Supabase (${host}): ${getErr.message}. Periksa SUPABASE_URL di Vercel dan pastikan project Supabase aktif (tidak paused).`,
    );
  }
  const { error: createErr } = await supabase.storage.createBucket(SUPABASE_BUCKET, {
    public: false,
  });
  if (createErr && !/already exists/i.test(createErr.message)) {
    throw new Error(`Bucket '${SUPABASE_BUCKET}': ${createErr.message}`);
  }
  bucketVerified = true;
}

async function readAuthStore(): Promise<AuthConfigStore> {
  if (supabase) {
    try {
      const { data, error } = await supabase.storage
        .from(SUPABASE_BUCKET)
        .download('__auth_config.json');
      if (!error && data) {
        return JSON.parse(await data.text()) as AuthConfigStore;
      }
    } catch {
      // Fallback to local if not yet created in bucket
    }
  }
  if (!fs.existsSync(AUTH_FILE)) return {};
  try {
    return JSON.parse(fs.readFileSync(AUTH_FILE, 'utf8')) as AuthConfigStore;
  } catch {
    return {};
  }
}

async function writeAuthStore(store: AuthConfigStore): Promise<void> {
  if (supabase) {
    try {
      await ensureSupabaseBucket();
      const payload = Buffer.from(JSON.stringify(store, null, 2), 'utf8');
      const { error } = await supabase.storage
        .from(SUPABASE_BUCKET)
        .upload('__auth_config.json', payload, {
          contentType: 'application/json',
          upsert: true,
        });
      if (error) {
        throw new Error(error.message);
      }
      return;
    } catch (supaErr) {
      if (process.env.VERCEL) {
        const detail = supaErr instanceof Error ? supaErr.message : String(supaErr);
        throw new Error(
          `Supabase Storage gagal (${detail}). Pastikan SUPABASE_SERVICE_ROLE_KEY memakai service_role key (bukan anon key), atau isi GURU_PASSCODE & KEPSEK_PASSCODE di Environment Variables Vercel.`,
        );
      }
      console.warn('Supabase auth save failed, falling back to local file:', supaErr);
    }
  }
  const tmp = `${AUTH_FILE}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(store, null, 2), 'utf8');
  fs.renameSync(tmp, AUTH_FILE);
}

function getEnvPasscodes(): { guru: string; kepsek: string } {
  const guru = stripQuotes(
    process.env.GURU_PASSCODE || process.env.GURU_PASSWORD || process.env.PASSCODE_GURU,
  );
  const kepsek = stripQuotes(
    process.env.KEPSEK_PASSCODE || process.env.KEPSEK_PASSWORD || process.env.PASSCODE_KEPSEK,
  );
  return { guru, kepsek };
}

async function getAuthStatusInfo(): Promise<{
  configured: boolean;
  kepsekConfigured: boolean;
  hasDefaultGuru: boolean;
  gurus: Array<{ id: string; name: string }>;
}> {
  const { guru: envGuru, kepsek: envKepsek } = getEnvPasscodes();
  const store = await readAuthStore();
  const gurus = (Array.isArray(store.gurus) ? store.gurus : []).map((g) => ({
    id: g.id,
    name: g.name,
  }));
  const hasDefaultGuru = Boolean(envGuru || store.guru);
  const kepsekConfigured = true;
  return {
    configured: kepsekConfigured,
    kepsekConfigured,
    hasDefaultGuru,
    gurus,
  };
}

async function isPasscodeConfigured(): Promise<boolean> {
  const info = await getAuthStatusInfo();
  return info.configured;
}

async function verifyRoleLogin(
  role: UserRole,
  password: string,
  guruId?: string,
): Promise<{ ok: boolean; actorName: string; reason?: string }> {
  const { guru: envGuru, kepsek: envKepsek } = getEnvPasscodes();
  const store = await readAuthStore();

  if (role === 'Kepala Sekolah') {
    const ok = envKepsek
      ? verifyConstantTimeString(password, envKepsek)
      : store.kepsek
        ? verifyScryptHash(password, store.kepsek)
        : verifyConstantTimeString(password, DEFAULT_KEPSEK_PASSCODE);
    return { ok, actorName: 'Kepala Sekolah' };
  }

  const guruList = Array.isArray(store.gurus) ? store.gurus : [];
  if (guruId && guruId !== '__default__') {
    const target = guruList.find((g) => g.id === guruId);
    if (!target) {
      return { ok: false, actorName: 'Guru', reason: 'Akun guru tidak ditemukan.' };
    }
    return {
      ok: verifyScryptHash(password, target.passcode),
      actorName: target.name,
    };
  }

  if (guruId === '__default__' || envGuru || store.guru) {
    const ok = envGuru
      ? verifyConstantTimeString(password, envGuru)
      : store.guru
        ? verifyScryptHash(password, store.guru)
        : false;
    if (ok) return { ok: true, actorName: 'Guru' };
    if (guruId === '__default__') return { ok: false, actorName: 'Guru' };
  }

  if (!guruId && guruList.length === 1) {
    const only = guruList[0];
    return {
      ok: verifyScryptHash(password, only.passcode),
      actorName: only.name,
    };
  }

  if (!guruId && guruList.length > 1) {
    return { ok: false, actorName: 'Guru', reason: 'Pilih akun guru terlebih dahulu.' };
  }

  return { ok: false, actorName: 'Guru' };
}

function createSessionToken(role: UserRole, actorName: string): string {
  const payload = Buffer.from(
    JSON.stringify({
      role,
      actorName,
      exp: Date.now() + 24 * 60 * 60 * 1000,
    }),
    'utf8',
  ).toString('base64url');
  const sig = crypto
    .createHmac('sha256', RUNTIME_SESSION_SECRET)
    .update(payload)
    .digest('base64url');
  return `${payload}.${sig}`;
}

function verifySessionToken(token: string): { role: UserRole; actorName: string } | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [payload, sig] = parts;
  const expectedSig = crypto
    .createHmac('sha256', RUNTIME_SESSION_SECRET)
    .update(payload)
    .digest('base64url');

  const sigBuf = Buffer.from(sig, 'utf8');
  const expBuf = Buffer.from(expectedSig, 'utf8');
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }

  try {
    const parsed = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as {
      role?: string;
      actorName?: string;
      exp?: number;
    };
    if (!parsed.exp || Date.now() > parsed.exp) return null;
    if (parsed.role === 'Guru' || parsed.role === 'Kepala Sekolah') {
      const actorName =
        typeof parsed.actorName === 'string' && parsed.actorName.trim()
          ? parsed.actorName.trim().slice(0, 60)
          : parsed.role;
      return { role: parsed.role, actorName };
    }
    return null;
  } catch {
    return null;
  }
}

function requireSession(req: SessionRequest, res: Response, next: NextFunction): void {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Sesi masuk diperlukan.' });
    return;
  }
  const token = header.slice('Bearer '.length).trim();
  const session = verifySessionToken(token);
  if (!session) {
    res.status(401).json({ error: 'Sesi masuk tidak valid atau sudah kedaluwarsa.' });
    return;
  }
  req.sessionRole = session.role;
  req.sessionActor = session.actorName;
  next();
}

function readLocalDocs(): ArchiveDocRecord[] {
  if (!fs.existsSync(DOCS_FILE)) return [];
  try {
    const data = JSON.parse(fs.readFileSync(DOCS_FILE, 'utf8')) as ArchiveDocRecord[];
    if (!Array.isArray(data)) return [];
    return data.map((d) => ({
      ...d,
      history: Array.isArray(d.history)
        ? d.history
        : d.status
          ? [{ status: d.status, note: d.note || '', at: d.ts || Date.now(), by: 'Kepala Sekolah' }]
          : [],
    }));
  } catch {
    return [];
  }
}

function writeLocalDocs(docs: ArchiveDocRecord[]): void {
  const tmp = `${DOCS_FILE}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(docs, null, 2), 'utf8');
  fs.renameSync(tmp, DOCS_FILE);
}

function sanitizeHttpsUrl(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  try {
    const parsed = new URL(raw.trim());
    if (parsed.protocol === 'https:') {
      return parsed.toString();
    }
  } catch {
    // ignore invalid URL
  }
  return '';
}

function extractDriveFolderId(rawUrl: string): string {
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

function getEnvDriveConfig(): DriveConfigRecord | null {
  const rawUrl = stripQuotes(
    process.env.GOOGLE_DRIVE_FOLDER_URL ||
      process.env.DRIVE_FOLDER_URL ||
      process.env.VITE_GOOGLE_DRIVE_FOLDER_URL,
  );
  const cleanUrl = sanitizeHttpsUrl(rawUrl) || DEFAULT_DRIVE_FOLDER_URL;
  const folderId = extractDriveFolderId(cleanUrl) || DEFAULT_DRIVE_FOLDER_ID;
  return {
    rootFolderId: folderId,
    rootFolderUrl: cleanUrl,
    ownerEmail: stripQuotes(process.env.GOOGLE_DRIVE_OWNER_EMAIL) || 'Drive Sekolah',
    sharedAnyone: true,
    sharedEmails: [],
    updatedAt: Date.now(),
  };
}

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

function sanitizeAppsScriptWebhookUrl(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  try {
    const parsed = new URL(raw.trim());
    if (
      parsed.protocol === 'https:' &&
      (parsed.hostname === 'script.google.com' || parsed.hostname === 'script.googleusercontent.com')
    ) {
      return parsed.toString();
    }
  } catch {
    // ignore invalid URL
  }
  return '';
}

function getGoogleDriveWebhookConfig(): { url: string; secret: string } {
  const url = sanitizeAppsScriptWebhookUrl(
    stripQuotes(process.env.GOOGLE_DRIVE_WEBHOOK_URL || process.env.DRIVE_WEBHOOK_URL),
  );
  const secret = stripQuotes(
    process.env.GOOGLE_DRIVE_WEBHOOK_SECRET || process.env.DRIVE_WEBHOOK_SECRET,
  );
  return { url, secret };
}

function getPaudquFolderSegments(doc: Pick<ArchiveDocRecord, 'year' | 'ts'>): string[] {
  const dt = new Date(doc.ts || Date.now());
  const calYear = dt.getFullYear();
  const monthIdx = dt.getMonth();
  const monthNum = String(monthIdx + 1).padStart(2, '0');
  const monthName = MONTH_NAMES_ID[monthIdx] || 'Bulan';
  const yearLabel = doc.year ? doc.year.replace('/', '-') : String(calYear);
  const monthLabel = `${monthNum} - ${monthName} ${calYear}`;
  return ['PAUDQU', yearLabel, monthLabel];
}

async function readStoredFileBuffer(fileId: string): Promise<Buffer> {
  if (supabase) {
    const { data, error } = await supabase.storage.from(SUPABASE_BUCKET).download(fileId);
    if (error || !data) {
      throw new Error('Berkas tidak ditemukan di penyimpanan server.');
    }
    return Buffer.from(await data.arrayBuffer());
  }
  const filePath = resolveInsideUploads(fileId);
  if (!filePath || !fs.existsSync(filePath)) {
    throw new Error('Berkas tidak ditemukan di server.');
  }
  return fs.readFileSync(filePath);
}

interface DriveWebhookSyncResult {
  attempted: boolean;
  ok: boolean;
  folderPath?: string;
  driveInfo?: DriveFileInfo;
  error?: string;
}

async function uploadDocViaAppsScriptWebhook(
  doc: ArchiveDocRecord,
): Promise<DriveWebhookSyncResult> {
  const { url, secret } = getGoogleDriveWebhookConfig();
  if (!url) {
    return { attempted: false, ok: false };
  }

  try {
    const fileBuffer = await readStoredFileBuffer(doc.fileId);
    if (fileBuffer.length > 28 * 1024 * 1024) {
      return {
        attempted: true,
        ok: false,
        error: 'Ukuran berkas melebihi batas pengiriman otomatis ke Drive (28 MB).',
      };
    }

    const driveCfg = await readDriveConfig();
    const folderSegments = getPaudquFolderSegments(doc);
    const folderPath = folderSegments.join(' / ');

    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      redirect: 'follow',
      signal: AbortSignal.timeout(45000),
      body: JSON.stringify({
        secret,
        rootFolderId: driveCfg?.rootFolderId || '',
        folderSegments,
        fileName: doc.fileName || `${doc.title}.bin`,
        mimeType: doc.fileType || 'application/octet-stream',
        fileBase64: fileBuffer.toString('base64'),
      }),
    });

    const rawText = await res.text();
    let parsed: {
      ok?: boolean;
      fileId?: string;
      webViewLink?: string;
      folderPath?: string;
      error?: string;
    };
    try {
      parsed = JSON.parse(rawText) as typeof parsed;
    } catch {
      return {
        attempted: true,
        ok: false,
        error:
          'Webhook Apps Script tidak mengembalikan JSON. Pastikan akses Web App disetel "Who has access: Anyone".',
      };
    }

    if (!res.ok || !parsed.ok || !parsed.fileId) {
      return {
        attempted: true,
        ok: false,
        error: parsed.error || `Gagal mengirim berkas ke Apps Script (${res.status}).`,
      };
    }

    const cleanLink =
      sanitizeHttpsUrl(parsed.webViewLink) ||
      `https://drive.google.com/file/d/${encodeURIComponent(parsed.fileId)}/view`;

    return {
      attempted: true,
      ok: true,
      folderPath: parsed.folderPath || folderPath,
      driveInfo: {
        fileId: parsed.fileId,
        webViewLink: cleanLink,
        folderPath: parsed.folderPath || folderPath,
        syncedAt: Date.now(),
        syncedByEmail: driveCfg?.ownerEmail || 'Drive Sekolah',
      },
    };
  } catch (err) {
    return {
      attempted: true,
      ok: false,
      error: err instanceof Error ? err.message : 'Gagal menghubungi webhook Google Drive.',
    };
  }
}

async function readDriveConfig(): Promise<DriveConfigRecord | null> {
  let saved: DriveConfigRecord | null = null;
  if (supabase) {
    try {
      const { data, error } = await supabase.storage
        .from(SUPABASE_BUCKET)
        .download('__drive_config.json');
      if (!error && data) {
        const text = await data.text();
        saved = JSON.parse(text) as DriveConfigRecord;
      }
    } catch {
      // Fallback to local if not yet created
    }
  }
  if (!saved && fs.existsSync(DRIVE_CONFIG_FILE)) {
    try {
      saved = JSON.parse(fs.readFileSync(DRIVE_CONFIG_FILE, 'utf8')) as DriveConfigRecord;
    } catch {
      saved = null;
    }
  }
  const envCfg = getEnvDriveConfig();
  if (envCfg) {
    return saved
      ? {
          ...saved,
          rootFolderId: envCfg.rootFolderId,
          rootFolderUrl: envCfg.rootFolderUrl,
        }
      : envCfg;
  }
  return saved;
}

async function writeDriveConfig(cfg: DriveConfigRecord): Promise<void> {
  if (supabase) {
    await ensureSupabaseBucket();
    const payload = Buffer.from(JSON.stringify(cfg, null, 2), 'utf8');
    const { error } = await supabase.storage
      .from(SUPABASE_BUCKET)
      .upload('__drive_config.json', payload, {
        contentType: 'application/json',
        upsert: true,
      });
    if (error) {
      throw new Error(`Storage Drive config save failed: ${error.message}`);
    }
    return;
  }
  const tmp = `${DRIVE_CONFIG_FILE}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(cfg, null, 2), 'utf8');
  fs.renameSync(tmp, DRIVE_CONFIG_FILE);
}

interface SupabaseDocRow {
  id: string;
  title: string;
  type: DocType | null;
  year: AcademicYear | null;
  size: number;
  status: ReviewStatus | null;
  note: string;
  file_id: string;
  file_name: string;
  file_type: string;
  by_role: string;
  history?: ReviewHistoryEntry[] | null;
  drive_info?: DriveFileInfo | null;
  created_at: string;
  updated_at?: string;
}

function mapSupabaseRow(row: SupabaseDocRow): ArchiveDocRecord {
  const ts = row.created_at ? new Date(row.created_at).getTime() : Date.now();
  const updatedTs = row.updated_at ? new Date(row.updated_at).getTime() : ts;
  const parsedHistory = Array.isArray(row.history)
    ? row.history
    : row.status
      ? [{ status: row.status, note: row.note || '', at: updatedTs, by: 'Kepala Sekolah' }]
      : [];
  return {
    id: row.id,
    title: row.title,
    type: row.type ?? null,
    year: row.year ?? null,
    size: Number(row.size ?? 0),
    status: row.status ?? null,
    note: row.note ?? '',
    fileId: row.file_id,
    fileName: row.file_name,
    fileType: row.file_type || 'application/octet-stream',
    by: row.by_role || 'Guru',
    summary: '',
    ts,
    history: parsedHistory,
    drive: row.drive_info ?? null,
  };
}

async function listAllDocs(): Promise<ArchiveDocRecord[]> {
  if (supabase) {
    const { data, error } = await supabase
      .from('arsip_documents')
      .select('*')
      .order('created_at', { ascending: true });
    if (error) {
      throw new Error(`Database error: ${error.message}`);
    }
    return (data as SupabaseDocRow[]).map(mapSupabaseRow);
  }
  return readLocalDocs().sort((a, b) => a.ts - b.ts);
}

const uploadStorage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, UPLOADS_DIR),
  filename: (_req, _file, cb) => cb(null, crypto.randomUUID()),
});

const upload = multer({
  storage: uploadStorage,
  limits: { fileSize: MAX_FILE_BYTES, files: 1 },
  fileFilter: (_req, file, cb) => {
    const ext = path.extname(file.originalname).replace('.', '').toLowerCase();
    if (!ALLOWED_EXT.has(ext)) {
      cb(
        new Error(
          'Format berkas tidak didukung. Pilih PDF, Word, Excel, PowerPoint, CSV, teks, atau gambar.',
        ),
      );
      return;
    }
    cb(null, true);
  },
});

export function createApiApp(): express.Express {
  const app = express();
  app.set('trust proxy', true);
  app.use(express.json({ limit: '1mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, storage: supabase ? 'supabase' : 'local' });
  });

  app.get('/api/auth/status', async (_req, res) => {
    try {
      res.setHeader('Cache-Control', 'no-store');
      res.json(await getAuthStatusInfo());
    } catch (err) {
      console.error('Failed to read auth status:', err);
      res.status(500).json({ error: 'Gagal memeriksa status autentikasi.' });
    }
  });

  app.post('/api/auth/setup', async (req, res) => {
    try {
      if (await isPasscodeConfigured()) {
        res.status(409).json({ error: 'Kata sandi sudah diatur sebelumnya.' });
        return;
      }

      const body = req.body as {
        guruPassword?: unknown;
        kepsekPassword?: unknown;
        guruName?: unknown;
      };
      const guruPw = typeof body.guruPassword === 'string' ? body.guruPassword : '';
      const kepsekPw = typeof body.kepsekPassword === 'string' ? body.kepsekPassword : '';
      const rawGuruName = typeof body.guruName === 'string' ? body.guruName.trim() : '';
      const guruName = (rawGuruName || 'Guru 1').slice(0, 60);

      if (guruPw.length < 4 || kepsekPw.length < 4) {
        res.status(400).json({ error: 'Kata sandi minimal 4 karakter untuk masing-masing peran.' });
        return;
      }
      if (guruPw.length > 128 || kepsekPw.length > 128) {
        res.status(400).json({ error: 'Kata sandi maksimal 128 karakter.' });
        return;
      }

      const existing = await readAuthStore();
      const firstGuru: GuruAccountRecord = {
        id: `g_${crypto.randomBytes(6).toString('hex')}`,
        name: guruName,
        passcode: hashPasscode(guruPw),
        createdAt: Date.now(),
      };
      const nextStore: AuthConfigStore = {
        ...existing,
        kepsek: hashPasscode(kepsekPw),
        gurus: [...(Array.isArray(existing.gurus) ? existing.gurus : []), firstGuru],
      };
      await writeAuthStore(nextStore);
      res.status(201).json(await getAuthStatusInfo());
    } catch (err) {
      console.error('Failed to save passcodes:', err);
      const msg =
        err instanceof Error && err.message.includes('Supabase Storage')
          ? err.message
          : 'Gagal menyimpan kata sandi ke server.';
      res.status(500).json({ error: msg });
    }
  });

  app.post('/api/auth/gurus', async (req, res) => {
    try {
      res.setHeader('Cache-Control', 'no-store');
      if (process.env.VERCEL && !supabase) {
        res.status(500).json({
          error:
            'Menambah akun guru di Vercel memerlukan Supabase Storage (SUPABASE_URL & SUPABASE_SERVICE_ROLE_KEY).',
        });
        return;
      }

      const body = req.body as { name?: unknown; password?: unknown; kepsekPassword?: unknown };
      const authHeader = req.headers.authorization;
      const bearerSession =
        authHeader && authHeader.startsWith('Bearer ')
          ? verifySessionToken(authHeader.slice('Bearer '.length).trim())
          : null;
      const isKepsekSession = bearerSession?.role === 'Kepala Sekolah';
      if (!isKepsekSession) {
        const kepsekPassword = typeof body.kepsekPassword === 'string' ? body.kepsekPassword : '';
        const kepsekCheck = await verifyRoleLogin('Kepala Sekolah', kepsekPassword);
        if (!kepsekCheck.ok) {
          res.status(401).json({
            error: 'Kata sandi Kepala Sekolah diperlukan untuk menambah akun guru.',
          });
          return;
        }
      }
      const name = typeof body.name === 'string' ? body.name.trim().replace(/\s+/g, ' ') : '';
      const password = typeof body.password === 'string' ? body.password : '';

      if (name.length < 2 || name.length > 60) {
        res.status(400).json({ error: 'Nama guru harus 2 sampai 60 karakter.' });
        return;
      }
      if (password.length < 4 || password.length > 128) {
        res.status(400).json({ error: 'Kata sandi guru minimal 4 dan maksimal 128 karakter.' });
        return;
      }

      const store = await readAuthStore();
      const currentGurus = Array.isArray(store.gurus) ? store.gurus : [];
      if (currentGurus.length >= 100) {
        res.status(400).json({ error: 'Batas maksimal 100 akun guru telah tercapai.' });
        return;
      }

      const lowerName = name.toLowerCase();
      if (
        lowerName === 'guru (umum)' ||
        currentGurus.some((g) => g.name.toLowerCase() === lowerName)
      ) {
        res.status(409).json({
          error: `Nama guru "${name}" sudah terdaftar. Pilih dari daftar atau gunakan nama lain.`,
        });
        return;
      }

      const created: GuruAccountRecord = {
        id: `g_${crypto.randomBytes(6).toString('hex')}`,
        name,
        passcode: hashPasscode(password),
        createdAt: Date.now(),
      };
      const nextGurus = [...currentGurus, created];
      await writeAuthStore({
        ...store,
        gurus: nextGurus,
      });

      res.status(201).json({
        guru: { id: created.id, name: created.name },
        gurus: nextGurus.map((g) => ({ id: g.id, name: g.name })),
      });
    } catch (err) {
      console.error('Failed to add guru account:', err);
      const msg =
        err instanceof Error && err.message.includes('Supabase Storage')
          ? err.message
          : 'Gagal menambahkan akun guru baru ke server.';
      res.status(500).json({ error: msg });
    }
  });

  app.post('/api/auth/login', async (req, res) => {
    try {
      if (!(await isPasscodeConfigured())) {
        res.status(400).json({ error: 'Atur kata sandi awal terlebih dahulu.' });
        return;
      }

      const body = req.body as { role?: unknown; password?: unknown; guruId?: unknown };
      const role =
        body.role === 'Kepala Sekolah' ? 'Kepala Sekolah' : body.role === 'Guru' ? 'Guru' : null;
      const password = typeof body.password === 'string' ? body.password : '';
      const guruId = typeof body.guruId === 'string' ? body.guruId.trim() : undefined;

      if (!role) {
        res.status(400).json({ error: 'Peran tidak valid.' });
        return;
      }
      const check = await verifyRoleLogin(role, password, guruId);
      if (!check.ok) {
        res
          .status(401)
          .json({ error: check.reason || 'Kata sandi salah. Periksa lalu coba lagi.' });
        return;
      }

      const token = createSessionToken(role, check.actorName);
      res.json({ token, role, actorName: check.actorName });
    } catch (err) {
      console.error('Login failed:', err);
      res.status(500).json({ error: 'Terjadi kesalahan saat masuk.' });
    }
  });

  app.get('/api/docs', requireSession, async (_req, res) => {
    try {
      const docs = await listAllDocs();
      res.json({ docs });
    } catch (err) {
      console.error('Failed to list documents:', err);
      res.status(500).json({ error: 'Gagal memuat arsip dokumen.' });
    }
  });

  app.post('/api/docs', requireSession, (req: SessionRequest, res: Response) => {
    if (req.sessionRole !== 'Guru') {
      res.status(403).json({ error: 'Hanya Guru yang dapat mengunggah dokumen.' });
      return;
    }

    upload.single('file')(req, res, async (err: unknown) => {
      if (err) {
        const message =
          err instanceof multer.MulterError && err.code === 'LIMIT_FILE_SIZE'
            ? 'Ukuran berkas melebihi 100 MB. Pilih berkas lain.'
            : err instanceof Error
              ? err.message
              : 'Gagal mengunggah berkas.';
        res.status(400).json({ error: message });
        return;
      }

      const file = req.file;
      if (!file) {
        res.status(400).json({ error: 'Pilih berkas dari perangkat Anda.' });
        return;
      }

      const localPath = resolveInsideUploads(file.filename);
      if (!localPath) {
        res.status(500).json({ error: 'Gagal menyimpan berkas.' });
        return;
      }

      if (file.size <= 0) {
        if (fs.existsSync(localPath)) fs.unlinkSync(localPath);
        res.status(400).json({ error: 'Berkas kosong tidak dapat disimpan.' });
        return;
      }

      const rawTitle = typeof req.body?.title === 'string' ? req.body.title.trim() : '';
      const cleanName = path.basename(file.originalname).slice(0, 255) || 'dokumen';
      const fallbackTitle = cleanName.replace(/\.[^.]+$/, '') || cleanName;
      const title = (rawTitle || fallbackTitle).slice(0, 200);
      const mimeType = (file.mimetype || 'application/octet-stream').slice(0, 150);
      const docId = `d${Date.now().toString(36)}${crypto.randomBytes(3).toString('hex')}`;
      const fileId = file.filename;

      try {
        if (supabase) {
          await ensureSupabaseBucket();
          const fileBuffer = fs.readFileSync(localPath);
          const { error: uploadErr } = await supabase.storage
            .from(SUPABASE_BUCKET)
            .upload(fileId, fileBuffer, { contentType: mimeType, upsert: false });

          if (fs.existsSync(localPath)) fs.unlinkSync(localPath);
          if (uploadErr) {
            throw new Error(`Storage upload failed: ${uploadErr.message}`);
          }

          const { data, error: insertErr } = await supabase
            .from('arsip_documents')
            .insert({
              id: docId,
              title,
              type: null,
              year: null,
              size: file.size,
              status: null,
              note: '',
              file_id: fileId,
              file_name: cleanName,
              file_type: mimeType,
              by_role: req.sessionActor || 'Guru',
            })
            .select()
            .single();

          if (insertErr) {
            await supabase.storage.from(SUPABASE_BUCKET).remove([fileId]).catch(() => {});
            throw new Error(`Database insert failed: ${insertErr.message}`);
          }

          res.status(201).json({ doc: mapSupabaseRow(data as SupabaseDocRow) });
          return;
        }

        const record: ArchiveDocRecord = {
          id: docId,
          title,
          type: null,
          year: null,
          size: file.size,
          status: null,
          note: '',
          fileId,
          fileName: cleanName,
          fileType: mimeType,
          by: req.sessionActor || 'Guru',
          summary: '',
          ts: Date.now(),
          history: [],
        };
        const docs = readLocalDocs();
        docs.push(record);
        writeLocalDocs(docs);
        res.status(201).json({ doc: record });
      } catch (saveErr) {
        console.error('Upload save error:', saveErr);
        if (fs.existsSync(localPath)) fs.unlinkSync(localPath);
        res.status(500).json({ error: 'Gagal menyimpan dokumen ke database.' });
      }
    });
  });

  app.patch('/api/docs/:id/group', requireSession, async (req: SessionRequest, res: Response) => {
    if (req.sessionRole !== 'Guru') {
      res.status(403).json({ error: 'Hanya Guru yang dapat mengelompokkan dokumen.' });
      return;
    }

    const docId = String(req.params.id || '');
    const body = req.body as { type?: unknown; year?: unknown };
    const type = typeof body.type === 'string' && VALID_TYPES.has(body.type) ? (body.type as DocType) : null;
    const year = typeof body.year === 'string' && VALID_YEARS.has(body.year) ? (body.year as AcademicYear) : null;

    if (!type || !year) {
      res.status(400).json({ error: 'Pilih jenis dokumen dan tahun ajaran terlebih dahulu.' });
      return;
    }

    try {
      if (supabase) {
        const { data, error } = await supabase
          .from('arsip_documents')
          .update({ type, year, updated_at: new Date().toISOString() })
          .eq('id', docId)
          .select()
          .maybeSingle();

        if (error) throw new Error(error.message);
        if (!data) {
          res.status(404).json({ error: 'Dokumen tidak ditemukan.' });
          return;
        }
        res.json({ doc: mapSupabaseRow(data as SupabaseDocRow) });
        return;
      }

      const docs = readLocalDocs();
      const idx = docs.findIndex((d) => d.id === docId);
      if (idx === -1) {
        res.status(404).json({ error: 'Dokumen tidak ditemukan.' });
        return;
      }
      docs[idx] = { ...docs[idx], type, year };
      writeLocalDocs(docs);
      res.json({ doc: docs[idx] });
    } catch (err) {
      console.error('Group update failed:', err);
      res.status(500).json({ error: 'Gagal menyimpan pengelompokan.' });
    }
  });

  app.patch('/api/docs/:id/review', requireSession, async (req: SessionRequest, res: Response) => {
    if (req.sessionRole !== 'Kepala Sekolah') {
      res.status(403).json({ error: 'Hanya Kepala Sekolah yang dapat meninjau dokumen.' });
      return;
    }

    const docId = String(req.params.id || '');
    const body = req.body as { status?: unknown; note?: unknown };
    const status =
      typeof body.status === 'string' && VALID_STATUSES.has(body.status)
        ? (body.status as ReviewStatus)
        : null;
    const note = typeof body.note === 'string' ? body.note.trim().slice(0, 1000) : '';

    if (!status) {
      res.status(400).json({ error: 'Pilih status tinjauan: Disetujui atau Perlu Catatan.' });
      return;
    }

    const entry: ReviewHistoryEntry = {
      status,
      note,
      at: Date.now(),
      by: 'Kepala Sekolah',
      ...(status === 'Disetujui' ? { seenByGuru: false } : {}),
    };

    try {
      if (supabase) {
        const { data: existingRow, error: fetchErr } = await supabase
          .from('arsip_documents')
          .select('*')
          .eq('id', docId)
          .maybeSingle();

        if (fetchErr) throw new Error(fetchErr.message);
        if (!existingRow) {
          res.status(404).json({ error: 'Dokumen tidak ditemukan.' });
          return;
        }

        const prevHistory = Array.isArray((existingRow as SupabaseDocRow).history)
          ? ((existingRow as SupabaseDocRow).history as ReviewHistoryEntry[])
          : [];
        const nextHistory = [...prevHistory, entry];

        let updateRes = await supabase
          .from('arsip_documents')
          .update({
            status,
            note,
            history: nextHistory,
            updated_at: new Date().toISOString(),
          })
          .eq('id', docId)
          .select()
          .maybeSingle();

        if (updateRes.error && updateRes.error.message.includes('history')) {
          updateRes = await supabase
            .from('arsip_documents')
            .update({ status, note, updated_at: new Date().toISOString() })
            .eq('id', docId)
            .select()
            .maybeSingle();
        }

        if (updateRes.error) throw new Error(updateRes.error.message);
        if (!updateRes.data) {
          res.status(404).json({ error: 'Dokumen tidak ditemukan.' });
          return;
        }
        const mapped = mapSupabaseRow(updateRes.data as SupabaseDocRow);
        if (!mapped.history.length) mapped.history = nextHistory;

        let finalDoc = mapped;
        let driveSync: DriveWebhookSyncResult = { attempted: false, ok: false };
        if (status === 'Disetujui' && !mapped.drive?.fileId) {
          driveSync = await uploadDocViaAppsScriptWebhook(mapped);
          if (driveSync.ok && driveSync.driveInfo) {
            const driveUpdate = await supabase
              .from('arsip_documents')
              .update({
                drive_info: driveSync.driveInfo,
                updated_at: new Date().toISOString(),
              })
              .eq('id', docId);
            if (!driveUpdate.error || driveUpdate.error.message.includes('drive_info')) {
              finalDoc = { ...mapped, drive: driveSync.driveInfo };
            }
          }
        }

        res.json({
          doc: finalDoc,
          driveSync: {
            attempted: driveSync.attempted,
            ok: driveSync.ok,
            folderPath: driveSync.folderPath,
            error: driveSync.error,
          },
        });
        return;
      }

      const docs = readLocalDocs();
      const idx = docs.findIndex((d) => d.id === docId);
      if (idx === -1) {
        res.status(404).json({ error: 'Dokumen tidak ditemukan.' });
        return;
      }
      const prevHistory = Array.isArray(docs[idx].history) ? docs[idx].history : [];
      docs[idx] = { ...docs[idx], status, note, history: [...prevHistory, entry] };
      writeLocalDocs(docs);

      let driveSync: DriveWebhookSyncResult = { attempted: false, ok: false };
      if (status === 'Disetujui' && !docs[idx].drive?.fileId) {
        driveSync = await uploadDocViaAppsScriptWebhook(docs[idx]);
        if (driveSync.ok && driveSync.driveInfo) {
          docs[idx] = { ...docs[idx], drive: driveSync.driveInfo };
          writeLocalDocs(docs);
        }
      }

      res.json({
        doc: docs[idx],
        driveSync: {
          attempted: driveSync.attempted,
          ok: driveSync.ok,
          folderPath: driveSync.folderPath,
          error: driveSync.error,
        },
      });
    } catch (err) {
      console.error('Review update failed:', err);
      res.status(500).json({ error: 'Gagal menyimpan tinjauan.' });
    }
  });

  app.post('/api/docs/notifications/read', requireSession, async (req: SessionRequest, res: Response) => {
    if (req.sessionRole !== 'Guru') {
      res.status(403).json({ error: 'Hanya Guru yang dapat menandai notifikasi.' });
      return;
    }

    const body = req.body as { docId?: unknown };
    const targetDocId = typeof body.docId === 'string' && body.docId.trim() ? body.docId.trim() : null;

    const markHistoryRead = (doc: {
      status: ReviewStatus | null;
      note: string;
      ts: number;
      history: ReviewHistoryEntry[];
    }): { changed: boolean; history: ReviewHistoryEntry[] } => {
      const baseHistory =
        Array.isArray(doc.history) && doc.history.length
          ? doc.history
          : doc.status === 'Disetujui'
            ? [{ status: 'Disetujui' as const, note: doc.note || '', at: doc.ts || Date.now(), by: 'Kepala Sekolah' }]
            : [];
      let changed = false;
      const nextHistory = baseHistory.map((h) => {
        if (h.status === 'Disetujui' && h.seenByGuru !== true) {
          changed = true;
          return { ...h, seenByGuru: true };
        }
        return h;
      });
      return { changed, history: nextHistory };
    };

    try {
      if (supabase) {
        let query = supabase.from('arsip_documents').select('*');
        if (targetDocId) {
          query = query.eq('id', targetDocId);
        }
        const { data, error } = await query;
        if (error) throw new Error(error.message);

        const rows = (data as SupabaseDocRow[]) || [];
        for (const row of rows) {
          const mapped = mapSupabaseRow(row);
          const { changed, history } = markHistoryRead(mapped);
          if (changed) {
            const updateRes = await supabase
              .from('arsip_documents')
              .update({ history })
              .eq('id', row.id);
            if (updateRes.error && !updateRes.error.message.includes('history')) {
              throw new Error(updateRes.error.message);
            }
          }
        }
        res.json({ ok: true });
        return;
      }

      const docs = readLocalDocs();
      let updatedAny = false;
      const nextDocs = docs.map((d) => {
        if (targetDocId && d.id !== targetDocId) return d;
        const { changed, history } = markHistoryRead(d);
        if (changed) {
          updatedAny = true;
          return { ...d, history };
        }
        return d;
      });
      if (updatedAny) {
        writeLocalDocs(nextDocs);
      }
      res.json({ ok: true });
    } catch (err) {
      console.error('Mark notifications read failed:', err);
      res.status(500).json({ error: 'Gagal memperbarui status notifikasi.' });
    }
  });

  app.get('/api/drive/config', requireSession, async (_req, res) => {
    try {
      res.setHeader('Cache-Control', 'no-store');
      const config = await readDriveConfig();
      const webhookConfigured = Boolean(getGoogleDriveWebhookConfig().url);
      res.json({
        config: config ? { ...config, webhookConfigured } : null,
      });
    } catch (err) {
      console.error('Failed to read Drive config:', err);
      res.status(500).json({ error: 'Gagal memuat konfigurasi Google Drive.' });
    }
  });

  app.put('/api/drive/config', requireSession, async (req: SessionRequest, res: Response) => {
    const body = req.body as Partial<DriveConfigRecord>;
    const rootFolderUrl = sanitizeHttpsUrl(body.rootFolderUrl);
    const providedId =
      typeof body.rootFolderId === 'string' ? body.rootFolderId.trim().slice(0, 128) : '';
    const rootFolderId = providedId || (rootFolderUrl ? extractDriveFolderId(rootFolderUrl) : '');
    const ownerEmail = typeof body.ownerEmail === 'string' ? body.ownerEmail.trim().slice(0, 200) : '';
    const sharedAnyone = Boolean(body.sharedAnyone);
    const sharedEmails = Array.isArray(body.sharedEmails)
      ? body.sharedEmails
          .filter((e): e is string => typeof e === 'string' && e.includes('@'))
          .map((e) => e.trim().slice(0, 200))
      : [];

    if (!rootFolderId || !rootFolderUrl) {
      res.status(400).json({ error: 'Tautan folder Google Drive tidak valid.' });
      return;
    }

    const nextConfig: DriveConfigRecord = {
      rootFolderId,
      rootFolderUrl,
      ownerEmail,
      sharedAnyone,
      sharedEmails,
      updatedAt: Date.now(),
    };

    try {
      await writeDriveConfig(nextConfig);
      res.json({ config: nextConfig });
    } catch (err) {
      console.error('Failed to save Drive config:', err);
      res.status(500).json({ error: 'Gagal menyimpan konfigurasi Google Drive.' });
    }
  });

  app.patch('/api/docs/:id/drive', requireSession, async (req: SessionRequest, res: Response) => {
    const docId = String(req.params.id || '');
    const body = req.body as Partial<DriveFileInfo>;
    const fileId = typeof body.fileId === 'string' ? body.fileId.trim().slice(0, 128) : '';
    const webViewLink = sanitizeHttpsUrl(body.webViewLink);
    const folderPath = typeof body.folderPath === 'string' ? body.folderPath.trim().slice(0, 250) : '';
    const syncedByEmail =
      typeof body.syncedByEmail === 'string' ? body.syncedByEmail.trim().slice(0, 200) : '';

    if (!fileId || !webViewLink || !folderPath) {
      res.status(400).json({ error: 'Informasi berkas Google Drive tidak lengkap.' });
      return;
    }

    const driveInfo: DriveFileInfo = {
      fileId,
      webViewLink,
      folderPath,
      syncedAt: typeof body.syncedAt === 'number' ? body.syncedAt : Date.now(),
      syncedByEmail,
    };

    try {
      if (supabase) {
        const updateRes = await supabase
          .from('arsip_documents')
          .update({ drive_info: driveInfo, updated_at: new Date().toISOString() })
          .eq('id', docId)
          .select()
          .maybeSingle();

        if (updateRes.error && updateRes.error.message.includes('drive_info')) {
          const { data: existingRow, error: fetchErr } = await supabase
            .from('arsip_documents')
            .select('*')
            .eq('id', docId)
            .maybeSingle();
          if (fetchErr || !existingRow) {
            res.status(404).json({ error: 'Dokumen tidak ditemukan.' });
            return;
          }
          const mapped = mapSupabaseRow(existingRow as SupabaseDocRow);
          mapped.drive = driveInfo;
          res.json({ doc: mapped });
          return;
        }
        if (updateRes.error) throw new Error(updateRes.error.message);
        if (!updateRes.data) {
          res.status(404).json({ error: 'Dokumen tidak ditemukan.' });
          return;
        }
        res.json({ doc: mapSupabaseRow(updateRes.data as SupabaseDocRow) });
        return;
      }

      const docs = readLocalDocs();
      const idx = docs.findIndex((d) => d.id === docId);
      if (idx === -1) {
        res.status(404).json({ error: 'Dokumen tidak ditemukan.' });
        return;
      }
      docs[idx] = { ...docs[idx], drive: driveInfo };
      writeLocalDocs(docs);
      res.json({ doc: docs[idx] });
    } catch (err) {
      console.error('Drive metadata update failed:', err);
      res.status(500).json({ error: 'Gagal menyimpan tautan Google Drive.' });
    }
  });

  app.get('/api/files/:fileId', requireSession, async (req: SessionRequest, res: Response) => {
    const fileId = String(req.params.fileId || '');
    if (!/^[a-zA-Z0-9_-]{8,128}$/.test(fileId)) {
      res.status(400).json({ error: 'ID berkas tidak valid.' });
      return;
    }

    try {
      const docs = await listAllDocs();
      const docItem = docs.find((d) => d.fileId === fileId);
      if (!docItem) {
        res.status(404).json({ error: 'Berkas tidak ditemukan.' });
        return;
      }

      const inlineRequested = req.query.mode === 'inline' && SAFE_INLINE_MIME.has(docItem.fileType);
      const dispositionType = inlineRequested ? 'inline' : 'attachment';
      const asciiName = docItem.fileName.replace(/[^\x20-\x7E]/g, '_').replace(/["\\]/g, '_');
      const encodedName = encodeURIComponent(docItem.fileName);

      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Content-Type', docItem.fileType || 'application/octet-stream');
      res.setHeader(
        'Content-Disposition',
        `${dispositionType}; filename="${asciiName}"; filename*=UTF-8''${encodedName}`,
      );

      if (supabase) {
        const { data, error } = await supabase.storage.from(SUPABASE_BUCKET).download(fileId);
        if (error || !data) {
          res.status(404).json({ error: 'Berkas tidak ditemukan di penyimpanan.' });
          return;
        }
        const buf = Buffer.from(await data.arrayBuffer());
        res.send(buf);
        return;
      }

      const filePath = resolveInsideUploads(fileId);
      if (!filePath || !fs.existsSync(filePath)) {
        res.status(404).json({ error: 'Berkas tidak ditemukan di server.' });
        return;
      }
      res.sendFile(filePath);
    } catch (err) {
      console.error('File download error:', err);
      res.status(500).json({ error: 'Berkas tidak dapat diunduh. Periksa koneksi lalu coba lagi.' });
    }
  });

  return app;
}

async function startServer(): Promise<void> {
  const app = createApiApp();

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const port = 3000;
  app.listen(port, '0.0.0.0', () => {
    console.log(`Server listening on http://0.0.0.0:${port}`);
  });
}

if (!process.env.VERCEL) {
  startServer().catch((err) => {
    console.error('Fatal server startup error:', err);
    process.exit(1);
  });
}
