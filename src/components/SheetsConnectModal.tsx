import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  Copy,
  Database,
  ExternalLink,
  KeyRound,
  Link2,
  Loader2,
  Lock,
  LogOut,
  RefreshCw,
  Send,
  Share2,
  Sparkles,
  Table2,
  Terminal,
  Unlock,
  X,
} from 'lucide-react';
import {
  buildAutoLockShareUrl,
  buildVercelEnvSnippet,
} from '../config/sheetsDefaults';
import {
  FIREBASE_AUTH_DOMAINS_URL,
  GCP_OAUTH_AUDIENCE_URL,
  GCP_OAUTH_CONSENT_URL,
  type DriveSpreadsheetCandidate,
} from '../services/googleDrive';
import {
  DEFAULT_DATA_SHEET_NAME,
  DEFAULT_USER_SHEET_NAME,
  extractSpreadsheetId,
} from '../services/googleSheets';
import type { SheetsConnectionMode, SheetsSyncConfig } from '../utils/sheetsSync';
import { APPS_SCRIPT_TEMPLATE } from '../utils/sheetsSync';
import { GoogleSignInButton } from './GoogleSignInButton';

interface SheetsConnectModalProps {
  config: SheetsSyncConfig;
  isDeploymentLocked?: boolean;
  totalRecords: number;
  driveUserEmail: string | null;
  driveHasToken: boolean;
  isSigningInDrive: boolean;
  isSyncingSheets: boolean;
  unauthorizedDomainHost?: string | null;
  oauthAccessBlocked?: boolean;
  onSignInDrive: () => Promise<void>;
  onSignOutDrive: () => Promise<void>;
  onAutoDiscoverDatabase?: () => Promise<DriveSpreadsheetCandidate[]>;
  onSaveConfig: (next: SheetsSyncConfig) => void;
  onPullFromSheets: (overrideConfig: SheetsSyncConfig) => Promise<void>;
  onRequestSeedUserSheet: (overrideConfig: SheetsSyncConfig) => void;
  onRequestPushAllMualaf: (overrideConfig: SheetsSyncConfig) => void;
  onClose: () => void;
}

async function copyTextToClipboard(text: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    const ta = document.createElement('textarea');
    ta.value = text;
    document.body.appendChild(ta);
    ta.select();
    document.execCommand('copy');
    document.body.removeChild(ta);
  }
}

