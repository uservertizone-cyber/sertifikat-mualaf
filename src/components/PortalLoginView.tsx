import React, { useState } from 'react';
import {
  ArrowRight,
  Building2,
  Eye,
  EyeOff,
  HelpCircle,
  Loader2,
  Lock,
  RefreshCw,
  ShieldCheck,
  Table2,
} from 'lucide-react';
import { DEFAULT_PUSAT_ACCESS_CODE, MQC_PORTAL_LOGO_URL } from '../data/seedRegionals';
import type { PortalRole, PortalSession, Regional } from '../types/mqc';
import type { SheetsSyncConfig } from '../utils/sheetsSync';

interface PortalLoginViewProps {
  regionals: Regional[];
  pusatAccessCode: string;
  sheetsConfig: SheetsSyncConfig;
  sheetsConnected: boolean;
  isSyncingSheets: boolean;
  onOpenSheetsModal: () => void;
  onPullFromSheets: () => Promise<void>;
  onLogin: (session: PortalSession) => void;
}

function matchesPortalPassword(enteredRaw: string, expectedRaw: string): boolean {
  const entered = enteredRaw.trim();
  const expected = expectedRaw.trim();
  if (!entered || !expected) return false;
  if (entered === expected) return true;
  // Allow case-insensitive match when expected password is all uppercase default code
  if (expected === expected.toUpperCase() && entered.toUpperCase() === expected) {
    return true;
  }
  return false;
}

