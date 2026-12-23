import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  BarChart3,
  Building2,
  Check,
  CheckCircle2,
  CloudUpload,
  Copy,
  Database,
  Download,
  ExternalLink,
  FileEdit,
  FilePlus2,
  FolderPlus,
  Loader2,
  Lock,
  LogOut,
  Table2,
  X,
  XCircle,
} from 'lucide-react';
import { ArchiveView } from './components/ArchiveView';
import { CertificatePreview } from './components/CertificatePreview';
import { DashboardView } from './components/DashboardView';
import type { DuplicateResolvePayload } from './components/DuplicateCleanupModal';
import {
  GeneratorView,
  type DriveDocumentAttachments,
} from './components/GeneratorView';
import { GoogleSignInButton } from './components/GoogleSignInButton';
import { LegalPageView, type LegalPageKind } from './components/LegalPageView';
import { PortalLoginView } from './components/PortalLoginView';
import { RegionalMasterView } from './components/RegionalMasterView';
import { SheetsConnectModal } from './components/SheetsConnectModal';
import { WhatsAppNotifModal } from './components/WhatsAppNotifModal';
import {
  DEFAULT_PUSAT_ACCESS_CODE,
  INITIAL_GLOBAL_COUNTER,
  SEED_REGIONALS,
} from './data/seedRegionals';
import {
  buildDriveFolderName,
  discoverMqcSpreadsheetsInDrive,
  findOrCreateMualafDriveFolder,
  GCP_OAUTH_AUDIENCE_URL,
  getDriveAuthState,
  getInMemoryDriveToken,
  isEmailAuthorizedForRegional,
  listMqcDriveArchiveItems,
  matchCertificatesWithDriveItems,
  MQC_DRIVE_PARENT_FOLDER_ID,
  MQC_DRIVE_PARENT_FOLDER_URL,
  OAuthAccessBlockedError,
  parseAllowedGoogleEmails,
  signInWithGoogleAccount,
  signInWithGoogleDrive,
  signOutGoogleDrive,
  subscribeDriveAuth,
  UnauthorizedDomainError,
  uploadBlobToDriveFolder,
  type DriveSpreadsheetCandidate,
} from './services/googleDrive';
import {
  appendMualafRowsToGoogleApi,
  clearMualafSheetInGoogleApi,
  DEFAULT_DATA_SHEET_NAME,
  DEFAULT_USER_SHEET_NAME,
  deleteMualafRowsFromGoogleApi,
  extractSpreadsheetId,
  fetchDataMualafFromGoogleApi,
  fetchPortalUsersFromGoogleApi,
  fetchPublicMualafAndUsersFallback,
  inspectSpreadsheetMetadata,
  parseRegNumberCounters,
  seedUserSheetInGoogleApi,
  upsertUserRowInGoogleApi,
} from './services/googleSheets';
import { getDeploymentLockedSheetsConfig } from './config/sheetsDefaults';
import {
  clearDraftForm,
  clearUnsyncedVault,
  exportDatabaseJson,
  loadDatabase,
  loadDraftForm,
  loadPortalSession,
  loadSheetsConfig,
  parseImportedDatabaseJson,
  removeRecordsFromUnsyncedVault,
  saveDatabase,
  saveDraftForm,
  savePortalSession,
  saveRecordToUnsyncedVault,
  saveSheetsConfig,
  wasLoadedFromAutoLockLink,
} from './storage/mqcStorage';
import type {
  CertificateFormData,
  CertificateRecord,
  DriveUploadedFileMeta,
  MqcDatabase,
  PortalSession,
  PortalUserAccount,
  Regional,
} from './types/mqc';
import {
  buildDatabaseMqc2026Tsv,
  buildRegistrationNumber,
  createInitialFormData,
} from './utils/certificateUtils';
import {
  buildPdfFilename,
  downloadCertificatePdf,
  generateCertificatePdfBlob,
} from './utils/pdfGenerator';
import {
  APPS_SCRIPT_TEMPLATE,
  AppsScriptDriveOutdatedError,
  clearMualafDatabaseViaAppsScript,
  deleteMualafRowsViaAppsScript,
  fetchAllFromAppsScript,
  findOrCreateDriveFolderViaAppsScript,
  mergeSyncedSheetData,
  pushRowsToGoogleSheets,
  pushUsersToAppsScript,
  uploadSingleFileViaAppsScript,
  type SheetsSyncConfig,
} from './utils/sheetsSync';
import {
  buildDrivePdfDownloadUrl,
  type AdminWaNotificationPayload,
} from './utils/whatsappNotification';

type ActiveTab = 'dashboard' | 'generator' | 'archive' | 'regionals';

interface ToastState {
  type: 'success' | 'error';
  message: string;
}

interface PdfExportJob {
  id: string;
  data: CertificateFormData;
  registrationNumber: string;
  filename: string;
  mode: 'download' | 'drive-blob';
}

interface PendingDriveConfirm {
  folderName: string;
  registrationNumber: string;
  birthName: string;
  attachments: DriveDocumentAttachments;
}

type PendingSheetsWrite =
  | {
      kind: 'append_mualaf';
      config: SheetsSyncConfig;
      records: CertificateRecord[];
      title: string;
      description: string;
    }
  | {
      kind: 'delete_mualaf_rows';
      config: SheetsSyncConfig;
      records: CertificateRecord[];
      title: string;
      description: string;
    }
  | {
      kind: 'clear_mualaf_database';
      config: SheetsSyncConfig;
      totalCount: number;
      title: string;
      description: string;
    }
  | {
      kind: 'seed_users';
      config: SheetsSyncConfig;
      users: PortalUserAccount[];
      title: string;
      description: string;
    }
  | {
      kind: 'upsert_user';
      config: SheetsSyncConfig;
      user: PortalUserAccount;
      title: string;
      description: string;
    };

const EMPTY_ATTACHMENTS: DriveDocumentAttachments = {
  ktp: null,
  kk: null,
  identityDoc: null,
  includeCertificatePdf: true,
};

function isSheetsConfigReady(cfg: SheetsSyncConfig): boolean {
  return Boolean(cfg.webhookUrl.trim() || extractSpreadsheetId(cfg.spreadsheetId));
}

function extractDrivePdfLinks(cert?: CertificateRecord | null): {
  drivePdfDownloadUrl?: string;
  drivePdfViewUrl?: string;
} {
  if (!cert?.driveUploadedFiles?.length) return {};
  const pdfFile =
    cert.driveUploadedFiles.find(
      (f) =>
        f.label.toLowerCase().includes('sertifikat') || f.name.toLowerCase().endsWith('.pdf')
    ) ?? null;
  if (!pdfFile) return {};
  const fileId = pdfFile.id?.trim();
  return {
    drivePdfDownloadUrl: fileId ? buildDrivePdfDownloadUrl(fileId) : undefined,
    drivePdfViewUrl:
      pdfFile.webViewLink || (fileId ? `https://drive.google.com/file/d/${fileId}/view` : undefined),
  };
}

