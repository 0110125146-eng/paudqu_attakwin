import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import {
  addGuruAccount,
  fetchDocs,
  fetchDriveConfig,
  fetchFileBlob,
  getAuthStatus,
  groupDoc,
  loginRole,
  markApprovalsRead,
  reviewDoc,
  saveDriveConfig,
  setupPasscodes,
  updateDocDriveInfo,
  uploadDoc,
} from './lib/api.ts';
import {
  ensureArchiveFolderHierarchy,
  extractDriveFolderId,
  getDocYearMonthLabels,
  initGoogleDriveAuth,
  moveDriveFileToYearMonth,
  shareDriveRootFolder,
  signInWithGoogleDrive,
  signOutGoogleDrive,
  uploadBlobToDrive,
} from './lib/googleDrive.ts';
import {
  formatDateTime,
  formatKb,
  MAX_BYTES,
  OK_EXT,
  typeClass,
  TYPES,
  YEARS,
  type AcademicYear,
  type ArchiveDoc,
  type DocType,
  type DriveConfig,
  type GuruProfile,
  type ReviewStatus,
  type UserRole,
  type ViewKey,
} from './types.ts';

function GoogleSignInButton({
  onClick,
  disabled,
  label = 'Sign in with Google',
}: {
  onClick: () => void;
  disabled?: boolean;
  label?: string;
}) {
  return (
    <button
      type="button"
      className="gsi-material-button"
      onClick={onClick}
      disabled={disabled}
    >
      <div className="gsi-material-button-state" />
      <div className="gsi-material-button-content-wrapper">
        <div className="gsi-material-button-icon">
          <svg
            version="1.1"
            xmlns="http://www.w3.org/2000/svg"
            viewBox="0 0 48 48"
            className="block"
            aria-hidden="true"
          >
            <path
              fill="#EA4335"
              d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
            />
            <path
              fill="#4285F4"
              d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
            />
            <path
              fill="#FBBC05"
              d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
            />
            <path
              fill="#34A853"
              d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
            />
            <path fill="none" d="M0 0h48v48H0z" />
          </svg>
        </div>
        <span className="gsi-material-button-contents">{label}</span>
      </div>
    </button>
  );
}

function NavIcon({ name }: { name: ViewKey }) {
  if (name === 'home') {
    return (
      <svg
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <path d="M3 11l9-8 9 8v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z" />
      </svg>
    );
  }
  if (name === 'upload') {
    return (
      <svg
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <path d="M12 16V4m0 0l-5 5m5-5l5 5M4 20h16" />
      </svg>
    );
  }
  if (name === 'grp') {
    return (
      <svg
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <path d="M3 6h7l2 2h9v11H3z" />
      </svg>
    );
  }
  if (name === 'find') {
    return (
      <svg
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <circle cx="11" cy="11" r="7" />
        <path d="M20 20l-4-4" />
      </svg>
    );
  }
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M5 4h14v16H5zM9 9l2 2 4-4M9 15h6" />
    </svg>
  );
}

function StatusTag({ status }: { status: ReviewStatus | null }) {
  if (status === 'Disetujui') return <span className="tag ok">Disetujui</span>;
  if (status === 'Perlu Catatan') return <span className="tag wr">Perlu Catatan</span>;
  return <span className="tag no">Belum ditinjau</span>;
}

function DocRow({
  doc,
  onOpen,
  reviewMode = false,
}: {
  doc: ArchiveDoc;
  onOpen: (id: string) => void;
  reviewMode?: boolean;
}) {
  return (
    <button type="button" className="doc" onClick={() => onOpen(doc.id)}>
      <span className={`ic ${typeClass(doc.type)}`}>
        {doc.type ? doc.type.slice(0, 4) : '?'}
      </span>
      <span>
        <h3>{doc.title}</h3>
        {reviewMode ? (
          <small>
            <StatusTag status={doc.status} />
          </small>
        ) : (
          <small>
            {doc.type ? (
              <>
                <span className="tag">{doc.type}</span>
                {doc.year}
              </>
            ) : (
              <span className="tag no">Belum dikelompokkan</span>
            )}{' '}
            · {formatKb(doc.size)}
          </small>
        )}
      </span>
    </button>
  );
}

const hi = () => {
  const h = new Date().getHours();
  return h < 11
    ? 'Selamat pagi'
    : h < 15
      ? 'Selamat siang'
      : h < 18
        ? 'Selamat sore'
        : 'Selamat malam';
};

const tgl = () =>
  new Date().toLocaleDateString('id-ID', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });

const SESSION_STORAGE_KEY = 'arsip_attakwin_session';

function loadStoredSession(): { token: string; role: UserRole; actorName: string } | null {
  try {
    const raw = localStorage.getItem(SESSION_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { token?: string; role?: UserRole; actorName?: string };
    if (
      typeof parsed.token === 'string' &&
      parsed.token &&
      (parsed.role === 'Guru' || parsed.role === 'Kepala Sekolah')
    ) {
      return {
        token: parsed.token,
        role: parsed.role,
        actorName: typeof parsed.actorName === 'string' && parsed.actorName ? parsed.actorName : parsed.role,
      };
    }
  } catch {
    // ignore invalid stored session
  }
  return null;
}

function saveStoredSession(session: { token: string; role: UserRole; actorName: string } | null): void {
  try {
    if (session) {
      localStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(session));
    } else {
      localStorage.removeItem(SESSION_STORAGE_KEY);
    }
  } catch {
    // ignore storage errors
  }
}