export const PortalLoginView: React.FC<PortalLoginViewProps> = ({
  regionals,
  pusatAccessCode,
  sheetsConfig,
  sheetsConnected,
  isSyncingSheets,
  onOpenSheetsModal,
  onPullFromSheets,
  onLogin,
}) => {
  const [role, setRole] = useState<PortalRole>('regional');
  const [selectedRegionalCode, setSelectedRegionalCode] = useState<string>(
    regionals[0]?.code ?? 'PST'
  );
  const [passcode, setPasscode] = useState('');
  const [showPasscode, setShowPasscode] = useState(false);
  const [showGuide, setShowGuide] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [logoFallback, setLogoFallback] = useState(false);

  const selectedRegional =
    regionals.find((r) => r.code === selectedRegionalCode) ?? regionals[0];

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();

    if (role === 'pusat') {
      const expected = (pusatAccessCode || DEFAULT_PUSAT_ACCESS_CODE).trim();
      if (!matchesPortalPassword(passcode, expected)) {
        setErrorMsg(
          'Password Admin Pusat belum sesuai. Pastikan sudah sinkron dengan sheet User atau periksa panduan di bawah.'
        );
        return;
      }
      setErrorMsg(null);
      onLogin({
        role: 'pusat',
        regionalCode: null,
        displayName: 'Admin Pusat MQC',
      });
      return;
    }

    if (!selectedRegional) {
      setErrorMsg('Pilih cabang regional terlebih dahulu.');
      return;
    }

    if (selectedRegional.isActive === false) {
      setErrorMsg(
        `Akses Regional ${selectedRegional.code} sedang dinonaktifkan pada sheet ${sheetsConfig.userSheetName || 'User'}. Hubungi Admin Pusat.`
      );
      return;
    }

    const expectedRegionalPass = (selectedRegional.accessCode || selectedRegional.code).trim();
    if (!matchesPortalPassword(passcode, expectedRegionalPass)) {
      setErrorMsg(
        `Password Regional ${selectedRegional.code} belum sesuai. Cek password di sheet ${sheetsConfig.userSheetName || 'User'} atau klik Sinkronkan.`
      );
      return;
    }

    setErrorMsg(null);
    onLogin({
      role: 'regional',
      regionalCode: selectedRegional.code,
      displayName: `Admin ${selectedRegional.code} · ${selectedRegional.name}`,
    });
  };

  return (
    <div className="min-h-screen bg-mqc-50/70 flex flex-col justify-between">
      {/* Subtle Top Calm Green Accent Bar */}
      <div className="h-1.5 w-full bg-mqc-600" />

      <main className="flex-1 flex items-center justify-center px-4 py-8 sm:py-12">
        <div className="w-full max-w-[460px] space-y-6">
          {/* Official Brand Logo Header */}
          <div className="text-center space-y-3">
            <div className="inline-flex items-center justify-center p-3.5 bg-white rounded-3xl border border-mqc-200/80 shadow-[0_6px_24px_rgba(68,135,54,0.08)]">
              <img
                src={logoFallback ? '/assets/template/watermark_logo.png' : MQC_PORTAL_LOGO_URL}
                alt="Logo Mualaf Quran Center Indonesia"
                referrerPolicy="no-referrer"
                onError={() => setLogoFallback(true)}
                className="h-20 sm:h-24 w-auto object-contain"
              />
            </div>

            <div>
              <h1 className="text-2xl sm:text-[26px] font-bold tracking-tight text-mqc-950">
                MQC Certify Portal
              </h1>
              <p className="text-xs sm:text-sm text-slate-600 mt-1">
                Sistem Manajemen &amp; Generator Sertifikat Mualaf Indonesia
              </p>
            </div>
          </div>

          {/* Login Card */}
          <div className="bg-white border border-mqc-200/80 rounded-3xl p-5 sm:p-7 shadow-[0_10px_30px_rgba(29,63,23,0.06)] space-y-5">
            {/* Portal Mode Switcher */}
            <div className="grid grid-cols-2 gap-1.5 p-1.5 bg-mqc-50 border border-mqc-200/70 rounded-2xl">
              <button
                type="button"
                onClick={() => {
                  setRole('regional');
                  setPasscode('');
                  setErrorMsg(null);
                }}
                className={`min-h-[44px] inline-flex items-center justify-center gap-2 px-3 py-2 text-xs sm:text-sm font-semibold rounded-xl transition-all ${
                  role === 'regional'
                    ? 'bg-mqc-600 text-white shadow-xs'
                    : 'text-mqc-900 hover:bg-mqc-100/70'
                }`}
              >
                <Building2 className="w-4 h-4 shrink-0" />
                Admin Regional
              </button>
              <button
                type="button"
                onClick={() => {
                  setRole('pusat');
                  setPasscode('');
                  setErrorMsg(null);
                }}
                className={`min-h-[44px] inline-flex items-center justify-center gap-2 px-3 py-2 text-xs sm:text-sm font-semibold rounded-xl transition-all ${
                  role === 'pusat'
                    ? 'bg-mqc-600 text-white shadow-xs'
                    : 'text-mqc-900 hover:bg-mqc-100/70'
                }`}
              >
                <ShieldCheck className="w-4 h-4 shrink-0" />
                Admin Pusat
              </button>
            </div>

            <form onSubmit={handleSubmit} className="space-y-4">
              {errorMsg && (
                <div
                  role="alert"
                  className="px-3.5 py-2.5 text-xs font-medium text-red-800 bg-red-50 border border-red-200 rounded-xl"
                >
                  {errorMsg}
                </div>
              )}

              {role === 'regional' ? (
                <div className="space-y-4">
                  <div>
                    <label
                      htmlFor="portal-regional-select"
                      className="block text-xs font-semibold text-slate-700 mb-1.5"
                    >
                      Pilih Wilayah Regional MQC
                    </label>
                    <select
                      id="portal-regional-select"
                      value={selectedRegionalCode}
                      onChange={(e) => {
                        setSelectedRegionalCode(e.target.value);
                        setErrorMsg(null);
                      }}
                      className="w-full px-3.5 py-2.5 min-h-[46px] text-base sm:text-sm bg-white border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-mqc-600/25 focus:border-mqc-600"
                    >
                      {regionals.map((reg) => (
                        <option key={reg.code} value={reg.code}>
                          {reg.code} — {reg.name}
                          {reg.isActive === false ? ' (Nonaktif)' : ''}
                        </option>
                      ))}
                    </select>
                    {selectedRegional && (
                      <p className="mt-1.5 text-xs text-slate-500">
                        Koordinator (PIC):{' '}
                        <strong className="text-slate-700">{selectedRegional.pic}</strong> · Akses
                        dashboard &amp; arsip khusus wilayah ini
                      </p>
                    )}
                  </div>
                </div>
              ) : (
                <div className="p-3.5 bg-mqc-50 border border-mqc-200/80 rounded-2xl text-xs text-mqc-900 leading-relaxed">
                  <strong>Akses Admin Pusat:</strong> Memantau statistik seluruh {regionals.length}{' '}
                  cabang regional dari sheet <strong>{sheetsConfig.dataSheetName || 'Data_Mualaf'}</strong>,
                  mengatur password per regional di sheet <strong>{sheetsConfig.userSheetName || 'User'}</strong>,
                  dan mengekspor database nasional.
                </div>
              )}

              <div>
                <label
                  htmlFor="portal-passcode"
                  className="block text-xs font-semibold text-slate-700 mb-1.5"
                >
                  {role === 'pusat'
                    ? 'Password Admin Pusat'
                    : `Password Regional ${selectedRegional?.code ?? ''}`}
                </label>
                <div className="relative">
                  <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    id="portal-passcode"
                    type={showPasscode ? 'text' : 'password'}
                    value={passcode}
                    onChange={(e) => {
                      setPasscode(e.target.value);
                      setErrorMsg(null);
                    }}
                    placeholder={
                      role === 'pusat'
                        ? 'Masukkan password Admin Pusat...'
                        : `Masukkan password Regional ${selectedRegional?.code ?? ''}...`
                    }
                    className="w-full pl-10 pr-11 py-2.5 min-h-[46px] text-base sm:text-sm font-mono bg-white border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-mqc-600/25 focus:border-mqc-600"
                    autoComplete="off"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPasscode((v) => !v)}
                    aria-label={showPasscode ? 'Sembunyikan password' : 'Tampilkan password'}
                    className="absolute right-1.5 top-1/2 -translate-y-1/2 min-h-[38px] min-w-[38px] flex items-center justify-center text-slate-500 hover:text-slate-800 rounded-lg"
                  >
                    {showPasscode ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <button
                type="submit"
                className="w-full min-h-[48px] inline-flex items-center justify-center gap-2 px-5 py-3 text-sm font-semibold text-white bg-mqc-600 hover:bg-mqc-700 active:bg-mqc-800 rounded-2xl transition-colors shadow-[0_4px_14px_rgba(68,135,54,0.28)]"
              >
                <span>
                  {role === 'pusat'
                    ? 'Masuk Portal Admin Pusat'
                    : `Masuk Portal Regional ${selectedRegional?.code ?? ''}`}
                </span>
                <ArrowRight className="w-4 h-4" />
              </button>
            </form>

            {/* Google Sheets User & Data_Mualaf Sync Strip */}
            <div className="p-3 bg-slate-50 border border-slate-200/80 rounded-2xl flex flex-col gap-2">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <Table2 className="w-4 h-4 text-mqc-700 shrink-0" />
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span className="text-xs font-semibold text-slate-800 truncate">
                        {sheetsConnected
                          ? sheetsConfig.spreadsheetTitle || 'Google Sheets Terhubung'
                          : 'Sinkronisasi Sheet User & Data_Mualaf'}
                      </span>
                      {sheetsConnected && sheetsConfig.locked && (
                        <span className="inline-flex items-center gap-1 px-1.5 py-0.5 text-[10px] font-semibold text-mqc-800 bg-mqc-100 rounded-md shrink-0">
                          <Lock className="w-2.5 h-2.5" />
                          Terkunci
                        </span>
                      )}
                    </div>
                    <div className="text-[11px] text-slate-500 truncate">
                      {sheetsConnected
                        ? `Tab: ${sheetsConfig.dataSheetName || 'Data_Mualaf'} & ${sheetsConfig.userSheetName || 'User'}`
                        : 'Hubungkan spreadsheet agar password & data selalu sinkron'}
                    </div>
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-2">
                {sheetsConnected && (
                  <button
                    type="button"
                    disabled={isSyncingSheets}
                    onClick={() => void onPullFromSheets()}
                    className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 min-h-[38px] text-xs font-semibold text-mqc-900 bg-mqc-100 hover:bg-mqc-200 rounded-xl transition-colors disabled:opacity-50"
                  >
                    {isSyncingSheets ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <RefreshCw className="w-3.5 h-3.5" />
                    )}
                    Sinkronkan Sheet
                  </button>
                )}
                <button
                  type="button"
                  onClick={onOpenSheetsModal}
                  className={`${
                    sheetsConnected ? 'px-3' : 'flex-1 px-3.5'
                  } inline-flex items-center justify-center gap-1.5 py-2 min-h-[38px] text-xs font-semibold text-slate-700 bg-white border border-slate-300 hover:bg-slate-100 rounded-xl transition-colors`}
                >
                  {sheetsConnected
                    ? sheetsConfig.locked
                      ? 'Info Koneksi'
                      : 'Atur Sheets'
                    : 'Hubungkan Google Sheets'}
                </button>
              </div>
            </div>

            {/* Collapsible Initial Access Guide */}
            <div className="pt-1 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setShowGuide((v) => !v)}
                className="w-full inline-flex items-center justify-center gap-1.5 text-xs font-medium text-mqc-800 hover:text-mqc-950 py-1.5"
              >
                <HelpCircle className="w-3.5 h-3.5" />
                {showGuide ? 'Sembunyikan panduan password' : 'Panduan password & sheet User'}
              </button>

              {showGuide && (
                <div className="mt-2 p-3.5 bg-slate-50 border border-slate-200/80 rounded-2xl text-xs text-slate-600 space-y-1.5">
                  <div>
                    <strong className="text-slate-800">Admin Regional:</strong> Password awal adalah{' '}
                    <code className="px-1.5 py-0.5 bg-white border border-slate-200 rounded font-mono font-semibold text-mqc-800">
                      {selectedRegional?.code ?? 'JMB'}
                    </code>{' '}
                    (atau password kustom yang diatur pada sheet{' '}
                    <strong>{sheetsConfig.userSheetName || 'User'}</strong>).
                  </div>
                  <div>
                    <strong className="text-slate-800">Admin Pusat:</strong> Password awal adalah{' '}
                    <code className="px-1.5 py-0.5 bg-white border border-slate-200 rounded font-mono font-semibold text-mqc-800">
                      {DEFAULT_PUSAT_ACCESS_CODE}
                    </code>
                    . Admin Pusat dapat mengubah password per regional langsung dari menu Master
                    Regional maupun dari sheet <strong>{sheetsConfig.userSheetName || 'User'}</strong>.
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      </main>

      <footer className="py-4 text-center text-xs text-slate-500 px-4">
        Yayasan Mualaf Quran Center Indonesia · mualaf.net
      </footer>
    </div>
  );
};