export const SheetsConnectModal: React.FC<SheetsConnectModalProps> = ({
  config,
  isDeploymentLocked = false,
  totalRecords,
  driveUserEmail,
  driveHasToken,
  isSigningInDrive,
  isSyncingSheets,
  unauthorizedDomainHost,
  oauthAccessBlocked = false,
  onSignInDrive,
  onSignOutDrive,
  onAutoDiscoverDatabase,
  onSaveConfig,
  onPullFromSheets,
  onRequestSeedUserSheet,
  onRequestPushAllMualaf,
  onClose,
}) => {
  const [mode, setMode] = useState<SheetsConnectionMode>(() => {
    if (config.mode === 'google_api' && config.spreadsheetId) return 'google_api';
    if (config.mode === 'apps_script' && config.webhookUrl) return 'apps_script';
    if (config.spreadsheetId && !config.webhookUrl) return 'google_api';
    return config.mode || 'apps_script';
  });
  const [spreadsheetInput, setSpreadsheetInput] = useState(config.spreadsheetId || '');
  const [dataSheetName, setDataSheetName] = useState(
    config.dataSheetName || DEFAULT_DATA_SHEET_NAME
  );
  const [userSheetName, setUserSheetName] = useState(
    config.userSheetName || DEFAULT_USER_SHEET_NAME
  );
  const [webhookUrl, setWebhookUrl] = useState(config.webhookUrl || '');
  const [autoSync, setAutoSync] = useState(config.autoSync);
  const [lockOnDevice, setLockOnDevice] = useState<boolean>(
    Boolean(isDeploymentLocked || config.locked)
  );
  const [unlockedTemporarily, setUnlockedTemporarily] = useState(false);

  const [isDiscovering, setIsDiscovering] = useState(false);
  const [discoveredSheets, setDiscoveredSheets] = useState<DriveSpreadsheetCandidate[]>([]);
  const [copiedCode, setCopiedCode] = useState(false);
  const [copiedDomain, setCopiedDomain] = useState(false);
  const [copiedShareLink, setCopiedShareLink] = useState(false);
  const [copiedVercelEnv, setCopiedVercelEnv] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const isFieldsLocked = Boolean(isDeploymentLocked || (config.locked && !unlockedTemporarily));

  const extractedId = useMemo(() => extractSpreadsheetId(spreadsheetInput), [spreadsheetInput]);

  const resolveEffectiveMode = (): SheetsConnectionMode => {
    const hasWebhook = Boolean(webhookUrl.trim());
    const hasSheetId = Boolean(extractedId);
    if (mode === 'apps_script' && !hasWebhook && hasSheetId) return 'google_api';
    if (mode === 'google_api' && !hasSheetId && hasWebhook) return 'apps_script';
    return mode;
  };

  const buildCandidateConfig = (overrideSheetId?: string, overrideTitle?: string): SheetsSyncConfig => {
    const finalSheetId = overrideSheetId ?? (extractedId ?? spreadsheetInput.trim());
    const finalWebhook = webhookUrl.trim();
    const effectiveMode: SheetsConnectionMode = overrideSheetId
      ? finalWebhook && mode === 'apps_script'
        ? 'apps_script'
        : 'google_api'
      : resolveEffectiveMode();

    return {
      ...config,
      mode: effectiveMode,
      spreadsheetId: finalSheetId,
      spreadsheetTitle: overrideTitle ?? config.spreadsheetTitle,
      dataSheetName: dataSheetName.trim() || DEFAULT_DATA_SHEET_NAME,
      userSheetName: userSheetName.trim() || DEFAULT_USER_SHEET_NAME,
      webhookUrl: finalWebhook,
      autoSync,
      locked: isDeploymentLocked ? true : lockOnDevice,
    };
  };

  const validateCurrentMode = (requireTarget: boolean): string | null => {
    const cleanWebhook = webhookUrl.trim();
    const rawSheet = spreadsheetInput.trim();

    if (cleanWebhook && !/^https:\/\/script\.google\.com\//i.test(cleanWebhook)) {
      return 'URL Apps Script harus diawali https://script.google.com/... dari Google Apps Script Web App.';
    }
    if (rawSheet && !extractSpreadsheetId(rawSheet)) {
      return 'Format URL atau ID Google Spreadsheet tidak valid. Contoh: https://docs.google.com/spreadsheets/d/1abc.../edit';
    }

    if (requireTarget && !cleanWebhook && !extractSpreadsheetId(rawSheet)) {
      return 'Masukkan URL Web App Apps Script atau URL/ID Google Spreadsheet, atau klik "Deteksi Database Otomatis".';
    }
    return null;
  };

  const handleDiscoverFromDrive = async () => {
    if (!onAutoDiscoverDatabase) return;
    setErrorMsg(null);
    setIsDiscovering(true);
    try {
      const candidates = await onAutoDiscoverDatabase();
      setDiscoveredSheets(candidates);
      if (candidates.length === 0) {
        setErrorMsg(
          'Tidak ditemukan file Google Spreadsheet di Google Drive akun ini. Pastikan akun Google yang masuk memiliki akses ke Spreadsheet Database Mualaf.'
        );
      } else if (candidates.length === 1) {
        const picked = candidates[0];
        setSpreadsheetInput(picked.id);
        setMode(webhookUrl.trim() ? mode : 'google_api');
        const nextCfg = buildCandidateConfig(picked.id, picked.name);
        onSaveConfig(nextCfg);
        await onPullFromSheets(nextCfg);
      }
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Gagal mendeteksi Spreadsheet dari Google Drive.'
      );
    } finally {
      setIsDiscovering(false);
    }
  };

  const handlePickDiscoveredSheet = async (item: DriveSpreadsheetCandidate) => {
    setErrorMsg(null);
    setSpreadsheetInput(item.id);
    if (!webhookUrl.trim()) {
      setMode('google_api');
    }
    const nextCfg = buildCandidateConfig(item.id, item.name);
    onSaveConfig(nextCfg);
    await onPullFromSheets(nextCfg);
  };

  const handleCopyDomain = async (host: string) => {
    await copyTextToClipboard(host);
    setCopiedDomain(true);
    window.setTimeout(() => setCopiedDomain(false), 2000);
  };

  const handleCopyScript = async () => {
    await copyTextToClipboard(APPS_SCRIPT_TEMPLATE);
    setCopiedCode(true);
    window.setTimeout(() => setCopiedCode(false), 2500);
  };

  const handleCopyAutoLockLink = async () => {
    const err = validateCurrentMode(true);
    if (err) {
      setErrorMsg(err);
      return;
    }
    const candidate = buildCandidateConfig();
    const shareUrl = buildAutoLockShareUrl(candidate);
    if (!shareUrl) {
      setErrorMsg('Isi minimal URL Apps Script atau ID Spreadsheet sebelum membuat link auto-kunci.');
      return;
    }
    setErrorMsg(null);
    await copyTextToClipboard(shareUrl);
    setCopiedShareLink(true);
    window.setTimeout(() => setCopiedShareLink(false), 2800);
  };

  const handleCopyVercelEnv = async () => {
    const err = validateCurrentMode(true);
    if (err) {
      setErrorMsg(err);
      return;
    }
    setErrorMsg(null);
    const snippet = buildVercelEnvSnippet(buildCandidateConfig());
    await copyTextToClipboard(snippet);
    setCopiedVercelEnv(true);
    window.setTimeout(() => setCopiedVercelEnv(false), 2800);
  };

  const handleSave = () => {
    const err = validateCurrentMode(false);
    if (err) {
      setErrorMsg(err);
      return;
    }
    setErrorMsg(null);
    onSaveConfig(buildCandidateConfig());
    onClose();
  };

  const handlePullNow = async () => {
    const err = validateCurrentMode(true);
    if (err) {
      setErrorMsg(err);
      return;
    }
    setErrorMsg(null);
    const candidate = buildCandidateConfig();
    onSaveConfig(candidate);
    await onPullFromSheets(candidate);
  };

  const handleSeedUsers = () => {
    const err = validateCurrentMode(true);
    if (err) {
      setErrorMsg(err);
      return;
    }
    setErrorMsg(null);
    const candidate = buildCandidateConfig();
    onSaveConfig(candidate);
    onClose();
    onRequestSeedUserSheet(candidate);
  };

  const handlePushAll = () => {
    const err = validateCurrentMode(true);
    if (err) {
      setErrorMsg(err);
      return;
    }
    setErrorMsg(null);
    const candidate = buildCandidateConfig();
    onSaveConfig(candidate);
    onClose();
    onRequestPushAllMualaf(candidate);
  };

  const spreadsheetOpenUrl = extractedId
    ? `https://docs.google.com/spreadsheets/d/${extractedId}/edit`
    : null;

  const hasAnyTargetConfigured = Boolean(extractedId || webhookUrl.trim());

  return (
    <div
      role="dialog"
      aria-modal="true"
      className="no-print fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/45 backdrop-blur-[2px] p-0 sm:p-4"
    >
      <div className="w-full sm:max-w-2xl bg-white border border-slate-200 rounded-t-3xl sm:rounded-2xl shadow-xl max-h-[92vh] flex flex-col overflow-hidden">
        <div className="sm:hidden pt-2.5 pb-1 flex justify-center">
          <div className="w-10 h-1.5 rounded-full bg-slate-300" />
        </div>

        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-mqc-50 text-mqc-700 flex items-center justify-center shrink-0">
              <Table2 className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-base font-bold text-slate-900">
                Integrasi Google Sheets (Data_Mualaf &amp; User)
              </h3>
              <p className="text-xs text-slate-500">
                Tarik data dashboard, simpan otomatis mualaf baru, &amp; kunci database lintas
                perangkat
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup modal"
            className="min-h-[40px] min-w-[40px] flex items-center justify-center text-slate-500 hover:text-slate-900 rounded-xl hover:bg-slate-100"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 overflow-y-auto space-y-4 text-sm">
          {/* Active Lock Status Banner */}
          {isFieldsLocked && (
            <div className="p-3.5 bg-mqc-50 border border-mqc-300/80 rounded-2xl flex items-start justify-between gap-3">
              <div className="flex items-start gap-2.5 min-w-0">
                <span className="w-8 h-8 rounded-xl bg-mqc-600 text-white flex items-center justify-center shrink-0 mt-0.5">
                  <Lock className="w-4 h-4" />
                </span>
                <div className="text-xs space-y-0.5">
                  <div className="font-bold text-mqc-950">
                    Koneksi Database Terkunci Otomatis
                  </div>
                  <p className="text-mqc-900/85 leading-relaxed">
                    {isDeploymentLocked
                      ? 'Dikunci permanen di konfigurasi deployment (Vercel / Env Var). Semua perangkat otomatis terhubung ke Spreadsheet & Apps Script ini tanpa input manual.'
                      : 'Pengaturan Google Spreadsheet & Apps Script terkunci di perangkat ini agar tidak terubah.'}
                  </p>
                </div>
              </div>
              {!isDeploymentLocked && (
                <button
                  type="button"
                  onClick={() => setUnlockedTemporarily(true)}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 min-h-[34px] text-[11px] font-semibold text-mqc-900 bg-white border border-mqc-300 hover:bg-mqc-100 rounded-xl shrink-0"
                >
                  <Unlock className="w-3.5 h-3.5" />
                  Buka Kunci
                </button>
              )}
            </div>
          )}

          {/* Connection Mode Switcher */}
          <div className="grid grid-cols-2 gap-1.5 p-1 bg-slate-100 rounded-2xl">
            <button
              type="button"
              disabled={isFieldsLocked}
              onClick={() => {
                setMode('apps_script');
                setErrorMsg(null);
              }}
              className={`min-h-[42px] px-3 py-2 text-xs font-semibold rounded-xl transition-all disabled:cursor-not-allowed ${
                mode === 'apps_script'
                  ? 'bg-white text-mqc-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900 disabled:opacity-60'
              }`}
            >
              Apps Script Web App (Semua Perangkat)
            </button>
            <button
              type="button"
              disabled={isFieldsLocked}
              onClick={() => {
                setMode('google_api');
                setErrorMsg(null);
              }}
              className={`min-h-[42px] px-3 py-2 text-xs font-semibold rounded-xl transition-all disabled:cursor-not-allowed ${
                mode === 'google_api'
                  ? 'bg-white text-mqc-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900 disabled:opacity-60'
              }`}
            >
              Google Sheets API (Admin OAuth)
            </button>
          </div>

          {errorMsg && (
            <div className="px-3.5 py-2.5 text-xs font-medium text-red-800 bg-red-50 border border-red-200 rounded-xl">
              {errorMsg}
            </div>
          )}

          {/* One-Click Auto-Detect Database Spreadsheet from Google Drive */}
          {onAutoDiscoverDatabase && !isFieldsLocked && (
            <div className="p-3.5 bg-mqc-50/80 border border-mqc-200 rounded-2xl space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-xs">
                  <div className="font-bold text-mqc-950">
                    Deteksi Database Otomatis dari Google Drive
                  </div>
                  <div className="text-[11px] text-slate-600 mt-0.5">
                    Cari otomatis Spreadsheet Database Mualaf di folder Drive MQC tanpa salin ID
                    manual.
                  </div>
                </div>
                <button
                  type="button"
                  disabled={isDiscovering || isSyncingSheets}
                  onClick={() => void handleDiscoverFromDrive()}
                  className="inline-flex items-center gap-1.5 px-3 py-2 min-h-[38px] text-xs font-semibold text-white bg-mqc-600 hover:bg-mqc-700 rounded-xl transition-colors whitespace-nowrap disabled:opacity-50"
                >
                  {isDiscovering ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Sparkles className="w-3.5 h-3.5" />
                  )}
                  {isDiscovering ? 'Mendeteksi...' : 'Deteksi Database'}
                </button>
              </div>

              {discoveredSheets.length > 0 && (
                <div className="space-y-1.5 pt-1 border-t border-mqc-200/70">
                  <div className="text-[11px] font-semibold text-mqc-900">
                    Pilih Spreadsheet Database Mualaf ({discoveredSheets.length} ditemukan):
                  </div>
                  <div className="max-h-40 overflow-y-auto space-y-1.5">
                    {discoveredSheets.slice(0, 10).map((item) => (
                      <button
                        key={item.id}
                        type="button"
                        disabled={isSyncingSheets}
                        onClick={() => void handlePickDiscoveredSheet(item)}
                        className="w-full text-left px-3 py-2 bg-white hover:bg-mqc-100/70 border border-mqc-200/80 rounded-xl flex items-center justify-between gap-2 transition-colors"
                      >
                        <div className="min-w-0">
                          <div className="text-xs font-semibold text-slate-900 truncate">
                            {item.name}
                          </div>
                          <div className="text-[10px] font-mono text-slate-500 truncate">
                            {item.inMqcFolder ? 'Di Folder Arsip MQC · ' : ''}
                            ID: {item.id}
                          </div>
                        </div>
                        <span className="text-[11px] font-semibold text-mqc-700 shrink-0">
                          Hubungkan
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {mode === 'google_api' ? (
            <div className="space-y-4">
              {unauthorizedDomainHost && (
                <div className="p-4 bg-amber-50 border border-amber-300/90 rounded-2xl space-y-2.5 text-xs text-amber-950">
                  <div className="flex items-start gap-2">
                    <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                    <div className="space-y-1">
                      <div className="font-bold">
                        Domain Vercel Belum Terdaftar di Firebase Authorized Domains
                      </div>
                      <p className="text-amber-900/90 leading-relaxed">
                        Firebase memblokir login Google dari domain baru (
                        <code className="font-mono font-semibold">{unauthorizedDomainHost}</code>)
                        sampai domain tersebut ditambahkan. Pilih salah satu solusi cepat:
                      </p>
                    </div>
                  </div>

                  <div className="p-2.5 bg-white border border-amber-200 rounded-xl flex items-center justify-between gap-2">
                    <code className="font-mono text-xs font-semibold text-slate-900 truncate">
                      {unauthorizedDomainHost}
                    </code>
                    <button
                      type="button"
                      onClick={() => void handleCopyDomain(unauthorizedDomainHost)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-semibold text-amber-900 bg-amber-100 hover:bg-amber-200 rounded-lg shrink-0"
                    >
                      {copiedDomain ? (
                        <Check className="w-3 h-3" />
                      ) : (
                        <Copy className="w-3 h-3" />
                      )}
                      {copiedDomain ? 'Tersalin' : 'Salin Domain'}
                    </button>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 pt-0.5">
                    <a
                      href={FIREBASE_AUTH_DOMAINS_URL}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-white bg-amber-700 hover:bg-amber-800 rounded-xl transition-colors"
                    >
                      1. Tambah di Firebase Console
                      <ExternalLink className="w-3.5 h-3.5" />
                    </a>
                    {!isFieldsLocked && (
                      <button
                        type="button"
                        onClick={() => {
                          setMode('apps_script');
                          setErrorMsg(null);
                        }}
                        className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-mqc-900 bg-white border border-mqc-300 hover:bg-mqc-50 rounded-xl transition-colors"
                      >
                        2. Pakai Apps Script Web App (Tanpa Whitelist)
                      </button>
                    )}
                  </div>
                </div>
              )}

              {oauthAccessBlocked && (
                <div className="p-4 bg-amber-50 border border-amber-300/90 rounded-2xl space-y-2.5 text-xs text-amber-950">
                  <div className="flex items-start gap-2">
                    <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                    <div className="space-y-1">
                      <div className="font-bold">
                        Login Google Diblokir (Error 403: access_denied — Mode Testing)
                      </div>
                      <p className="text-amber-900/90 leading-relaxed">
                        Google membatasi login akun selain penguji karena status OAuth masih{' '}
                        <strong>Testing</strong>. Pilih salah satu solusi di bawah agar{' '}
                        <strong>semua akun Google &amp; semua perangkat regional</strong> bisa
                        menyimpan ke Spreadsheet:
                      </p>
                    </div>
                  </div>

                  <ol className="list-decimal list-inside space-y-1 text-[11px] text-amber-950/90 bg-white border border-amber-200 rounded-xl p-3">
                    <li>
                      <strong>Buka Akses Semua Akun Google:</strong> Buka{' '}
                      <strong>Google Cloud Console → Audience</strong> lalu klik{' '}
                      <strong>&ldquo;Publish App&rdquo;</strong> (atau tambahkan email seperti{' '}
                      <code className="font-mono font-semibold">mualafqurancenter@gmail.com</code>{' '}
                      pada daftar <strong>Test users</strong>).
                    </li>
                    <li>
                      <strong>Solusi Instan Tanpa Login Google (Direkomendasikan):</strong> Pasang{' '}
                      <strong>Apps Script Web App</strong> (akses: <strong>Siapa saja / Anyone</strong>
                      ) di tab sebelah agar semua admin regional bisa simpan otomatis ke{' '}
                      <strong>Database MQC 2026</strong> tanpa pernah login OAuth Google.
                    </li>
                  </ol>

                  <div className="flex flex-wrap items-center gap-2 pt-0.5">
                    <a
                      href={GCP_OAUTH_AUDIENCE_URL}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-white bg-amber-700 hover:bg-amber-800 rounded-xl transition-colors"
                    >
                      1. Buka OAuth Audience (Publish / Test Users)
                      <ExternalLink className="w-3.5 h-3.5" />
                    </a>
                    <a
                      href={GCP_OAUTH_CONSENT_URL}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-amber-950 bg-white border border-amber-300 hover:bg-amber-100/70 rounded-xl transition-colors"
                    >
                      OAuth Consent Screen
                      <ExternalLink className="w-3.5 h-3.5" />
                    </a>
                    {!isFieldsLocked && (
                      <button
                        type="button"
                        onClick={() => {
                          setMode('apps_script');
                          setErrorMsg(null);
                        }}
                        className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-mqc-900 bg-white border border-mqc-300 hover:bg-mqc-50 rounded-xl transition-colors"
                      >
                        2. Pakai Apps Script Web App (Tanpa Login Google)
                      </button>
                    )}
                  </div>
                </div>
              )}

              {/* Google OAuth Status */}
              <div className="p-3.5 bg-mqc-50/70 border border-mqc-200/80 rounded-2xl space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="text-xs font-semibold text-mqc-950">
                      Akun Google (Akses Drive &amp; Sheets)
                    </div>
                    <div className="text-[11px] text-slate-600 mt-0.5">
                      {driveHasToken && driveUserEmail
                        ? `Terhubung sebagai ${driveUserEmail}`
                        : 'Masuk dengan akun Google pemilik / editor Spreadsheet MQC'}
                    </div>
                  </div>
                  {driveHasToken ? (
                    <button
                      type="button"
                      onClick={() => void onSignOutDrive()}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[36px] text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-xl"
                    >
                      <LogOut className="w-3.5 h-3.5" />
                      Ganti Akun
                    </button>
                  ) : (
                    <GoogleSignInButton
                      onClick={() => void onSignInDrive()}
                      loading={isSigningInDrive}
                      label="Masuk dengan Google"
                    />
                  )}
                </div>
              </div>

              {/* Spreadsheet URL / ID */}
              <div>
                <div className="flex items-center justify-between gap-2 mb-1.5">
                  <label
                    htmlFor="sheets-spreadsheet-id"
                    className="text-xs font-semibold text-slate-700"
                  >
                    URL atau ID Google Spreadsheet
                  </label>
                  {spreadsheetOpenUrl && (
                    <a
                      href={spreadsheetOpenUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-[11px] font-semibold text-mqc-700 hover:underline"
                    >
                      Buka Spreadsheet
                      <ExternalLink className="w-3 h-3" />
                    </a>
                  )}
                </div>
                <input
                  id="sheets-spreadsheet-id"
                  type="text"
                  disabled={isFieldsLocked}
                  value={spreadsheetInput}
                  onChange={(e) => {
                    setErrorMsg(null);
                    setSpreadsheetInput(e.target.value);
                  }}
                  placeholder="https://docs.google.com/spreadsheets/d/1AbC.../edit atau ID Spreadsheet"
                  className="w-full px-3.5 py-2.5 min-h-[44px] text-base sm:text-sm font-mono bg-white border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-mqc-600/20 focus:border-mqc-600 disabled:bg-slate-100 disabled:text-slate-600 disabled:cursor-not-allowed"
                />
                {extractedId && (
                  <p className="mt-1 text-[11px] text-mqc-800 font-mono truncate">
                    ID Terdeteksi: {extractedId}
                    {config.spreadsheetTitle ? ` · ${config.spreadsheetTitle}` : ''}
                  </p>
                )}
              </div>

              {/* Optional Companion Apps Script URL */}
              <div>
                <label
                  htmlFor="sheets-webhook-companion"
                  className="block text-xs font-semibold text-slate-700 mb-1.5"
                >
                  URL Web App Google Apps Script (Opsional — Kunci Bersama)
                </label>
                <input
                  id="sheets-webhook-companion"
                  type="url"
                  disabled={isFieldsLocked}
                  value={webhookUrl}
                  onChange={(e) => {
                    setErrorMsg(null);
                    setWebhookUrl(e.target.value);
                  }}
                  placeholder="https://script.google.com/macros/s/AKfycb.../exec"
                  className="w-full px-3.5 py-2.5 min-h-[44px] text-base sm:text-sm font-mono bg-white border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-mqc-600/20 focus:border-mqc-600 disabled:bg-slate-100 disabled:text-slate-600 disabled:cursor-not-allowed"
                />
              </div>

              {/* Sheet Tab Names */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label
                    htmlFor="sheets-data-tab"
                    className="block text-xs font-semibold text-slate-700 mb-1"
                  >
                    Nama Tab Database Mualaf
                  </label>
                  <input
                    id="sheets-data-tab"
                    type="text"
                    disabled={isFieldsLocked}
                    value={dataSheetName}
                    onChange={(e) => setDataSheetName(e.target.value)}
                    placeholder="Data_Mualaf"
                    className="w-full px-3 py-2 min-h-[42px] text-sm font-mono bg-white border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-mqc-600/20 focus:border-mqc-600 disabled:bg-slate-100 disabled:text-slate-600 disabled:cursor-not-allowed"
                  />
                </div>
                <div>
                  <label
                    htmlFor="sheets-user-tab"
                    className="block text-xs font-semibold text-slate-700 mb-1"
                  >
                    Nama Tab Akun &amp; Password Portal
                  </label>
                  <input
                    id="sheets-user-tab"
                    type="text"
                    disabled={isFieldsLocked}
                    value={userSheetName}
                    onChange={(e) => setUserSheetName(e.target.value)}
                    placeholder="User"
                    className="w-full px-3 py-2 min-h-[42px] text-sm font-mono bg-white border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-mqc-600/20 focus:border-mqc-600 disabled:bg-slate-100 disabled:text-slate-600 disabled:cursor-not-allowed"
                  />
                </div>
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              {/* Step-by-step Apps Script instructions */}
              <div className="bg-slate-50 border border-slate-200/80 rounded-2xl p-4 space-y-2 text-xs text-slate-700 leading-relaxed">
                <div className="font-semibold text-slate-900">
                  Mode Apps Script Web App v3 (Sheets 2 Arah + Upload Folder Google Drive):
                </div>
                <ol className="list-decimal list-inside space-y-1">
                  <li>Buka Google Spreadsheet MQC, pilih <strong>Ekstensi → Apps Script</strong>.</li>
                  <li>
                    Salin &amp; tempel kode <strong>v3 terbaru</strong> di bawah (mendukung baca/tulis
                    Sheets 2 arah + buat folder &amp; unggah KTP/KK/PDF ke Drive tanpa login Google).
                  </li>
                  <li>
                    Jika baru pertama kali: klik <strong>Terapkan → Deployment Baru → Aplikasi Web</strong>{' '}
                    (Akses: <strong>Siapa saja / Anyone</strong>). Jika sudah pernah deploy: klik{' '}
                    <strong>Terapkan → Kelola deployment → Edit (Pensil) → Versi baru → Terapkan</strong>{' '}
                    agar URL <code className="font-mono">/exec</code> tetap sama di semua perangkat.
                  </li>
                </ol>
                <div className="pt-1 flex items-center justify-between gap-2">
                  <span className="text-[11px] text-slate-500">
                    Otomatis sinkron di semua HP/laptop regional tanpa login Google Editor.
                  </span>
                  <button
                    type="button"
                    onClick={() => void handleCopyScript()}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[36px] text-xs font-semibold text-mqc-900 bg-white border border-mqc-200 hover:bg-mqc-50 rounded-xl transition-colors whitespace-nowrap shrink-0"
                  >
                    {copiedCode ? (
                      <Check className="w-3.5 h-3.5 text-mqc-700" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" />
                    )}
                    {copiedCode ? 'Kode Tersalin' : 'Salin Script 2 Arah'}
                  </button>
                </div>
              </div>

              <div>
                <label
                  htmlFor="sheets-webhook-url"
                  className="block text-xs font-semibold text-slate-700 mb-1.5"
                >
                  URL Web App Google Apps Script
                </label>
                <input
                  id="sheets-webhook-url"
                  type="url"
                  disabled={isFieldsLocked}
                  value={webhookUrl}
                  onChange={(e) => {
                    setErrorMsg(null);
                    setWebhookUrl(e.target.value);
                  }}
                  placeholder="https://script.google.com/macros/s/AKfycb.../exec"
                  className="w-full px-3.5 py-2.5 min-h-[44px] text-base sm:text-sm font-mono bg-white border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-mqc-600/20 focus:border-mqc-600 disabled:bg-slate-100 disabled:text-slate-600 disabled:cursor-not-allowed"
                />
              </div>

              {/* Companion Spreadsheet URL / ID locked together with Apps Script */}
              <div>
                <div className="flex items-center justify-between gap-2 mb-1.5">
                  <label
                    htmlFor="sheets-spreadsheet-companion"
                    className="text-xs font-semibold text-slate-700"
                  >
                    URL atau ID Google Spreadsheet (Dikunci Bersama)
                  </label>
                  {spreadsheetOpenUrl && (
                    <a
                      href={spreadsheetOpenUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-[11px] font-semibold text-mqc-700 hover:underline"
                    >
                      Buka Spreadsheet
                      <ExternalLink className="w-3 h-3" />
                    </a>
                  )}
                </div>
                <input
                  id="sheets-spreadsheet-companion"
                  type="text"
                  disabled={isFieldsLocked}
                  value={spreadsheetInput}
                  onChange={(e) => {
                    setErrorMsg(null);
                    setSpreadsheetInput(e.target.value);
                  }}
                  placeholder="https://docs.google.com/spreadsheets/d/1AbC.../edit atau ID Spreadsheet"
                  className="w-full px-3.5 py-2.5 min-h-[44px] text-base sm:text-sm font-mono bg-white border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-mqc-600/20 focus:border-mqc-600 disabled:bg-slate-100 disabled:text-slate-600 disabled:cursor-not-allowed"
                />
                {extractedId && (
                  <p className="mt-1 text-[11px] text-mqc-800 font-mono truncate">
                    ID Terdeteksi: {extractedId}
                    {config.spreadsheetTitle ? ` · ${config.spreadsheetTitle}` : ''}
                  </p>
                )}
              </div>
            </div>
          )}

          {/* Cross-Device Auto-Lock Distribution Panel */}
          {hasAnyTargetConfigured && (
            <div className="p-4 bg-mqc-50/60 border border-mqc-200/90 rounded-2xl space-y-3">
              <div className="flex items-start gap-2">
                <Lock className="w-4 h-4 text-mqc-700 shrink-0 mt-0.5" />
                <div className="text-xs space-y-0.5">
                  <div className="font-bold text-mqc-950">
                    Kunci Otomatis untuk Semua Perangkat (Tanpa Input Ulang)
                  </div>
                  <p className="text-slate-600 leading-relaxed">
                    Agar perangkat lain (HP/laptop regional) tidak perlu memasukkan URL Spreadsheet
                    &amp; Apps Script lagi, gunakan salah satu cara berikut:
                  </p>
                </div>
              </div>

              {!isDeploymentLocked && (
                <label className="flex items-center gap-2.5 px-3 py-2 bg-white border border-mqc-200/80 rounded-xl cursor-pointer min-h-[40px]">
                  <input
                    type="checkbox"
                    checked={lockOnDevice}
                    onChange={(e) => {
                      setLockOnDevice(e.target.checked);
                      if (!e.target.checked) setUnlockedTemporarily(true);
                    }}
                    className="w-4 h-4 rounded border-slate-300 text-mqc-600 focus:ring-mqc-600"
                  />
                  <span className="text-xs font-medium text-slate-800">
                    Kunci pengaturan database di perangkat ini agar tidak terubah
                  </span>
                </label>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => void handleCopyAutoLockLink()}
                  className="inline-flex items-center justify-center gap-1.5 px-3 py-2.5 min-h-[42px] text-xs font-semibold text-white bg-mqc-600 hover:bg-mqc-700 rounded-xl transition-colors"
                >
                  {copiedShareLink ? (
                    <Check className="w-3.5 h-3.5" />
                  ) : (
                    <Share2 className="w-3.5 h-3.5" />
                  )}
                  {copiedShareLink ? 'Link Auto-Kunci Tersalin!' : 'Salin Link Auto-Kunci (WA)'}
                </button>

                <button
                  type="button"
                  onClick={() => void handleCopyVercelEnv()}
                  className="inline-flex items-center justify-center gap-1.5 px-3 py-2.5 min-h-[42px] text-xs font-semibold text-mqc-950 bg-white border border-mqc-300 hover:bg-mqc-100/70 rounded-xl transition-colors"
                >
                  {copiedVercelEnv ? (
                    <Check className="w-3.5 h-3.5 text-mqc-700" />
                  ) : (
                    <Terminal className="w-3.5 h-3.5 text-mqc-700" />
                  )}
                  {copiedVercelEnv ? 'Env Var Vercel Tersalin!' : 'Salin Env Var Vercel'}
                </button>
              </div>

              <div className="text-[11px] text-slate-600 leading-relaxed space-y-1">
                <div>
                  <strong className="text-slate-800">1. Link Auto-Kunci:</strong> Kirim via WA ke
                  tim regional. Sekali dibuka, perangkat otomatis mengunci Spreadsheet &amp; Apps
                  Script dan langsung sinkron data.
                </div>
                <div>
                  <strong className="text-slate-800">2. Env Var Vercel (Kunci Permanen):</strong>{' '}
                  Tempel di <strong>Vercel → Settings → Environment Variables</strong> lalu{' '}
                  <strong>Redeploy</strong> agar link utama otomatis terkunci di seluruh perangkat.
                </div>
              </div>
            </div>
          )}

          {/* Auto Sync Checkbox */}
          <label className="flex items-center gap-3 p-3 bg-slate-50 border border-slate-200/80 rounded-xl cursor-pointer min-h-[44px]">
            <input
              type="checkbox"
              checked={autoSync}
              onChange={(e) => setAutoSync(e.target.checked)}
              className="w-4 h-4 rounded border-slate-300 text-mqc-600 focus:ring-mqc-600"
            />
            <span className="text-xs font-medium text-slate-800">
              Otomatis tambahkan ke sheet <strong>{dataSheetName || 'Data_Mualaf'}</strong> setiap
              sertifikat baru disimpan
            </span>
          </label>

          {/* Direct Sync Operations */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-1">
            <button
              type="button"
              disabled={isSyncingSheets}
              onClick={() => void handlePullNow()}
              className="inline-flex items-center justify-center gap-1.5 px-3 py-2.5 min-h-[44px] text-xs font-semibold text-mqc-950 bg-mqc-100 hover:bg-mqc-200 rounded-xl transition-colors disabled:opacity-50"
            >
              {isSyncingSheets ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <RefreshCw className="w-3.5 h-3.5" />
              )}
              Tarik Data &amp; User
            </button>

            <button
              type="button"
              disabled={isSyncingSheets}
              onClick={handleSeedUsers}
              className="inline-flex items-center justify-center gap-1.5 px-3 py-2.5 min-h-[44px] text-xs font-semibold text-slate-800 bg-slate-100 hover:bg-slate-200 rounded-xl transition-colors disabled:opacity-50"
            >
              <KeyRound className="w-3.5 h-3.5" />
              Buat Sheet User
            </button>

            <button
              type="button"
              disabled={isSyncingSheets || totalRecords === 0}
              onClick={handlePushAll}
              className="inline-flex items-center justify-center gap-1.5 px-3 py-2.5 min-h-[44px] text-xs font-semibold text-slate-800 bg-slate-100 hover:bg-slate-200 rounded-xl transition-colors disabled:opacity-45"
            >
              <Send className="w-3.5 h-3.5" />
              Kirim Semua ({totalRecords})
            </button>
          </div>
        </div>

        {/* Footer */}
        <div className="px-5 py-4 border-t border-slate-200 bg-slate-50/70 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
          <div className="flex items-center gap-1.5 text-[11px] text-slate-500">
            <Database className="w-3.5 h-3.5 text-mqc-700 shrink-0" />
            {config.lastSyncedAt
              ? `Sinkron terakhir: ${new Date(config.lastSyncedAt).toLocaleString('id-ID')}`
              : 'Belum pernah disinkronkan'}
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="flex-1 sm:flex-none px-4 py-2.5 min-h-[44px] text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-xl"
            >
              Tutup
            </button>
            <button
              type="button"
              onClick={handleSave}
              className="flex-1 sm:flex-none inline-flex items-center justify-center gap-1.5 px-5 py-2.5 min-h-[44px] text-xs font-semibold text-white bg-mqc-600 hover:bg-mqc-700 rounded-xl"
            >
              <Link2 className="w-3.5 h-3.5" />
              Simpan Pengaturan
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

