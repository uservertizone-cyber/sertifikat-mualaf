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
  LogOut,
  RefreshCw,
  Send,
  Table2,
  X,
} from 'lucide-react';
import { FIREBASE_AUTH_DOMAINS_URL } from '../services/googleDrive';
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
  totalRecords: number;
  driveUserEmail: string | null;
  driveHasToken: boolean;
  isSigningInDrive: boolean;
  isSyncingSheets: boolean;
  unauthorizedDomainHost?: string | null;
  onSignInDrive: () => Promise<void>;
  onSignOutDrive: () => Promise<void>;
  onSaveConfig: (next: SheetsSyncConfig) => void;
  onPullFromSheets: (overrideConfig: SheetsSyncConfig) => Promise<void>;
  onRequestSeedUserSheet: (overrideConfig: SheetsSyncConfig) => void;
  onRequestPushAllMualaf: (overrideConfig: SheetsSyncConfig) => void;
  onClose: () => void;
}

export const SheetsConnectModal: React.FC<SheetsConnectModalProps> = ({
  config,
  totalRecords,
  driveUserEmail,
  driveHasToken,
  isSigningInDrive,
  isSyncingSheets,
  unauthorizedDomainHost,
  onSignInDrive,
  onSignOutDrive,
  onSaveConfig,
  onPullFromSheets,
  onRequestSeedUserSheet,
  onRequestPushAllMualaf,
  onClose,
}) => {
  const [mode, setMode] = useState<SheetsConnectionMode>(config.mode || 'google_api');
  const [spreadsheetInput, setSpreadsheetInput] = useState(config.spreadsheetId || '');
  const [dataSheetName, setDataSheetName] = useState(
    config.dataSheetName || DEFAULT_DATA_SHEET_NAME
  );
  const [userSheetName, setUserSheetName] = useState(
    config.userSheetName || DEFAULT_USER_SHEET_NAME
  );
  const [webhookUrl, setWebhookUrl] = useState(config.webhookUrl || '');
  const [autoSync, setAutoSync] = useState(config.autoSync);
  const [copiedCode, setCopiedCode] = useState(false);
  const [copiedDomain, setCopiedDomain] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const handleCopyDomain = async (host: string) => {
    try {
      await navigator.clipboard.writeText(host);
    } catch {
      const ta = document.createElement('textarea');
      ta.value = host;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
    }
    setCopiedDomain(true);
    window.setTimeout(() => setCopiedDomain(false), 2000);
  };

  const extractedId = useMemo(() => extractSpreadsheetId(spreadsheetInput), [spreadsheetInput]);

  const buildCandidateConfig = (): SheetsSyncConfig => ({
    ...config,
    mode,
    spreadsheetId: extractedId ?? spreadsheetInput.trim(),
    dataSheetName: dataSheetName.trim() || DEFAULT_DATA_SHEET_NAME,
    userSheetName: userSheetName.trim() || DEFAULT_USER_SHEET_NAME,
    webhookUrl: webhookUrl.trim(),
    autoSync,
  });

  const validateCurrentMode = (requireTarget: boolean): string | null => {
    if (mode === 'google_api') {
      const raw = spreadsheetInput.trim();
      if (!raw) {
        return requireTarget
          ? 'Tempel URL atau ID Google Spreadsheet tujuan terlebih dahulu.'
          : null;
      }
      if (!extractSpreadsheetId(raw)) {
        return 'Format URL atau ID Google Spreadsheet tidak valid. Contoh: https://docs.google.com/spreadsheets/d/1abc.../edit';
      }
      return null;
    }

    const cleanUrl = webhookUrl.trim();
    if (!cleanUrl) {
      return requireTarget ? 'Masukkan URL Web App Google Apps Script terlebih dahulu.' : null;
    }
    if (!/^https:\/\/script\.google\.com\//i.test(cleanUrl)) {
      return 'URL harus diawali https://script.google.com/... dari Google Apps Script Web App.';
    }
    return null;
  };

  const handleCopyScript = async () => {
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
    setCopiedCode(true);
    window.setTimeout(() => setCopiedCode(false), 2500);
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
                Tarik data dashboard, simpan otomatis mualaf baru, &amp; kelola password regional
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
          {/* Connection Mode Switcher */}
          <div className="grid grid-cols-2 gap-1.5 p-1 bg-slate-100 rounded-2xl">
            <button
              type="button"
              onClick={() => {
                setMode('google_api');
                setErrorMsg(null);
              }}
              className={`min-h-[42px] px-3 py-2 text-xs font-semibold rounded-xl transition-all ${
                mode === 'google_api'
                  ? 'bg-white text-mqc-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Google Sheets API (Langsung)
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('apps_script');
                setErrorMsg(null);
              }}
              className={`min-h-[42px] px-3 py-2 text-xs font-semibold rounded-xl transition-all ${
                mode === 'apps_script'
                  ? 'bg-white text-mqc-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Apps Script Web App
            </button>
          </div>

          {errorMsg && (
            <div className="px-3.5 py-2.5 text-xs font-medium text-red-800 bg-red-50 border border-red-200 rounded-xl">
              {errorMsg}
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
                  value={spreadsheetInput}
                  onChange={(e) => {
                    setErrorMsg(null);
                    setSpreadsheetInput(e.target.value);
                  }}
                  placeholder="https://docs.google.com/spreadsheets/d/1AbC.../edit atau ID Spreadsheet"
                  className="w-full px-3.5 py-2.5 min-h-[44px] text-base sm:text-sm font-mono bg-white border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-mqc-600/20 focus:border-mqc-600"
                />
                {extractedId && (
                  <p className="mt-1 text-[11px] text-mqc-800 font-mono truncate">
                    ID Terdeteksi: {extractedId}
                    {config.spreadsheetTitle ? ` · ${config.spreadsheetTitle}` : ''}
                  </p>
                )}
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
                    value={dataSheetName}
                    onChange={(e) => setDataSheetName(e.target.value)}
                    placeholder="Data_Mualaf"
                    className="w-full px-3 py-2 min-h-[42px] text-sm font-mono bg-white border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-mqc-600/20 focus:border-mqc-600"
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
                    value={userSheetName}
                    onChange={(e) => setUserSheetName(e.target.value)}
                    placeholder="User"
                    className="w-full px-3 py-2 min-h-[42px] text-sm font-mono bg-white border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-mqc-600/20 focus:border-mqc-600"
                  />
                </div>
              </div>

              {/* Structure hint */}
              <div className="p-3 bg-slate-50 border border-slate-200/80 rounded-2xl text-[11px] text-slate-600 space-y-1 leading-relaxed">
                <div>
                  <strong className="text-slate-800">Tab {dataSheetName || 'Data_Mualaf'}:</strong>{' '}
                  Sumber data Dashboard &amp; Database Mualaf. Saat sertifikat baru disimpan, baris
                  baru otomatis ditawarkan untuk ditambahkan ke tab ini.
                </div>
                <div>
                  <strong className="text-slate-800">Tab {userSheetName || 'User'}:</strong> Kolom{' '}
                  <code className="font-mono text-mqc-900">
                    Kode_Regional | Wilayah | Role | Nama_PIC | Password | Status
                  </code>{' '}
                  untuk mengatur password login Admin Pusat &amp; tiap Regional.
                </div>
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              {/* Step-by-step Apps Script instructions */}
              <div className="bg-slate-50 border border-slate-200/80 rounded-2xl p-4 space-y-2 text-xs text-slate-700 leading-relaxed">
                <div className="font-semibold text-slate-900">
                  Mode Apps Script Web App (2 Arah: Tab Data_Mualaf &amp; User):
                </div>
                <ol className="list-decimal list-inside space-y-1">
                  <li>Buka Google Spreadsheet MQC, pilih <strong>Ekstensi → Apps Script</strong>.</li>
                  <li>Salin &amp; tempel kode terbaru di bawah (mendukung baca &amp; tulis kedua sheet).</li>
                  <li>
                    Klik <strong>Terapkan → Deployment Baru → Aplikasi Web</strong>, atur akses ke{' '}
                    <strong>Siapa saja (Anyone)</strong>, lalu tempel URL Web App di bawah.
                  </li>
                </ol>
                <div className="pt-1 flex items-center justify-between gap-2">
                  <span className="text-[11px] text-slate-500">
                    Cocok jika admin regional memakai HP tanpa perlu login Google Editor.
                  </span>
                  <button
                    type="button"
                    onClick={handleCopyScript}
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
                  value={webhookUrl}
                  onChange={(e) => {
                    setErrorMsg(null);
                    setWebhookUrl(e.target.value);
                  }}
                  placeholder="https://script.google.com/macros/s/AKfycb.../exec"
                  className="w-full px-3.5 py-2.5 min-h-[44px] text-base sm:text-sm font-mono bg-white border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-mqc-600/20 focus:border-mqc-600"
                />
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
