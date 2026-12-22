import React, { useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Building2,
  CheckCircle2,
  ExternalLink,
  Eye,
  EyeOff,
  HelpCircle,
  Loader2,
  Lock,
  LogOut,
  RefreshCw,
  ShieldCheck,
  Table2,
} from 'lucide-react';
import { DEFAULT_PUSAT_ACCESS_CODE, MQC_PORTAL_LOGO_URL } from '../data/seedRegionals';
import {
  FIREBASE_AUTH_DOMAINS_URL,
  GCP_OAUTH_AUDIENCE_URL,
  getDriveAuthState,
  OAuthAccessBlockedError,
  parseAllowedGoogleEmails,
  signInWithGoogleAccount,
  signOutGoogleDrive,
  UnauthorizedDomainError,
} from '../services/googleDrive';
import type { PortalRole, PortalSession, Regional } from '../types/mqc';
import type { SheetsSyncConfig } from '../utils/sheetsSync';
import { GoogleSignInButton } from './GoogleSignInButton';

interface PortalLoginViewProps {
  regionals: Regional[];
  pusatAccessCode: string;
  pusatGoogleEmail?: string;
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
  pusatGoogleEmail,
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

  const initialUser = getDriveAuthState().user;
  const [googleUser, setGoogleUser] = useState<{
    email: string;
    displayName: string;
    photoUrl?: string;
  } | null>(
    initialUser?.email
      ? {
          email: initialUser.email,
          displayName: initialUser.displayName || initialUser.email,
          photoUrl: initialUser.photoURL || undefined,
        }
      : null
  );
  const [isGoogleSigningIn, setIsGoogleSigningIn] = useState(false);
  const [googleAuthAlert, setGoogleAuthAlert] = useState<{
    kind: 'oauth_testing' | 'unauthorized_domain' | 'info' | 'error';
    message: string;
    host?: string;
  } | null>(null);

  const selectedRegional =
    regionals.find((r) => r.code === selectedRegionalCode) ?? regionals[0];

  const handleGooglePortalSignIn = async () => {
    setIsGoogleSigningIn(true);
    setErrorMsg(null);
    setGoogleAuthAlert(null);

    try {
      const { user } = await signInWithGoogleAccount();
      const emailRaw = (user.email || '').trim();
      const emailLower = emailRaw.toLowerCase();
      const displayName = (user.displayName || emailRaw).trim();
      const photoUrl = user.photoURL || undefined;

      if (!emailLower) {
        setErrorMsg('Akun Google tidak memiliki alamat email yang terbaca.');
        return;
      }

      setGoogleUser({ email: emailRaw, displayName, photoUrl });

      // 1. Check if email is registered as Admin Pusat
      const pusatEmails = parseAllowedGoogleEmails(pusatGoogleEmail);
      const isRegisteredPusat = pusatEmails.includes(emailLower);

      // 2. Check if email is registered in any Regional's Email_Google list
      const matchedRegionals = regionals.filter(
        (r) => r.isActive !== false && parseAllowedGoogleEmails(r.googleEmail).includes(emailLower)
      );

      if (role === 'pusat' && isRegisteredPusat) {
        onLogin({
          role: 'pusat',
          regionalCode: null,
          displayName: displayName ? `${displayName} · Pusat` : 'Admin Pusat MQC',
          googleEmail: emailRaw,
          googlePhotoUrl: photoUrl,
        });
        return;
      }

      if (matchedRegionals.length > 0) {
        const preferred =
          matchedRegionals.find((r) => r.code === selectedRegionalCode) ?? matchedRegionals[0];
        onLogin({
          role: 'regional',
          regionalCode: preferred.code,
          displayName: displayName
            ? `${displayName} · ${preferred.code}`
            : `Admin ${preferred.code} · ${preferred.name}`,
          googleEmail: emailRaw,
          googlePhotoUrl: photoUrl,
        });
        return;
      }

      if (isRegisteredPusat) {
        onLogin({
          role: 'pusat',
          regionalCode: null,
          displayName: displayName ? `${displayName} · Pusat` : 'Admin Pusat MQC',
          googleEmail: emailRaw,
          googlePhotoUrl: photoUrl,
        });
        return;
      }

      // 3. Google account signed in successfully, not yet mapped in sheet User -> let them pick regional & enter password once
      setGoogleAuthAlert({
        kind: 'info',
        message: `Akun Google ${emailRaw} berhasil terhubung! Pilih wilayah & masukkan password di bawah untuk masuk (Admin Pusat dapat menambahkan email ini di Master Regional agar berikutnya langsung 1-klik masuk).`,
      });
    } catch (err) {
      if (err instanceof OAuthAccessBlockedError) {
        setGoogleAuthAlert({
          kind: 'oauth_testing',
          message:
            'Login Google diblokir oleh Google Cloud (Error 403) karena status OAuth project masih "Testing". Pemilik project cukup klik "Publish App" di Google Cloud Audience agar SEMUA akun Google bisa masuk — sementara itu Anda tetap dapat masuk menggunakan password di bawah.',
        });
      } else if (err instanceof UnauthorizedDomainError) {
        setGoogleAuthAlert({
          kind: 'unauthorized_domain',
          host: err.hostname,
          message: `Domain "${err.hostname}" belum terdaftar di Firebase Authorized Domains. Tambahkan domain tersebut di Firebase Console, atau masuk menggunakan password di bawah.`,
        });
      } else {
        const msg = err instanceof Error ? err.message : 'Gagal masuk dengan akun Google.';
        setGoogleAuthAlert({ kind: 'error', message: msg });
      }
    } finally {
      setIsGoogleSigningIn(false);
    }
  };