export default function App() {
  const initialSession = useRef(loadStoredSession()).current;
  const [authConfigured, setAuthConfigured] = useState<boolean | null>(null);
  const [gurus, setGurus] = useState<GuruProfile[]>([]);
  const [hasDefaultGuru, setHasDefaultGuru] = useState(false);
  const [selectedGuruId, setSelectedGuruId] = useState('');
  const [addingGuru, setAddingGuru] = useState(false);
  const [newGuruName, setNewGuruName] = useState('');
  const [newGuruPw, setNewGuruPw] = useState('');
  const [newGuruKepsekPw, setNewGuruKepsekPw] = useState('');
  const [token, setToken] = useState<string | null>(initialSession?.token ?? null);
  const [role, setRole] = useState<UserRole | null>(initialSession?.role ?? null);
  const [actorName, setActorName] = useState<string>(initialSession?.actorName ?? '');
  const [pendingRole, setPendingRole] = useState<UserRole>('Guru');
  const [password, setPassword] = useState('');
  const [showPw, setShowPw] = useState(false);
  const [setupGuruName, setSetupGuruName] = useState('Guru 1');
  const [setupGuruPw, setSetupGuruPw] = useState('');
  const [setupKepsekPw, setSetupKepsekPw] = useState('');
  const [setupSuccess, setSetupSuccess] = useState('');
  const [loginErr, setLoginErr] = useState('');
  const [authBusy, setAuthBusy] = useState(false);

  const [view, setView] = useState<ViewKey>('home');
  const [fsIdx, setFsIdx] = useState(0);
  const [docs, setDocs] = useState<ArchiveDoc[]>([]);
  const [flash, setFlash] = useState<['ok' | 'err' | 'info', string] | null>(null);

  // Upload state
  const uploadFileRef = useRef<HTMLInputElement | null>(null);
  const [uploadTitle, setUploadTitle] = useState('');
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [uploadErr, setUploadErr] = useState('');
  const [uploading, setUploading] = useState(false);

  // Group state
  const [groupId, setGroupId] = useState<string>('');
  const [groupType, setGroupType] = useState<DocType | ''>('');
  const [groupYear, setGroupYear] = useState<AcademicYear | ''>('');
  const [groupErr, setGroupErr] = useState('');
  const [grouping, setGrouping] = useState(false);

  // Find state
  const [q, setQ] = useState('');
  const [ft, setFt] = useState<DocType | ''>('');
  const [fy, setFy] = useState<AcademicYear | ''>('');
  const [searched, setSearched] = useState(false);
  const [appliedFilter, setAppliedFilter] = useState<{
    q: string;
    t: DocType | '';
    y: AcademicYear | '';
  }>({ q: '', t: '', y: '' });

  // Review state
  const [rvId, setRvId] = useState<string | null>(null);
  const [rvStatus, setRvStatus] = useState<ReviewStatus | ''>('');
  const [rvNote, setRvNote] = useState('');
  const [rvErr, setRvErr] = useState('');
  const [reviewing, setReviewing] = useState(false);

  // Modal state
  const [selId, setSelId] = useState<string | null>(null);
  const [modalErr, setModalErr] = useState('');
  const [previewSrc, setPreviewSrc] = useState<string>('');

  // Google Drive state (1 Drive sekolah)
  const [driveToken, setDriveToken] = useState<string | null>(null);
  const [driveEmail, setDriveEmail] = useState<string>('');
  const [driveConfig, setDriveConfig] = useState<DriveConfig | null>(null);
  const [driveBusy, setDriveBusy] = useState(false);
  const [driveMsg, setDriveMsg] = useState<['ok' | 'err' | 'info', string] | null>(null);
  const [showDrivePreview, setShowDrivePreview] = useState(false);
  const [driveUrlInput, setDriveUrlInput] = useState('');
  const [driveConfirm, setDriveConfirm] = useState<
    | { kind: 'sync_all'; docs: ArchiveDoc[] }
    | { kind: 'sync_one'; doc: ArchiveDoc }
    | { kind: 'move_doc'; doc: ArchiveDoc; targetPath: string }
    | { kind: 'share_folder' }
    | null
  >(null);
  const [shareAnyoneInput, setShareAnyoneInput] = useState(true);
  const [shareEmailsInput, setShareEmailsInput] = useState('');

  const syncDocs = useCallback(
    async (activeToken: string) => {
      try {
        const [list, cfg] = await Promise.all([
          fetchDocs(activeToken),
          fetchDriveConfig(activeToken).catch(() => null),
        ]);
        setDocs(list);
        if (cfg) {
          setDriveConfig(cfg);
          setShareAnyoneInput(cfg.sharedAnyone);
          setShareEmailsInput(cfg.sharedEmails.join(', '));
        }
      } catch (err) {
        if (
          err instanceof Error &&
          (err.message.includes('kedaluwarsa') || err.message.includes('Sesi masuk'))
        ) {
          saveStoredSession(null);
          setToken(null);
          setRole(null);
          setActorName('');
        }
      }
    },
    [],
  );

  const syncAuthMeta = useCallback(
    (res: {
      configured: boolean;
      hasDefaultGuru: boolean;
      gurus: GuruProfile[];
    }) => {
      setAuthConfigured(res.configured);
      setHasDefaultGuru(res.hasDefaultGuru);
      setGurus(res.gurus);
      setSelectedGuruId((prev) => {
        if (prev && (res.gurus.some((g) => g.id === prev) || (prev === '__default__' && res.hasDefaultGuru))) {
          return prev;
        }
        if (res.gurus.length > 0) return res.gurus[0].id;
        if (res.hasDefaultGuru) return '__default__';
        return '';
      });
      if (!res.gurus.length && !res.hasDefaultGuru) {
        setAddingGuru(true);
      }
    },
    [],
  );

  const checkAuthStatus = useCallback(() => {
    setLoginErr('');
    getAuthStatus()
      .then((res) => syncAuthMeta(res))
      .catch((err) => {
        setAuthConfigured(true);
        setLoginErr(
          err instanceof Error
            ? err.message
            : 'Tidak dapat terhubung ke server autentikasi.',
        );
      });
  }, [syncAuthMeta]);

  useEffect(() => {
    checkAuthStatus();
  }, [checkAuthStatus]);

  useEffect(() => {
    const unsub = initGoogleDriveAuth(
      (user, accessToken) => {
        setDriveToken(accessToken);
        setDriveEmail(user.email || user.displayName || 'Akun Google');
      },
      () => {
        setDriveToken(null);
        setDriveEmail('');
      },
    );
    return unsub;
  }, []);

  useEffect(() => {
    document.documentElement.style.setProperty('--fs', `${[18, 21, 24][fsIdx]}px`);
  }, [fsIdx]);

  useEffect(() => {
    if (!token) return;
    void syncDocs(token);
    const id = setInterval(() => {
      void syncDocs(token);
    }, 10000);
    return () => clearInterval(id);
  }, [token, syncDocs]);

  const selectedDoc = docs.find((d) => d.id === selId) ?? null;

  useEffect(() => {
    setModalErr('');
    setPreviewSrc('');
    if (!selectedDoc || !token || !selectedDoc.fileType.startsWith('image/')) return;
    let active = true;
    let objUrl = '';
    fetchFileBlob(token, selectedDoc.fileId, true)
      .then((blob) => {
        if (!active) return;
        objUrl = URL.createObjectURL(blob);
        setPreviewSrc(objUrl);
      })
      .catch(() => {});
    return () => {
      active = false;
      if (objUrl) URL.revokeObjectURL(objUrl);
    };
  }, [selectedDoc?.id, selectedDoc?.fileId, selectedDoc?.fileType, token]);

  useEffect(() => {
    if (view !== 'grp' || !docs.length) return;
    const target =
      docs.find((d) => d.id === groupId) ??
      docs.find((d) => !d.type) ??
      docs[docs.length - 1];
    if (target) {
      setGroupId(target.id);
      setGroupType(target.type ?? '');
      setGroupYear(target.year ?? '');
    }
  }, [view, docs, groupId]);

  useEffect(() => {
    if (!rvId) return;
    const d = docs.find((x) => x.id === rvId);
    if (d) {
      setRvStatus(d.status ?? '');
      setRvNote(d.note ?? '');
      setRvErr('');
    }
  }, [rvId, docs]);

  const goTo = (nextView: ViewKey) => {
    setView(nextView);
    setSelId(null);
    setRvId(null);
    setFlash(null);
    setUploadErr('');
    setGroupErr('');
    setRvErr('');
    if (token) void syncDocs(token);
  };

  const handleSetupSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setLoginErr('');
    setSetupSuccess('');
    setAuthBusy(true);
    try {
      const res = await setupPasscodes(setupGuruPw, setupKepsekPw, setupGuruName);
      syncAuthMeta(res);
      setAddingGuru(false);
      setSetupGuruPw('');
      setSetupKepsekPw('');
      setSetupSuccess('Kata sandi Guru dan Kepala Sekolah tersimpan. Silakan masuk.');
    } catch (err) {
      setLoginErr(err instanceof Error ? err.message : 'Gagal menyimpan kata sandi.');
    } finally {
      setAuthBusy(false);
    }
  };

  const handleAddGuruSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setLoginErr('');
    setSetupSuccess('');
    const cleanName = newGuruName.trim();
    if (cleanName.length < 2) {
      setLoginErr('Nama guru minimal 2 karakter.');
      return;
    }
    if (newGuruPw.length < 4) {
      setLoginErr('Kata sandi guru minimal 4 karakter.');
      return;
    }
    if (!newGuruKepsekPw) {
      setLoginErr('Masukkan kata sandi Kepala Sekolah untuk menambah guru.');
      return;
    }
    setAuthBusy(true);
    try {
      const created = await addGuruAccount(cleanName, newGuruPw, newGuruKepsekPw);
      setGurus(created.gurus);
      setSelectedGuruId(created.guru.id);
      setAddingGuru(false);
      setNewGuruName('');
      setNewGuruPw('');
      setNewGuruKepsekPw('');
      setPassword('');
      setSetupSuccess(
        `Akun guru "${created.guru.name}" ditambahkan. Masukkan kata sandinya untuk masuk.`,
      );
    } catch (err) {
      setLoginErr(err instanceof Error ? err.message : 'Gagal menambahkan akun guru.');
    } finally {
      setAuthBusy(false);
    }
  };

  const handleLoginSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setLoginErr('');
    if (pendingRole === 'Guru' && !selectedGuruId) {
      setLoginErr('Tambahkan atau pilih akun guru terlebih dahulu.');
      return;
    }
    setAuthBusy(true);
    try {
      const res = await loginRole(
        pendingRole,
        password,
        pendingRole === 'Guru' ? selectedGuruId : undefined,
      );
      const nextActor = res.actorName || res.role;
      saveStoredSession({ token: res.token, role: res.role, actorName: nextActor });
      setToken(res.token);
      setRole(res.role);
      setActorName(nextActor);
      setPassword('');
      setView('home');
      setFlash(null);
    } catch (err) {
      setLoginErr(err instanceof Error ? err.message : 'Kata sandi salah. Periksa lalu coba lagi.');
    } finally {
      setAuthBusy(false);
    }
  };

  const handleUploadSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!token) return;
    if (!selectedFile) {
      setUploadErr('Pilih berkas dari perangkat Anda.');
      return;
    }
    const ext = selectedFile.name.split('.').pop()?.toLowerCase() ?? '';
    if (!OK_EXT.includes(ext)) {
      setUploadErr(
        'Format berkas tidak didukung. Pilih PDF, Word, Excel, PowerPoint, CSV, teks, atau gambar.',
      );
      return;
    }
    if (selectedFile.size > MAX_BYTES) {
      setUploadErr('Ukuran berkas melebihi 4 MB. Pilih berkas lain.');
      return;
    }

    setUploading(true);
    setUploadErr('');
    const fileToUpload = selectedFile;
    try {
      let created = await uploadDoc(token, fileToUpload, uploadTitle);
      let extraMsg = 'Dokumen tersimpan. Pilih jenis dan tahun ajarannya.';

      if (driveToken) {
        try {
          const uploadedDrive = await uploadBlobToDrive(
            driveToken,
            fileToUpload,
            created,
            driveEmail || 'Akun Google',
            driveConfig?.rootFolderId,
          );
          created = await updateDocDriveInfo(token, created.id, uploadedDrive.driveInfo);
          const nextCfg = await saveDriveConfig(token, {
            rootFolderId: uploadedDrive.rootFolderId,
            rootFolderUrl: uploadedDrive.rootFolderUrl,
            ownerEmail: driveConfig?.ownerEmail || driveEmail || '',
            sharedAnyone: driveConfig?.sharedAnyone ?? false,
            sharedEmails: driveConfig?.sharedEmails ?? [],
          });
          setDriveConfig(nextCfg);
          extraMsg = `Dokumen tersimpan ke arsip & 1 Google Drive (${uploadedDrive.driveInfo.folderPath}). Pilih jenis dan tahun ajarannya.`;
        } catch (driveErr) {
          setDriveMsg([
            'err',
            driveErr instanceof Error
              ? `Dokumen tersimpan di server, namun gagal dikirim ke Google Drive: ${driveErr.message}`
              : 'Dokumen tersimpan di server, namun gagal dikirim ke Google Drive.',
          ]);
        }
      }

      setDocs((prev) => [...prev, created]);
      setUploadTitle('');
      setSelectedFile(null);
      if (uploadFileRef.current) uploadFileRef.current.value = '';
      setGroupId(created.id);
      setGroupType('');
      setGroupYear('');
      setView('grp');
      setFlash(['ok', extraMsg]);
    } catch (err) {
      setUploadErr(err instanceof Error ? err.message : 'Gagal menyimpan dokumen.');
    } finally {
      setUploading(false);
    }
  };

  const handleGroupSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!token || !groupId) return;
    if (!groupType || !groupYear) {
      setGroupErr('Pilih jenis dokumen dan tahun ajaran terlebih dahulu.');
      return;
    }
    setGrouping(true);
    setGroupErr('');
    try {
      const updated = await groupDoc(token, groupId, groupType, groupYear);
      setDocs((prev) => prev.map((d) => (d.id === updated.id ? updated : d)));
      setGroupId('');
      setView('home');
      const { folderPath } = getDocYearMonthLabels(updated);
      if (driveToken && updated.drive?.fileId && updated.drive.folderPath !== folderPath) {
        setDriveConfirm({ kind: 'move_doc', doc: updated, targetPath: folderPath });
      }
      setFlash(['ok', 'Pengelompokan tersimpan.']);
    } catch (err) {
      setGroupErr(err instanceof Error ? err.message : 'Gagal menyimpan pengelompokan.');
    } finally {
      setGrouping(false);
    }
  };

  const handleFindSubmit = (e: FormEvent) => {
    e.preventDefault();
    setAppliedFilter({ q: q.trim(), t: ft, y: fy });
    setSearched(true);
  };

  const handleReviewSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!token || !rvId) return;
    if (!rvStatus) {
      setRvErr('Pilih status tinjauan: Disetujui atau Perlu Catatan.');
      return;
    }
    setReviewing(true);
    setRvErr('');
    try {
      const result = await reviewDoc(token, rvId, rvStatus, rvNote);
      setDocs((prev) => prev.map((d) => (d.id === result.doc.id ? result.doc : d)));
      setRvId(null);
      if (rvStatus === 'Disetujui') {
        if (result.driveSync?.ok) {
          setFlash([
            'ok',
            `Dokumen disetujui, notifikasi dikirim ke Guru, dan berkas otomatis masuk ke Google Drive (${result.driveSync.folderPath}).`,
          ]);
        } else if (result.driveSync?.attempted && !result.driveSync.ok) {
          setFlash([
            'info',
            `Dokumen disetujui dan notifikasi dikirim ke Guru. Sinkronisasi otomatis Google Drive gagal: ${result.driveSync.error || 'Periksa konfigurasi Apps Script.'}`,
          ]);
        } else {
          setFlash(['ok', 'Dokumen disetujui dan notifikasi dikirim ke Guru.']);
        }
      } else {
        setFlash(['ok', 'Status tinjauan tersimpan.']);
      }
    } catch (err) {
      setRvErr(err instanceof Error ? err.message : 'Gagal menyimpan status tinjauan.');
    } finally {
      setReviewing(false);
    }
  };

  const handleMarkApprovalsRead = async (docId?: string) => {
    if (!token || role !== 'Guru') return;
    setDocs((prev) =>
      prev.map((d) => {
        if (docId && d.id !== docId) return d;
        const base =
          d.history && d.history.length
            ? d.history
            : d.status === 'Disetujui'
              ? [{ status: 'Disetujui' as const, note: d.note, at: d.ts, by: 'Kepala Sekolah' }]
              : [];
        return {
          ...d,
          history: base.map((h) =>
            h.status === 'Disetujui' ? { ...h, seenByGuru: true } : h,
          ),
        };
      }),
    );
    try {
      await markApprovalsRead(token, docId);
    } catch {
      // Next poll will resync if request fails
    }
  };

  const handleDownload = async (docItem: ArchiveDoc) => {
    if (!token) return;
    setModalErr('');
    try {
      const blob = await fetchFileBlob(token, docItem.fileId, false);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = docItem.fileName || docItem.title;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 2000);
    } catch (err) {
      setModalErr(
        err instanceof Error
          ? err.message
          : 'Berkas tidak dapat diunduh. Periksa koneksi lalu coba lagi.',
      );
    }
  };

  const handleConnectGoogleDrive = async () => {
    if (!token) return;
    setDriveBusy(true);
    setDriveMsg(null);
    try {
      const { user, accessToken } = await signInWithGoogleDrive();
      const email = user.email || user.displayName || 'Akun Google';
      setDriveToken(accessToken);
      setDriveEmail(email);

      const { yearLabel, monthLabel } = getDocYearMonthLabels({
        year: null,
        ts: Date.now(),
      });
      const { rootFolder } = await ensureArchiveFolderHierarchy(
        accessToken,
        yearLabel,
        monthLabel,
        driveConfig?.rootFolderId,
      );
      const nextCfg = await saveDriveConfig(token, {
        rootFolderId: rootFolder.id,
        rootFolderUrl:
          rootFolder.webViewLink || `https://drive.google.com/drive/folders/${rootFolder.id}`,
        ownerEmail: driveConfig?.ownerEmail || email,
        sharedAnyone: driveConfig?.sharedAnyone ?? false,
        sharedEmails: driveConfig?.sharedEmails ?? [],
      });
      setDriveConfig(nextCfg);
      setDriveMsg([
        'ok',
        `Google Drive terhubung (${email}). Folder "Arsip Paudqu Attakwin" siap dipakai.`,
      ]);
    } catch (err) {
      setDriveMsg([
        'err',
        err instanceof Error ? err.message : 'Gagal menghubungkan Google Drive.',
      ]);
    } finally {
      setDriveBusy(false);
    }
  };

  const handleDisconnectGoogleDrive = async () => {
    setDriveBusy(true);
    try {
      await signOutGoogleDrive();
      setDriveToken(null);
      setDriveEmail('');
      setDriveMsg(['info', 'Koneksi Google Drive di browser ini diputuskan.']);
    } finally {
      setDriveBusy(false);
    }
  };

  const handleSaveDriveFolderUrl = async (e: FormEvent) => {
    e.preventDefault();
    if (!token) return;
    const raw = driveUrlInput.trim();
    const folderId = extractDriveFolderId(raw);
    if (!folderId) {
      setDriveMsg([
        'err',
        'Masukkan tautan folder Google Drive yang valid (contoh: https://drive.google.com/drive/folders/...).',
      ]);
      return;
    }
    setDriveBusy(true);
    setDriveMsg(null);
    try {
      const normalizedUrl = raw.startsWith('https://')
        ? raw
        : `https://drive.google.com/drive/folders/${folderId}`;
      const nextCfg = await saveDriveConfig(token, {
        rootFolderId: folderId,
        rootFolderUrl: normalizedUrl,
        ownerEmail: driveConfig?.ownerEmail || 'Drive Sekolah',
        sharedAnyone: true,
        sharedEmails: driveConfig?.sharedEmails ?? [],
      });
      setDriveConfig(nextCfg);
      setDriveUrlInput('');
      setShowDrivePreview(true);
      setDriveMsg([
        'ok',
        'Tautan 1 Google Drive sekolah tersimpan. Guru dan Kepala Sekolah dapat melihat isi Drive dan mengunduh.',
      ]);
    } catch (err) {
      setDriveMsg([
        'err',
        err instanceof Error ? err.message : 'Gagal menyimpan tautan folder Google Drive.',
      ]);
    } finally {
      setDriveBusy(false);
    }
  };

  const executeDriveConfirmedAction = async () => {
    if (!token || !driveToken || !driveConfirm) return;
    setDriveBusy(true);
    setDriveMsg(null);
    try {
      if (driveConfirm.kind === 'sync_one' || driveConfirm.kind === 'sync_all') {
        const targets =
          driveConfirm.kind === 'sync_one' ? [driveConfirm.doc] : driveConfirm.docs;
        let syncedCount = 0;
        let latestRootId = driveConfig?.rootFolderId;
        let latestRootUrl = driveConfig?.rootFolderUrl || '';

        for (const docItem of targets) {
          const blob = await fetchFileBlob(token, docItem.fileId, false);
          const result = await uploadBlobToDrive(
            driveToken,
            blob,
            docItem,
            driveEmail || 'Akun Google',
            latestRootId,
          );
          latestRootId = result.rootFolderId;
          latestRootUrl = result.rootFolderUrl;
          const updated = await updateDocDriveInfo(token, docItem.id, result.driveInfo);
          setDocs((prev) => prev.map((d) => (d.id === updated.id ? updated : d)));
          syncedCount += 1;
        }

        if (latestRootId && latestRootUrl) {
          const nextCfg = await saveDriveConfig(token, {
            rootFolderId: latestRootId,
            rootFolderUrl: latestRootUrl,
            ownerEmail: driveConfig?.ownerEmail || driveEmail || '',
            sharedAnyone: driveConfig?.sharedAnyone ?? false,
            sharedEmails: driveConfig?.sharedEmails ?? [],
          });
          setDriveConfig(nextCfg);
        }

        setDriveMsg([
          'ok',
          `${syncedCount} berkas berhasil dikirim ke 1 Google Drive dalam folder Tahun / Bulan.`,
        ]);
      } else if (driveConfirm.kind === 'move_doc' && driveConfirm.doc.drive?.fileId) {
        const moved = await moveDriveFileToYearMonth(
          driveToken,
          driveConfirm.doc.drive.fileId,
          driveConfirm.doc,
          driveEmail || 'Akun Google',
          driveConfig?.rootFolderId,
        );
        const updated = await updateDocDriveInfo(
          token,
          driveConfirm.doc.id,
          moved.driveInfo,
        );
        setDocs((prev) => prev.map((d) => (d.id === updated.id ? updated : d)));
        setDriveMsg([
          'ok',
          `Berkas di Google Drive dipindahkan ke folder ${moved.driveInfo.folderPath}.`,
        ]);
      } else if (driveConfirm.kind === 'share_folder') {
        const { yearLabel, monthLabel } = getDocYearMonthLabels({
          year: null,
          ts: Date.now(),
        });
        const { rootFolder } = await ensureArchiveFolderHierarchy(
          driveToken,
          yearLabel,
          monthLabel,
          driveConfig?.rootFolderId,
        );
        const emails = shareEmailsInput
          .split(/[\s,;]+/)
          .map((s) => s.trim())
          .filter((s) => s.includes('@'));

        await shareDriveRootFolder(driveToken, rootFolder.id, {
          shareAnyone: shareAnyoneInput,
          emails,
        });

        const nextCfg = await saveDriveConfig(token, {
          rootFolderId: rootFolder.id,
          rootFolderUrl:
            rootFolder.webViewLink || `https://drive.google.com/drive/folders/${rootFolder.id}`,
          ownerEmail: driveConfig?.ownerEmail || driveEmail || '',
          sharedAnyone: shareAnyoneInput,
          sharedEmails: emails,
        });
        setDriveConfig(nextCfg);
        setDriveMsg([
          'ok',
          'Izin akses folder 1 Google Drive berhasil diperbarui untuk Guru & Kepala Sekolah.',
        ]);
      }
      setDriveConfirm(null);
    } catch (err) {
      setDriveMsg([
        'err',
        err instanceof Error ? err.message : 'Gagal menjalankan aksi Google Drive.',
      ]);
      setDriveConfirm(null);
    } finally {
      setDriveBusy(false);
    }
  };

  // Login View
  if (!role || !token) {
    const roles: [UserRole, string, string, ViewKey][] = [
      ['Guru', 'Unggah dan kelola dokumen kelas', 'bg-role-guru', 'upload'],
      ['Kepala Sekolah', 'Tinjau dokumen para guru', 'bg-role-kepsek', 'review'],
    ];

    return (
      <main className="lg">
        <section className="lgl">
          <h1>
            Arsip Paudqu
            <br />
            Attakwin
          </h1>
          <div className="rb" />
          <p>Simpan dan temukan kembali RPPM, RPPH, laporan, dan worksheet dengan mudah.</p>
          <div className="chips">
            <b className="c-rppm">RPPM</b>
            <b className="c-rpph">RPPH</b>
            <b className="c-laporan">Laporan</b>
            <b className="c-worksheet">Worksheet</b>
          </div>
          <div className="ucs">
            <div>
              <i className="c-rppm">UC-01, 02</i>Unggah dan kelompokkan dokumen (Guru)
            </div>
            <div>
              <i className="c-laporan">UC-03, 04</i>Cari dan unduh dokumen (Guru, Kepala Sekolah)
            </div>
            <div>
              <i className="c-rpph">UC-05</i>Review dokumen: Disetujui / Perlu Catatan (Kepala Sekolah)
            </div>
          </div>
        </section>

        {authConfigured === false ? (
          <form className="lgr" onSubmit={handleSetupSubmit}>
            <h2>Atur kata sandi</h2>
            <p className="sub">Tentukan akun guru pertama dan kata sandi Kepala Sekolah.</p>
            <label htmlFor="setup-guru-name">Nama Guru pertama</label>
            <input
              type="text"
              id="setup-guru-name"
              placeholder="Contoh: Bu Siti"
              value={setupGuruName}
              onChange={(e) => setSetupGuruName(e.target.value)}
              minLength={2}
              required
            />
            <label htmlFor="setup-guru-pw">Kata sandi Guru pertama</label>
            <input
              type={showPw ? 'text' : 'password'}
              id="setup-guru-pw"
              value={setupGuruPw}
              onChange={(e) => setSetupGuruPw(e.target.value)}
              minLength={4}
              required
            />
            <label htmlFor="setup-kepsek-pw">Kata sandi Kepala Sekolah</label>
            <input
              type={showPw ? 'text' : 'password'}
              id="setup-kepsek-pw"
              value={setupKepsekPw}
              onChange={(e) => setSetupKepsekPw(e.target.value)}
              minLength={4}
              required
            />
            <label className="cb">
              <input
                type="checkbox"
                checked={showPw}
                onChange={(e) => setShowPw(e.target.checked)}
              />{' '}
              Tampilkan kata sandi
            </label>
            {loginErr && (
              <div className="msg err" role="alert">
                {loginErr}
              </div>
            )}
            <button type="submit" className="go" disabled={authBusy}>
              {authBusy ? 'Menyimpan...' : 'Simpan kata sandi'}
            </button>
          </form>
        ) : (
          (() => {
            const guruOptions: GuruProfile[] = [
              ...gurus,
              ...(hasDefaultGuru ? [{ id: '__default__', name: 'Guru (Umum)' }] : []),
            ];
            const isAddingGuruMode = pendingRole === 'Guru' && (addingGuru || guruOptions.length === 0);

            return (
              <form
                className="lgr"
                onSubmit={isAddingGuruMode ? handleAddGuruSubmit : handleLoginSubmit}
              >
                <h2>Masuk sistem</h2>
                <p className="sub">Pilih peran untuk membuka arsip.</p>
                {setupSuccess && (
                  <div className="msg ok" role="status">
                    {setupSuccess}
                  </div>
                )}
                <b className="pl">Peran</b>
                {roles.map(([name, desc, bgCls, iconName]) => (
                  <button
                    key={name}
                    type="button"
                    className={`rl${name === pendingRole ? ' on' : ''}`}
                    onClick={() => {
                      setPendingRole(name);
                      setLoginErr('');
                      setSetupSuccess('');
                    }}
                  >
                    <span className={bgCls}>
                      <NavIcon name={iconName} />
                    </span>
                    <span className="tx">
                      <b>{name}</b>
                      <small>{desc}</small>
                    </span>
                  </button>
                ))}

                {pendingRole === 'Guru' && (
                  <div className="guru-box">
                    <div className="flex items-center justify-between gap-2 mb-1.5">
                      <b className="text-[15px]">Opsi akun Guru</b>
                      {guruOptions.length > 0 && (
                        <button
                          type="button"
                          className="btn link text-[15px]"
                          onClick={() => {
                            setAddingGuru((prev) => !prev);
                            setLoginErr('');
                            setSetupSuccess('');
                          }}
                        >
                          {isAddingGuruMode ? 'Pilih guru yang ada' : '+ Tambah guru'}
                        </button>
                      )}
                    </div>

                    {isAddingGuruMode ? (
                      <>
                        <label htmlFor="new-guru-name" className="mt-1">
                          Nama guru baru
                        </label>
                        <input
                          type="text"
                          id="new-guru-name"
                          placeholder="Contoh: Bu Siti / Pak Ahmad"
                          value={newGuruName}
                          onChange={(e) => setNewGuruName(e.target.value)}
                          minLength={2}
                          maxLength={60}
                          required
                        />
                        <label htmlFor="new-guru-pw">Kata sandi khusus guru ini</label>
                        <input
                          type={showPw ? 'text' : 'password'}
                          id="new-guru-pw"
                          placeholder="Minimal 4 karakter"
                          value={newGuruPw}
                          onChange={(e) => setNewGuruPw(e.target.value)}
                          minLength={4}
                          maxLength={128}
                          required
                        />
                        <label htmlFor="new-guru-kepsek-pw">Kata sandi Kepala Sekolah</label>
                        <input
                          type={showPw ? 'text' : 'password'}
                          id="new-guru-kepsek-pw"
                          placeholder="Verifikasi sandi Kepala Sekolah"
                          value={newGuruKepsekPw}
                          onChange={(e) => setNewGuruKepsekPw(e.target.value)}
                          required
                        />
                      </>
                    ) : (
                      <>
                        <label htmlFor="guru-select" className="mt-1">
                          Pilih nama Guru
                        </label>
                        <select
                          id="guru-select"
                          value={selectedGuruId}
                          onChange={(e) => {
                            setSelectedGuruId(e.target.value);
                            setPassword('');
                            setLoginErr('');
                          }}
                        >
                          {guruOptions.map((g) => (
                            <option key={g.id} value={g.id}>
                              {g.name}
                            </option>
                          ))}
                        </select>
                      </>
                    )}
                  </div>
                )}

                {!isAddingGuruMode && (
                  <>
                    <label htmlFor="pw-input">
                      Kata sandi{' '}
                      {pendingRole === 'Guru' && selectedGuruId
                        ? `(${guruOptions.find((g) => g.id === selectedGuruId)?.name || 'Guru'})`
                        : ''}
                    </label>
                    <input
                      type={showPw ? 'text' : 'password'}
                      id="pw-input"
                      autoComplete="current-password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                    />
                  </>
                )}

                <label className="cb">
                  <input
                    type="checkbox"
                    checked={showPw}
                    onChange={(e) => setShowPw(e.target.checked)}
                  />{' '}
                  Tampilkan kata sandi
                </label>
                {loginErr && (
                  <div className="msg err" role="alert">
                    {loginErr}
                  </div>
                )}
                <button type="submit" className="go" disabled={authBusy || authConfigured === null}>
                  {authBusy
                    ? 'Memproses...'
                    : isAddingGuruMode
                      ? 'Simpan & tambah guru'
                      : 'Masuk'}
                </button>
              </form>
            );
          })()
        )}
      </main>
    );
  }

  const countByType = (t: DocType) => docs.filter((d) => d.type === t).length;
  const unreviewedCount = docs.filter((d) => !d.status).length;
  const ungroupedCount = docs.filter((d) => !d.type).length;

  const navTabs: [ViewKey, string][] = [
    ['home', 'Beranda'],
    ...(role === 'Guru' ? ([['upload', 'Unggah'], ['grp', 'Kelompok']] as [ViewKey, string][]) : []),
    ['find', 'Cari'],
    ...(role === 'Kepala Sekolah' ? ([['review', 'Tinjau']] as [ViewKey, string][]) : []),
  ];

  const foundDocs = searched
    ? docs.filter(
        (d) =>
          (!appliedFilter.q ||
            d.title.toLowerCase().includes(appliedFilter.q.toLowerCase())) &&
          (!appliedFilter.t || d.type === appliedFilter.t) &&
          (!appliedFilter.y || d.year === appliedFilter.y),
      )
    : [];

  const reviewTarget = rvId ? docs.find((x) => x.id === rvId) ?? null : null;

  const approvalHistory = docs
    .flatMap((d) =>
      (d.history && d.history.length
        ? d.history
        : d.status
          ? [{ status: d.status, note: d.note, at: d.ts, by: 'Kepala Sekolah' }]
          : []
      ).map((h, idx) => ({
        key: `${d.id}-${h.at}-${idx}`,
        docId: d.id,
        title: d.title,
        type: d.type,
        year: d.year,
        ...h,
      })),
    )
    .sort((a, b) => b.at - a.at);

  const selectedDocHistory = selectedDoc
    ? (selectedDoc.history && selectedDoc.history.length
        ? [...selectedDoc.history]
        : selectedDoc.status
          ? [{ status: selectedDoc.status, note: selectedDoc.note, at: selectedDoc.ts, by: 'Kepala Sekolah' }]
          : []
      ).sort((a, b) => b.at - a.at)
    : [];

  const reviewTargetHistory = reviewTarget
    ? (reviewTarget.history && reviewTarget.history.length
        ? [...reviewTarget.history]
        : reviewTarget.status
          ? [{ status: reviewTarget.status, note: reviewTarget.note, at: reviewTarget.ts, by: 'Kepala Sekolah' }]
          : []
      ).sort((a, b) => b.at - a.at)
    : [];

  const unreadApprovals =
    role === 'Guru'
      ? docs
          .flatMap((d) => {
            if (d.status !== 'Disetujui') return [];
            const historyList =
              d.history && d.history.length
                ? [...d.history].sort((a, b) => b.at - a.at)
                : [{ status: 'Disetujui' as const, note: d.note, at: d.ts, by: 'Kepala Sekolah', seenByGuru: false }];
            const latestApproved = historyList.find((h) => h.status === 'Disetujui');
            if (!latestApproved || latestApproved.seenByGuru === true) return [];
            return [{ doc: d, at: latestApproved.at, note: latestApproved.note, by: latestApproved.by }];
          })
          .sort((a, b) => b.at - a.at)
      : [];

  return (
    <>
      <div className="wrap">
        <header>
          <div className="logo">A</div>
          <div>
            <h1>Arsip Ajar</h1>
            <small>Paudqu Attakwin</small>
          </div>
          <div className="who">
            {role === 'Guru' && actorName && actorName !== 'Guru' ? `Guru · ${actorName}` : role}
            <br />
            <button
              type="button"
              className="btn link"
              aria-label="Ubah ukuran huruf"
              onClick={() => setFsIdx((prev) => (prev + 1) % 3)}
            >
              Huruf: {['normal', 'besar', 'sangat besar'][fsIdx]}
            </button>
            <br />
            <button
              type="button"
              className="btn link"
              onClick={() => {
                saveStoredSession(null);
                setToken(null);
                setRole(null);
                setActorName('');
                setDocs([]);
                setSelId(null);
                setRvId(null);
                setFlash(null);
              }}
            >
              Keluar
            </button>
          </div>
        </header>

        <main>
          {role === 'Guru' && unreadApprovals.length > 0 && (
            <div className="msg ok" role="status" aria-live="polite">
              <strong>
                Notifikasi: {unreadApprovals.length} dokumen sudah disetujui oleh Kepala Sekolah
              </strong>
              <div className="mt-2">
                {unreadApprovals.map((item) => (
                  <div
                    key={item.doc.id}
                    className="py-1.5 border-t border-black/10 flex flex-wrap items-center justify-between gap-2"
                  >
                    <div>
                      <div>
                        ✓ <strong>{item.doc.title}</strong> sudah disetujui ·{' '}
                        {formatDateTime(item.at)}
                      </div>
                      {item.note && (
                        <div className="text-[14px] font-normal">Catatan: {item.note}</div>
                      )}
                    </div>
                    <button
                      type="button"
                      className="btn link"
                      onClick={() => {
                        setSelId(item.doc.id);
                        void handleMarkApprovalsRead(item.doc.id);
                      }}
                    >
                      Lihat dokumen
                    </button>
                  </div>
                ))}
              </div>
              <div className="mt-2">
                <button
                  type="button"
                  className="btn sec"
                  onClick={() => void handleMarkApprovalsRead()}
                >
                  Tandai sudah dibaca
                </button>
              </div>
            </div>
          )}
          {view === 'home' && (
            <>
              {flash && (
                <div className={`msg ${flash[0]}`} role="status">
                  {flash[1]}
                </div>
              )}
              <div className="hero">
                <small className="font-extrabold opacity-90">{tgl()}</small>
                <h2>
                  Assalamu’alaikum,
                  <br />
                  {hi()}, {role === 'Guru' ? 'Bapak/Ibu Guru' : 'Bapak/Ibu Kepala Sekolah'}
                </h2>
                <p>
                  Selamat datang di Arsip Ajar Paudqu Attakwin.{' '}
                  {docs.length
                    ? `${docs.length} dokumen tersimpan rapi di satu tempat.`
                    : 'Arsip masih kosong. Siap menyimpan dokumen pertama.'}
                </p>
                <button
                  type="button"
                  className="btn"
                  onClick={() => goTo(role === 'Guru' ? 'upload' : 'review')}
                >
                  {role === 'Guru' ? 'Unggah dokumen' : 'Tinjau dokumen'}
                </button>
                <svg className="art" viewBox="0 0 400 110" aria-hidden="true">
                  <circle cx="330" cy="40" r="26" fill="#f6b93b" />
                  <ellipse cx="90" cy="34" rx="34" ry="12" fill="#fff" opacity=".9" />
                  <ellipse cx="116" cy="28" rx="22" ry="10" fill="#fff" opacity=".9" />
                  <path d="M0 110V78q70-40 150-12t140-8q70 8 110-6v58z" fill="#0f6b66" />
                  <path d="M0 110V92q90-26 180-6t220-2v26z" fill="#1f9a8f" />
                  <rect x="170" y="74" width="60" height="12" rx="3" fill="#f6b93b" />
                  <rect x="176" y="62" width="50" height="12" rx="3" fill="#e0524d" />
                  <rect x="182" y="50" width="40" height="12" rx="3" fill="#2f80c9" />
                </svg>
              </div>

              <div className="tiles">
                {(role === 'Guru'
                  ? ([
                      ['upload', 'c-upload', 'Unggah dokumen', 'Simpan RPPM, RPPH, laporan, worksheet'],
                      ['grp', 'c-grp', 'Kelompokkan', 'Atur jenis dan tahun ajaran'],
                      ['find', 'c-find', 'Cari dokumen lama', 'Temukan referensi 2–3 tahun lalu'],
                    ] as [ViewKey, string, string, string][])
                  : ([
                      ['review', 'c-review', 'Tinjau dokumen', 'Setujui atau beri catatan'],
                      ['find', 'c-find', 'Cari dokumen', 'Temukan arsip dengan cepat'],
                    ] as [ViewKey, string, string, string][])
                ).map(([goKey, cls, title, sub]) => (
                  <button
                    key={goKey}
                    type="button"
                    className={`tile ${cls}`}
                    onClick={() => goTo(goKey)}
                  >
                    <span>
                      <NavIcon name={goKey} />
                    </span>
                    <b>{title}</b>
                    <small>{sub}</small>
                  </button>
                ))}
              </div>

              <h2 className="sh">Isi arsip</h2>
              <div className="stats">
                {TYPES.map((t) => (
                  <div key={t} className={`stat ${typeClass(t)}`}>
                    <b>{countByType(t)}</b>
                    <span>{t}</span>
                  </div>
                ))}
              </div>

              {role === 'Kepala Sekolah' && (
                <div className="msg info">{unreviewedCount} dokumen belum ditinjau.</div>
              )}

              <h2 className="sh">Cara mudah memakai</h2>
              <ol className="steps">
                {(role === 'Guru'
                  ? [
                      'Unggah berkas dokumen',
                      'Pilih jenis dan tahun ajaran',
                      'Cari dan unduh kapan saja',
                    ]
                  : ['Cari dokumen guru', 'Buka dan baca isinya', 'Beri status tinjauan']
                ).map((stepText, idx) => (
                  <li key={stepText}>
                    <b>{idx + 1}</b>
                    {stepText}
                  </li>
                ))}
              </ol>

              <div className="card">
                <h2 className="sh mt-0 mb-1.5">Terakhir ditambahkan</h2>
                {docs.length ? (
                  [...docs]
                    .reverse()
                    .slice(0, 4)
                    .map((d) => <DocRow key={d.id} doc={d} onOpen={setSelId} />)
                ) : (
                  <div className="empty">
                    <svg viewBox="0 0 120 90" width="120" className="mx-auto" aria-hidden="true">
                      <path d="M8 20h36l8 10h60v50H8z" fill="#f6b93b" />
                      <path d="M8 38h104v42H8z" fill="#ffd978" />
                      <circle cx="92" cy="22" r="10" fill="#1f9a8f" />
                    </svg>
                    <br />
                    Belum ada dokumen.{' '}
                    {role === 'Guru'
                      ? 'Mulai dengan menekan Unggah dokumen.'
                      : 'Dokumen akan muncul setelah guru mengunggah.'}
                  </div>
                )}
              </div>

              <div className="card">
                <h2 className="sh mt-0 mb-1.5">1 Google Drive Sekolah (Lihat &amp; Unduh)</h2>
                <p className="text-(--mut) text-[15px] mt-0 mb-3">
                  Guru dan Kepala Sekolah dapat melihat isi folder Google Drive sekolah (tersusun
                  per Tahun dan per Bulan) serta mengunduh berkas tanpa perlu masuk akun Google.
                </p>

                {driveMsg && (
                  <div className={`msg ${driveMsg[0]}`} role="status">
                    {driveMsg[1]}
                  </div>
                )}

                <div className="prev mb-3">
                  <div>
                    <strong>Status Drive Sekolah:</strong>{' '}
                    {driveConfig?.rootFolderUrl ? (
                      <>
                        Aktif ({driveConfig.ownerEmail || 'Folder Sekolah'}) · Mode Lihat &amp; Unduh
                      </>
                    ) : (
                      'Belum ditautkan. Tempel tautan folder Drive di pengaturan admin atau isi GOOGLE_DRIVE_FOLDER_URL di server.'
                    )}
                  </div>
                  <div className="mt-1">
                    <strong>Otomatis ke Drive saat Disetujui Kepsek (paudqu / tahun ajaran / bulan):</strong>{' '}
                    {driveConfig?.webhookConfigured
                      ? 'Aktif (Apps Script terhubung)'
                      : 'Belum diatur — isi GOOGLE_DRIVE_WEBHOOK_URL di Vercel setelah deploy Google Apps Script.'}
                  </div>
                  {driveToken && (
                    <div className="mt-1">
                      <strong>Akun admin terhubung:</strong> {driveEmail}
                    </div>
                  )}
                </div>

                {driveConfig?.rootFolderUrl && (
                  <>
                    <div className="row mb-3">
                      {driveConfig.rootFolderId &&
                        /^[a-zA-Z0-9_-]{10,128}$/.test(driveConfig.rootFolderId) && (
                          <button
                            type="button"
                            className="btn"
                            onClick={() => setShowDrivePreview((prev) => !prev)}
                          >
                            {showDrivePreview ? 'Tutup Isi Drive' : 'Lihat Isi Drive di Sini'}
                          </button>
                        )}
                      <a
                        href={driveConfig.rootFolderUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="btn sec"
                      >
                        Buka Google Drive (Lihat &amp; Unduh)
                      </a>
                    </div>

                    {showDrivePreview &&
                      driveConfig.rootFolderId &&
                      /^[a-zA-Z0-9_-]{10,128}$/.test(driveConfig.rootFolderId) && (
                        <div className="mb-3">
                          <iframe
                            title="Isi Folder 1 Google Drive Sekolah"
                            src={`https://drive.google.com/embeddedfolderview?id=${encodeURIComponent(driveConfig.rootFolderId)}#list`}
                            className="w-full h-[380px] rounded-xl border border-(--line) bg-white"
                          />
                          <p className="text-(--mut) text-[14px] mt-1.5 mb-0">
                            Pastikan folder di Google Drive disetel &ldquo;Siapa saja yang memiliki
                            tautan dapat melihat&rdquo; (Viewer) agar daftar berkas tampil dan bisa
                            langsung diunduh.
                          </p>
                        </div>
                      )}
                  </>
                )}

                <details className="mt-2 border-t border-(--line) pt-2.5">
                  <summary className="cursor-pointer font-bold text-[15px] text-(--mut)">
                    Pengaturan Admin Drive (opsional)
                  </summary>
                  <div className="mt-3">
                    <form onSubmit={handleSaveDriveFolderUrl} className="mb-3">
                      <label htmlFor="drive-folder-url" className="mt-0">
                        Tautan Folder 1 Google Drive Sekolah (tanpa login Google)
                      </label>
                      <div className="row mt-1.5">
                        <input
                          type="url"
                          id="drive-folder-url"
                          placeholder="https://drive.google.com/drive/folders/..."
                          value={driveUrlInput}
                          onChange={(e) => setDriveUrlInput(e.target.value)}
                          disabled={driveBusy}
                        />
                        <button type="submit" className="btn sec" disabled={driveBusy}>
                          {driveBusy ? 'Menyimpan...' : 'Simpan Tautan Drive'}
                        </button>
                      </div>
                    </form>

                    <p className="text-(--mut) text-[14px] mt-0 mb-2">
                      Khusus domain yang sudah terdaftar di Firebase Auth (misalnya preview AI
                      Studio), Anda juga bisa menghubungkan akun Google pengelola. Di Vercel, cukup
                      gunakan tautan folder di atas tanpa perlu masuk Google:
                    </p>
                    <div className="row">
                      {!driveToken ? (
                        <GoogleSignInButton
                          onClick={() => void handleConnectGoogleDrive()}
                          disabled={driveBusy}
                        />
                      ) : (
                        <>
                          <button
                            type="button"
                            className="btn sec"
                            onClick={() => void handleDisconnectGoogleDrive()}
                            disabled={driveBusy}
                          >
                            Putuskan Drive
                          </button>
                          {docs.some((d) => !d.drive?.fileId) && (
                            <button
                              type="button"
                              className="btn"
                              disabled={driveBusy}
                              onClick={() =>
                                setDriveConfirm({
                                  kind: 'sync_all',
                                  docs: docs.filter((d) => !d.drive?.fileId),
                                })
                              }
                            >
                              Kirim {docs.filter((d) => !d.drive?.fileId).length} berkas ke 1 Drive
                            </button>
                          )}
                          <button
                            type="button"
                            className="btn sec"
                            disabled={driveBusy}
                            onClick={() => setDriveConfirm({ kind: 'share_folder' })}
                          >
                            Atur akses Guru &amp; Kepsek
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                </details>
              </div>

              <div className="card">
                <h2 className="sh mt-0 mb-1.5">Riwayat persetujuan Kepala Sekolah</h2>
                {approvalHistory.length ? (
                  approvalHistory.slice(0, 8).map((item) => (
                    <button
                      key={item.key}
                      type="button"
                      className="doc"
                      onClick={() => setSelId(item.docId)}
                    >
                      <span className={`ic ${typeClass(item.type)}`}>
                        {item.type ? item.type.slice(0, 4) : '?'}
                      </span>
                      <span>
                        <h3>{item.title}</h3>
                        <small>
                          <StatusTag status={item.status} /> · {item.by} ·{' '}
                          {formatDateTime(item.at)}
                        </small>
                        {item.note && (
                          <small className="mt-1">Catatan: {item.note}</small>
                        )}
                      </span>
                    </button>
                  ))
                ) : (
                  <div className="empty">
                    Belum ada riwayat persetujuan dari Kepala Sekolah.
                  </div>
                )}
              </div>
            </>
          )}

          {view === 'upload' && (
            <>
              <h2>Unggah dokumen</h2>
              {flash && (
                <div className={`msg ${flash[0]}`} role="status">
                  {flash[1]}
                </div>
              )}
              <form className="card" onSubmit={handleUploadSubmit}>
                <label htmlFor="upload-title">
                  Judul dokumen{' '}
                  <span className="font-normal text-(--mut)">(boleh dikosongkan)</span>
                </label>
                <input
                  type="text"
                  id="upload-title"
                  placeholder="Contoh: RPPM Tema Binatang – Pekan 3"
                  value={uploadTitle}
                  onChange={(e) => setUploadTitle(e.target.value)}
                />

                <label htmlFor="upload-file">Pilih berkas</label>
                <input
                  ref={uploadFileRef}
                  type="file"
                  id="upload-file"
                  accept=".pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.csv,.txt,.png,.jpg,.jpeg"
                  onChange={(e) => {
                    setSelectedFile(e.target.files?.[0] ?? null);
                    setUploadErr('');
                  }}
                />
                <p className="text-(--mut) text-[14px] my-1.5">
                  PDF, Word, Excel, PowerPoint, CSV, teks, atau gambar. Maksimal 100 MB.
                </p>
                {selectedFile && !uploadErr && (
                  <div className="msg info">
                    Terpilih: {selectedFile.name} ({formatKb(selectedFile.size)})
                  </div>
                )}
                {uploadErr && (
                  <div className="msg err" role="alert">
                    {uploadErr}
                  </div>
                )}
                <div className="row mt-3.5">
                  <button
                    type="button"
                    className="btn sec"
                    onClick={() => goTo('home')}
                    disabled={uploading}
                  >
                    Batal
                  </button>
                  <button type="submit" className="btn" disabled={uploading}>
                    {uploading ? 'Menyimpan...' : 'Simpan'}
                  </button>
                </div>
              </form>
            </>
          )}

          {view === 'grp' && (
            <>
              <h2>Kelompokkan dokumen</h2>
              {flash && (
                <div className={`msg ${flash[0]}`} role="status">
                  {flash[1]}
                </div>
              )}
              {!docs.length ? (
                <div className="card empty">
                  Belum ada dokumen. Unggah dokumen terlebih dahulu.
                  <br />
                  <br />
                  <div className="row">
                    <button type="button" className="btn sec" onClick={() => goTo('home')}>
                      Kembali ke beranda
                    </button>
                    <button type="button" className="btn" onClick={() => goTo('upload')}>
                      Unggah dokumen
                    </button>
                  </div>
                </div>
              ) : (
                <>
                  {ungroupedCount > 0 && (
                    <div className="msg info">{ungroupedCount} dokumen belum dikelompokkan.</div>
                  )}
                  <form className="card" onSubmit={handleGroupSubmit}>
                    <label htmlFor="gd">Dokumen</label>
                    <select
                      id="gd"
                      value={groupId}
                      onChange={(e) => {
                        const nextId = e.target.value;
                        setGroupId(nextId);
                        const d = docs.find((x) => x.id === nextId);
                        setGroupType(d?.type ?? '');
                        setGroupYear(d?.year ?? '');
                        setGroupErr('');
                      }}
                    >
                      {docs.map((x) => (
                        <option key={x.id} value={x.id}>
                          {x.title}
                        </option>
                      ))}
                    </select>

                    <label htmlFor="gt">Jenis dokumen</label>
                    <select
                      id="gt"
                      value={groupType}
                      onChange={(e) => setGroupType(e.target.value as DocType | '')}
                    >
                      <option value="">Pilih jenis…</option>
                      {TYPES.map((t) => (
                        <option key={t} value={t}>
                          {t}
                        </option>
                      ))}
                    </select>

                    <label htmlFor="gy">Tahun ajaran</label>
                    <select
                      id="gy"
                      value={groupYear}
                      onChange={(e) => setGroupYear(e.target.value as AcademicYear | '')}
                    >
                      <option value="">Pilih tahun ajaran…</option>
                      {YEARS.map((y) => (
                        <option key={y} value={y}>
                          {y}
                        </option>
                      ))}
                    </select>

                    {groupErr && (
                      <div className="msg err" role="alert">
                        {groupErr}
                      </div>
                    )}

                    <div className="row mt-4">
                      <button
                        type="button"
                        className="btn sec"
                        onClick={() => goTo('home')}
                        disabled={grouping}
                      >
                        Kembali ke beranda
                      </button>
                      <button type="submit" className="btn" disabled={grouping}>
                        {grouping ? 'Menyimpan...' : 'Simpan pengelompokan'}
                      </button>
                    </div>
                  </form>
                </>
              )}
            </>
          )}

          {view === 'find' && (
            <>
              <h2>Cari dokumen</h2>
              <form className="card" onSubmit={handleFindSubmit}>
                <label htmlFor="q">Kata kunci</label>
                <input
                  type="text"
                  id="q"
                  value={q}
                  onChange={(e) => setQ(e.target.value)}
                  placeholder="Contoh: binatang, huruf hijaiyah"
                />
                <div className="row">
                  <div>
                    <label htmlFor="t">Jenis</label>
                    <select
                      id="t"
                      value={ft}
                      onChange={(e) => setFt(e.target.value as DocType | '')}
                    >
                      <option value="">Semua</option>
                      {TYPES.map((t) => (
                        <option key={t} value={t}>
                          {t}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label htmlFor="y">Tahun ajaran</label>
                    <select
                      id="y"
                      value={fy}
                      onChange={(e) => setFy(e.target.value as AcademicYear | '')}
                    >
                      <option value="">Semua</option>
                      {YEARS.map((y) => (
                        <option key={y} value={y}>
                          {y}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
                <button type="submit" className="btn big mt-4">
                  Cari
                </button>
              </form>

              {searched &&
                (foundDocs.length ? (
                  <div className="card">
                    <b>{foundDocs.length} dokumen ditemukan</b>
                    {foundDocs.map((d) => (
                      <DocRow key={d.id} doc={d} onOpen={setSelId} />
                    ))}
                  </div>
                ) : (
                  <div className="card empty">
                    Dokumen tidak ditemukan. Ubah kata kunci atau filter, lalu cari lagi.
                  </div>
                ))}
            </>
          )}

          {view === 'review' && (
            <>
              {!docs.length ? (
                <div className="card empty">Belum ada dokumen yang diunggah guru.</div>
              ) : (
                <>
                  <h2>Tinjau dokumen</h2>
                  {flash && (
                    <div className={`msg ${flash[0]}`} role="status">
                      {flash[1]}
                    </div>
                  )}
                  {reviewTarget ? (
                    <form className="card" onSubmit={handleReviewSubmit}>
                      <button
                        type="button"
                        className="btn link"
                        onClick={() => setRvId(null)}
                      >
                        ‹ Kembali ke daftar
                      </button>
                      <h3 className="mt-2">{reviewTarget.title}</h3>
                      <p className="text-(--mut) my-1">
                        {reviewTarget.type || 'Belum dikelompokkan'} ·{' '}
                        {reviewTarget.year || '-'} · diunggah {reviewTarget.by}
                      </p>
                      <div className="prev">
                        Berkas: {reviewTarget.fileName} ({formatKb(reviewTarget.size)}).{' '}
                        <button
                          type="button"
                          className="btn link"
                          onClick={() => void handleDownload(reviewTarget)}
                        >
                          Unduh berkas
                        </button>{' '}
                        untuk membaca isi lengkap.
                        {reviewTarget.drive?.webViewLink && (
                          <div className="mt-1.5">
                            Folder 1 Drive: <strong>{reviewTarget.drive.folderPath}</strong> ·{' '}
                            <a
                              href={reviewTarget.drive.webViewLink}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="btn link"
                            >
                              Buka di Google Drive
                            </a>
                          </div>
                        )}
                      </div>

                      <label>Status tinjauan</label>
                      <div className="radio">
                        <label>
                          <input
                            type="radio"
                            name="st"
                            value="Disetujui"
                            checked={rvStatus === 'Disetujui'}
                            onChange={() => setRvStatus('Disetujui')}
                          />
                          ✓ Disetujui
                        </label>
                        <label>
                          <input
                            type="radio"
                            name="st"
                            value="Perlu Catatan"
                            checked={rvStatus === 'Perlu Catatan'}
                            onChange={() => setRvStatus('Perlu Catatan')}
                          />
                          ✎ Perlu Catatan
                        </label>
                      </div>

                      <label htmlFor="nt">Catatan (opsional)</label>
                      <textarea
                        id="nt"
                        rows={3}
                        value={rvNote}
                        onChange={(e) => setRvNote(e.target.value)}
                      />
                      {rvErr && (
                        <div className="msg err" role="alert">
                          {rvErr}
                        </div>
                      )}
                      <button type="submit" className="btn big mt-4" disabled={reviewing}>
                        {reviewing ? 'Menyimpan...' : 'Simpan tinjauan'}
                      </button>

                      {reviewTargetHistory.length > 0 && (
                        <div className="mt-5">
                          <label>Riwayat proses persetujuan</label>
                          <div className="prev">
                            {reviewTargetHistory.map((h, idx) => (
                              <div
                                key={`${h.at}-${idx}`}
                                className="py-1.5 border-b border-(--line) last:border-b-0"
                              >
                                <StatusTag status={h.status} /> · {h.by} ·{' '}
                                {formatDateTime(h.at)}
                                {h.note && <div className="mt-1">Catatan: {h.note}</div>}
                              </div>
                            ))}
                          </div>
                        </div>
                      )}
                    </form>
                  ) : (
                    <div className="card">
                      {docs.map((d) => (
                        <DocRow key={d.id} doc={d} onOpen={setRvId} reviewMode />
                      ))}
                    </div>
                  )}
                </>
              )}
            </>
          )}
        </main>
      </div>

      <nav className="bnav" aria-label="Menu utama">
        {navTabs.map(([k, label]) => (
          <button
            key={k}
            type="button"
            aria-current={view === k ? 'page' : undefined}
            onClick={() => goTo(k)}
          >
            <NavIcon name={k} />
            {label}
          </button>
        ))}
      </nav>

      {selectedDoc && (
        <div
          className="dlg"
          onClick={(e) => {
            if (e.target === e.currentTarget) setSelId(null);
          }}
        >
          <div role="dialog" aria-modal="true" aria-label="Detail dokumen">
            <h2 className="text-[22px]">{selectedDoc.title}</h2>
            <dl className="kv">
              <dt>Jenis</dt>
              <dd>{selectedDoc.type || 'Belum dikelompokkan'}</dd>
              <dt>Tahun ajaran</dt>
              <dd>{selectedDoc.year || '-'}</dd>
              <dt>Ukuran</dt>
              <dd>{formatKb(selectedDoc.size)}</dd>
              <dt>Berkas</dt>
              <dd className="word-break-all">{selectedDoc.fileName || '-'}</dd>
              <dt>Status</dt>
              <dd>
                <StatusTag status={selectedDoc.status} />
              </dd>
              {selectedDoc.drive?.folderPath && (
                <>
                  <dt>1 Google Drive</dt>
                  <dd>{selectedDoc.drive.folderPath}</dd>
                </>
              )}
              {selectedDoc.note && (
                <>
                  <dt>Catatan</dt>
                  <dd>{selectedDoc.note}</dd>
                </>
              )}
            </dl>

            {selectedDocHistory.length > 0 && (
              <div className="mb-3">
                <strong className="block mb-1.5">Riwayat proses persetujuan</strong>
                <div className="prev">
                  {selectedDocHistory.map((h, idx) => (
                    <div
                      key={`${h.at}-${idx}`}
                      className="py-1.5 border-b border-(--line) last:border-b-0"
                    >
                      <StatusTag status={h.status} /> · {h.by} · {formatDateTime(h.at)}
                      {h.note && <div className="mt-1">Catatan: {h.note}</div>}
                    </div>
                  ))}
                </div>
              </div>
            )}

            {previewSrc && (
              <img
                className="pv"
                alt={`Pratinjau ${selectedDoc.title}`}
                src={previewSrc}
              />
            )}

            <p className="text-(--mut) text-[15px] mt-0 mb-2.5">
              Berkas diunduh dalam format aslinya, jadi bisa dibuka di Excel, Word, atau aplikasi
              lain di perangkat Anda.
            </p>
            {modalErr && (
              <div className="msg err" role="alert">
                {modalErr}
              </div>
            )}
            <div className="row">
              <button
                type="button"
                className="btn sec"
                onClick={() => setSelId(null)}
              >
                Tutup
              </button>
              {selectedDoc.drive?.webViewLink ? (
                <a
                  href={selectedDoc.drive.webViewLink}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="btn sec"
                >
                  Lihat di Google Drive
                </a>
              ) : (
                driveConfig?.rootFolderUrl && (
                  <a
                    href={driveConfig.rootFolderUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="btn sec"
                  >
                    Buka Folder Drive
                  </a>
                )
              )}
              <button
                type="button"
                className="btn"
                onClick={() => void handleDownload(selectedDoc)}
              >
                Unduh dokumen
              </button>
            </div>
          </div>
        </div>
      )}

      {driveConfirm && (
        <div
          className="dlg"
          onClick={(e) => {
            if (e.target === e.currentTarget && !driveBusy) setDriveConfirm(null);
          }}
        >
          <div role="dialog" aria-modal="true" aria-label="Konfirmasi Google Drive">
            <h2 className="text-[22px] mb-2">Konfirmasi Aksi Google Drive</h2>
            {driveConfirm.kind === 'sync_all' && (
              <>
                <p className="mt-0">
                  Kirim <strong>{driveConfirm.docs.length}</strong> berkas ke{' '}
                  <strong>1 Google Drive Sekolah</strong> dalam folder{' '}
                  <strong>Arsip Paudqu Attakwin / Tahun / Bulan</strong>?
                </p>
                <div className="prev mb-3">
                  {driveConfirm.docs.slice(0, 6).map((d) => (
                    <div key={d.id}>
                      • {d.title} ({getDocYearMonthLabels(d).folderPath})
                    </div>
                  ))}
                  {driveConfirm.docs.length > 6 && (
                    <div>...dan {driveConfirm.docs.length - 6} berkas lainnya.</div>
                  )}
                </div>
              </>
            )}
            {driveConfirm.kind === 'sync_one' && (
              <p className="mt-0">
                Simpan berkas <strong>{driveConfirm.doc.title}</strong> ke folder{' '}
                <strong>{getDocYearMonthLabels(driveConfirm.doc).folderPath}</strong> di Google
                Drive?
              </p>
            )}
            {driveConfirm.kind === 'move_doc' && (
              <p className="mt-0">
                Pindahkan berkas <strong>{driveConfirm.doc.title}</strong> di Google Drive ke folder
                baru <strong>{driveConfirm.targetPath}</strong>?
              </p>
            )}
            {driveConfirm.kind === 'share_folder' && (
              <div className="mb-3">
                <p className="mt-0">
                  Perbarui izin akses folder <strong>Arsip Paudqu Attakwin</strong> di Google Drive
                  agar bisa dibuka oleh Guru dan Kepala Sekolah:
                </p>
                <label className="cb flex items-center gap-2 font-bold">
                  <input
                    type="checkbox"
                    checked={shareAnyoneInput}
                    onChange={(e) => setShareAnyoneInput(e.target.checked)}
                  />{' '}
                  Izinkan siapa saja yang memiliki tautan folder untuk melihat berkas
                </label>
                <label htmlFor="drive-share-emails">
                  Email Google Guru / Kepala Sekolah (opsional, pisahkan dengan koma)
                </label>
                <input
                  type="text"
                  id="drive-share-emails"
                  placeholder="contoh: guru@gmail.com, kepsek@gmail.com"
                  value={shareEmailsInput}
                  onChange={(e) => setShareEmailsInput(e.target.value)}
                />
              </div>
            )}

            <div className="row mt-4">
              <button
                type="button"
                className="btn sec"
                disabled={driveBusy}
                onClick={() => setDriveConfirm(null)}
              >
                Batal
              </button>
              <button
                type="button"
                className="btn"
                disabled={driveBusy}
                onClick={() => void executeDriveConfirmedAction()}
              >
                {driveBusy ? 'Memproses...' : 'Konfirmasi'}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