export default function App() {
  const [db, setDb] = useState<MqcDatabase>(() => loadDatabase());
  const [portalSession, setPortalSession] = useState<PortalSession | null>(() =>
    loadPortalSession()
  );
  const [legalPage, setLegalPage] = useState<LegalPageKind | null>(() => {
    if (typeof window === 'undefined') return null;
    const p = window.location.pathname.replace(/\/+$/, '').toLowerCase();
    const q = new URLSearchParams(window.location.search).get('page')?.toLowerCase();
    if (p === '/privacy' || q === 'privacy') return 'privacy';
    if (p === '/terms' || q === 'terms') return 'terms';
    return null;
  });

  useEffect(() => {
    const syncFromUrl = () => {
      const p = window.location.pathname.replace(/\/+$/, '').toLowerCase();
      const q = new URLSearchParams(window.location.search).get('page')?.toLowerCase();
      if (p === '/privacy' || q === 'privacy') {
        setLegalPage('privacy');
      } else if (p === '/terms' || q === 'terms') {
        setLegalPage('terms');
      } else {
        setLegalPage(null);
      }
    };
    window.addEventListener('popstate', syncFromUrl);
    return () => window.removeEventListener('popstate', syncFromUrl);
  }, []);

  const handleNavigateLegal = useCallback((target: 'home' | LegalPageKind) => {
    const nextPath = target === 'home' ? '/' : `/${target}`;
    if (typeof window !== 'undefined' && window.location.pathname !== nextPath) {
      window.history.pushState({}, '', nextPath);
    }
    setLegalPage(target === 'home' ? null : target);
  }, []);

  const [sheetsConfig, setSheetsConfig] = useState<SheetsSyncConfig>(() => loadSheetsConfig());
  const [showSheetsModal, setShowSheetsModal] = useState(false);
  const [isSyncingSheets, setIsSyncingSheets] = useState(false);
  const [isMatchingDriveLinks, setIsMatchingDriveLinks] = useState(false);
  const [pendingSheetsWrite, setPendingSheetsWrite] = useState<PendingSheetsWrite | null>(null);
  const [isWritingSheets, setIsWritingSheets] = useState(false);
  const [isDeletingDatabase, setIsDeletingDatabase] = useState(false);
  const [pendingWaNotif, setPendingWaNotif] = useState<AdminWaNotificationPayload | null>(null);
  const [waNotifContext, setWaNotifContext] = useState<{
    cert: CertificateRecord;
    banner?: string;
  } | null>(null);
  const [unauthorizedDomainHost, setUnauthorizedDomainHost] = useState<string | null>(null);
  const [oauthAccessBlocked, setOauthAccessBlocked] = useState(false);
  const [copiedPendingRows, setCopiedPendingRows] = useState(false);

  const [activeTab, setActiveTab] = useState<ActiveTab>('dashboard');
  const [formData, setFormData] = useState<CertificateFormData>(() => {
    const session = loadPortalSession();
    const initialDb = loadDatabase();
    const draft = loadDraftForm();
    if (draft) {
      if (session?.role === 'regional' && session.regionalCode) {
        const reg = initialDb.regionals.find((r) => r.code === session.regionalCode);
        return {
          ...draft,
          regionalCode: session.regionalCode,
          ikrarLocation:
            draft.regionalCode === session.regionalCode
              ? draft.ikrarLocation
              : reg?.defaultLocation ?? draft.ikrarLocation,
        };
      }
      return draft;
    }
    return createInitialFormData(
      initialDb.regionals,
      session?.role === 'regional' ? session.regionalCode : null
    );
  });

  const [editingCertId, setEditingCertId] = useState<string | null>(null);
  const [editingRegNumber, setEditingRegNumber] = useState<string | null>(null);
  const [hasUnsavedFormChanges, setHasUnsavedFormChanges] = useState<boolean>(true);
  const [reprintRecord, setReprintRecord] = useState<CertificateRecord | null>(null);
  const [pdfExportJob, setPdfExportJob] = useState<PdfExportJob | null>(null);
  const [toast, setToast] = useState<ToastState | null>(null);

  // Google Drive & Sheets OAuth Auth states
  const [driveAuthState, setDriveAuthState] = useState(() => getDriveAuthState());
  const [isSigningInDrive, setIsSigningInDrive] = useState(false);
  const [attachments, setAttachments] = useState<DriveDocumentAttachments>(EMPTY_ATTACHMENTS);
  const [pendingDriveConfirm, setPendingDriveConfirm] = useState<PendingDriveConfirm | null>(null);
  const [isUploadingDrive, setIsUploadingDrive] = useState(false);
  const [driveUploadProgress, setDriveUploadProgress] = useState<string | null>(null);
  const [driveUploadError, setDriveUploadError] = useState<{
    message: string;
    needsScriptUpdate: boolean;
  } | null>(null);
  const [copiedDriveScript, setCopiedDriveScript] = useState(false);

  const pdfExportRef = useRef<HTMLDivElement | null>(null);
  const driveBlobResolverRef = useRef<((blob: Blob | null) => void) | null>(null);
  const hasAutoPulledRef = useRef(false);
  const hasAutoPulledPublicRef = useRef(false);

  const isDeploymentLocked = useMemo(
    () => getDeploymentLockedSheetsConfig().isDeploymentLocked,
    []
  );

  const showToast = useCallback((type: 'success' | 'error', message: string) => {
    setToast({ type, message });
  }, []);

  useEffect(() => {
    if (wasLoadedFromAutoLockLink()) {
      showToast(
        'success',
        'Database Google Spreadsheet & Apps Script otomatis terkunci untuk perangkat ini.'
      );
    }
  }, [showToast]);

  useEffect(() => {
    const unsub = subscribeDriveAuth(() => {
      setDriveAuthState(getDriveAuthState());
    });
    return unsub;
  }, []);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 4800);
    return () => window.clearTimeout(timer);
  }, [toast]);

  useEffect(() => {
    saveDatabase(db);
  }, [db]);

  useEffect(() => {
    if (!editingCertId) {
      saveDraftForm(formData);
    }
  }, [formData, editingCertId]);

  useEffect(() => {
    const handleAfterPrint = () => {
      setReprintRecord(null);
    };
    window.addEventListener('afterprint', handleAfterPrint);
    return () => window.removeEventListener('afterprint', handleAfterPrint);
  }, []);

  // Off-screen 210x330mm PDF rendering handler (both direct download and Drive Blob capture)
  useEffect(() => {
    if (!pdfExportJob) return;
    let cancelled = false;

    const runPdfExport = async () => {
      const targetEl = pdfExportRef.current?.firstElementChild as HTMLElement | null;
      if (!targetEl) {
        if (!cancelled) {
          if (pdfExportJob.mode === 'drive-blob') {
            driveBlobResolverRef.current?.(null);
            driveBlobResolverRef.current = null;
          } else {
            showToast('error', 'Elemen pratinjau PDF belum siap.');
          }
          setPdfExportJob(null);
        }
        return;
      }

      try {
        if (pdfExportJob.mode === 'drive-blob') {
          const blob = await generateCertificatePdfBlob(targetEl);
          if (!cancelled) {
            driveBlobResolverRef.current?.(blob);
            driveBlobResolverRef.current = null;
          }
        } else {
          await downloadCertificatePdf(targetEl, pdfExportJob.filename);
          if (!cancelled) {
            showToast('success', `File ${pdfExportJob.filename} (210×330 mm) berhasil diunduh.`);
          }
        }
      } catch (err) {
        if (!cancelled) {
          if (pdfExportJob.mode === 'drive-blob') {
            driveBlobResolverRef.current?.(null);
            driveBlobResolverRef.current = null;
          } else {
            const msg = err instanceof Error ? err.message : 'Gagal membuat file PDF.';
            showToast('error', msg);
          }
        }
      } finally {
        if (!cancelled) {
          setPdfExportJob(null);
        }
      }
    };

    const timer = window.setTimeout(() => {
      void runPdfExport();
    }, 90);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [pdfExportJob, showToast]);

  const isPusat = portalSession?.role === 'pusat';
  const lockedRegionalCode =
    portalSession?.role === 'regional' ? portalSession.regionalCode : null;

  const sheetsConnected = useMemo(() => isSheetsConfigReady(sheetsConfig), [sheetsConfig]);
  const appsScriptDriveReady = useMemo(
    () => Boolean(sheetsConfig.webhookUrl.trim()),
    [sheetsConfig.webhookUrl]
  );

  const activeFormRegional = useMemo(() => {
    const code = lockedRegionalCode ?? formData.regionalCode;
    return db.regionals.find((r) => r.code === code) ?? db.regionals[0];
  }, [db.regionals, lockedRegionalCode, formData.regionalCode]);

  const activeRegionalLoginHint = useMemo(
    () => parseAllowedGoogleEmails(activeFormRegional?.googleEmail)[0],
    [activeFormRegional]
  );

  const isDriveEmailAllowedForActiveRegional = useMemo(
    () =>
      isPusat ||
      isEmailAuthorizedForRegional(driveAuthState.user?.email, activeFormRegional?.googleEmail),
    [isPusat, driveAuthState.user?.email, activeFormRegional]
  );

  const roleScopedCertificatesCount = useMemo(() => {
    if (!lockedRegionalCode) return db.certificates.length;
    const normLocked = lockedRegionalCode.trim().toUpperCase();
    return db.certificates.filter(
      (c) => (c.regionalCode || '').trim().toUpperCase() === normLocked
    ).length;
  }, [db.certificates, lockedRegionalCode]);

  const currentEffectiveRegNumber = useMemo(() => {
    const targetRegional =
      db.regionals.find((r) => r.code === formData.regionalCode) ?? db.regionals[0];
    const autoNum = buildRegistrationNumber({
      globalNumber: db.lastGlobalCounter + 1,
      regionalCode: targetRegional?.code ?? formData.regionalCode,
      regionalNumber: (targetRegional?.lastCounter ?? 0) + 1,
      issueDate: formData.issueDate,
    });
    if (formData.isManualRegNumber) {
      return formData.manualRegNumber.trim() || autoNum;
    }
    if (editingCertId && editingRegNumber) {
      return editingRegNumber;
    }
    return autoNum;
  }, [
    db.regionals,
    db.lastGlobalCounter,
    formData.regionalCode,
    formData.issueDate,
    formData.isManualRegNumber,
    formData.manualRegNumber,
    editingCertId,
    editingRegNumber,
  ]);

  const buildAllPortalUsersList = useCallback(
    (regionalsList: Regional[], pusatPass: string): PortalUserAccount[] => [
      {
        regionalCode: 'PUSAT',
        wilayah: 'Nasional (Semua Regional)',
        role: 'pusat',
        pic: 'Admin Pusat MQC',
        password: pusatPass || DEFAULT_PUSAT_ACCESS_CODE,
        active: true,
        googleEmail: db.pusatGoogleEmail || '',
      },
      ...regionalsList.map((r) => ({
        regionalCode: r.code.toUpperCase(),
        wilayah: r.name,
        role: 'regional' as const,
        pic: r.pic || '-',
        password: r.accessCode || r.code,
        active: r.isActive !== false,
        googleEmail: r.googleEmail || '',
      })),
    ],
    [db.pusatGoogleEmail]
  );

  const handleSignInDrive = useCallback(
    async (loginHint?: string, requireWorkspaceScopes: boolean = false) => {
      setIsSigningInDrive(true);
      try {
        const needsWorkspaceApi = requireWorkspaceScopes || !appsScriptDriveReady;
        if (!needsWorkspaceApi) {
          // Basic Google Account sign-in (no restricted Drive/Sheets scopes, no single-email lock)
          const { user } = await signInWithGoogleAccount();
          setUnauthorizedDomainHost(null);
          setOauthAccessBlocked(false);
          setDriveAuthState(getDriveAuthState());
          showToast('success', `Masuk dengan akun Google (${user.email ?? user.displayName ?? 'Akun Anda'}).`);
          return;
        }

        const effectiveHint =
          typeof loginHint === 'string' && loginHint.trim() ? loginHint.trim() : undefined;
        const { user } = await signInWithGoogleDrive(effectiveHint);
        setUnauthorizedDomainHost(null);
        setOauthAccessBlocked(false);
        setDriveAuthState(getDriveAuthState());
        showToast('success', `Akun Google terhubung (${user.email ?? 'Drive & Sheets'}).`);
      } catch (err) {
        if (err instanceof UnauthorizedDomainError) {
          setUnauthorizedDomainHost(err.hostname);
          setShowSheetsModal(true);
          showToast(
            'error',
            `Domain "${err.hostname}" belum terdaftar di Firebase Authorized Domains. Lihat panduan cepat di jendela Pengaturan Sheets.`
          );
        } else if (err instanceof OAuthAccessBlockedError) {
          setOauthAccessBlocked(true);
          if (!pendingSheetsWrite && !pendingDriveConfirm && activeTab !== 'generator') {
            setShowSheetsModal(true);
          }
          showToast('error', err.message);
        } else {
          const msg = err instanceof Error ? err.message : 'Gagal masuk dengan akun Google.';
          if (msg.includes('Error 403') || msg.toLowerCase().includes('access_denied')) {
            setOauthAccessBlocked(true);
          }
          showToast('error', msg);
        }
      } finally {
        setIsSigningInDrive(false);
      }
    },
    [appsScriptDriveReady, showToast, pendingSheetsWrite, pendingDriveConfirm, activeTab]
  );

  const handleSignOutDrive = useCallback(async () => {
    try {
      await signOutGoogleDrive();
      setDriveAuthState(getDriveAuthState());
      showToast('success', 'Koneksi akun Google diputuskan.');
    } catch {
      showToast('error', 'Gagal memutus koneksi akun Google.');
    }
  }, [showToast]);

  // Read-only pull from Google Sheets (Data_Mualaf + User tabs + automatic Drive link matching)
  const handlePullFromSheets = useCallback(
    async (overrideConfig?: SheetsSyncConfig, silentIfNoToken = false) => {
      const cfg = overrideConfig ?? sheetsConfig;
      if (!isSheetsConfigReady(cfg)) {
        if (!silentIfNoToken) {
          setShowSheetsModal(true);
        }
        return;
      }

      const hasWebhook = Boolean(cfg.webhookUrl.trim());
      const extractedSheetId = extractSpreadsheetId(cfg.spreadsheetId);
      const useAppsScript =
        (cfg.mode === 'apps_script' && hasWebhook) || (!extractedSheetId && hasWebhook);

      setIsSyncingSheets(true);
      try {
        const dataTab = cfg.dataSheetName || DEFAULT_DATA_SHEET_NAME;
        const userTab = cfg.userSheetName || DEFAULT_USER_SHEET_NAME;

        if (useAppsScript) {
          let appsScriptError: Error | null = null;
          try {
            const pulled = await fetchAllFromAppsScript(cfg.webhookUrl);
            setDb((prev) => mergeSyncedSheetData(prev, pulled.records, pulled.users, true));
            const updatedCfg: SheetsSyncConfig = {
              ...cfg,
              mode: 'apps_script',
              spreadsheetId: pulled.spreadsheetId || cfg.spreadsheetId,
              spreadsheetTitle: pulled.title || cfg.spreadsheetTitle,
              dataSheetName: pulled.dataSheetName || cfg.dataSheetName,
              userSheetName: pulled.userSheetName || cfg.userSheetName,
              appsScriptSupportsDrive: pulled.supportsDriveUpload,
              lastSyncedAt: new Date().toISOString(),
            };
            setSheetsConfig(updatedCfg);
            saveSheetsConfig(updatedCfg);
            if (pulled.records.length === 0) {
              showToast(
                'success',
                `Sinkronisasi selesai: Tab "${updatedCfg.dataSheetName || DEFAULT_DATA_SHEET_NAME}" saat ini kosong (0 data). Pembuatan sertifikat baru akan menggunakan penomoran baru dan tetap terkunci.`
              );
            } else {
              const driveExtra =
                pulled.matchedDriveCount > 0
                  ? ` · ${pulled.matchedDriveCount} link Drive cocok`
                  : '';
              showToast(
                'success',
                `Sinkronisasi berhasil: ${pulled.records.length} data dari ${updatedCfg.dataSheetName || DEFAULT_DATA_SHEET_NAME} & ${pulled.users.length} akun dari ${updatedCfg.userSheetName || DEFAULT_USER_SHEET_NAME}${driveExtra}.`
              );
            }
            return;
          } catch (err) {
            appsScriptError = err instanceof Error ? err : new Error('Gagal menarik dari Apps Script.');
          }

          // Fallback automatically if a Spreadsheet ID is also configured
          if (extractedSheetId) {
            const pub = await fetchPublicMualafAndUsersFallback(
              extractedSheetId,
              dataTab,
              userTab
            );
            if (pub.reachable) {
              setDb((prev) => mergeSyncedSheetData(prev, pub.records, pub.users, true));
              const updatedCfg: SheetsSyncConfig = {
                ...cfg,
                spreadsheetId: extractedSheetId,
                dataSheetName: pub.actualSheetName || dataTab,
                lastSyncedAt: new Date().toISOString(),
              };
              setSheetsConfig(updatedCfg);
              saveSheetsConfig(updatedCfg);
              showToast(
                'success',
                pub.records.length === 0
                  ? `Terhubung ke Spreadsheet (${pub.actualSheetName || dataTab}): database saat ini kosong (0 data).`
                  : `Berhasil tarik ${pub.records.length} data dari Spreadsheet (${pub.actualSheetName || dataTab}) melalui mode baca langsung.`
              );
              return;
            }
          }

          if (appsScriptError) {
            throw appsScriptError;
          }
        }

        const spreadsheetId = extractedSheetId;
        if (!spreadsheetId) {
          throw new Error('ID Google Spreadsheet belum valid.');
        }

        const tryPublicCsvFallback = async (authReason?: string): Promise<boolean> => {
          const pub = await fetchPublicMualafAndUsersFallback(spreadsheetId, dataTab, userTab);
          if (!pub.reachable) return false;
          setDb((prev) => mergeSyncedSheetData(prev, pub.records, pub.users, true));
          const updatedCfg: SheetsSyncConfig = {
            ...cfg,
            spreadsheetId,
            dataSheetName: pub.actualSheetName || dataTab,
            userSheetName: userTab,
            lastSyncedAt: new Date().toISOString(),
          };
          setSheetsConfig(updatedCfg);
          saveSheetsConfig(updatedCfg);
          if (pub.records.length === 0) {
            showToast(
              'success',
              `Sinkronisasi selesai: Tab "${pub.actualSheetName || dataTab}" saat ini kosong (0 data). Pembuatan sertifikat baru siap dimulai dengan nomor baru.`
            );
          } else {
            const suffix = authReason ? ` (${authReason})` : ' (Mode Baca Publik)';
            showToast(
              'success',
              `Berhasil tarik ${pub.records.length} data & ${pub.users.length} akun dari "${pub.actualSheetName || dataTab}"${suffix}.`
            );
          }
          return true;
        };

        let token = getInMemoryDriveToken();
        if (!token) {
          if (silentIfNoToken) {
            await tryPublicCsvFallback();
            return;
          }
          try {
            const authRes = await signInWithGoogleDrive();
            setUnauthorizedDomainHost(null);
            setDriveAuthState(getDriveAuthState());
            token = authRes.accessToken;
          } catch (authErr) {
            if (authErr instanceof UnauthorizedDomainError) {
              setUnauthorizedDomainHost(authErr.hostname);
              const ok = await tryPublicCsvFallback(
                `Mode Baca Publik · tambahkan "${authErr.hostname}" di Firebase Console untuk tulis otomatis`
              );
              if (ok) return;
              setShowSheetsModal(true);
              throw authErr;
            }
            // Even if OAuth popup was cancelled/blocked/failed, attempt public CSV fallback for read-only pull!
            const ok = await tryPublicCsvFallback('Mode Baca Publik');
            if (ok) return;
            throw authErr;
          }
        }

        const [meta, mualafRes, userRes] = await Promise.all([
          inspectSpreadsheetMetadata(token, spreadsheetId),
          fetchDataMualafFromGoogleApi(token, spreadsheetId, dataTab),
          fetchPortalUsersFromGoogleApi(token, spreadsheetId, userTab),
        ]);

        // Also enrich missing Drive links from the MQC Google Drive archive folder by Nama & No. Sertifikat
        let enrichedRecords = mualafRes.records;
        let autoMatchedDriveCount = 0;
        if (enrichedRecords.some((r) => !r.driveFolderUrl)) {
          try {
            const driveItems = await listMqcDriveArchiveItems(token, MQC_DRIVE_PARENT_FOLDER_ID);
            const driveMap = matchCertificatesWithDriveItems(enrichedRecords, driveItems);
            enrichedRecords = enrichedRecords.map((rec) => {
              if (rec.driveFolderUrl) return rec;
              const found = driveMap.get(rec.id);
              if (!found) return rec;
              autoMatchedDriveCount += 1;
              return {
                ...rec,
                driveFolderId: found.id,
                driveFolderUrl: found.webViewLink,
              };
            });
          } catch {
            // Non-blocking: continue even if Drive archive scan cannot run
          }
        }

        setDb((prev) => mergeSyncedSheetData(prev, enrichedRecords, userRes.users, true));

        const updatedCfg: SheetsSyncConfig = {
          ...cfg,
          mode: hasWebhook && cfg.mode === 'apps_script' ? 'apps_script' : 'google_api',
          spreadsheetId,
          spreadsheetTitle: meta.title || cfg.spreadsheetTitle,
          dataSheetName: mualafRes.actualSheetName || dataTab,
          userSheetName: userRes.actualSheetName || userTab,
          lastSyncedAt: new Date().toISOString(),
        };
        setSheetsConfig(updatedCfg);
        saveSheetsConfig(updatedCfg);

        if (enrichedRecords.length === 0) {
          showToast(
            'success',
            `Terhubung ke "${meta.title}": tab "${updatedCfg.dataSheetName}" saat ini kosong (0 data). Pembuatan sertifikat baru akan menggunakan penomoran baru dan tetap terkunci.`
          );
        } else {
          const userInfo = userRes.exists
            ? `${userRes.users.length} akun dari tab ${updatedCfg.userSheetName}`
            : `tab ${updatedCfg.userSheetName} belum dibuat`;
          const driveInfo =
            autoMatchedDriveCount > 0 ? ` · ${autoMatchedDriveCount} link Drive dicocokkan` : '';
          showToast(
            'success',
            `Berhasil tarik ${enrichedRecords.length} data dari ${updatedCfg.dataSheetName} (${userInfo}${driveInfo}).`
          );
        }
      } catch (err) {
        if (!silentIfNoToken) {
          const msg =
            err instanceof Error ? err.message : 'Gagal menarik data dari Google Sheets.';
          showToast('error', msg);
        }
      } finally {
        setIsSyncingSheets(false);
      }
    },
    [sheetsConfig, showToast]
  );

  const handleAutoDiscoverDatabase = useCallback(async (): Promise<DriveSpreadsheetCandidate[]> => {
    let token = getInMemoryDriveToken();
    if (!token) {
      const authRes = await signInWithGoogleDrive();
      setUnauthorizedDomainHost(null);
      setDriveAuthState(getDriveAuthState());
      token = authRes.accessToken;
    }
    return discoverMqcSpreadsheetsInDrive(token, MQC_DRIVE_PARENT_FOLDER_ID);
  }, []);

  const handleAutoMatchDriveLinks = useCallback(async () => {
    setIsMatchingDriveLinks(true);
    try {
      const normLocked = lockedRegionalCode ? lockedRegionalCode.trim().toUpperCase() : null;
      const scopedCertificates = normLocked
        ? db.certificates.filter(
            (c) => (c.regionalCode || '').trim().toUpperCase() === normLocked
          )
        : db.certificates;

      if (scopedCertificates.length === 0) {
        showToast('error', 'Belum ada data mualaf untuk dicocokkan dengan berkas Google Drive.');
        return;
      }

      const webhookUrl = sheetsConfig.webhookUrl.trim();
      let items: Awaited<ReturnType<typeof listMqcDriveArchiveItems>> = [];

      if (webhookUrl) {
        const pulled = await fetchAllFromAppsScript(webhookUrl);
        items = pulled.driveItems ?? [];
      } else {
        let token = getInMemoryDriveToken();
        if (!token) {
          try {
            const authRes = await signInWithGoogleDrive(activeRegionalLoginHint);
            setUnauthorizedDomainHost(null);
            setDriveAuthState(getDriveAuthState());
            token = authRes.accessToken;
          } catch (authErr) {
            if (authErr instanceof UnauthorizedDomainError) {
              setUnauthorizedDomainHost(authErr.hostname);
              setShowSheetsModal(true);
            }
            throw authErr;
          }
        }
        items = await listMqcDriveArchiveItems(token, MQC_DRIVE_PARENT_FOLDER_ID);
      }

      if (items.length === 0) {
        showToast(
          'error',
          normLocked
            ? `Belum ditemukan folder berkas Google Drive untuk data Regional ${normLocked}.`
            : 'Tidak ditemukan folder atau file di folder Google Drive MQC. Pastikan Apps Script atau akun Google memiliki akses ke folder arsip.'
        );
        return;
      }

      const matchedMap = matchCertificatesWithDriveItems(scopedCertificates, items);
      let newlyLinked = 0;
      setDb((prev) => ({
        ...prev,
        certificates: prev.certificates.map((cert) => {
          if (normLocked && (cert.regionalCode || '').trim().toUpperCase() !== normLocked) {
            return cert;
          }
          const hit = matchedMap.get(cert.id);
          if (!hit) return cert;
          if (cert.driveFolderUrl === hit.webViewLink) return cert;
          newlyLinked += 1;
          return {
            ...cert,
            driveFolderId: hit.id,
            driveFolderUrl: hit.webViewLink,
          };
        }),
      }));

      if (newlyLinked > 0) {
        showToast(
          'success',
          normLocked
            ? `Berhasil menautkan ${newlyLinked} berkas Google Drive untuk Regional ${normLocked}.`
            : `Berhasil mencocokkan ${newlyLinked} link Google Drive berdasarkan Nama & No. Sertifikat (dari ${items.length} berkas Drive).`
        );
      } else if (matchedMap.size > 0) {
        showToast(
          'success',
          normLocked
            ? `Semua ${matchedMap.size} link berkas Google Drive Regional ${normLocked} sudah terpasang.`
            : `Semua ${matchedMap.size} link Google Drive yang cocok sudah terpasang di Database Mualaf.`
        );
      } else {
        showToast(
          'error',
          normLocked
            ? `Belum ada berkas Google Drive yang cocok dengan data Regional ${normLocked}.`
            : `Dipindai ${items.length} berkas di folder Drive MQC, namun belum ada nama/no. sertifikat yang cocok otomatis. Anda dapat menempel link manual di tombol "Link" pada tiap baris.`
        );
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gagal mencocokkan link Google Drive.';
      showToast('error', msg);
    } finally {
      setIsMatchingDriveLinks(false);
    }
  }, [db.certificates, lockedRegionalCode, sheetsConfig.webhookUrl, activeRegionalLoginHint, showToast]);

  const handleUpdateCertificateDriveUrl = useCallback(
    (certId: string, driveUrl: string) => {
      const clean = driveUrl.trim();
      setDb((prev) => ({
        ...prev,
        certificates: prev.certificates.map((c) =>
          c.id === certId
            ? {
                ...c,
                driveFolderUrl: clean || undefined,
                updatedAt: new Date().toISOString(),
              }
            : c
        ),
      }));
      showToast(
        'success',
        clean ? 'Link Google Drive sertifikat disimpan.' : 'Link Google Drive sertifikat dihapus.'
      );
    },
    [showToast]
  );

  // Auto-pull live Data_Mualaf & User once on boot across devices
  useEffect(() => {
    if (!isSheetsConfigReady(sheetsConfig)) return;

    const hasWebhook = Boolean(sheetsConfig.webhookUrl.trim());
    const useAppsScript =
      (sheetsConfig.mode === 'apps_script' && hasWebhook) ||
      (!extractSpreadsheetId(sheetsConfig.spreadsheetId) && hasWebhook);

    // 1) Apps Script mode or authenticated Google API mode: full pull immediately
    if (useAppsScript || driveAuthState.hasAccessToken) {
      if (hasAutoPulledRef.current) return;
      hasAutoPulledRef.current = true;
      void handlePullFromSheets(sheetsConfig, true);
      return;
    }

    // 2) Locked Google API mode on a fresh device without OAuth token yet: try silent public read-only pull
    const spreadsheetId = extractSpreadsheetId(sheetsConfig.spreadsheetId);
    if (!spreadsheetId || hasAutoPulledPublicRef.current) return;
    hasAutoPulledPublicRef.current = true;

    let cancelled = false;
    const dataTab = sheetsConfig.dataSheetName || DEFAULT_DATA_SHEET_NAME;
    const userTab = sheetsConfig.userSheetName || DEFAULT_USER_SHEET_NAME;

    void fetchPublicMualafAndUsersFallback(spreadsheetId, dataTab, userTab)
      .then((pub) => {
        if (cancelled || !pub.reachable) return;
        setDb((prev) => mergeSyncedSheetData(prev, pub.records, pub.users, true));
        setSheetsConfig((prev) => {
          const next = { ...prev, lastSyncedAt: new Date().toISOString() };
          saveSheetsConfig(next);
          return next;
        });
      })
      .catch(() => {
        // Silent fallback: user can still sign in with Google or trigger manual sync
      });

    return () => {
      cancelled = true;
    };
  }, [sheetsConfig, driveAuthState.hasAccessToken, handlePullFromSheets]);

  // When signed into Google Drive on a fresh device with no Spreadsheet configured yet, auto-detect MQC spreadsheet
  useEffect(() => {
    if (!driveAuthState.hasAccessToken) return;
    if (isSheetsConfigReady(sheetsConfig)) return;
    const token = getInMemoryDriveToken();
    if (!token) return;

    let cancelled = false;
    void discoverMqcSpreadsheetsInDrive(token, MQC_DRIVE_PARENT_FOLDER_ID)
      .then((candidates) => {
        if (cancelled || candidates.length === 0) return;
        const best = candidates[0];
        const lower = best.name.toLowerCase();
        const isHighConfidence =
          best.inMqcFolder ||
          lower.includes('mualaf') ||
          lower.includes('mqc') ||
          lower.includes('sertifikat');
        if (!isHighConfidence) return;

        const autoCfg: SheetsSyncConfig = {
          ...sheetsConfig,
          mode: 'google_api',
          spreadsheetId: best.id,
          spreadsheetTitle: best.name,
        };
        setSheetsConfig(autoCfg);
        saveSheetsConfig(autoCfg);
        void handlePullFromSheets(autoCfg, true);
      })
      .catch(() => {
        // Silent discovery failure — user can still pick manually
      });

    return () => {
      cancelled = true;
    };
  }, [driveAuthState.hasAccessToken, sheetsConfig, handlePullFromSheets]);

  // Mandatory explicit confirmation gate for ANY mutating Google Sheets API operation
  const requestAppendMualafConfirmation = useCallback(
    (records: CertificateRecord[], overrideConfig?: SheetsSyncConfig) => {
      const cfg = overrideConfig ?? sheetsConfig;
      if (!isSheetsConfigReady(cfg) || records.length === 0) return;
      const tabName = cfg.dataSheetName || DEFAULT_DATA_SHEET_NAME;
      setPendingSheetsWrite({
        kind: 'append_mualaf',
        config: cfg,
        records,
        title:
          records.length === 1
            ? `Tambahkan Data ke Sheet "${tabName}"?`
            : `Kirim ${records.length} Data ke Sheet "${tabName}"?`,
        description:
          records.length === 1
            ? `Baris baru untuk ${records[0].birthName} (${records[0].registrationNumber}) akan ditambahkan ke tab ${tabName}.`
            : `Sebanyak ${records.length} baris sertifikat akan ditambahkan ke tab ${tabName} di Google Sheets.`,
      });
    },
    [sheetsConfig]
  );

  const requestSeedUserSheetConfirmation = useCallback(
    (overrideConfig?: SheetsSyncConfig) => {
      const cfg = overrideConfig ?? sheetsConfig;
      if (!isSheetsConfigReady(cfg)) {
        setShowSheetsModal(true);
        return;
      }
      const tabName = cfg.userSheetName || DEFAULT_USER_SHEET_NAME;
      const users = buildAllPortalUsersList(
        db.regionals,
        db.pusatAccessCode || DEFAULT_PUSAT_ACCESS_CODE
      );
      setPendingSheetsWrite({
        kind: 'seed_users',
        config: cfg,
        users,
        title: `Buat / Sinkronkan Sheet "${tabName}"?`,
        description: `Sistem akan membuat tab "${tabName}" (jika belum ada) dan mengisi daftar akun Admin Pusat + ${db.regionals.length} Regional beserta password login-nya.`,
      });
    },
    [sheetsConfig, db.regionals, db.pusatAccessCode, buildAllPortalUsersList]
  );

  const requestUpsertSingleUserConfirmation = useCallback(
    (user: PortalUserAccount) => {
      if (!isSheetsConfigReady(sheetsConfig)) return;
      const tabName = sheetsConfig.userSheetName || DEFAULT_USER_SHEET_NAME;
      setPendingSheetsWrite({
        kind: 'upsert_user',
        config: sheetsConfig,
        user,
        title: `Perbarui Password di Sheet "${tabName}"?`,
        description: `Akun ${user.regionalCode} (${user.wilayah}) akan diperbarui pada tab ${tabName} dengan status ${
          user.active ? 'Aktif' : 'Nonaktif'
        }.`,
      });
    },
    [sheetsConfig]
  );

  const requestDeleteMualafRowsConfirmation = useCallback(
    (records: CertificateRecord[], overrideConfig?: SheetsSyncConfig) => {
      const cfg = overrideConfig ?? sheetsConfig;
      if (!isSheetsConfigReady(cfg) || records.length === 0) return;
      const tabName = cfg.dataSheetName || DEFAULT_DATA_SHEET_NAME;
      setPendingSheetsWrite({
        kind: 'delete_mualaf_rows',
        config: cfg,
        records,
        title:
          records.length === 1
            ? `Hapus 1 Baris di Sheet "${tabName}"?`
            : `Hapus ${records.length} Baris di Sheet "${tabName}"?`,
        description: `Tindakan ini akan menghapus permanen ${records.length} baris terpilih pada tab "${tabName}" di Google Sheets. Nomor registrasi data lainnya di database tidak akan berubah.`,
      });
    },
    [sheetsConfig]
  );

  const wipeLocalDatabaseState = useCallback(() => {
    clearUnsyncedVault();
    clearDraftForm();
    setEditingCertId(null);
    setEditingRegNumber(null);
    setHasUnsavedFormChanges(true);
    setAttachments(EMPTY_ATTACHMENTS);
    setDb((prev) => ({
      ...prev,
      lastGlobalCounter: 0,
      regionals: prev.regionals.map((r) => ({ ...r, lastCounter: 0 })),
      certificates: [],
    }));
  }, []);

  const handleConfirmSheetsWrite = async () => {
    if (!pendingSheetsWrite) return;
    const cfg = pendingSheetsWrite.config;
    const hasWebhook = Boolean(cfg.webhookUrl.trim());
    const useAppsScript =
      (cfg.mode === 'apps_script' && hasWebhook) ||
      (!extractSpreadsheetId(cfg.spreadsheetId) && hasWebhook);

    setIsWritingSheets(true);
    try {
      if (useAppsScript) {
        if (pendingSheetsWrite.kind === 'delete_mualaf_rows') {
          const res = await deleteMualafRowsViaAppsScript({
            webhookUrl: cfg.webhookUrl,
            targetRecords: pendingSheetsWrite.records,
            sheetName: cfg.dataSheetName || DEFAULT_DATA_SHEET_NAME,
          });
          showToast(
            'success',
            res.deletedCount > 0
              ? `${res.deletedCount} baris berhasil dihapus dari sheet "${res.actualSheetName}". Nomor registrasi data lain tidak berubah.`
              : `Tidak ditemukan baris cocok tersisa di sheet "${res.actualSheetName}".`
          );
        } else if (pendingSheetsWrite.kind === 'clear_mualaf_database') {
          const res = await clearMualafDatabaseViaAppsScript({
            webhookUrl: cfg.webhookUrl,
            sheetName: cfg.dataSheetName || DEFAULT_DATA_SHEET_NAME,
          });
          wipeLocalDatabaseState();
          showToast(
            'success',
            `Database lokal & Google Spreadsheet ("${res.actualSheetName}") berhasil dikosongkan (${res.deletedCount} baris). Pembuatan sertifikat baru akan dimulai dengan nomor baru dan tetap terkunci.`
          );
        } else if (pendingSheetsWrite.kind === 'append_mualaf') {
          const res = await pushRowsToGoogleSheets(
            cfg.webhookUrl,
            pendingSheetsWrite.records,
            db.regionals
          );
          const writtenIds = new Set(pendingSheetsWrite.records.map((r) => r.id));
          removeRecordsFromUnsyncedVault(pendingSheetsWrite.records);
          setDb((prev) => ({
            ...prev,
            certificates: prev.certificates.map((c) =>
              writtenIds.has(c.id) ? { ...c, source: 'sheet' } : c
            ),
          }));
          const tabLabel = res.actualSheetName || cfg.dataSheetName || DEFAULT_DATA_SHEET_NAME;
          const dupSuffix =
            res.skippedDuplicates > 0 ? ` (${res.skippedDuplicates} sudah ada sebelumnya)` : '';
          showToast(
            'success',
            `${res.inserted} data terverifikasi masuk ke sheet ${tabLabel}${dupSuffix}.`
          );
        } else if (pendingSheetsWrite.kind === 'seed_users') {
          await pushUsersToAppsScript(cfg.webhookUrl, pendingSheetsWrite.users);
          showToast(
            'success',
            `${pendingSheetsWrite.users.length} akun portal terverifikasi dikirim ke sheet ${cfg.userSheetName || DEFAULT_USER_SHEET_NAME}.`
          );
        } else {
          await pushUsersToAppsScript(cfg.webhookUrl, [pendingSheetsWrite.user]);
          showToast(
            'success',
            `Password ${pendingSheetsWrite.user.regionalCode} diperbarui di sheet ${cfg.userSheetName || DEFAULT_USER_SHEET_NAME}.`
          );
        }
        const updatedCfg: SheetsSyncConfig = {
          ...cfg,
          lastSyncedAt: new Date().toISOString(),
        };
        setSheetsConfig(updatedCfg);
        saveSheetsConfig(updatedCfg);
        setPendingSheetsWrite(null);
        return;
      }

      const token = getInMemoryDriveToken();
      if (!token) {
        showToast('error', 'Silakan masuk dengan akun Google terlebih dahulu.');
        return;
      }

      const spreadsheetId = extractSpreadsheetId(cfg.spreadsheetId);
      if (!spreadsheetId) {
        throw new Error('ID Google Spreadsheet tidak valid.');
      }

      if (pendingSheetsWrite.kind === 'append_mualaf') {
        const res = await appendMualafRowsToGoogleApi({
          accessToken: token,
          spreadsheetId,
          sheetName: cfg.dataSheetName || DEFAULT_DATA_SHEET_NAME,
          records: pendingSheetsWrite.records,
          regionals: db.regionals,
        });
        const writtenIds = new Set(pendingSheetsWrite.records.map((r) => r.id));
        removeRecordsFromUnsyncedVault(pendingSheetsWrite.records);
        setDb((prev) => ({
          ...prev,
          certificates: prev.certificates.map((c) =>
            writtenIds.has(c.id) ? { ...c, source: 'sheet' } : c
          ),
        }));
        showToast(
          'success',
          `${res.inserted} data mualaf berhasil masuk ke Google Sheets (${res.updatedRange || res.actualSheetName}).`
        );
      } else if (pendingSheetsWrite.kind === 'delete_mualaf_rows') {
        const res = await deleteMualafRowsFromGoogleApi({
          accessToken: token,
          spreadsheetId,
          sheetName: cfg.dataSheetName || DEFAULT_DATA_SHEET_NAME,
          targetRecords: pendingSheetsWrite.records,
        });
        showToast(
          'success',
          res.deletedCount > 0
            ? `${res.deletedCount} baris berhasil dihapus dari sheet "${res.actualSheetName}". Nomor registrasi data lain tidak berubah.`
            : `Tidak ditemukan baris cocok tersisa di sheet "${res.actualSheetName}".`
        );
      } else if (pendingSheetsWrite.kind === 'clear_mualaf_database') {
        const res = await clearMualafSheetInGoogleApi({
          accessToken: token,
          spreadsheetId,
          sheetName: cfg.dataSheetName || DEFAULT_DATA_SHEET_NAME,
        });
        wipeLocalDatabaseState();
        showToast(
          'success',
          `Database lokal & Google Spreadsheet ("${res.actualSheetName}") berhasil dikosongkan (${res.deletedCount} baris). Pembuatan sertifikat baru akan dimulai dengan nomor baru dan tetap terkunci.`
        );
      } else if (pendingSheetsWrite.kind === 'seed_users') {
        const res = await seedUserSheetInGoogleApi({
          accessToken: token,
          spreadsheetId,
          sheetName: cfg.userSheetName || DEFAULT_USER_SHEET_NAME,
          regionals: db.regionals,
          pusatPassword: db.pusatAccessCode || DEFAULT_PUSAT_ACCESS_CODE,
        });
        showToast(
          'success',
          res.addedCount > 0
            ? `Tab "${res.actualSheetName}" siap (${res.addedCount} akun baru ditambahkan).`
            : `Tab "${res.actualSheetName}" sudah memiliki seluruh akun regional.`
        );
      } else {
        const res = await upsertUserRowInGoogleApi({
          accessToken: token,
          spreadsheetId,
          sheetName: cfg.userSheetName || DEFAULT_USER_SHEET_NAME,
          user: pendingSheetsWrite.user,
        });
        showToast(
          'success',
          `Akun ${pendingSheetsWrite.user.regionalCode} berhasil ${
            res.updated ? 'diperbarui' : 'ditambahkan'
          } di sheet "${res.actualSheetName}".`
        );
      }

      const updatedCfg: SheetsSyncConfig = {
        ...cfg,
        spreadsheetId,
        lastSyncedAt: new Date().toISOString(),
      };
      setSheetsConfig(updatedCfg);
      saveSheetsConfig(updatedCfg);
      setPendingSheetsWrite(null);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gagal menyimpan perubahan ke Google Sheets.';
      showToast('error', msg);
    } finally {
      setIsWritingSheets(false);
    }
  };

  const triggerPrint = useCallback(() => {
    window.requestAnimationFrame(() => {
      window.setTimeout(() => {
        window.print();
      }, 60);
    });
  }, []);

  const handlePortalLogin = (session: PortalSession) => {
    savePortalSession(session);
    setPortalSession(session);
    setActiveTab('dashboard');
    setEditingCertId(null);
    setEditingRegNumber(null);
    setHasUnsavedFormChanges(true);
    setFormData(
      createInitialFormData(
        db.regionals,
        session.role === 'regional' ? session.regionalCode : null
      )
    );
    setAttachments(EMPTY_ATTACHMENTS);
    showToast('success', `Selamat datang di ${session.displayName}.`);
  };

  const handlePortalLogout = () => {
    savePortalSession(null);
    setPortalSession(null);
    setEditingCertId(null);
    setEditingRegNumber(null);
    setHasUnsavedFormChanges(true);
  };

  const handleFormDataChange = useCallback((next: CertificateFormData) => {
    setFormData(next);
    setHasUnsavedFormChanges(true);
  }, []);

  const persistCertificate = useCallback(
    (skipSheetsPrompt = false): CertificateRecord | null => {
      const nowIso = new Date().toISOString();

      if (editingCertId) {
        const existing = db.certificates.find((c) => c.id === editingCertId);
        if (!existing) return null;

        // Permanently preserve existing certificate registration number on normal edits
        // unless the operator explicitly enabled manual registration number override.
        const nextRegNumber =
          formData.isManualRegNumber && formData.manualRegNumber.trim()
            ? formData.manualRegNumber.trim()
            : existing.registrationNumber;
        const parsedEditCounters = parseRegNumberCounters(nextRegNumber);

        const updatedRecord: CertificateRecord = {
          ...formData,
          id: existing.id,
          registrationNumber: nextRegNumber,
          globalNumber:
            formData.isManualRegNumber && parsedEditCounters.globalNumber !== null
              ? parsedEditCounters.globalNumber
              : existing.globalNumber,
          regionalNumber:
            formData.isManualRegNumber && parsedEditCounters.regionalNumber !== null
              ? parsedEditCounters.regionalNumber
              : existing.regionalNumber,
          driveFolderId: existing.driveFolderId,
          driveFolderUrl: existing.driveFolderUrl,
          driveUploadedFiles: existing.driveUploadedFiles,
          source: existing.source ?? 'local',
          createdAt: existing.createdAt,
          updatedAt: nowIso,
        };

        setDb((prev) => ({
          ...prev,
          certificates: prev.certificates.map((c) => (c.id === existing.id ? updatedRecord : c)),
        }));
        if (existing.source !== 'sheet') {
          saveRecordToUnsyncedVault(updatedRecord);
        }
        setEditingRegNumber(nextRegNumber);

        // If this edited record has not been written to Google Sheets yet, prompt to sync it
        if (
          !skipSheetsPrompt &&
          existing.source !== 'sheet' &&
          sheetsConfig.autoSync &&
          isSheetsConfigReady(sheetsConfig)
        ) {
          requestAppendMualafConfirmation([updatedRecord]);
        }

        return updatedRecord;
      }

      const effectiveRegionalCode = lockedRegionalCode ?? formData.regionalCode;
      const targetRegional =
        db.regionals.find((r) => r.code === effectiveRegionalCode) ?? db.regionals[0];

      const shouldIncrement = !formData.isManualRegNumber || formData.incrementCountersOnManual;
      const autoGlobal = db.lastGlobalCounter + 1;
      const autoRegional = targetRegional.lastCounter + 1;

      const registrationNumber = formData.isManualRegNumber
        ? formData.manualRegNumber.trim()
        : buildRegistrationNumber({
            globalNumber: autoGlobal,
            regionalCode: targetRegional.code,
            regionalNumber: autoRegional,
            issueDate: formData.issueDate,
          });

      // Lock counters to at least the newly created certificate's number so when starting
      // from an empty database (auto #1 or custom manual number), subsequent certificates
      // always increment cleanly and never collide with or alter existing numbers.
      const parsedNewCounters = parseRegNumberCounters(registrationNumber);
      const recordGlobalNumber = formData.isManualRegNumber
        ? parsedNewCounters.globalNumber ?? (shouldIncrement ? autoGlobal : null)
        : autoGlobal;
      const recordRegionalNumber = formData.isManualRegNumber
        ? parsedNewCounters.regionalNumber ?? (shouldIncrement ? autoRegional : null)
        : autoRegional;

      const newRecord: CertificateRecord = {
        ...formData,
        regionalCode: targetRegional.code,
        id:
          typeof crypto !== 'undefined' && crypto.randomUUID
            ? crypto.randomUUID()
            : `mqc-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        registrationNumber,
        globalNumber: recordGlobalNumber,
        regionalNumber: recordRegionalNumber,
        source: 'local',
        createdAt: nowIso,
        updatedAt: nowIso,
      };

      // Immediately secure in persistent local unsynced vault so record can NEVER vanish before Sheets sync
      saveRecordToUnsyncedVault(newRecord);

      setDb((prev) => {
        const nextGlobalCounter =
          typeof recordGlobalNumber === 'number'
            ? Math.max(prev.lastGlobalCounter, recordGlobalNumber)
            : shouldIncrement
              ? prev.lastGlobalCounter + 1
              : prev.lastGlobalCounter;

        const nextRegionals = prev.regionals.map((r) => {
          if (r.code !== targetRegional.code) return r;
          const nextRegCounter =
            typeof recordRegionalNumber === 'number'
              ? Math.max(r.lastCounter, recordRegionalNumber)
              : shouldIncrement
                ? r.lastCounter + 1
                : r.lastCounter;
          return { ...r, lastCounter: nextRegCounter };
        });

        return {
          ...prev,
          lastGlobalCounter: nextGlobalCounter,
          regionals: nextRegionals,
          certificates: [newRecord, ...prev.certificates],
        };
      });

      clearDraftForm();
      setEditingCertId(newRecord.id);
      setEditingRegNumber(newRecord.registrationNumber);

      if (!skipSheetsPrompt && sheetsConfig.autoSync && isSheetsConfigReady(sheetsConfig)) {
        requestAppendMualafConfirmation([newRecord]);
      }

      if (!skipSheetsPrompt) {
        setPendingWaNotif({
          registrationNumber: newRecord.registrationNumber,
          data: newRecord,
          regional: targetRegional,
          driveFolderUrl: newRecord.driveFolderUrl,
          sentAt: new Date(),
        });
      }

      return newRecord;
    },
    [
      db.certificates,
      db.lastGlobalCounter,
      db.regionals,
      editingCertId,
      formData,
      lockedRegionalCode,
      sheetsConfig,
      requestAppendMualafConfirmation,
    ]
  );

  const capturePdfBlobForRecord = useCallback(
    (record: CertificateRecord): Promise<Blob | null> => {
      return new Promise((resolve) => {
        driveBlobResolverRef.current = resolve;
        setPdfExportJob({
          id: `drive-${record.id}`,
          data: record,
          registrationNumber: record.registrationNumber,
          filename: buildPdfFilename(record.registrationNumber, record.birthName),
          mode: 'drive-blob',
        });
      });
    },
    []
  );

  const handleResetForm = useCallback(() => {
    setEditingCertId(null);
    setEditingRegNumber(null);
    setHasUnsavedFormChanges(true);
    clearDraftForm();
    setAttachments(EMPTY_ATTACHMENTS);
    setFormData(createInitialFormData(db.regionals, lockedRegionalCode));
  }, [db.regionals, lockedRegionalCode]);

  const activeSavedRecord = useMemo(
    () => (editingCertId ? db.certificates.find((c) => c.id === editingCertId) ?? null : null),
    [editingCertId, db.certificates]
  );

  const canDownloadCurrentCert = Boolean(activeSavedRecord && !hasUnsavedFormChanges);

  const handleSaveCertificate = (action: 'save' | 'print' | 'pdf') => {
    const saved = persistCertificate();
    if (!saved) return;
    setHasUnsavedFormChanges(false);

    if (action === 'pdf') {
      setPdfExportJob({
        id: saved.id,
        data: saved,
        registrationNumber: saved.registrationNumber,
        filename: buildPdfFilename(saved.registrationNumber, saved.birthName),
        mode: 'download',
      });
      showToast('success', `Data masuk ke Database Mualaf (${saved.registrationNumber}).`);
    } else if (action === 'print') {
      showToast('success', `Data masuk ke Database Mualaf (${saved.registrationNumber}).`);
      triggerPrint();
    } else {
      showToast(
        'success',
        `Data ${saved.birthName} masuk ke Database Mualaf (${saved.registrationNumber}).`
      );
      handleResetForm();
    }
  };

  // Opens single unified confirmation dialog for SIMPAN DATA:
  // 1) Auto-create Drive folder + auto-upload Certificate PDF (+ attachments)
  // 2) Auto-save row to Google Spreadsheet Data_Mualaf
  // 3) Open WA Japri Admin MQC with embedded PDF download link & unlock Download PDF
  const handleRequestDriveUpload = (currentAttachments: DriveDocumentAttachments) => {
    const folderName = buildDriveFolderName(currentEffectiveRegNumber, formData.birthName);
    setDriveUploadError(null);
    setPendingDriveConfirm({
      folderName,
      registrationNumber: currentEffectiveRegNumber,
      birthName: formData.birthName.trim(),
      attachments: {
        ...currentAttachments,
        includeCertificatePdf: true,
      },
    });
  };

  const handleConfirmDriveUpload = async () => {
    if (!pendingDriveConfirm) return;
    setDriveUploadError(null);
    const token = getInMemoryDriveToken();
    const webhookUrl = sheetsConfig.webhookUrl.trim();

    const canUseOAuth = Boolean(token && isDriveEmailAllowedForActiveRegional);
    const useAppsScriptDrive = !canUseOAuth && Boolean(webhookUrl);

    if (token && !isDriveEmailAllowedForActiveRegional && !useAppsScriptDrive) {
      const msg = `Akun Google ${driveAuthState.user?.email ?? ''} belum terdaftar untuk Regional ${
        activeFormRegional?.code ?? ''
      }. Masuk dengan akun ${activeFormRegional?.googleEmail || 'regional resmi'} atau aktifkan Apps Script.`;
      setDriveUploadError({ message: msg, needsScriptUpdate: false });
      showToast('error', msg);
      return;
    }

    if (!canUseOAuth && !useAppsScriptDrive) {
      const msg =
        'Masuk dengan akun Google terlebih dahulu atau aktifkan Apps Script Web App untuk menyimpan data ke Google Drive & Spreadsheet.';
      setDriveUploadError({ message: msg, needsScriptUpdate: false });
      showToast('error', msg);
      return;
    }

    const { attachments: filesToUpload, folderName } = pendingDriveConfirm;
    setIsUploadingDrive(true);
    setDriveUploadProgress(
      useAppsScriptDrive
        ? `1/3 Membuat folder "${folderName}" di Google Drive...`
        : `1/3 Membuat folder "${folderName}" di Google Drive...`
    );

    try {
      // Step 1: Create/locate Drive folder first so outdated Apps Script or missing Drive permissions fail cleanly
      // before saving/incrementing certificate counters.
      const folder = useAppsScriptDrive
        ? await findOrCreateDriveFolderViaAppsScript(
            webhookUrl,
            folderName,
            MQC_DRIVE_PARENT_FOLDER_ID
          )
        : await findOrCreateMualafDriveFolder(
            token!,
            folderName,
            MQC_DRIVE_PARENT_FOLDER_ID
          );

      if (useAppsScriptDrive && !sheetsConfig.appsScriptSupportsDrive) {
        const nextCfg: SheetsSyncConfig = {
          ...sheetsConfig,
          appsScriptSupportsDrive: true,
        };
        setSheetsConfig(nextCfg);
        saveSheetsConfig(nextCfg);
      }

      setDriveUploadProgress('1/3 Menyimpan data sertifikat & menyiapkan berkas...');
      const saved = persistCertificate(true);
      if (!saved) {
        throw new Error('Gagal menyimpan data sertifikat sebelum mengunggah.');
      }

      const uploadedMeta: DriveUploadedFileMeta[] = [];

      const fileSlots: { file: File | null; prefix: string; label: string }[] = [
        { file: filesToUpload.ktp, prefix: 'KTP', label: 'KTP' },
        { file: filesToUpload.kk, prefix: 'KK', label: 'KK' },
        {
          file: filesToUpload.identityDoc,
          prefix: 'NIK_SIM_PASSPORT',
          label: 'NIK / SIM / PASSPORT',
        },
      ];

      for (const slot of fileSlots) {
        if (!slot.file) continue;
        setDriveUploadProgress(`1/3 Mengunggah ${slot.label} (${slot.file.name})...`);
        const safeOriginal = slot.file.name.replace(/\s+/g, '_');
        const targetFileName = `${slot.prefix}_${safeOriginal}`;
        const uploaded = useAppsScriptDrive
          ? await uploadSingleFileViaAppsScript({
              webhookUrl,
              folderId: folder.id,
              folderName: folder.name,
              blob: slot.file,
              fileName: targetFileName,
              label: slot.label,
            })
          : await uploadBlobToDriveFolder({
              accessToken: token!,
              folderId: folder.id,
              blob: slot.file,
              fileName: targetFileName,
              label: slot.label,
            });
        uploadedMeta.push(uploaded);
      }

      // Always generate & upload the Certificate PDF into Google Drive automatically
      let uploadedPdf: DriveUploadedFileMeta | null = null;
      setDriveUploadProgress('1/3 Membuat PDF Sertifikat 210×330 mm & mengunggah ke Drive...');
      const pdfBlob = await capturePdfBlobForRecord(saved);
      if (pdfBlob) {
        const pdfName = buildPdfFilename(saved.registrationNumber, saved.birthName);
        uploadedPdf = useAppsScriptDrive
          ? await uploadSingleFileViaAppsScript({
              webhookUrl,
              folderId: folder.id,
              folderName: folder.name,
              blob: pdfBlob,
              fileName: pdfName,
              label: 'Sertifikat PDF',
            })
          : await uploadBlobToDriveFolder({
              accessToken: token!,
              folderId: folder.id,
              blob: pdfBlob,
              fileName: pdfName,
              label: 'Sertifikat PDF',
            });
        uploadedMeta.push(uploadedPdf);
      }

      let finalRecord: CertificateRecord = {
        ...saved,
        driveFolderId: folder.id,
        driveFolderUrl: folder.webViewLink,
        driveUploadedFiles: [...(saved.driveUploadedFiles ?? []), ...uploadedMeta],
        updatedAt: new Date().toISOString(),
      };

      setDb((prev) => ({
        ...prev,
        certificates: prev.certificates.map((c) => (c.id === saved.id ? finalRecord : c)),
      }));
      if (finalRecord.source !== 'sheet') {
        saveRecordToUnsyncedVault(finalRecord);
      }

      // Step 2: Automatically save row into Google Spreadsheet Data_Mualaf (single unified flow)
      let sheetsSynced = false;
      let sheetsWarning: string | null = null;
      if (isSheetsConfigReady(sheetsConfig)) {
        const targetTab = sheetsConfig.dataSheetName || DEFAULT_DATA_SHEET_NAME;
        setDriveUploadProgress(`2/3 Menyimpan data ke Google Spreadsheet (${targetTab})...`);
        const spreadsheetId = extractSpreadsheetId(sheetsConfig.spreadsheetId);
        const shouldUseAppsScriptSheets =
          (sheetsConfig.mode === 'apps_script' && Boolean(webhookUrl)) ||
          (!spreadsheetId && Boolean(webhookUrl)) ||
          (!token && Boolean(webhookUrl));

        try {
          if (shouldUseAppsScriptSheets && webhookUrl) {
            await pushRowsToGoogleSheets(webhookUrl, [finalRecord], db.regionals);
            sheetsSynced = true;
          } else if (token && spreadsheetId) {
            await appendMualafRowsToGoogleApi({
              accessToken: token,
              spreadsheetId,
              sheetName: targetTab,
              records: [finalRecord],
              regionals: db.regionals,
            });
            sheetsSynced = true;
          } else {
            sheetsWarning =
              'Spreadsheet belum tersinkron (butuh login Google / Apps Script), data aman di brankas lokal.';
          }

          if (sheetsSynced) {
            finalRecord = { ...finalRecord, source: 'sheet' };
            removeRecordsFromUnsyncedVault([finalRecord]);
            setDb((prev) => ({
              ...prev,
              certificates: prev.certificates.map((c) => (c.id === saved.id ? finalRecord : c)),
            }));
            const updatedCfg: SheetsSyncConfig = {
              ...sheetsConfig,
              lastSyncedAt: new Date().toISOString(),
            };
            setSheetsConfig(updatedCfg);
            saveSheetsConfig(updatedCfg);
          }
        } catch (sheetErr) {
          sheetsWarning =
            sheetErr instanceof Error
              ? `Folder Drive & PDF sukses, namun sinkron Spreadsheet tertunda: ${sheetErr.message}`
              : 'Folder Drive & PDF sukses, namun sinkron Spreadsheet tertunda (data aman di brankas lokal).';
        }
      }

      // Step 3: Unlock Download PDF & Print and open WhatsApp Japri Admin MQC with PDF download link
      setHasUnsavedFormChanges(false);
      setAttachments(EMPTY_ATTACHMENTS);
      setPendingDriveConfirm(null);

      if (sheetsWarning) {
        showToast('error', sheetsWarning);
      } else {
        showToast(
          'success',
          `Data tersimpan! Folder Drive (${uploadedMeta.length} file + PDF) & Spreadsheet berhasil diperbarui.`
        );
      }

      const driveRegional = db.regionals.find((r) => r.code === finalRecord.regionalCode);
      const pdfLinks = uploadedPdf?.id
        ? {
            drivePdfDownloadUrl: buildDrivePdfDownloadUrl(uploadedPdf.id),
            drivePdfViewUrl:
              uploadedPdf.webViewLink ||
              `https://drive.google.com/file/d/${uploadedPdf.id}/view`,
          }
        : extractDrivePdfLinks(finalRecord);

      setWaNotifContext({
        cert: finalRecord,
        banner: sheetsSynced
          ? `Folder Google Drive "${folder.name}" (${uploadedMeta.length} file termasuk PDF Sertifikat) dan Google Spreadsheet berhasil disimpan. Silakan kirim konfirmasi WA ke Admin MQC atau langsung unduh PDF.`
          : sheetsWarning
            ? sheetsWarning
            : `Folder Google Drive "${folder.name}" (${uploadedMeta.length} file termasuk PDF Sertifikat) berhasil disimpan. Silakan kirim konfirmasi WA ke Admin MQC atau langsung unduh PDF.`,
      });
      setPendingWaNotif({
        registrationNumber: finalRecord.registrationNumber,
        data: finalRecord,
        regional: driveRegional,
        driveFolderUrl: finalRecord.driveFolderUrl,
        drivePdfDownloadUrl: pdfLinks.drivePdfDownloadUrl,
        drivePdfViewUrl: pdfLinks.drivePdfViewUrl,
        sentAt: new Date(),
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gagal menyimpan data ke Google Drive.';
      const isOutdated =
        err instanceof AppsScriptDriveOutdatedError ||
        (useAppsScriptDrive &&
          (/belum mendukung|versi lama|folderId|HTTP 200|HTTP 400|HTTP 403|HTTP 502|Izin Google Drive/i.test(
            msg
          ) ||
            true));
      setDriveUploadError({
        message: msg,
        needsScriptUpdate: isOutdated,
      });
      showToast('error', msg);
    } finally {
      setIsUploadingDrive(false);
      setDriveUploadProgress(null);
    }
  };

  const handleDownloadCurrentPdf = () => {
    if (!canDownloadCurrentCert || !activeSavedRecord) {
      showToast(
        'error',
        'Klik tombol SIMPAN DATA terlebih dahulu agar data masuk ke Google Drive & Spreadsheet sebelum mengunduh PDF.'
      );
      return;
    }

    setPdfExportJob({
      id: activeSavedRecord.id,
      data: activeSavedRecord,
      registrationNumber: activeSavedRecord.registrationNumber,
      filename: buildPdfFilename(activeSavedRecord.registrationNumber, activeSavedRecord.birthName),
      mode: 'download',
    });
  };

  const handlePrintCurrentCertificate = () => {
    if (!canDownloadCurrentCert || !activeSavedRecord) {
      showToast(
        'error',
        'Klik tombol SIMPAN DATA terlebih dahulu agar data masuk ke Google Drive & Spreadsheet sebelum mencetak sertifikat.'
      );
      return;
    }
    triggerPrint();
  };

  const handleDownloadCertificatePdf = (cert: CertificateRecord) => {
    setPdfExportJob({
      id: cert.id,
      data: cert,
      registrationNumber: cert.registrationNumber,
      filename: buildPdfFilename(cert.registrationNumber, cert.birthName),
      mode: 'download',
    });
  };

  const handleRequestGeneratorWhatsAppNotif = () => {
    const targetReg = db.regionals.find((r) => r.code === formData.regionalCode);
    const existingRecord = editingCertId
      ? db.certificates.find((c) => c.id === editingCertId)
      : undefined;
    const pdfLinks = extractDrivePdfLinks(existingRecord);
    setWaNotifContext(existingRecord ? { cert: existingRecord } : null);
    setPendingWaNotif({
      registrationNumber: currentEffectiveRegNumber,
      data: formData,
      regional: targetReg,
      driveFolderUrl: existingRecord?.driveFolderUrl,
      drivePdfDownloadUrl: pdfLinks.drivePdfDownloadUrl,
      drivePdfViewUrl: pdfLinks.drivePdfViewUrl,
      sentAt: new Date(),
    });
  };

  const handleNotifyArchiveWhatsApp = (cert: CertificateRecord) => {
    const targetReg = db.regionals.find((r) => r.code === cert.regionalCode);
    const pdfLinks = extractDrivePdfLinks(cert);
    setWaNotifContext({ cert });
    setPendingWaNotif({
      registrationNumber: cert.registrationNumber,
      data: cert,
      regional: targetReg,
      driveFolderUrl: cert.driveFolderUrl,
      drivePdfDownloadUrl: pdfLinks.drivePdfDownloadUrl,
      drivePdfViewUrl: pdfLinks.drivePdfViewUrl,
      sentAt: new Date(),
    });
  };

  const handleEditCertificate = (cert: CertificateRecord) => {
    setEditingCertId(cert.id);
    setEditingRegNumber(cert.registrationNumber);
    setHasUnsavedFormChanges(false);
    setFormData({
      regionalCode: cert.regionalCode,
      issueDate: cert.issueDate,
      isManualRegNumber: cert.isManualRegNumber,
      manualRegNumber: cert.manualRegNumber,
      incrementCountersOnManual: cert.incrementCountersOnManual,
      birthName: cert.birthName,
      birthPlace: cert.birthPlace,
      birthDateText: cert.birthDateText,
      address: cert.address,
      formerReligion: cert.formerReligion,
      hideFormerReligion: cert.hideFormerReligion,
      idNumber: cert.idNumber,
      gender: cert.gender || '',
      nationality: cert.nationality || 'WNI',
      countryName: cert.countryName || (cert.nationality === 'WNA' ? '' : 'Indonesia'),
      photoDataUrl: cert.photoDataUrl,
      photoPosition: cert.photoPosition,
      ikrarDate: cert.ikrarDate,
      sundayWord: cert.sundayWord,
      ikrarLocation: cert.ikrarLocation,
      pengurusName: cert.pengurusName,
      saksiName: cert.saksiName,
      showKuaColumn: cert.showKuaColumn,
    });
    setActiveTab('generator');
  };

  const handleReprintCertificate = (cert: CertificateRecord) => {
    setReprintRecord(cert);
    triggerPrint();
  };

  const handleDeleteCertificate = async (id: string, alsoDeleteInSheets = false) => {
    if (!isPusat) {
      showToast('error', 'Hanya Admin Pusat yang memiliki akses menghapus database.');
      return;
    }

    const target = db.certificates.find((c) => c.id === id);
    if (!target) return;

    const removeLocal = () => {
      removeRecordsFromUnsyncedVault([target]);
      setDb((prev) => ({
        ...prev,
        certificates: prev.certificates.filter((c) => c.id !== id),
      }));
      if (editingCertId === id) {
        handleResetForm();
      }
    };

    if (!alsoDeleteInSheets || !isSheetsConfigReady(sheetsConfig)) {
      removeLocal();
      showToast(
        'success',
        `Data ${target.birthName} dihapus dari penyimpanan lokal. Nomor registrasi data lain tidak berubah.`
      );
      return;
    }

    const hasWebhook = Boolean(sheetsConfig.webhookUrl.trim());
    const spreadsheetId = extractSpreadsheetId(sheetsConfig.spreadsheetId);
    const useAppsScript =
      (sheetsConfig.mode === 'apps_script' && hasWebhook) || (!spreadsheetId && hasWebhook);
    const dataTab = sheetsConfig.dataSheetName || DEFAULT_DATA_SHEET_NAME;

    if (useAppsScript) {
      setIsDeletingDatabase(true);
      try {
        const res = await deleteMualafRowsViaAppsScript({
          webhookUrl: sheetsConfig.webhookUrl,
          targetRecords: [target],
          sheetName: dataTab,
        });
        removeLocal();
        const updatedCfg: SheetsSyncConfig = {
          ...sheetsConfig,
          lastSyncedAt: new Date().toISOString(),
        };
        setSheetsConfig(updatedCfg);
        saveSheetsConfig(updatedCfg);
        showToast(
          'success',
          `Data ${target.birthName} berhasil dihapus dari database & Google Spreadsheet ("${res.actualSheetName}"). Nomor registrasi data lain tidak berubah.`
        );
      } catch (err) {
        const msg =
          err instanceof Error ? err.message : 'Gagal menghapus baris di Google Spreadsheet.';
        showToast('error', msg);
      } finally {
        setIsDeletingDatabase(false);
      }
      return;
    }

    const token = getInMemoryDriveToken();
    if (token && spreadsheetId) {
      setIsDeletingDatabase(true);
      try {
        const res = await deleteMualafRowsFromGoogleApi({
          accessToken: token,
          spreadsheetId,
          sheetName: dataTab,
          targetRecords: [target],
        });
        removeLocal();
        const updatedCfg: SheetsSyncConfig = {
          ...sheetsConfig,
          lastSyncedAt: new Date().toISOString(),
        };
        setSheetsConfig(updatedCfg);
        saveSheetsConfig(updatedCfg);
        showToast(
          'success',
          `Data ${target.birthName} berhasil dihapus dari database & Google Spreadsheet ("${res.actualSheetName}"). Nomor registrasi data lain tidak berubah.`
        );
      } catch (err) {
        const msg =
          err instanceof Error ? err.message : 'Gagal menghapus baris di Google Spreadsheet.';
        showToast('error', msg);
      } finally {
        setIsDeletingDatabase(false);
      }
      return;
    }

    // Google API mode without active OAuth token: remove locally & open Google sign-in confirmation modal for Sheets
    removeLocal();
    requestDeleteMualafRowsConfirmation([target]);
  };

  const handleClearDatabase = async (alsoClearSheets: boolean) => {
    if (!isPusat) {
      showToast('error', 'Hanya Admin Pusat yang memiliki akses mengosongkan database.');
      return;
    }

    if (!alsoClearSheets || !isSheetsConfigReady(sheetsConfig)) {
      wipeLocalDatabaseState();
      showToast(
        'success',
        'Seluruh database lokal berhasil dikosongkan. Pembuatan sertifikat baru akan dimulai dengan nomor baru dan tetap terkunci.'
      );
      return;
    }

    const hasWebhook = Boolean(sheetsConfig.webhookUrl.trim());
    const spreadsheetId = extractSpreadsheetId(sheetsConfig.spreadsheetId);
    const useAppsScript =
      (sheetsConfig.mode === 'apps_script' && hasWebhook) || (!spreadsheetId && hasWebhook);
    const dataTab = sheetsConfig.dataSheetName || DEFAULT_DATA_SHEET_NAME;

    if (useAppsScript) {
      setIsDeletingDatabase(true);
      try {
        const res = await clearMualafDatabaseViaAppsScript({
          webhookUrl: sheetsConfig.webhookUrl,
          sheetName: dataTab,
        });
        wipeLocalDatabaseState();
        const updatedCfg: SheetsSyncConfig = {
          ...sheetsConfig,
          lastSyncedAt: new Date().toISOString(),
        };
        setSheetsConfig(updatedCfg);
        saveSheetsConfig(updatedCfg);
        showToast(
          'success',
          `Database lokal & Google Spreadsheet ("${res.actualSheetName}") berhasil dikosongkan (${res.deletedCount} baris). Pembuatan sertifikat baru akan dimulai dengan nomor baru dan tetap terkunci.`
        );
      } catch (err) {
        const msg =
          err instanceof Error ? err.message : 'Gagal mengosongkan Google Spreadsheet.';
        showToast('error', msg);
      } finally {
        setIsDeletingDatabase(false);
      }
      return;
    }

    const token = getInMemoryDriveToken();
    if (token && spreadsheetId) {
      setIsDeletingDatabase(true);
      try {
        const res = await clearMualafSheetInGoogleApi({
          accessToken: token,
          spreadsheetId,
          sheetName: dataTab,
        });
        wipeLocalDatabaseState();
        const updatedCfg: SheetsSyncConfig = {
          ...sheetsConfig,
          lastSyncedAt: new Date().toISOString(),
        };
        setSheetsConfig(updatedCfg);
        saveSheetsConfig(updatedCfg);
        showToast(
          'success',
          `Database lokal & Google Spreadsheet ("${res.actualSheetName}") berhasil dikosongkan (${res.deletedCount} baris). Pembuatan sertifikat baru akan dimulai dengan nomor baru dan tetap terkunci.`
        );
      } catch (err) {
        const msg =
          err instanceof Error ? err.message : 'Gagal mengosongkan Google Spreadsheet.';
        showToast('error', msg);
      } finally {
        setIsDeletingDatabase(false);
      }
      return;
    }

    // Google API mode without active OAuth token: open explicit Google sign-in & confirmation modal
    setPendingSheetsWrite({
      kind: 'clear_mualaf_database',
      config: sheetsConfig,
      totalCount: db.certificates.length,
      title: `Kosongkan Seluruh Database di Sheet "${dataTab}"?`,
      description: `Masuk dengan akun Google lalu konfirmasi untuk mengosongkan seluruh baris data mualaf pada tab "${dataTab}" (baris header kolom tetap dipertahankan) dan mereset counter penomoran lokal.`,
    });
  };

  const handleResolveDuplicates = (payload: DuplicateResolvePayload) => {
    if (!isPusat) {
      showToast('error', 'Hanya Admin Pusat yang memiliki akses menghapus data ganda.');
      return;
    }

    const deleteIdSet = new Set(payload.deleteIds);
    const updatedMap = new Map(payload.updatedRecords.map((r) => [r.id, r]));
    if (payload.deletedRecords.length > 0) {
      removeRecordsFromUnsyncedVault(payload.deletedRecords);
    }

    setDb((prev) => ({
      ...prev,
      certificates: prev.certificates
        .filter((c) => !deleteIdSet.has(c.id))
        .map((c) => updatedMap.get(c.id) ?? c),
    }));

    if (editingCertId && deleteIdSet.has(editingCertId)) {
      handleResetForm();
    }

    const removedCount = payload.deleteIds.length;
    const mergedCount = payload.updatedRecords.length;
    showToast(
      'success',
      mergedCount > 0
        ? `Berhasil menggabungkan ${mergedCount} kelompok dan menghapus ${removedCount} data ganda.`
        : `Berhasil menghapus ${removedCount} data ganda dari Database Mualaf.`
    );

    if (payload.alsoDeleteInSheets && isSheetsConfigReady(sheetsConfig)) {
      const sheetDuplicates = payload.deletedRecords.filter((r) => r.source === 'sheet');
      if (sheetDuplicates.length > 0) {
        requestDeleteMualafRowsConfirmation(sheetDuplicates);
      }
    }
  };

  const handleExportJson = () => {
    exportDatabaseJson(db);
    showToast('success', 'Backup database JSON berhasil diunduh.');
  };

  const handleImportJson = (jsonText: string) => {
    try {
      const imported = parseImportedDatabaseJson(jsonText);
      setDb(imported);
      handleResetForm();
      showToast(
        'success',
        `Berhasil mengimpor ${imported.certificates.length} data mualaf & ${imported.regionals.length} regional.`
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gagal membaca file JSON.';
      showToast('error', msg);
    }
  };

  const handleUpdateGlobalCounter = (nextValue: number) => {
    setDb((prev) => ({ ...prev, lastGlobalCounter: nextValue }));
    showToast('success', `Last Global Counter diperbarui menjadi ${nextValue}.`);
  };

  const handleUpdatePusatAccessCode = (nextCode: string) => {
    setDb((prev) => ({ ...prev, pusatAccessCode: nextCode }));
    showToast('success', 'Password Admin Pusat diperbarui.');
    if (isSheetsConfigReady(sheetsConfig)) {
      requestUpsertSingleUserConfirmation({
        regionalCode: 'PUSAT',
        wilayah: 'Nasional (Semua Regional)',
        role: 'pusat',
        pic: 'Admin Pusat MQC',
        password: nextCode,
        active: true,
      });
    }
  };

  const handleUpdateRegional = (updated: Regional) => {
    setDb((prev) => ({
      ...prev,
      regionals: prev.regionals.map((r) => (r.code === updated.code ? updated : r)),
    }));
    showToast('success', `Data regional ${updated.code} berhasil diperbarui.`);
    if (isSheetsConfigReady(sheetsConfig)) {
      requestUpsertSingleUserConfirmation({
        regionalCode: updated.code.toUpperCase(),
        wilayah: updated.name,
        role: 'regional',
        pic: updated.pic || '-',
        password: updated.accessCode || updated.code,
        active: updated.isActive !== false,
        googleEmail: updated.googleEmail || '',
      });
    }
  };

  const handleAddRegional = (created: Regional) => {
    setDb((prev) => ({
      ...prev,
      regionals: [...prev.regionals, created],
    }));
    showToast('success', `Regional baru ${created.code} — ${created.name} ditambahkan.`);
    if (isSheetsConfigReady(sheetsConfig)) {
      requestUpsertSingleUserConfirmation({
        regionalCode: created.code.toUpperCase(),
        wilayah: created.name,
        role: 'regional',
        pic: created.pic || '-',
        password: created.accessCode || created.code,
        active: created.isActive !== false,
        googleEmail: created.googleEmail || '',
      });
    }
  };

  const handleResetToSeed = () => {
    setDb((prev) => ({
      ...prev,
      lastGlobalCounter: INITIAL_GLOBAL_COUNTER,
      pusatAccessCode: DEFAULT_PUSAT_ACCESS_CODE,
      regionals: SEED_REGIONALS.map((r) => ({ ...r })),
    }));
    showToast(
      'success',
      `Master 22 Regional & Global Counter (${INITIAL_GLOBAL_COUNTER}) dikembalikan ke data awal.`
    );
  };

  const handleSaveSheetsConfig = (next: SheetsSyncConfig) => {
    const deployment = getDeploymentLockedSheetsConfig();
    const effectiveNext: SheetsSyncConfig =
      deployment.isDeploymentLocked && deployment.config
        ? {
            ...next,
            mode: deployment.config.mode,
            spreadsheetId: deployment.config.spreadsheetId,
            webhookUrl: deployment.config.webhookUrl,
            dataSheetName: deployment.config.dataSheetName,
            userSheetName: deployment.config.userSheetName,
            locked: true,
          }
        : next;

    setSheetsConfig(effectiveNext);
    saveSheetsConfig(effectiveNext);
    showToast(
      'success',
      isSheetsConfigReady(effectiveNext)
        ? effectiveNext.locked
          ? 'Pengaturan Google Sheets disimpan & dikunci.'
          : 'Pengaturan Google Sheets disimpan.'
        : 'Koneksi Google Sheets dinonaktifkan.'
    );
  };

  const handleRequestPushAllMualaf = (overrideConfig: SheetsSyncConfig) => {
    const normLocked = lockedRegionalCode ? lockedRegionalCode.trim().toUpperCase() : null;
    const recordsToSync = normLocked
      ? db.certificates.filter(
          (c) => (c.regionalCode || '').trim().toUpperCase() === normLocked
        )
      : db.certificates;
    requestAppendMualafConfirmation([...recordsToSync].reverse(), overrideConfig);
  };

  // Shared modals rendered both on Portal Login screen and inside authenticated app
  const sharedOverlays = (
    <>
      {/* Google Sheets Connection Modal */}
      {showSheetsModal && (
        <SheetsConnectModal
          config={sheetsConfig}
          isDeploymentLocked={isDeploymentLocked}
          totalRecords={roleScopedCertificatesCount}
          driveUserEmail={driveAuthState.user?.email ?? null}
          driveHasToken={driveAuthState.hasAccessToken}
          isSigningInDrive={isSigningInDrive}
          isSyncingSheets={isSyncingSheets}
          unauthorizedDomainHost={unauthorizedDomainHost}
          oauthAccessBlocked={oauthAccessBlocked}
          onSignInDrive={() => handleSignInDrive(undefined, true)}
          onSignOutDrive={handleSignOutDrive}
          onAutoDiscoverDatabase={handleAutoDiscoverDatabase}
          onSaveConfig={handleSaveSheetsConfig}
          onPullFromSheets={(overrideCfg) => handlePullFromSheets(overrideCfg, false)}
          onRequestSeedUserSheet={requestSeedUserSheetConfirmation}
          onRequestPushAllMualaf={handleRequestPushAllMualaf}
          onClose={() => setShowSheetsModal(false)}
        />
      )}

      {/* Mandatory Confirmation Modal before any mutating Google Sheets write */}
      {pendingSheetsWrite && (
        <div
          role="dialog"
          aria-modal="true"
          className="no-print fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/45 backdrop-blur-[2px] p-0 sm:p-4"
        >
          <div className="w-full sm:max-w-lg bg-white border border-slate-200 rounded-t-3xl sm:rounded-2xl shadow-xl overflow-hidden">
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200">
              <div className="flex items-center gap-2.5">
                <span className="w-9 h-9 rounded-xl bg-mqc-50 text-mqc-700 flex items-center justify-center shrink-0">
                  <Table2 className="w-4 h-4" />
                </span>
                <div>
                  <h3 className="text-base font-bold text-slate-900">
                    {pendingSheetsWrite.title}
                  </h3>
                  <p className="text-xs text-slate-500">
                    Konfirmasi perubahan sebelum menulis ke Google Sheets
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={isWritingSheets}
                onClick={() => setPendingSheetsWrite(null)}
                aria-label="Tutup konfirmasi"
                className="min-h-[40px] min-w-[40px] flex items-center justify-center text-slate-500 hover:text-slate-900 rounded-xl disabled:opacity-50"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 space-y-4 text-xs">
              <p className="text-slate-700 leading-relaxed">{pendingSheetsWrite.description}</p>

              <div className="p-3.5 bg-mqc-50/80 border border-mqc-200/80 rounded-2xl space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-slate-600">Spreadsheet Tujuan:</span>
                  <span className="font-semibold text-mqc-950 text-right truncate max-w-[240px]">
                    {pendingSheetsWrite.config.spreadsheetTitle ||
                      pendingSheetsWrite.config.spreadsheetId ||
                      'Apps Script Web App'}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-slate-600">Tab Sheet Tujuan:</span>
                  <span className="font-mono font-bold text-mqc-800">
                    {pendingSheetsWrite.kind === 'append_mualaf' ||
                    pendingSheetsWrite.kind === 'delete_mualaf_rows' ||
                    pendingSheetsWrite.kind === 'clear_mualaf_database'
                      ? pendingSheetsWrite.config.dataSheetName || DEFAULT_DATA_SHEET_NAME
                      : pendingSheetsWrite.config.userSheetName || DEFAULT_USER_SHEET_NAME}
                  </span>
                </div>
                {pendingSheetsWrite.kind === 'append_mualaf' && (
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-slate-600">Jumlah Baris Ditambahkan:</span>
                    <span className="font-mono font-bold text-slate-900">
                      {pendingSheetsWrite.records.length} baris
                    </span>
                  </div>
                )}
                {pendingSheetsWrite.kind === 'clear_mualaf_database' && (
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-slate-600">Data yang Dikosongkan:</span>
                    <span className="font-mono font-bold text-rose-700">
                      Seluruh baris data ({pendingSheetsWrite.totalCount} lokal + Sheets, header aman)
                    </span>
                  </div>
                )}
                {pendingSheetsWrite.kind === 'delete_mualaf_rows' && (
                  <>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-slate-600">Jumlah Baris Dihapus:</span>
                      <span className="font-mono font-bold text-rose-700">
                        {pendingSheetsWrite.records.length} baris
                      </span>
                    </div>
                    <div className="pt-2 border-t border-mqc-200/70 max-h-28 overflow-y-auto space-y-1">
                      {pendingSheetsWrite.records.slice(0, 8).map((rec) => (
                        <div
                          key={rec.id}
                          className="flex items-center justify-between gap-2 text-[11px] text-slate-700"
                        >
                          <span className="font-semibold uppercase truncate">{rec.birthName}</span>
                          <span className="font-mono text-slate-500 shrink-0">
                            {rec.registrationNumber}
                          </span>
                        </div>
                      ))}
                      {pendingSheetsWrite.records.length > 8 && (
                        <div className="text-[11px] text-slate-500 italic">
                          +{pendingSheetsWrite.records.length - 8} baris lainnya
                        </div>
                      )}
                    </div>
                  </>
                )}
                {pendingSheetsWrite.kind === 'upsert_user' && (
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-slate-600">Akun / Password:</span>
                    <span className="font-mono font-semibold text-slate-900">
                      {pendingSheetsWrite.user.regionalCode} · {pendingSheetsWrite.user.password}
                    </span>
                  </div>
                )}
              </div>

              {pendingSheetsWrite.config.mode === 'google_api' && !driveAuthState.hasAccessToken && (
                <div className="p-3.5 bg-amber-50 border border-amber-200 rounded-2xl space-y-2.5">
                  <div className="text-amber-950 font-medium leading-relaxed">
                    Masuk dengan akun Google terlebih dahulu agar sistem dapat menulis ke Google
                    Sheets:
                  </div>
                  <GoogleSignInButton
                    onClick={() => void handleSignInDrive(undefined, true)}
                    loading={isSigningInDrive}
                    className="w-full"
                  />

                  {oauthAccessBlocked && (
                    <div className="p-3 bg-white border border-amber-300/80 rounded-xl space-y-2 text-[11px] text-amber-950">
                      <div className="flex items-start gap-1.5 font-bold text-amber-900">
                        <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5 text-amber-700" />
                        <span>Muncul &ldquo;Error 403: access_denied&rdquo;?</span>
                      </div>
                      <p className="text-slate-700 leading-relaxed">
                        Status OAuth project masih <strong>Testing</strong>. Agar semua akun Google
                        bisa masuk, klik <strong>Publish App</strong> di Google Cloud Audience — atau
                        aktifkan <strong>Apps Script Web App</strong> (tanpa login Google sama
                        sekali).
                      </p>
                      <div className="flex flex-wrap gap-1.5">
                        <a
                          href={GCP_OAUTH_AUDIENCE_URL}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 font-semibold text-white bg-amber-700 hover:bg-amber-800 rounded-lg"
                        >
                          Buka OAuth Audience
                          <ExternalLink className="w-3 h-3" />
                        </a>
                        <button
                          type="button"
                          onClick={() => {
                            setPendingSheetsWrite(null);
                            setShowSheetsModal(true);
                          }}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 font-semibold text-mqc-900 bg-mqc-50 border border-mqc-300 hover:bg-mqc-100 rounded-lg"
                        >
                          Atur Mode Apps Script
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {pendingSheetsWrite.kind === 'append_mualaf' && (
                <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-600">
                  <span>
                    Data sudah aman di brankas lokal. Jika perlu tempel manual ke{' '}
                    <strong className="text-slate-800">Database MQC 2026</strong>:
                  </span>
                  <button
                    type="button"
                    onClick={async () => {
                      const tsv = buildDatabaseMqc2026Tsv(pendingSheetsWrite.records);
                      try {
                        await navigator.clipboard.writeText(tsv);
                      } catch {
                        const ta = document.createElement('textarea');
                        ta.value = tsv;
                        document.body.appendChild(ta);
                        ta.select();
                        document.execCommand('copy');
                        document.body.removeChild(ta);
                      }
                      setCopiedPendingRows(true);
                      window.setTimeout(() => setCopiedPendingRows(false), 2500);
                    }}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 font-semibold text-mqc-900 bg-white border border-slate-300 hover:bg-mqc-50 rounded-lg shrink-0"
                  >
                    {copiedPendingRows ? (
                      <Check className="w-3.5 h-3.5 text-mqc-700" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" />
                    )}
                    {copiedPendingRows ? 'Tersalin (12 Kolom)' : 'Salin Baris Sheets'}
                  </button>
                </div>
              )}
            </div>

            <div className="px-5 py-4 border-t border-slate-200 bg-slate-50/70 flex items-center justify-end gap-2">
              <button
                type="button"
                disabled={isWritingSheets}
                onClick={() => setPendingSheetsWrite(null)}
                className="px-4 py-2.5 min-h-[44px] text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-xl disabled:opacity-50"
              >
                Simpan Lokal Dulu
              </button>
              <button
                type="button"
                disabled={
                  isWritingSheets ||
                  (pendingSheetsWrite.config.mode === 'google_api' && !driveAuthState.hasAccessToken)
                }
                onClick={() => void handleConfirmSheetsWrite()}
                className={`inline-flex items-center gap-2 px-5 py-2.5 min-h-[44px] text-xs font-semibold text-white rounded-xl transition-colors disabled:opacity-50 ${
                  pendingSheetsWrite.kind === 'delete_mualaf_rows' ||
                  pendingSheetsWrite.kind === 'clear_mualaf_database'
                    ? 'bg-rose-700 hover:bg-rose-800'
                    : 'bg-mqc-600 hover:bg-mqc-700'
                }`}
              >
                {isWritingSheets ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Table2 className="w-4 h-4" />
                )}
                {isWritingSheets
                  ? pendingSheetsWrite.kind === 'clear_mualaf_database'
                    ? 'Mengosongkan...'
                    : pendingSheetsWrite.kind === 'delete_mualaf_rows'
                      ? 'Menghapus...'
                      : 'Menyimpan...'
                  : pendingSheetsWrite.kind === 'clear_mualaf_database'
                    ? 'Konfirmasi & Kosongkan Sheets'
                    : pendingSheetsWrite.kind === 'delete_mualaf_rows'
                      ? 'Konfirmasi & Hapus di Sheets'
                      : 'Konfirmasi & Simpan ke Sheets'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* WhatsApp Japri Notification Modal to Admin MQC Pusat (waits cleanly if Sheets modal is open) */}
      {pendingWaNotif && !pendingSheetsWrite && (
        <WhatsAppNotifModal
          payload={pendingWaNotif}
          onClose={() => {
            setPendingWaNotif(null);
            setWaNotifContext(null);
          }}
          onDownloadPdf={
            waNotifContext?.cert
              ? () => handleDownloadCertificatePdf(waNotifContext.cert)
              : undefined
          }
          isGeneratingPdf={
            Boolean(
              waNotifContext?.cert &&
                pdfExportJob?.mode === 'download' &&
                pdfExportJob.id === waNotifContext.cert.id
            )
          }
          savedConfirmationBanner={waNotifContext?.banner}
        />
      )}

      {/* Toast Notification */}
      {toast && (
        <div
          role="status"
          aria-live="polite"
          className={`no-print fixed bottom-20 md:bottom-5 right-4 left-4 sm:left-auto z-50 flex items-center gap-2.5 px-4 py-3 text-xs sm:text-sm font-medium rounded-2xl border shadow-lg sm:max-w-md ${
            toast.type === 'success'
              ? 'bg-mqc-900 text-white border-mqc-700'
              : 'bg-red-900 text-white border-red-700'
          }`}
        >
          {toast.type === 'success' ? (
            <CheckCircle2 className="w-4 h-4 text-mqc-300 shrink-0" />
          ) : (
            <XCircle className="w-4 h-4 text-red-200 shrink-0" />
          )}
          <span>{toast.message}</span>
        </div>
      )}
    </>
  );

  // Public Privacy Policy (/privacy) & Terms of Service (/terms) for Google OAuth Branding
  if (legalPage) {
    return <LegalPageView kind={legalPage} onNavigate={handleNavigateLegal} />;
  }

  // Show Front Portal Gate if not signed into Admin Pusat or Admin Regional
  if (!portalSession) {
    return (
      <>
        <PortalLoginView
          regionals={db.regionals}
          pusatAccessCode={db.pusatAccessCode || DEFAULT_PUSAT_ACCESS_CODE}
          pusatGoogleEmail={db.pusatGoogleEmail}
          sheetsConfig={sheetsConfig}
          sheetsConnected={sheetsConnected}
          isSyncingSheets={isSyncingSheets}
          onOpenSheetsModal={() => setShowSheetsModal(true)}
          onPullFromSheets={() => handlePullFromSheets(undefined, false)}
          onLogin={handlePortalLogin}
        />
        {sharedOverlays}
      </>
    );
  }

  const isGeneratingCurrentPdf =
    pdfExportJob !== null &&
    pdfExportJob.mode === 'download' &&
    (pdfExportJob.id === 'preview-blank' || pdfExportJob.id === editingCertId);

  const pendingFilesList: { label: string; name: string }[] = pendingDriveConfirm
    ? [
        ...(pendingDriveConfirm.attachments.ktp
          ? [{ label: 'KTP', name: pendingDriveConfirm.attachments.ktp.name }]
          : []),
        ...(pendingDriveConfirm.attachments.kk
          ? [{ label: 'KK', name: pendingDriveConfirm.attachments.kk.name }]
          : []),
        ...(pendingDriveConfirm.attachments.identityDoc
          ? [
              {
                label: 'NIK / SIM / PASSPORT',
                name: pendingDriveConfirm.attachments.identityDoc.name,
              },
            ]
          : []),
        ...(pendingDriveConfirm.attachments.includeCertificatePdf
          ? [
              {
                label: 'Sertifikat PDF (210×330 mm)',
                name: buildPdfFilename(
                  pendingDriveConfirm.registrationNumber,
                  pendingDriveConfirm.birthName
                ),
              },
            ]
          : []),
      ]
    : [];

  return (
    <div className="min-h-screen bg-[#F4F7F3] text-slate-900 flex flex-col print:min-h-0 print:bg-white">
      {/* Top Bar: Mobile Compact + Desktop 3-Zone Header */}
      <header className="no-print sticky top-0 z-30 bg-white/95 backdrop-blur-md border-b border-mqc-200/70">
        <div className="max-w-[1440px] mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-3 md:gap-6">
          {/* Zone 1: Brand Wordmark + Active Portal Scope */}
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={() => setActiveTab('dashboard')}
              className="flex items-center gap-2 text-base sm:text-lg font-bold tracking-tight text-mqc-900 whitespace-nowrap shrink-0"
            >
              <img
                src="/assets/template/watermark_logo.png"
                alt="MQC"
                className="w-7 h-7 object-contain shrink-0"
              />
              <span>MQC Certify</span>
            </button>
            <span className="hidden sm:inline-flex items-center px-2.5 py-0.5 text-[11px] font-semibold text-mqc-800 bg-mqc-50 border border-mqc-200 rounded-lg whitespace-nowrap truncate max-w-[190px]">
              {isPusat ? 'Admin Pusat' : `Regional ${portalSession.regionalCode}`}
            </span>
            {(portalSession.googleEmail || driveAuthState.user?.email) && (
              <span
                title={portalSession.googleEmail || driveAuthState.user?.email || ''}
                className="hidden xl:inline-flex items-center px-2 py-0.5 text-[11px] font-mono text-slate-600 bg-slate-100 border border-slate-200/80 rounded-lg whitespace-nowrap truncate max-w-[200px]"
              >
                {portalSession.googleEmail || driveAuthState.user?.email}
              </span>
            )}
          </div>

          {/* Zone 2: Desktop Navigation Links */}
          <nav
            aria-label="Navigasi Utama"
            className="hidden md:flex items-center gap-6 text-sm font-medium"
          >
            <button
              type="button"
              onClick={() => setActiveTab('dashboard')}
              className={`py-4 border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                activeTab === 'dashboard'
                  ? 'border-mqc-600 text-mqc-900 font-semibold'
                  : 'border-transparent text-slate-500 hover:text-slate-900'
              }`}
            >
              Dashboard
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('generator')}
              className={`py-4 border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                activeTab === 'generator'
                  ? 'border-mqc-600 text-mqc-900 font-semibold'
                  : 'border-transparent text-slate-500 hover:text-slate-900'
              }`}
            >
              Generator Sertifikat
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('archive')}
              className={`py-4 border-b-2 transition-colors whitespace-nowrap shrink-0 tabular-nums ${
                activeTab === 'archive'
                  ? 'border-mqc-600 text-mqc-900 font-semibold'
                  : 'border-transparent text-slate-500 hover:text-slate-900'
              }`}
            >
              Database Mualaf ({roleScopedCertificatesCount})
            </button>
            {isPusat && (
              <button
                type="button"
                onClick={() => setActiveTab('regionals')}
                className={`py-4 border-b-2 transition-colors whitespace-nowrap shrink-0 tabular-nums ${
                  activeTab === 'regionals'
                    ? 'border-mqc-600 text-mqc-900 font-semibold'
                    : 'border-transparent text-slate-500 hover:text-slate-900'
                }`}
              >
                Master Regional
              </button>
            )}
          </nav>

          {/* Zone 3: Primary Action + Portal Switch */}
          <div className="flex items-center gap-2 shrink-0">
            {activeTab === 'generator' ? (
              <button
                type="button"
                disabled={isGeneratingCurrentPdf}
                onClick={handleDownloadCurrentPdf}
                title={
                  canDownloadCurrentCert
                    ? 'Unduh file PDF Sertifikat (210×330 mm)'
                    : 'Klik SIMPAN DATA terlebih dahulu agar data masuk ke Drive & Spreadsheet sebelum mengunduh PDF'
                }
                className={`inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[38px] text-xs font-semibold rounded-xl transition-colors whitespace-nowrap shrink-0 disabled:opacity-60 ${
                  canDownloadCurrentCert
                    ? 'text-white bg-mqc-600 hover:bg-mqc-700'
                    : 'text-slate-500 bg-slate-100 hover:bg-slate-200/80 border border-slate-200'
                }`}
              >
                {isGeneratingCurrentPdf ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : canDownloadCurrentCert ? (
                  <Download className="w-3.5 h-3.5" />
                ) : (
                  <Lock className="w-3.5 h-3.5" />
                )}
                {canDownloadCurrentCert ? 'Download PDF' : 'Simpan Dulu'}
              </button>
            ) : (
              <button
                type="button"
                onClick={() => {
                  handleResetForm();
                  setActiveTab('generator');
                }}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[38px] text-xs font-semibold text-white bg-mqc-600 hover:bg-mqc-700 rounded-xl transition-colors whitespace-nowrap shrink-0"
              >
                <FilePlus2 className="w-3.5 h-3.5" />
                Buat Sertifikat
              </button>
            )}

            <button
              type="button"
              onClick={handlePortalLogout}
              title="Keluar / Ganti Portal"
              aria-label="Keluar atau ganti portal"
              className="inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-2 min-h-[38px] text-xs font-medium text-slate-600 hover:text-slate-900 bg-slate-100 hover:bg-slate-200/80 rounded-xl transition-colors whitespace-nowrap shrink-0"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Portal</span>
            </button>
          </div>
        </div>
      </header>

      {/* Main Content Viewport */}
      <main
        className={`flex-1 max-w-[1440px] w-full mx-auto px-3.5 sm:px-6 pt-4 sm:pt-6 pb-24 md:pb-8 print:p-0 print:m-0 print:max-w-none ${
          reprintRecord ? 'no-print' : ''
        }`}
      >
        {activeTab === 'dashboard' && (
          <DashboardView
            portalSession={portalSession}
            certificates={db.certificates}
            regionals={db.regionals}
            lastGlobalCounter={db.lastGlobalCounter}
            sheetsConnected={sheetsConnected}
            sheetsTitle={sheetsConfig.spreadsheetTitle}
            dataSheetName={sheetsConfig.dataSheetName || DEFAULT_DATA_SHEET_NAME}
            lastSyncedAt={sheetsConfig.lastSyncedAt}
            isSyncingSheets={isSyncingSheets}
            onSyncSheetsNow={() => void handlePullFromSheets(undefined, false)}
            onGoToGenerator={() => {
              handleResetForm();
              setActiveTab('generator');
            }}
            onGoToArchive={() => setActiveTab('archive')}
            onOpenSheetsModal={() => setShowSheetsModal(true)}
            onDownloadCertificatePdf={handleDownloadCertificatePdf}
            downloadingId={pdfExportJob?.id ?? null}
          />
        )}

        {activeTab === 'generator' && (
          <GeneratorView
            formData={formData}
            onChange={handleFormDataChange}
            regionals={db.regionals}
            existingCertificates={db.certificates}
            lockedRegionalCode={lockedRegionalCode}
            lastGlobalCounter={db.lastGlobalCounter}
            editingCertId={editingCertId}
            editingRegNumber={editingRegNumber}
            canDownloadCurrentCert={canDownloadCurrentCert}
            savedDriveFolderUrl={activeSavedRecord?.driveFolderUrl}
            onCancelEdit={handleResetForm}
            onSaveCertificate={handleSaveCertificate}
            onRequestDriveUpload={handleRequestDriveUpload}
            onRequestWhatsAppNotif={handleRequestGeneratorWhatsAppNotif}
            onResetForm={handleResetForm}
            onPrintOnly={handlePrintCurrentCertificate}
            onDownloadCurrentPdf={handleDownloadCurrentPdf}
            isGeneratingPdf={isGeneratingCurrentPdf}
            isUploadingDrive={isUploadingDrive}
            driveUserEmail={driveAuthState.user?.email ?? null}
            driveHasToken={driveAuthState.hasAccessToken}
            isSigningInDrive={isSigningInDrive}
            oauthAccessBlocked={oauthAccessBlocked}
            appsScriptDriveReady={appsScriptDriveReady}
            isPusat={isPusat}
            onSignInDrive={(hint) => void handleSignInDrive(hint)}
            onSignOutDrive={handleSignOutDrive}
            onOpenSheetsModal={() => setShowSheetsModal(true)}
            attachments={attachments}
            onChangeAttachments={setAttachments}
          />
        )}

        {activeTab === 'archive' && (
          <ArchiveView
            portalSession={portalSession}
            certificates={db.certificates}
            regionals={db.regionals}
            sheetsConnected={sheetsConnected}
            sheetsSupportsDelete={sheetsConnected}
            dataSheetName={sheetsConfig.dataSheetName || DEFAULT_DATA_SHEET_NAME}
            isSyncingSheets={isSyncingSheets}
            isDeletingDatabase={isDeletingDatabase}
            isMatchingDriveLinks={isMatchingDriveLinks}
            onSyncSheetsNow={() => void handlePullFromSheets(undefined, false)}
            onAutoMatchDriveLinks={handleAutoMatchDriveLinks}
            onUpdateCertificateDriveUrl={handleUpdateCertificateDriveUrl}
            onEditCertificate={handleEditCertificate}
            onDownloadCertificatePdf={handleDownloadCertificatePdf}
            onReprintCertificate={handleReprintCertificate}
            onDeleteCertificate={handleDeleteCertificate}
            onClearDatabase={handleClearDatabase}
            onResolveDuplicates={handleResolveDuplicates}
            onExportJson={handleExportJson}
            onImportJson={handleImportJson}
            onOpenSheetsModal={() => setShowSheetsModal(true)}
            onSyncRecordsToSheets={(records) => requestAppendMualafConfirmation(records)}
            onGoToGenerator={() => setActiveTab('generator')}
            onNotifyAdminWhatsApp={handleNotifyArchiveWhatsApp}
            downloadingId={pdfExportJob?.id ?? null}
          />
        )}

        {activeTab === 'regionals' && isPusat && (
          <RegionalMasterView
            regionals={db.regionals}
            lastGlobalCounter={db.lastGlobalCounter}
            pusatAccessCode={db.pusatAccessCode || DEFAULT_PUSAT_ACCESS_CODE}
            sheetsConnected={sheetsConnected}
            userSheetName={sheetsConfig.userSheetName || DEFAULT_USER_SHEET_NAME}
            isSyncingSheets={isSyncingSheets}
            onPullFromSheets={() => void handlePullFromSheets(undefined, false)}
            onRequestSeedUserSheet={() => requestSeedUserSheetConfirmation()}
            onOpenSheetsModal={() => setShowSheetsModal(true)}
            onUpdateGlobalCounter={handleUpdateGlobalCounter}
            onUpdatePusatAccessCode={handleUpdatePusatAccessCode}
            onUpdateRegional={handleUpdateRegional}
            onAddRegional={handleAddRegional}
            onResetToSeed={handleResetToSeed}
          />
        )}
      </main>

      {/* Mobile Fixed Bottom Thumb Navigation Bar (md:hidden) */}
      <nav
        aria-label="Navigasi Mobile"
        className={`no-print md:hidden fixed bottom-0 left-0 right-0 z-40 bg-white/95 backdrop-blur-md border-t border-mqc-200/80 grid ${
          isPusat ? 'grid-cols-4' : 'grid-cols-3'
        } h-16 px-1`}
      >
        <button
          type="button"
          onClick={() => setActiveTab('dashboard')}
          className={`flex flex-col items-center justify-center gap-1 min-h-[44px] transition-colors ${
            activeTab === 'dashboard' ? 'text-mqc-700 font-semibold' : 'text-slate-500'
          }`}
        >
          <BarChart3 className="w-5 h-5" />
          <span className="text-[11px] leading-none">Dashboard</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('generator')}
          className={`flex flex-col items-center justify-center gap-1 min-h-[44px] transition-colors ${
            activeTab === 'generator' ? 'text-mqc-700 font-semibold' : 'text-slate-500'
          }`}
        >
          <FileEdit className="w-5 h-5" />
          <span className="text-[11px] leading-none">Generator</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('archive')}
          className={`flex flex-col items-center justify-center gap-1 min-h-[44px] transition-colors ${
            activeTab === 'archive' ? 'text-mqc-700 font-semibold' : 'text-slate-500'
          }`}
        >
          <Database className="w-5 h-5" />
          <span className="text-[11px] leading-none tabular-nums">
            Database ({roleScopedCertificatesCount})
          </span>
        </button>

        {isPusat && (
          <button
            type="button"
            onClick={() => setActiveTab('regionals')}
            className={`flex flex-col items-center justify-center gap-1 min-h-[44px] transition-colors ${
              activeTab === 'regionals' ? 'text-mqc-700 font-semibold' : 'text-slate-500'
            }`}
          >
            <Building2 className="w-5 h-5" />
            <span className="text-[11px] leading-none">Regional</span>
          </button>
        )}
      </nav>

      {/* Mandatory Confirmation Modal before Creating Folder & Uploading Files to Google Drive */}
      {pendingDriveConfirm && (
        <div
          role="dialog"
          aria-modal="true"
          className="no-print fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/45 backdrop-blur-[2px] p-0 sm:p-4"
        >
          <div className="w-full sm:max-w-lg bg-white border border-slate-200 rounded-t-3xl sm:rounded-2xl shadow-xl overflow-hidden">
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200">
              <div className="flex items-center gap-2.5">
                <span className="w-9 h-9 rounded-xl bg-mqc-50 text-mqc-700 flex items-center justify-center shrink-0">
                  <FolderPlus className="w-4 h-4" />
                </span>
                <div>
                  <h3 className="text-base font-bold text-slate-900">
                    Konfirmasi SIMPAN DATA Mualaf
                  </h3>
                  <p className="text-xs text-slate-500">
                    Otomatis buat folder Google Drive + unggah PDF + simpan Spreadsheet + WA Admin
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={isUploadingDrive}
                onClick={() => setPendingDriveConfirm(null)}
                aria-label="Tutup dialog"
                className="min-h-[40px] min-w-[40px] flex items-center justify-center text-slate-500 hover:text-slate-900 rounded-xl disabled:opacity-50"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 space-y-4 text-xs">
              <div className="p-3.5 bg-mqc-50/80 border border-mqc-200/80 rounded-2xl space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-slate-600">
                    {isPusat ? 'Folder Induk Tujuan:' : 'Tujuan Penyimpanan:'}
                  </span>
                  {isPusat ? (
                    <a
                      href={MQC_DRIVE_PARENT_FOLDER_URL}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 font-semibold text-mqc-800 hover:underline"
                    >
                      Arsip Sertifikat Mualaf MQC
                      <ExternalLink className="w-3 h-3" />
                    </a>
                  ) : (
                    <span className="font-semibold text-mqc-900 text-right">
                      Arsip Berkas Regional {activeFormRegional?.code ?? lockedRegionalCode ?? '-'}
                    </span>
                  )}
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-slate-600">Folder Baru yang Dibuat:</span>
                  <span className="font-mono font-bold text-mqc-900 break-all text-right">
                    {pendingDriveConfirm.folderName}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-slate-600">Nama Mualaf:</span>
                  <span className="font-bold text-slate-900 uppercase text-right">
                    {pendingDriveConfirm.birthName}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-slate-600">Jalur Unggah Aktif:</span>
                  <span className="font-semibold text-mqc-900 text-right">
                    {driveAuthState.hasAccessToken && isDriveEmailAllowedForActiveRegional
                      ? `Akun Google (${driveAuthState.user?.email ?? 'Drive API'})`
                      : appsScriptDriveReady
                        ? 'Apps Script Drive (Tanpa Login Google)'
                        : 'Menunggu Login Google / Apps Script'}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-slate-600">Spreadsheet Tujuan:</span>
                  <span className="font-semibold text-mqc-900 text-right">
                    {isSheetsConfigReady(sheetsConfig)
                      ? `${sheetsConfig.dataSheetName || DEFAULT_DATA_SHEET_NAME} (Otomatis)`
                      : 'Penyimpanan Lokal (Sheets belum terhubung)'}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-slate-600">Notifikasi Admin MQC:</span>
                  <span className="font-semibold text-mqc-900 text-right">
                    Japri WA (Link Download PDF tersemat)
                  </span>
                </div>
              </div>

              <div className="space-y-1.5">
                <div className="font-semibold text-slate-800">
                  File yang akan diunggah ({pendingFilesList.length} file):
                </div>
                {pendingFilesList.length === 0 ? (
                  <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl text-slate-600">
                    Tidak ada file dipilih — hanya akan membuat folder kosong di Google Drive.
                  </div>
                ) : (
                  <ul className="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden bg-white">
                    {pendingFilesList.map((f) => (
                      <li
                        key={`${f.label}-${f.name}`}
                        className="px-3 py-2 flex items-center justify-between gap-3"
                      >
                        <span className="font-semibold text-mqc-800 shrink-0">{f.label}</span>
                        <span className="text-slate-600 truncate font-mono text-[11px]">
                          {f.name}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              {driveAuthState.hasAccessToken && !isDriveEmailAllowedForActiveRegional && (
                <div className="p-3.5 bg-amber-50 border border-amber-300 rounded-2xl space-y-2 text-[11px] text-amber-950">
                  <div className="flex items-start gap-1.5 font-bold text-amber-900">
                    <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5 text-amber-700" />
                    <span>
                      Akun Google {driveAuthState.user?.email} bukan akun terdaftar untuk Regional{' '}
                      {activeFormRegional?.code}
                    </span>
                  </div>
                  <p className="leading-relaxed">
                    Akun terdaftar:{' '}
                    <strong className="font-mono">{activeFormRegional?.googleEmail}</strong>.
                    {appsScriptDriveReady
                      ? ' Sistem akan otomatis menggunakan jalur Apps Script Drive jika Anda langsung klik Konfirmasi.'
                      : ' Silakan ganti ke akun Google regional resmi di bawah ini.'}
                  </p>
                  <button
                    type="button"
                    disabled={isSigningInDrive}
                    onClick={() => void handleSignInDrive(activeRegionalLoginHint)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 font-semibold text-white bg-amber-700 hover:bg-amber-800 rounded-lg disabled:opacity-60"
                  >
                    Ganti ke Akun Google Regional
                  </button>
                </div>
              )}

              {!driveAuthState.hasAccessToken && !appsScriptDriveReady && (
                <div className="p-3.5 bg-amber-50 border border-amber-200 rounded-2xl space-y-2.5">
                  <div className="text-amber-950 font-medium leading-relaxed">
                    Masuk dengan akun Google regional terlebih dahulu agar folder dan lampiran dapat
                    dibuat di Google Drive:
                  </div>
                  <GoogleSignInButton
                    onClick={() => void handleSignInDrive(activeRegionalLoginHint)}
                    loading={isSigningInDrive}
                    className="w-full"
                  />

                  {oauthAccessBlocked && (
                    <div className="p-3 bg-white border border-amber-300/80 rounded-xl space-y-2 text-[11px] text-amber-950">
                      <div className="flex items-start gap-1.5 font-bold text-amber-900">
                        <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5 text-amber-700" />
                        <span>Muncul &ldquo;Error 403: access_denied&rdquo;?</span>
                      </div>
                      <p className="text-slate-700 leading-relaxed">
                        Status OAuth project masih <strong>Testing</strong>. Klik{' '}
                        <strong>Publish App</strong> atau tambahkan email regional di{' '}
                        <strong>Test Users</strong> pada Google Cloud Audience — atau aktifkan{' '}
                        <strong>Apps Script Web App</strong> untuk unggah KTP/KK/PDF tanpa login
                        Google.
                      </p>
                      <div className="flex flex-wrap gap-1.5">
                        <a
                          href={GCP_OAUTH_AUDIENCE_URL}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 font-semibold text-white bg-amber-700 hover:bg-amber-800 rounded-lg"
                        >
                          Buka OAuth Audience
                          <ExternalLink className="w-3 h-3" />
                        </a>
                        <button
                          type="button"
                          onClick={() => {
                            setPendingDriveConfirm(null);
                            setShowSheetsModal(true);
                          }}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 font-semibold text-mqc-900 bg-mqc-50 border border-mqc-300 hover:bg-mqc-100 rounded-lg"
                        >
                          Atur Mode Apps Script
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {!driveAuthState.hasAccessToken && appsScriptDriveReady && !driveUploadError && (
                <div
                  className={`p-3 rounded-xl flex items-start gap-2 text-[11px] border ${
                    sheetsConfig.appsScriptSupportsDrive === false
                      ? 'bg-amber-50 border-amber-300 text-amber-950'
                      : 'bg-emerald-50 border-emerald-200 text-emerald-950'
                  }`}
                >
                  {sheetsConfig.appsScriptSupportsDrive === false ? (
                    <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                  ) : (
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                  )}
                  <span className="leading-relaxed">
                    {sheetsConfig.appsScriptSupportsDrive === false ? (
                      <>
                        <strong>Perlu Update Apps Script ke v3:</strong> Web App Anda terdeteksi
                        masih versi lama. Perbarui kode Apps Script agar bisa buat folder &amp;
                        unggah KTP/KK/PDF otomatis tanpa login Google.
                      </>
                    ) : (
                      <>
                        <strong>Siap Unggah Tanpa Login Google:</strong> File akan langsung masuk ke
                        folder Drive MQC melalui Apps Script Web App yang sudah terhubung.
                      </>
                    )}
                  </span>
                </div>
              )}

              {driveUploadError && (
                <div className="p-3.5 bg-rose-50 border border-rose-300 rounded-2xl space-y-2.5 text-[11px] text-rose-950">
                  <div className="flex items-start gap-2 font-bold text-rose-900">
                    <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                    <span>Gagal Membuat Folder / Mengunggah ke Google Drive</span>
                  </div>
                  <p className="text-rose-900/90 leading-relaxed break-words">
                    {driveUploadError.message}
                  </p>

                  {driveUploadError.needsScriptUpdate && (
                    <div className="p-3 bg-white border border-rose-200 rounded-xl space-y-2 text-slate-700">
                      <div className="font-bold text-slate-900">
                        Cara Perbaiki (1 Menit — Berlaku Permanen di Semua Perangkat):
                      </div>
                      <ol className="list-decimal list-inside space-y-1 leading-relaxed">
                        <li>
                          Klik tombol <strong>Salin Script v3 (Support Drive)</strong> di bawah.
                        </li>
                        <li>
                          Buka Spreadsheet <strong>Database MQC 2026</strong> →{' '}
                          <strong>Ekstensi → Apps Script</strong>, ganti seluruh kode lama dengan
                          kode v3 lalu klik <strong>Simpan</strong>.
                        </li>
                        <li>
                          Klik <strong>Terapkan → Kelola deployment → Ikon Pensil (Edit)</strong> →
                          ubah <strong>Versi</strong> menjadi <strong>Versi baru</strong> →{' '}
                          <strong>Terapkan</strong> (setujui izin Google Drive jika muncul — URL{' '}
                          <code className="font-mono">/exec</code> tetap sama!).
                        </li>
                      </ol>
                      <div className="flex flex-wrap gap-1.5 pt-1">
                        <button
                          type="button"
                          onClick={async () => {
                            try {
                              await navigator.clipboard.writeText(APPS_SCRIPT_TEMPLATE);
                            } catch {
                              const ta = document.createElement('textarea');
                              ta.value = APPS_SCRIPT_TEMPLATE;
                              document.body.appendChild(ta);
                              ta.select();
                              document.execCommand('copy');
                              document.body.removeChild(ta);
                            }
                            setCopiedDriveScript(true);
                            window.setTimeout(() => setCopiedDriveScript(false), 2600);
                          }}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 font-semibold text-white bg-mqc-700 hover:bg-mqc-800 rounded-lg"
                        >
                          {copiedDriveScript ? (
                            <Check className="w-3.5 h-3.5" />
                          ) : (
                            <Copy className="w-3.5 h-3.5" />
                          )}
                          {copiedDriveScript
                            ? 'Script v3 Tersalin!'
                            : 'Salin Script v3 (Support Drive)'}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setPendingDriveConfirm(null);
                            setDriveUploadError(null);
                            setShowSheetsModal(true);
                          }}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg"
                        >
                          Buka Pengaturan Apps Script
                        </button>
                        {!driveAuthState.hasAccessToken && (
                          <button
                            type="button"
                            disabled={isSigningInDrive}
                            onClick={() => void handleSignInDrive(activeRegionalLoginHint)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 font-semibold text-mqc-900 bg-mqc-50 border border-mqc-300 hover:bg-mqc-100 rounded-lg disabled:opacity-60"
                          >
                            Atau Masuk Akun Google
                          </button>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              )}

              {driveUploadProgress && (
                <div className="flex items-center gap-2.5 p-3 bg-mqc-50 border border-mqc-200 rounded-xl text-mqc-900 font-medium">
                  <Loader2 className="w-4 h-4 animate-spin shrink-0 text-mqc-700" />
                  <span>{driveUploadProgress}</span>
                </div>
              )}
            </div>

            <div className="px-5 py-4 border-t border-slate-200 bg-slate-50/70 flex items-center justify-end gap-2">
              <button
                type="button"
                disabled={isUploadingDrive}
                onClick={() => {
                  setPendingDriveConfirm(null);
                  setDriveUploadError(null);
                }}
                className="px-4 py-2.5 min-h-[44px] text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-xl disabled:opacity-50"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={
                  isUploadingDrive ||
                  (!(driveAuthState.hasAccessToken && isDriveEmailAllowedForActiveRegional) &&
                    !appsScriptDriveReady)
                }
                onClick={() => void handleConfirmDriveUpload()}
                className="inline-flex items-center gap-2 px-5 py-2.5 min-h-[44px] text-xs font-semibold text-white bg-mqc-600 hover:bg-mqc-700 rounded-xl transition-colors disabled:opacity-50"
              >
                {isUploadingDrive ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <CloudUpload className="w-4 h-4" />
                )}
                {isUploadingDrive ? 'Menyimpan Data...' : 'Konfirmasi & SIMPAN DATA'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Off-screen Print-Only Target when printing directly from Database Mualaf */}
      {reprintRecord && (
        <div className="hidden print:block print-only-container">
          <CertificatePreview
            data={reprintRecord}
            registrationNumber={reprintRecord.registrationNumber}
            id="printable-certificate"
          />
        </div>
      )}

      {/* Off-screen Unscaled 1:1 210x330mm Target for Crisp Client-Side PDF Download & Drive Upload */}
      {pdfExportJob && (
        <div
          ref={pdfExportRef}
          aria-hidden="true"
          className="no-print"
          style={{
            position: 'fixed',
            left: '-10000px',
            top: 0,
            width: '210mm',
            height: '330mm',
            pointerEvents: 'none',
            zIndex: -1,
            backgroundColor: '#ffffff',
          }}
        >
          <CertificatePreview
            data={pdfExportJob.data}
            registrationNumber={pdfExportJob.registrationNumber}
            id="pdf-export-target"
          />
        </div>
      )}

      {sharedOverlays}
    </div>
  );
}