  const handleDisconnectGoogle = async () => {
    try {
      await signOutGoogleDrive();
    } catch {
      // ignore
    }
    setGoogleUser(null);
    setGoogleAuthAlert(null);
  };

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
        displayName: googleUser?.displayName
          ? `${googleUser.displayName} · Pusat`
          : 'Admin Pusat MQC',
        googleEmail: googleUser?.email,
        googlePhotoUrl: googleUser?.photoUrl,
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
      displayName: googleUser?.displayName
        ? `${googleUser.displayName} · ${selectedRegional.code}`
        : `Admin ${selectedRegional.code} · ${selectedRegional.name}`,
      googleEmail: googleUser?.email,
      googlePhotoUrl: googleUser?.photoUrl,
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

            {/* Direct Sign in with Own Google Account */}
            <div className="space-y-2.5">
              {googleUser ? (
                <div className="p-3 bg-emerald-50/90 border border-emerald-200 rounded-2xl flex items-center justify-between gap-2.5 text-xs">
                  <div className="flex items-center gap-2 min-w-0">
                    <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
                    <div className="min-w-0">
                      <div className="font-semibold text-emerald-950 truncate">
                        {googleUser.displayName}
                      </div>
                      <div className="text-[11px] font-mono text-emerald-800 truncate">
                        {googleUser.email}
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      disabled={isGoogleSigningIn}
                      onClick={() => void handleGooglePortalSignIn()}
                      className="px-2.5 py-1.5 text-[11px] font-semibold text-mqc-900 bg-white border border-emerald-200 hover:bg-emerald-100 rounded-lg"
                    >
                      Ganti
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDisconnectGoogle()}
                      aria-label="Putuskan akun Google"
                      className="p-1.5 text-slate-500 hover:text-slate-800 bg-white border border-slate-200 rounded-lg"
                    >
                      <LogOut className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ) : (
                <GoogleSignInButton
                  onClick={() => void handleGooglePortalSignIn()}
                  loading={isGoogleSigningIn}
                  label={
                    isGoogleSigningIn
                      ? 'Membuka Login Google...'
                      : 'Masuk dengan Akun Google Anda'
                  }
                  className="w-full"
                />
              )}

              {googleAuthAlert && (
                <div
                  role="alert"
                  className={`p-3 rounded-2xl border text-xs leading-relaxed space-y-2 ${
                    googleAuthAlert.kind === 'info'
                      ? 'bg-mqc-50 border-mqc-200 text-mqc-950'
                      : googleAuthAlert.kind === 'oauth_testing' ||
                          googleAuthAlert.kind === 'unauthorized_domain'
                        ? 'bg-amber-50 border-amber-300 text-amber-950'
                        : 'bg-red-50 border-red-200 text-red-900'
                  }`}
                >
                  <div className="flex items-start gap-2">
                    {googleAuthAlert.kind === 'info' ? (
                      <CheckCircle2 className="w-4 h-4 text-mqc-700 shrink-0 mt-0.5" />
                    ) : (
                      <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                    )}
                    <span>{googleAuthAlert.message}</span>
                  </div>
                  {googleAuthAlert.kind === 'oauth_testing' && (
                    <a
                      href={GCP_OAUTH_AUDIENCE_URL}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-semibold text-white bg-amber-700 hover:bg-amber-800 rounded-lg"
                    >
                      Buka Google Cloud OAuth Audience (Klik Publish App)
                      <ExternalLink className="w-3 h-3" />
                    </a>
                  )}
                  {googleAuthAlert.kind === 'unauthorized_domain' && (
                    <a
                      href={FIREBASE_AUTH_DOMAINS_URL}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-semibold text-white bg-amber-700 hover:bg-amber-800 rounded-lg"
                    >
                      Buka Firebase Authorized Domains
                      <ExternalLink className="w-3 h-3" />
                    </a>
                  )}
                </div>
              )}

              <div className="relative flex items-center py-0.5">
                <div className="flex-grow border-t border-slate-200" />
                <span className="shrink-0 mx-3 text-[11px] font-medium text-slate-400">
                  atau masuk dengan password portal
                </span>
                <div className="flex-grow border-t border-slate-200" />
              </div>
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
                  mengatur password &amp; email Google per regional di sheet{' '}
                  <strong>{sheetsConfig.userSheetName || 'User'}</strong>, dan mengekspor database
                  nasional.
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
                {showGuide ? 'Sembunyikan panduan login' : 'Panduan login Google & password'}
              </button>

              {showGuide && (
                <div className="mt-2 p-3.5 bg-slate-50 border border-slate-200/80 rounded-2xl text-xs text-slate-600 space-y-1.5">
                  <div>
                    <strong className="text-slate-800">Login Akun Google:</strong> Setiap pengurus
                    dapat masuk dengan akun Google masing-masing. Jika email Google sudah didaftarkan
                    Admin Pusat di kolom <strong>Email_Google</strong> (Master Regional / sheet{' '}
                    <strong>{sheetsConfig.userSheetName || 'User'}</strong>), sistem otomatis membuka
                    portal wilayahnya tanpa password.
                  </div>
                  <div>
                    <strong className="text-slate-800">Admin Regional:</strong> Password awal adalah{' '}
                    <code className="px-1.5 py-0.5 bg-white border border-slate-200 rounded font-mono font-semibold text-mqc-800">
                      {selectedRegional?.code ?? 'JMB'}
                    </code>{' '}
                    (atau password kustom di sheet{' '}
                    <strong>{sheetsConfig.userSheetName || 'User'}</strong>).
                  </div>
                  <div>
                    <strong className="text-slate-800">Admin Pusat:</strong> Password awal adalah{' '}
                    <code className="px-1.5 py-0.5 bg-white border border-slate-200 rounded font-mono font-semibold text-mqc-800">
                      {DEFAULT_PUSAT_ACCESS_CODE}
                    </code>
                    .
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      </main>

      <footer className="py-4 text-center text-xs text-slate-500 px-4 space-y-1.5">
        <div>Yayasan Mualaf Quran Center Indonesia · mualaf.net</div>
        <div className="flex items-center justify-center gap-3 text-[11px]">
          <a href="/privacy" className="text-mqc-700 hover:underline">
            Kebijakan Privasi
          </a>
          <span className="text-slate-300">·</span>
          <a href="/terms" className="text-mqc-700 hover:underline">
            Syarat Layanan
          </a>
        </div>
      </footer>
    </div>
  );
};
