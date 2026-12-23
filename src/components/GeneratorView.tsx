import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  Check,
  CheckCircle2,
  CloudUpload,
  Download,
  Edit3,
  ExternalLink,
  Eye,
  FileEdit,
  FilePlus2,
  FileText,
  FolderOpen,
  FolderPlus,
  ImagePlus,
  Info,
  Loader2,
  Lock,
  LogOut,
  Mail,
  MessageCircle,
  Paperclip,
  Printer,
  RotateCcw,
  Save,
  ShieldCheck,
  Sparkles,
  Trash2,
  Wand2,
  X,
} from 'lucide-react';
import { FORMER_RELIGION_PRESETS } from '../data/seedRegionals';
import {
  FIELD_LABELS_ID,
  validateCertificateFormWithAI,
  type CertificateValidationIssue,
  type CertificateValidationResult,
} from '../services/certificateAiValidator';
import {
  buildDriveFolderName,
  GCP_OAUTH_AUDIENCE_URL,
  isEmailAuthorizedForRegional,
  parseAllowedGoogleEmails,
} from '../services/googleDrive';
import type {
  CertificateFormData,
  CertificateRecord,
  GenderOption,
  NationalityType,
  PhotoPosition,
  Regional,
  SundayWord,
} from '../types/mqc';
import {
  buildRegistrationNumber,
  formatBirthDateFromIso,
  formatWhatsAppUrl,
} from '../utils/certificateUtils';
import { CertificatePreview } from './CertificatePreview';
import { GoogleSignInButton } from './GoogleSignInButton';

export interface DriveDocumentAttachments {
  ktp: File | null;
  kk: File | null;
  identityDoc: File | null; // NIK / SIM / PASSPORT (WNA)
  includeCertificatePdf: boolean;
}

interface GeneratorViewProps {
  formData: CertificateFormData;
  onChange: (next: CertificateFormData) => void;
  regionals: Regional[];
  existingCertificates: CertificateRecord[];
  lockedRegionalCode: string | null;
  lastGlobalCounter: number;
  editingCertId: string | null;
  editingRegNumber: string | null;
  canDownloadCurrentCert: boolean;
  savedDriveFolderUrl?: string;
  onCancelEdit: () => void;
  onSaveCertificate: (action: 'save' | 'print' | 'pdf') => void;
  onRequestDriveUpload: (attachments: DriveDocumentAttachments) => void;
  onRequestWhatsAppNotif: () => void;
  onResetForm: () => void;
  onPrintOnly: () => void;
  onDownloadCurrentPdf: () => void;
  isGeneratingPdf: boolean;
  isUploadingDrive: boolean;
  driveUserEmail: string | null;
  driveHasToken: boolean;
  isSigningInDrive: boolean;
  oauthAccessBlocked?: boolean;
  appsScriptDriveReady?: boolean;
  isPusat?: boolean;
  onSignInDrive: (loginHint?: string) => void;
  onSignOutDrive: () => void;
  onOpenSheetsModal?: () => void;
  attachments: DriveDocumentAttachments;
  onChangeAttachments: (next: DriveDocumentAttachments) => void;
}

// Exact 210mm x 330mm (F4 / Folio) at 96dpi
const CERT_WIDTH_PX = 793.7;
const CERT_HEIGHT_PX = 1247.24;

export const GeneratorView: React.FC<GeneratorViewProps> = ({
  formData,
  onChange,
  regionals,
  existingCertificates,
  lockedRegionalCode,
  lastGlobalCounter,
  editingCertId,
  editingRegNumber,
  canDownloadCurrentCert,
  savedDriveFolderUrl,
  onCancelEdit,
  onSaveCertificate: _onSaveCertificate,
  onRequestDriveUpload,
  onRequestWhatsAppNotif,
  onResetForm,
  onPrintOnly,
  onDownloadCurrentPdf,
  isGeneratingPdf,
  isUploadingDrive,
  driveUserEmail,
  driveHasToken,
  isSigningInDrive,
  oauthAccessBlocked = false,
  appsScriptDriveReady = false,
  isPusat = false,
  onSignInDrive,
  onSignOutDrive,
  onOpenSheetsModal,
  attachments,
  onChangeAttachments,
}) => {
  const previewContainerRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const ktpInputRef = useRef<HTMLInputElement | null>(null);
  const kkInputRef = useRef<HTMLInputElement | null>(null);
  const idDocInputRef = useRef<HTMLInputElement | null>(null);

  const [mobilePane, setMobilePane] = useState<'form' | 'preview'>('form');
  const [zoomMode, setZoomMode] = useState<'fit' | 'actual'>('fit');
  const [fitScale, setFitScale] = useState<number>(0.72);
  const [validationError, setValidationError] = useState<string | null>(null);

  // AI Data Validation State
  const [isRunningAiCheck, setIsRunningAiCheck] = useState(false);
  const [aiResult, setAiResult] = useState<CertificateValidationResult | null>(null);
  const [aiError, setAiError] = useState<string | null>(null);
  const [aiCheckedSignature, setAiCheckedSignature] = useState<string | null>(null);

  const isPresetReligion = FORMER_RELIGION_PRESETS.includes(
    formData.formerReligion as (typeof FORMER_RELIGION_PRESETS)[number]
  );
  const [manualReligionMode, setManualReligionMode] = useState<boolean>(
    () => !isPresetReligion && formData.formerReligion !== ''
  );

  useEffect(() => {
    const isPreset = FORMER_RELIGION_PRESETS.includes(
      formData.formerReligion as (typeof FORMER_RELIGION_PRESETS)[number]
    );
    if (!isPreset && formData.formerReligion !== '') {
      setManualReligionMode(true);
    }
  }, [formData.formerReligion]);

  useEffect(() => {
    const el = previewContainerRef.current;
    if (!el) return;

    const updateScale = () => {
      const availableWidth = el.clientWidth - 24;
      if (availableWidth > 0) {
        const nextScale = Math.min(1, Math.max(0.32, availableWidth / CERT_WIDTH_PX));
        setFitScale(nextScale);
      }
    };

    updateScale();
    const observer = new ResizeObserver(updateScale);
    observer.observe(el);
    return () => observer.disconnect();
  }, [mobilePane]);

  const selectedRegional = useMemo(
    () => regionals.find((r) => r.code === formData.regionalCode) ?? regionals[0],
    [regionals, formData.regionalCode]
  );

  const autoGeneratedNumber = useMemo(() => {
    const nextGlobal = lastGlobalCounter + 1;
    const nextRegional = (selectedRegional?.lastCounter ?? 0) + 1;
    return buildRegistrationNumber({
      globalNumber: nextGlobal,
      regionalCode: selectedRegional?.code ?? formData.regionalCode,
      regionalNumber: nextRegional,
      issueDate: formData.issueDate,
    });
  }, [lastGlobalCounter, selectedRegional, formData.regionalCode, formData.issueDate]);

  const effectiveRegNumber = useMemo(() => {
    if (formData.isManualRegNumber) {
      return formData.manualRegNumber.trim() || autoGeneratedNumber;
    }
    if (editingCertId && editingRegNumber) {
      return editingRegNumber;
    }
    return autoGeneratedNumber;
  }, [
    formData.isManualRegNumber,
    formData.manualRegNumber,
    autoGeneratedNumber,
    editingCertId,
    editingRegNumber,
  ]);

  const targetDriveFolderName = useMemo(
    () => buildDriveFolderName(effectiveRegNumber, formData.birthName),
    [effectiveRegNumber, formData.birthName]
  );

  const activeRegionalGoogleEmail = selectedRegional?.googleEmail?.trim() || '';
  const primaryRegionalGoogleEmail = useMemo(
    () => parseAllowedGoogleEmails(activeRegionalGoogleEmail)[0],
    [activeRegionalGoogleEmail]
  );
  const isCurrentGoogleEmailAllowed = useMemo(
    () =>
      isPusat || isEmailAuthorizedForRegional(driveUserEmail, activeRegionalGoogleEmail),
    [isPusat, driveUserEmail, activeRegionalGoogleEmail]
  );

  const activeScale = zoomMode === 'fit' ? fitScale : 1;

  const handleField = <K extends keyof CertificateFormData>(
    key: K,
    value: CertificateFormData[K]
  ) => {
    setValidationError(null);
    onChange({ ...formData, [key]: value });
  };

  const handleRegionalChange = (code: string) => {
    if (lockedRegionalCode) return;
    const target = regionals.find((r) => r.code === code);
    setValidationError(null);
    onChange({
      ...formData,
      regionalCode: code,
      ikrarLocation: target?.defaultLocation ?? formData.ikrarLocation,
    });
  };

  const handleToggleManualNumber = () => {
    if (!formData.isManualRegNumber) {
      onChange({
        ...formData,
        isManualRegNumber: true,
        manualRegNumber:
          formData.manualRegNumber.trim() ||
          (editingCertId && editingRegNumber ? editingRegNumber : autoGeneratedNumber),
      });
    } else {
      onChange({
        ...formData,
        isManualRegNumber: false,
      });
    }
  };

  const handlePhotoUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 2 * 1024 * 1024) {
      setValidationError('Ukuran file pas foto maksimal 2 MB agar penyimpanan tetap optimal.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      if (result) {
        onChange({
          ...formData,
          photoDataUrl: result,
          photoPosition: 'bottom-left',
        });
      }
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const handleDocFileSelect = (
    slot: 'ktp' | 'kk' | 'identityDoc',
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0] ?? null;
    if (file && file.size > 15 * 1024 * 1024) {
      setValidationError('Ukuran maksimal setiap file lampiran Google Drive adalah 15 MB.');
      e.target.value = '';
      return;
    }
    setValidationError(null);
    onChangeAttachments({
      ...attachments,
      [slot]: file,
    });
    e.target.value = '';
  };

  const validateBeforeSubmit = (): boolean => {
    if (!formData.birthName.trim()) {
      setValidationError('Nama Lahir / Birth Name wajib diisi sebelum menyimpan.');
      setMobilePane('form');
      return false;
    }
    if (formData.isManualRegNumber && !formData.manualRegNumber.trim()) {
      setValidationError('Nomor surat manual tidak boleh kosong saat mode Edit Manual aktif.');
      setMobilePane('form');
      return false;
    }
    setValidationError(null);
    return true;
  };

  const currentFormSignature = useMemo(
    () =>
      JSON.stringify([
        effectiveRegNumber,
        formData.regionalCode,
        formData.issueDate,
        formData.ikrarDate,
        formData.ikrarLocation,
        formData.birthName,
        formData.gender,
        formData.nationality,
        formData.countryName,
        formData.birthPlace,
        formData.birthDateText,
        formData.address,
        formData.formerReligion,
        formData.hideFormerReligion,
        formData.idNumber,
        formData.pengurusName,
        formData.saksiName,
      ]),
    [effectiveRegNumber, formData]
  );

  const isAiResultStale = Boolean(
    aiResult && aiCheckedSignature && aiCheckedSignature !== currentFormSignature
  );

  const nikLiveHint = useMemo(() => {
    const raw = (formData.idNumber || '').trim();
    if (!raw) return null;
    if (formData.nationality === 'WNA') {
      return {
        tone: 'neutral' as const,
        text: `Identitas WNA (${raw.length} karakter)`,
      };
    }
    const digitsOnly = raw.replace(/\D/g, '');
    const hasNonDigits = /\D/.test(raw);
    if (!digitsOnly) return null;

    if (digitsOnly.length === 16 && !hasNonDigits) {
      return {
        tone: 'ok' as const,
        text: 'NIK 16/16 digit · Format panjang tepat',
      };
    }
    if (digitsOnly.length > 16) {
      return {
        tone: 'error' as const,
        text: `NIK kelebihan ${digitsOnly.length - 16} digit (${digitsOnly.length}/16 digit)`,
      };
    }
    if (digitsOnly.length >= 10 && digitsOnly.length < 16) {
      return {
        tone: 'warn' as const,
        text: `NIK kurang ${16 - digitsOnly.length} digit (${digitsOnly.length}/16 digit)`,
      };
    }
    if (hasNonDigits && digitsOnly.length === 16) {
      return {
        tone: 'warn' as const,
        text: '16 digit terdeteksi, namun mengandung spasi/tanda baca',
      };
    }
    return {
      tone: 'neutral' as const,
      text: `${raw.length} karakter (${digitsOnly.length} angka)`,
    };
  }, [formData.idNumber, formData.nationality]);

  const handleRunAiValidation = async () => {
    setAiError(null);
    setIsRunningAiCheck(true);
    try {
      const result = await validateCertificateFormWithAI({
        formData,
        registrationNumber: effectiveRegNumber,
        selectedRegional,
        latestGlobalCounter: lastGlobalCounter,
        existingCertificates,
        editingCertId,
      });
      setAiResult(result);
      setAiCheckedSignature(currentFormSignature);
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : 'Gagal menjalankan pemeriksaan AI. Coba beberapa saat lagi.';
      setAiError(msg);
    } finally {
      setIsRunningAiCheck(false);
    }
  };

  const canApplyAiSuggestion = (issue: CertificateValidationIssue): boolean => {
    if (!issue.suggestedValue) return false;
    return (
      issue.field === 'birthName' ||
      issue.field === 'birthPlace' ||
      issue.field === 'birthDateText' ||
      issue.field === 'address' ||
      issue.field === 'formerReligion' ||
      issue.field === 'idNumber' ||
      issue.field === 'ikrarDate' ||
      issue.field === 'issueDate' ||
      issue.field === 'ikrarLocation' ||
      issue.field === 'countryName' ||
      issue.field === 'pengurusName' ||
      issue.field === 'saksiName' ||
      issue.field === 'gender' ||
      issue.field === 'nationality'
    );
  };

  const handleApplyAiFix = (issue: CertificateValidationIssue) => {
    const val = issue.suggestedValue?.trim();
    if (!val) return;

    if (issue.field === 'gender') {
      if (val === 'Laki-laki' || val === 'Perempuan') {
        handleField('gender', val);
      }
      return;
    }
    if (issue.field === 'nationality') {
      if (val === 'WNI' || val === 'WNA') {
        onChange({
          ...formData,
          nationality: val,
          countryName: val === 'WNI' ? 'Indonesia' : formData.countryName,
        });
      }
      return;
    }
    if (issue.field === 'ikrarDate' || issue.field === 'issueDate') {
      if (/^\d{4}-\d{2}-\d{2}$/.test(val)) {
        handleField(issue.field, val);
      }
      return;
    }
    if (
      issue.field === 'birthName' ||
      issue.field === 'birthPlace' ||
      issue.field === 'birthDateText' ||
      issue.field === 'address' ||
      issue.field === 'formerReligion' ||
      issue.field === 'idNumber' ||
      issue.field === 'pengurusName' ||
      issue.field === 'saksiName'
    ) {
      handleField(issue.field, val.toUpperCase());
      return;
    }
    if (issue.field === 'ikrarLocation' || issue.field === 'countryName') {
      handleField(issue.field, val);
    }
  };

  const handleClickDriveUpload = () => {
    if (!validateBeforeSubmit()) return;
    onRequestDriveUpload({
      ...attachments,
      includeCertificatePdf: true,
    });
  };

  const handleClickWhatsAppNotif = () => {
    if (!validateBeforeSubmit()) return;
    onRequestWhatsAppNotif();
  };

  const attachedCount = [
    attachments.ktp,
    attachments.kk,
    attachments.identityDoc,
    true, // Sertifikat PDF selalu otomatis disertakan
  ].filter(Boolean).length;

  const waUrl = selectedRegional ? formatWhatsAppUrl(selectedRegional.wa) : null;

  return (
    <div className="space-y-4 print:space-y-0">
      {/* Mobile Segmented Pane Switcher (< lg) */}
      <div className="no-print lg:hidden grid grid-cols-2 gap-1.5 p-1 bg-white border border-slate-200/80 rounded-2xl shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
        <button
          type="button"
          onClick={() => setMobilePane('form')}
          className={`min-h-[44px] inline-flex items-center justify-center gap-2 text-xs font-semibold rounded-xl transition-colors ${
            mobilePane === 'form'
              ? 'bg-mqc-600 text-white shadow-xs'
              : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          <FileEdit className="w-4 h-4" />
          1. Formulir Input
        </button>
        <button
          type="button"
          onClick={() => setMobilePane('preview')}
          className={`min-h-[44px] inline-flex items-center justify-center gap-2 text-xs font-semibold rounded-xl transition-colors ${
            mobilePane === 'preview'
              ? 'bg-mqc-600 text-white shadow-xs'
              : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          <Eye className="w-4 h-4" />
          2. Pratinjau 210×330
        </button>
      </div>

      <div className="flex flex-col lg:flex-row gap-5 items-start print:block print:gap-0">
        {/* Left Pane: Certificate Input Form */}
        <section
          className={`no-print w-full lg:w-[470px] xl:w-[515px] shrink-0 bg-white border border-slate-200/80 rounded-2xl shadow-[0_1px_2px_rgba(15,23,42,0.03)] ${
            mobilePane === 'form' ? 'block' : 'hidden lg:block'
          }`}
        >
          {editingCertId && (
            <div className="flex items-center justify-between gap-3 px-5 py-3 bg-amber-50 border-b border-amber-200 rounded-t-2xl">
              <div className="text-xs text-amber-900">
                <span className="font-semibold">Mode Edit Data:</span>{' '}
                <span className="font-mono tabular-nums">{editingRegNumber}</span>
              </div>
              <button
                type="button"
                onClick={onCancelEdit}
                className="inline-flex items-center gap-1 text-xs font-semibold text-amber-900 hover:text-amber-950 underline underline-offset-2 whitespace-nowrap shrink-0"
              >
                <X className="w-3.5 h-3.5" />
                Batal Edit
              </button>
            </div>
          )}

          <div className="p-4 sm:p-5 space-y-6">
            {validationError && (
              <div
                role="alert"
                className="px-3.5 py-2.5 text-xs font-medium text-red-800 bg-red-50 border border-red-200 rounded-xl"
              >
                {validationError}
              </div>
            )}

            {/* Section 1: Pengaturan Nomor & Cabang */}
            <div className="space-y-3.5">
              <div className="flex items-baseline justify-between border-b border-slate-200 pb-2">
                <h2 className="text-sm font-bold text-slate-900">
                  01. Pengaturan Nomor &amp; Cabang
                </h2>
                <span className="text-xs text-slate-500 tabular-nums">
                  Global: #{lastGlobalCounter + 1}
                </span>
              </div>

              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label
                    htmlFor="regional-select"
                    className="block text-xs font-semibold text-slate-700"
                  >
                    Regional MQC
                  </label>
                  {lockedRegionalCode && (
                    <span className="inline-flex items-center gap-1 text-[11px] font-medium text-mqc-800">
                      <Lock className="w-3 h-3" />
                      Terkunci sesuai Portal Regional
                    </span>
                  )}
                </div>
                <select
                  id="regional-select"
                  value={formData.regionalCode}
                  disabled={Boolean(lockedRegionalCode)}
                  onChange={(e) => handleRegionalChange(e.target.value)}
                  className="w-full px-3.5 py-2.5 min-h-[44px] text-base sm:text-sm bg-white border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-mqc-600/20 focus:border-mqc-600 disabled:bg-mqc-50/70 disabled:text-mqc-900 disabled:border-mqc-200"
                >
                  {regionals.map((reg) => (
                    <option key={reg.code} value={reg.code}>
                      {reg.code} — {reg.name} (Counter: {reg.lastCounter})
                    </option>
                  ))}
                </select>
                {selectedRegional && (
                  <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500">
                    <span>PIC: {selectedRegional.pic}</span>
                    <span aria-hidden="true">·</span>
                    <span className="tabular-nums">WA: {selectedRegional.wa}</span>
                    {waUrl && (
                      <>
                        <span aria-hidden="true">·</span>
                        <a
                          href={waUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-mqc-700 hover:underline font-semibold"
                        >
                          Chat PIC
                        </a>
                      </>
                    )}
                    <span aria-hidden="true">·</span>
                    <span className="tabular-nums">
                      Urut Regional: #{selectedRegional.lastCounter + 1}
                    </span>
                  </div>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label
                    htmlFor="issue-date"
                    className="block text-xs font-semibold text-slate-700 mb-1.5"
                  >
                    Tanggal Penerbitan Sertifikat
                  </label>
                  <input
                    id="issue-date"
                    type="date"
                    value={formData.issueDate}
                    onChange={(e) => handleField('issueDate', e.target.value)}
                    className="w-full px-3.5 py-2.5 min-h-[44px] text-base sm:text-sm bg-white border border-slate-300 rounded-xl tabular-nums focus:outline-none focus:ring-2 focus:ring-mqc-600/20 focus:border-mqc-600"
                  />
                </div>

                <div className="flex flex-col justify-end">
                  <button
                    type="button"
                    onClick={handleToggleManualNumber}
                    className={`inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 min-h-[44px] text-xs font-semibold rounded-xl border transition-colors whitespace-nowrap ${
                      formData.isManualRegNumber
                        ? 'bg-amber-50 border-amber-300 text-amber-900'
                        : 'bg-slate-50 border-slate-300 text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    <Edit3 className="w-3.5 h-3.5" />
                    {formData.isManualRegNumber ? 'Kembali ke Otomatis' : 'Edit Manual Nomor'}
                  </button>
                </div>
              </div>

              <div className="p-3.5 bg-mqc-50/70 border border-mqc-200/80 rounded-xl space-y-2">
                <div className="flex items-center justify-between text-xs text-slate-600">
                  <span>Nomor Registrasi Sertifikat</span>
                  <span className="font-semibold text-mqc-800">
                    {formData.isManualRegNumber
                      ? 'Override Manual'
                      : editingCertId
                        ? 'Nomor Arsip'
                        : 'Auto-Increment'}
                  </span>
                </div>

                {formData.isManualRegNumber ? (
                  <div className="space-y-2">
                    <input
                      type="text"
                      value={formData.manualRegNumber}
                      onChange={(e) => handleField('manualRegNumber', e.target.value.toUpperCase())}
                      placeholder="Contoh: 602/MQC/JMB/153/XII/2026"
                      className="w-full px-3 py-2 min-h-[42px] text-base sm:text-sm font-mono tabular-nums bg-white border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-mqc-600/20 focus:border-mqc-600"
                    />
                    {!editingCertId && (
                      <label className="flex items-center gap-2.5 text-xs text-slate-700 cursor-pointer min-h-[36px]">
                        <input
                          type="checkbox"
                          checked={formData.incrementCountersOnManual}
                          onChange={(e) =>
                            handleField('incrementCountersOnManual', e.target.checked)
                          }
                          className="w-4 h-4 rounded border-slate-300 text-mqc-600 focus:ring-mqc-600"
                        />
                        <span>Ikut naikkan counter Global &amp; Regional (+1) saat simpan</span>
                      </label>
                    )}
                  </div>
                ) : (
                  <div className="font-mono text-sm font-bold text-mqc-900 tabular-nums tracking-tight break-all">
                    {effectiveRegNumber}
                  </div>
                )}
              </div>
            </div>

            {/* Section 2: Biodata Mualaf */}
            <div className="space-y-3.5">
              <div className="border-b border-slate-200 pb-2">
                <h2 className="text-sm font-bold text-slate-900">02. Biodata Mualaf</h2>
              </div>

              <div>
                <label
                  htmlFor="birth-name"
                  className="block text-xs font-semibold text-slate-700 mb-1.5"
                >
                  Nama Lahir / Birth Name <span className="text-red-600">*</span>
                </label>
                <input
                  id="birth-name"
                  type="text"
                  value={formData.birthName}
                  onChange={(e) => handleField('birthName', e.target.value.toUpperCase())}
                  placeholder="Contoh: ANTONIUS DAVID KIROYAN"
                  className="w-full px-3.5 py-2.5 min-h-[44px] text-base sm:text-sm uppercase bg-white border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-mqc-600/20 focus:border-mqc-600"
                />
              </div>

              {/* Database-Only Fields: Gender & Kewarganegaraan (NOT printed on certificate) */}
              <div className="p-3.5 bg-mqc-50/60 border border-mqc-200/80 rounded-xl space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-mqc-900">
                    Data Demografi (Khusus Database)
                  </span>
                  <span className="text-[11px] text-slate-500">
                    Tidak dicetak di sertifikat
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <span className="block text-xs font-semibold text-slate-700 mb-1.5">
                      Jenis Kelamin (Gender)
                    </span>
                    <div className="grid grid-cols-2 gap-1.5">
                      {(['Laki-laki', 'Perempuan'] as GenderOption[]).map((g) => (
                        <button
                          key={g}
                          type="button"
                          onClick={() =>
                            handleField('gender', formData.gender === g ? '' : g)
                          }
                          className={`px-2.5 py-2 min-h-[42px] text-xs font-semibold rounded-xl border transition-colors ${
                            formData.gender === g
                              ? 'bg-mqc-600 text-white border-mqc-600'
                              : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                          }`}
                        >
                          {g}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div>
                    <span className="block text-xs font-semibold text-slate-700 mb-1.5">
                      Kewarganegaraan
                    </span>
                    <div className="grid grid-cols-2 gap-1.5">
                      {(['WNI', 'WNA'] as NationalityType[]).map((nat) => (
                        <button
                          key={nat}
                          type="button"
                          onClick={() =>
                            onChange({
                              ...formData,
                              nationality: nat,
                              countryName: nat === 'WNI' ? 'Indonesia' : formData.countryName === 'Indonesia' ? '' : formData.countryName,
                            })
                          }
                          className={`px-2.5 py-2 min-h-[42px] text-xs font-semibold rounded-xl border transition-colors ${
                            formData.nationality === nat
                              ? 'bg-mqc-600 text-white border-mqc-600'
                              : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                          }`}
                        >
                          {nat}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                {formData.nationality === 'WNA' && (
                  <div>
                    <label
                      htmlFor="country-name"
                      className="block text-xs font-semibold text-slate-700 mb-1"
                    >
                      Negara Asal (WNA)
                    </label>
                    <input
                      id="country-name"
                      type="text"
                      value={formData.countryName}
                      onChange={(e) => handleField('countryName', e.target.value)}
                      placeholder="Contoh: Malaysia, Amerika Serikat, Tiongkok"
                      className="w-full px-3.5 py-2 min-h-[42px] text-base sm:text-sm bg-white border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-mqc-600/20 focus:border-mqc-600"
                    />
                  </div>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label
                    htmlFor="birth-place"
                    className="block text-xs font-semibold text-slate-700 mb-1.5"
                  >
                    Tempat Lahir / Place of Birth
                  </label>
                  <input
                    id="birth-place"
                    type="text"
                    value={formData.birthPlace}
                    onChange={(e) => handleField('birthPlace', e.target.value.toUpperCase())}
                    placeholder="Contoh: PADANG"
                    className="w-full px-3.5 py-2.5 min-h-[44px] text-base sm:text-sm uppercase bg-white border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-mqc-600/20 focus:border-mqc-600"
                  />
                </div>

                <div>
                  <label
                    htmlFor="birth-date-text"
                    className="block text-xs font-semibold text-slate-700 mb-1.5"
                  >
                    Tanggal Lahir / Date of Birth
                  </label>
                  <div className="flex gap-1.5">
                    <input
                      id="birth-date-text"
                      type="text"
                      value={formData.birthDateText}
                      onChange={(e) => handleField('birthDateText', e.target.value.toUpperCase())}
                      placeholder="19 AGUSTUS 1992"
                      className="flex-1 min-w-0 px-3.5 py-2.5 min-h-[44px] text-base sm:text-sm uppercase bg-white border border-slate-300 rounded-xl tabular-nums focus:outline-none focus:ring-2 focus:ring-mqc-600/20 focus:border-mqc-600"
                    />
                    <input
                      type="date"
                      aria-label="Pilih tanggal lahir dari kalender"
                      title="Pilih dari kalender"
                      onChange={(e) => {
                        if (e.target.value) {
                          handleField('birthDateText', formatBirthDateFromIso(e.target.value));
                        }
                      }}
                      className="w-11 px-1.5 py-2 min-h-[44px] text-xs bg-slate-50 border border-slate-300 rounded-xl cursor-pointer focus:outline-none focus:ring-2 focus:ring-mqc-600/20 focus:border-mqc-600"
                    />
                  </div>
                </div>
              </div>

              <div>
                <label
                  htmlFor="address-input"
                  className="block text-xs font-semibold text-slate-700 mb-1.5"
                >
                  Alamat Lengkap / Address
                </label>
                <textarea
                  id="address-input"
                  rows={2}
                  value={formData.address}
                  onChange={(e) => handleField('address', e.target.value.toUpperCase())}
                  placeholder="JL. WIJAYA KUSUMA NO.17, SLEMAN, YOGYAKARTA"
                  className="w-full px-3.5 py-2.5 text-base sm:text-sm uppercase bg-white border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-mqc-600/20 focus:border-mqc-600"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label
                    htmlFor="former-religion-select"
                    className="block text-xs font-semibold text-slate-700 mb-1.5"
                  >
                    Agama Sebelumnya / Former Religion
                  </label>
                  <select
                    id="former-religion-select"
                    value={manualReligionMode ? '__MANUAL__' : formData.formerReligion}
                    onChange={(e) => {
                      const val = e.target.value;
                      if (val === '__MANUAL__') {
                        setManualReligionMode(true);
                        if (isPresetReligion) {
                          handleField('formerReligion', '');
                        }
                      } else {
                        setManualReligionMode(false);
                        handleField('formerReligion', val);
                      }
                    }}
                    className="w-full px-3.5 py-2.5 min-h-[44px] text-base sm:text-sm bg-white border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-mqc-600/20 focus:border-mqc-600"
                  >
                    {FORMER_RELIGION_PRESETS.map((rel) => (
                      <option key={rel} value={rel}>
                        {rel === '-' ? '- (Kosong)' : rel}
                      </option>
                    ))}
                    <option value="__MANUAL__">Ketik Manual...</option>
                  </select>
                  {manualReligionMode && (
                    <input
                      type="text"
                      value={formData.formerReligion}
                      onChange={(e) => handleField('formerReligion', e.target.value.toUpperCase())}
                      placeholder="Ketik agama sebelumnya..."
                      className="mt-2 w-full px-3.5 py-2 min-h-[44px] text-base sm:text-sm uppercase bg-white border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-mqc-600/20 focus:border-mqc-600"
                    />
                  )}
                </div>

                <div>
                  <label
                    htmlFor="id-number"
                    className="block text-xs font-semibold text-slate-700 mb-1.5"
                  >
                    NIK | SIM | PASSPORT No.
                  </label>
                  <input
                    id="id-number"
                    type="text"
                    value={formData.idNumber}
                    onChange={(e) => handleField('idNumber', e.target.value.toUpperCase())}
                    placeholder="Contoh: 1371011908920003"
                    className={`w-full px-3.5 py-2.5 min-h-[44px] text-base sm:text-sm font-mono uppercase bg-white border rounded-xl tabular-nums focus:outline-none focus:ring-2 ${
                      nikLiveHint?.tone === 'error'
                        ? 'border-rose-400 focus:ring-rose-500/20 focus:border-rose-500'
                        : nikLiveHint?.tone === 'warn'
                          ? 'border-amber-400 focus:ring-amber-500/20 focus:border-amber-500'
                          : 'border-slate-300 focus:ring-mqc-600/20 focus:border-mqc-600'
                    }`}
                  />
                  {nikLiveHint && (
                    <p
                      className={`mt-1 text-[11px] font-medium tabular-nums ${
                        nikLiveHint.tone === 'error'
                          ? 'text-rose-700'
                          : nikLiveHint.tone === 'warn'
                            ? 'text-amber-700'
                            : nikLiveHint.tone === 'ok'
                              ? 'text-mqc-700'
                              : 'text-slate-500'
                      }`}
                    >
                      {nikLiveHint.text}
                    </p>
                  )}
                </div>
              </div>

              <label className="flex items-center gap-2.5 text-xs font-medium text-slate-700 cursor-pointer min-h-[36px]">
                <input
                  type="checkbox"
                  checked={formData.hideFormerReligion}
                  onChange={(e) => handleField('hideFormerReligion', e.target.checked)}
                  className="w-4 h-4 rounded border-slate-300 text-mqc-600 focus:ring-mqc-600"
                />
                <span>Sembunyikan baris Agama Sebelumnya di sertifikat</span>
              </label>

              {/* Upload Pas Foto */}
              <div className="p-3.5 bg-slate-50 border border-slate-200/80 rounded-xl space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-slate-700">
                    Pas Foto Mualaf (Opsional)
                  </span>
                  <div className="flex items-center gap-2">
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept="image/*"
                      onChange={handlePhotoUpload}
                      className="hidden"
                    />
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[38px] text-xs font-semibold text-mqc-900 bg-white border border-slate-300 rounded-xl hover:bg-slate-100 whitespace-nowrap"
                    >
                      <ImagePlus className="w-3.5 h-3.5" />
                      {formData.photoDataUrl ? 'Ganti Foto' : 'Upload Foto'}
                    </button>
                    {formData.photoDataUrl && (
                      <button
                        type="button"
                        onClick={() =>
                          onChange({ ...formData, photoDataUrl: '', photoPosition: 'none' })
                        }
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 min-h-[38px] text-xs font-medium text-red-700 bg-white border border-red-200 rounded-xl hover:bg-red-50 whitespace-nowrap"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        Hapus
                      </button>
                    )}
                  </div>
                </div>

                <div className="flex items-center gap-3">
                  {formData.photoDataUrl && (
                    <img
                      src={formData.photoDataUrl}
                      alt="Pratinjau Pas Foto"
                      referrerPolicy="no-referrer"
                      className="w-10 h-12 object-cover rounded-lg border border-slate-300 shrink-0"
                    />
                  )}
                  <div className="flex-1 grid grid-cols-2 gap-1.5">
                    {(
                      [
                        { value: 'none', label: 'Tanpa Foto' },
                        { value: 'bottom-left', label: 'Kiri Bawah' },
                      ] as { value: PhotoPosition; label: string }[]
                    ).map((opt) => {
                      const isSelected =
                        formData.photoPosition === opt.value ||
                        (opt.value === 'bottom-left' && formData.photoPosition === 'top-right');
                      return (
                        <button
                          key={opt.value}
                          type="button"
                          disabled={opt.value !== 'none' && !formData.photoDataUrl}
                          onClick={() => handleField('photoPosition', opt.value)}
                          className={`px-2 py-2 min-h-[40px] text-xs font-medium rounded-xl border transition-colors whitespace-nowrap disabled:opacity-45 disabled:cursor-not-allowed ${
                            isSelected
                              ? 'bg-mqc-600 text-white border-mqc-600'
                              : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-100'
                          }`}
                        >
                          {opt.label}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            </div>

            {/* Section 3: Detail Pelaksanaan Ikrar & Tanda Tangan */}
            <div className="space-y-3.5">
              <div className="border-b border-slate-200 pb-2">
                <h2 className="text-sm font-bold text-slate-900">
                  03. Pelaksanaan Ikrar &amp; Tanda Tangan
                </h2>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label
                    htmlFor="ikrar-date"
                    className="block text-xs font-semibold text-slate-700 mb-1.5"
                  >
                    Tanggal Ikrar Syahadat
                  </label>
                  <input
                    id="ikrar-date"
                    type="date"
                    value={formData.ikrarDate}
                    onChange={(e) => handleField('ikrarDate', e.target.value)}
                    className="w-full px-3.5 py-2.5 min-h-[44px] text-base sm:text-sm bg-white border border-slate-300 rounded-xl tabular-nums focus:outline-none focus:ring-2 focus:ring-mqc-600/20 focus:border-mqc-600"
                  />
                </div>

                <div>
                  <span className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Pilihan Kata Hari Minggu (ID)
                  </span>
                  <div className="grid grid-cols-2 gap-2">
                    {(['Ahad', 'Minggu'] as SundayWord[]).map((word) => (
                      <label
                        key={word}
                        className={`flex items-center justify-center gap-2 px-3 py-2 min-h-[44px] text-xs font-semibold rounded-xl border cursor-pointer transition-colors ${
                          formData.sundayWord === word
                            ? 'bg-mqc-50 border-mqc-600 text-mqc-900'
                            : 'bg-white border-slate-300 text-slate-700 hover:bg-slate-50'
                        }`}
                      >
                        <input
                          type="radio"
                          name="sundayWord"
                          value={word}
                          checked={formData.sundayWord === word}
                          onChange={() => handleField('sundayWord', word)}
                          className="text-mqc-600 focus:ring-mqc-600"
                        />
                        <span>{word}</span>
                      </label>
                    ))}
                  </div>
                </div>
              </div>

              <div>
                <label
                  htmlFor="ikrar-location"
                  className="block text-xs font-semibold text-slate-700 mb-1.5"
                >
                  Lokasi Ikrar
                </label>
                <input
                  id="ikrar-location"
                  type="text"
                  value={formData.ikrarLocation}
                  onChange={(e) => handleField('ikrarLocation', e.target.value)}
                  placeholder="Contoh: Jambi, Indonesia atau Yogyakarta, Indonesia"
                  className="w-full px-3.5 py-2.5 min-h-[44px] text-base sm:text-sm bg-white border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-mqc-600/20 focus:border-mqc-600"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label
                    htmlFor="pengurus-name"
                    className="block text-xs font-semibold text-slate-700 mb-1.5"
                  >
                    Nama Pengurus / Team (Opsional)
                  </label>
                  <input
                    id="pengurus-name"
                    type="text"
                    value={formData.pengurusName}
                    onChange={(e) => handleField('pengurusName', e.target.value.toUpperCase())}
                    placeholder="Kosongkan untuk garis titik"
                    className="w-full px-3.5 py-2.5 min-h-[44px] text-base sm:text-sm uppercase bg-white border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-mqc-600/20 focus:border-mqc-600"
                  />
                </div>

                <div>
                  <label
                    htmlFor="saksi-name"
                    className="block text-xs font-semibold text-slate-700 mb-1.5"
                  >
                    Nama Saksi / Witness (Opsional)
                  </label>
                  <input
                    id="saksi-name"
                    type="text"
                    value={formData.saksiName}
                    onChange={(e) => handleField('saksiName', e.target.value.toUpperCase())}
                    placeholder="Kosongkan untuk garis titik"
                    className="w-full px-3.5 py-2.5 min-h-[44px] text-base sm:text-sm uppercase bg-white border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-mqc-600/20 focus:border-mqc-600"
                  />
                </div>
              </div>

              <label className="flex items-center gap-2.5 text-xs font-medium text-slate-700 cursor-pointer min-h-[36px]">
                <input
                  type="checkbox"
                  checked={formData.showKuaColumn}
                  onChange={(e) => handleField('showKuaColumn', e.target.checked)}
                  className="w-4 h-4 rounded border-slate-300 text-mqc-600 focus:ring-mqc-600"
                />
                <span>Tampilkan Kolom KUA pada tabel tanda tangan (4 kolom)</span>
              </label>
            </div>

            {/* Section 4: Lampiran Dokumen & Auto-Folder Google Drive */}
            <div className="space-y-3.5">
              <div className="flex items-center justify-between border-b border-slate-200 pb-2 gap-2">
                <h2 className="text-sm font-bold text-slate-900">
                  04. Lampiran Dokumen Google Drive
                </h2>
              </div>

              {/* Google Account Connection Card */}
              <div className="p-3.5 bg-mqc-50/70 border border-mqc-200/80 rounded-2xl space-y-2.5">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-mqc-950 flex items-center gap-1.5">
                      <FolderPlus className="w-3.5 h-3.5 text-mqc-700 shrink-0" />
                      <span>Nama Folder Otomatis di Google Drive</span>
                    </div>
                    <div className="mt-1 font-mono text-xs font-bold text-mqc-800 break-all">
                      {targetDriveFolderName}
                    </div>
                  </div>
                </div>

                {activeRegionalGoogleEmail && (
                  <div className="flex items-center gap-1.5 text-[11px] text-mqc-900 bg-white/80 border border-mqc-200/80 rounded-xl px-2.5 py-1.5">
                    <Mail className="w-3.5 h-3.5 text-mqc-700 shrink-0" />
                    <span className="truncate">
                      Akun Google Regional <strong>{selectedRegional?.code}</strong>:{' '}
                      <strong className="font-mono">{activeRegionalGoogleEmail}</strong>
                    </span>
                  </div>
                )}

                {appsScriptDriveReady ? (
                  <div className="pt-2 border-t border-mqc-200/70 space-y-2">
                    <div className="p-2.5 bg-emerald-50/90 border border-emerald-200 rounded-xl flex items-start gap-2 text-[11px] text-emerald-950">
                      <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                      <div className="leading-relaxed">
                        <strong className="block text-emerald-900">
                          Upload Otomatis Apps Script Drive Aktif
                        </strong>
                        KTP, KK, SIM/Passport &amp; PDF sertifikat langsung diunggah ke folder Drive
                        melalui Apps Script Web App.
                      </div>
                    </div>
                    {driveUserEmail ? (
                      <div className="flex items-center justify-between gap-2 px-2.5 py-2 bg-white border border-mqc-200/80 rounded-xl text-xs">
                        <div className="text-slate-700 truncate">
                          Akun Google Anda:{' '}
                          <strong className="text-mqc-900 font-mono text-[11px]">
                            {driveUserEmail}
                          </strong>
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            disabled={isSigningInDrive}
                            onClick={() => onSignInDrive()}
                            className="px-2 py-1 text-[11px] font-semibold text-mqc-900 bg-mqc-50 hover:bg-mqc-100 border border-mqc-200 rounded-lg whitespace-nowrap disabled:opacity-60"
                          >
                            Ganti Akun
                          </button>
                          <button
                            type="button"
                            onClick={onSignOutDrive}
                            aria-label="Putuskan akun Google"
                            className="inline-flex items-center px-2 py-1 text-[11px] font-medium text-slate-600 bg-slate-50 border border-slate-200 hover:bg-slate-100 rounded-lg"
                          >
                            <LogOut className="w-3 h-3" />
                          </button>
                        </div>
                      </div>
                    ) : (
                      <button
                        type="button"
                        disabled={isSigningInDrive}
                        onClick={() => onSignInDrive()}
                        className="w-full px-3 py-2 text-[11px] font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-xl transition-colors disabled:opacity-60"
                      >
                        {isSigningInDrive
                          ? 'Membuka Login Google...'
                          : 'Masuk dengan Akun Google Anda (Opsional)'}
                      </button>
                    )}
                  </div>
                ) : driveHasToken && driveUserEmail ? (
                  <div className="space-y-2 pt-2 border-t border-mqc-200/70">
                    <div className="flex items-center justify-between gap-2">
                      <div className="text-xs text-slate-700 truncate">
                        Terhubung: <strong className="text-mqc-900">{driveUserEmail}</strong>
                      </div>
                      <button
                        type="button"
                        onClick={onSignOutDrive}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-medium text-slate-600 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg whitespace-nowrap shrink-0"
                      >
                        <LogOut className="w-3 h-3" />
                        Putuskan
                      </button>
                    </div>
                    {!isCurrentGoogleEmailAllowed && (
                      <div className="p-2.5 bg-amber-50 border border-amber-300 rounded-xl space-y-2 text-[11px] text-amber-950">
                        <div className="flex items-start gap-1.5 font-semibold">
                          <AlertTriangle className="w-3.5 h-3.5 text-amber-700 shrink-0 mt-0.5" />
                          <span>
                            Akun <strong>{driveUserEmail}</strong> tidak terdaftar untuk unggah
                            Drive Regional <strong>{selectedRegional?.code}</strong>. Gunakan akun{' '}
                            <strong>{activeRegionalGoogleEmail}</strong>.
                          </span>
                        </div>
                        <button
                          type="button"
                          disabled={isSigningInDrive}
                          onClick={() => onSignInDrive(primaryRegionalGoogleEmail)}
                          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-[11px] font-semibold text-white bg-amber-700 hover:bg-amber-800 rounded-lg disabled:opacity-60"
                        >
                          Ganti ke Akun Regional
                        </button>
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="pt-1.5 space-y-2">
                    <p className="text-[11px] text-slate-600 leading-relaxed">
                      Masuk dengan akun Google Anda untuk membuat folder arsip otomatis &amp;
                      mengunggah lampiran ke Google Drive MQC.
                    </p>
                    <GoogleSignInButton
                      onClick={() => onSignInDrive()}
                      loading={isSigningInDrive}
                      label="Masuk dengan Akun Google"
                      className="w-full"
                    />
                  </div>
                )}

                {oauthAccessBlocked && (
                  <div className="p-3 bg-amber-50 border border-amber-300/90 rounded-xl space-y-2 text-[11px] text-amber-950">
                    <div className="flex items-start gap-1.5 font-bold text-amber-900">
                      <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5 text-amber-700" />
                      <span>Login Google Diblokir (Error 403: access_denied)</span>
                    </div>
                    <p className="text-slate-700 leading-relaxed">
                      Project OAuth masih dalam mode <strong>Testing</strong> sehingga akun Google
                      regional belum diizinkan masuk. Ada <strong>2 cara perbaikan cepat</strong>: (1)
                      klik <strong>Publish App</strong> atau tambahkan email regional di{' '}
                      <strong>Test Users</strong> pada Google Cloud Audience, atau (2) aktifkan{' '}
                      <strong>Apps Script Web App</strong> agar regional bisa langsung unggah
                      KTP/KK/PDF tanpa login Google.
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
                      {onOpenSheetsModal && (
                        <button
                          type="button"
                          onClick={onOpenSheetsModal}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 font-semibold text-mqc-900 bg-white border border-mqc-300 hover:bg-mqc-50 rounded-lg"
                        >
                          Aktifkan Upload Tanpa Login (Apps Script)
                        </button>
                      )}
                    </div>
                  </div>
                )}
              </div>

              {/* 3 Document Attachment Slots: KTP, KK, NIK/SIM/PASSPORT (WNA) */}
              <div className="space-y-2">
                {(
                  [
                    {
                      key: 'ktp' as const,
                      label: 'Scan / Foto KTP',
                      hint: 'PDF, JPG, atau PNG',
                      ref: ktpInputRef,
                      file: attachments.ktp,
                    },
                    {
                      key: 'kk' as const,
                      label: 'Scan / Foto KK (Kartu Keluarga)',
                      hint: 'PDF, JPG, atau PNG',
                      ref: kkInputRef,
                      file: attachments.kk,
                    },
                    {
                      key: 'identityDoc' as const,
                      label: 'NIK / SIM / PASSPORT (WNA)',
                      hint: 'Dokumen identitas pendukung / Paspor WNA',
                      ref: idDocInputRef,
                      file: attachments.identityDoc,
                    },
                  ]
                ).map((slot) => (
                  <div
                    key={slot.key}
                    className="flex items-center justify-between gap-2 p-2.5 bg-slate-50 border border-slate-200/80 rounded-xl"
                  >
                    <input
                      ref={slot.ref}
                      type="file"
                      accept="image/*,.pdf"
                      onChange={(e) => handleDocFileSelect(slot.key, e)}
                      className="hidden"
                    />
                    <div className="min-w-0 flex items-center gap-2.5">
                      <span
                        className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${
                          slot.file
                            ? 'bg-mqc-100 text-mqc-800'
                            : 'bg-white text-slate-400 border border-slate-200'
                        }`}
                      >
                        <Paperclip className="w-3.5 h-3.5" />
                      </span>
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-slate-800">{slot.label}</div>
                        <div className="text-[11px] text-slate-500 truncate">
                          {slot.file ? slot.file.name : slot.hint}
                        </div>
                      </div>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => slot.ref.current?.click()}
                        className="px-2.5 py-1.5 min-h-[36px] text-xs font-semibold text-mqc-800 bg-white border border-slate-300 hover:bg-mqc-50 rounded-lg whitespace-nowrap"
                      >
                        {slot.file ? 'Ganti' : 'Pilih File'}
                      </button>
                      {slot.file && (
                        <button
                          type="button"
                          aria-label={`Hapus lampiran ${slot.label}`}
                          onClick={() =>
                            onChangeAttachments({ ...attachments, [slot.key]: null })
                          }
                          className="p-1.5 min-h-[36px] min-w-[36px] inline-flex items-center justify-center text-red-700 hover:bg-red-50 rounded-lg"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                ))}

                <div className="flex items-start gap-2.5 p-3 bg-emerald-50/80 border border-emerald-200/90 rounded-xl text-xs text-emerald-950">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                  <span className="leading-relaxed">
                    <strong>PDF Sertifikat Syahadat (210×330 mm)</strong> otomatis dibuat &amp;
                    disimpan ke dalam folder Google Drive saat Anda klik{' '}
                    <strong>SIMPAN DATA</strong>.
                  </span>
                </div>
              </div>
            </div>

            {/* Section 5: Pemeriksa Data AI (Anti Salah Input) */}
            <div className="p-4 bg-gradient-to-br from-mqc-50/90 via-white to-slate-50 border border-mqc-200/90 rounded-2xl space-y-3">
              <div className="flex flex-wrap items-start justify-between gap-2.5">
                <div className="flex items-start gap-2.5 min-w-0">
                  <span className="w-8 h-8 rounded-xl bg-mqc-600 text-white flex items-center justify-center shrink-0 mt-0.5">
                    <Sparkles className="w-4 h-4" />
                  </span>
                  <div className="min-w-0">
                    <h3 className="text-xs sm:text-sm font-bold text-slate-900">
                      Pemeriksa Data AI (Anti Salah Input)
                    </h3>
                    <p className="text-[11px] text-slate-600 leading-relaxed mt-0.5">
                      Cek otomatis panjang NIK &amp; kecocokan tanggal lahir di NIK, tanggal
                      syahadat vs tanggal lahir, duplikasi, hingga konsistensi nomor sertifikat.
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  disabled={isRunningAiCheck}
                  onClick={() => void handleRunAiValidation()}
                  className="w-full sm:w-auto inline-flex items-center justify-center gap-1.5 px-3.5 py-2 min-h-[40px] text-xs font-semibold text-white bg-mqc-700 hover:bg-mqc-800 rounded-xl transition-colors whitespace-nowrap disabled:opacity-60"
                >
                  {isRunningAiCheck ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <ShieldCheck className="w-3.5 h-3.5" />
                  )}
                  {isRunningAiCheck
                    ? 'Memeriksa Data...'
                    : aiResult
                      ? 'Periksa Ulang AI'
                      : 'Periksa Data dengan AI'}
                </button>
              </div>

              {aiError && (
                <div
                  role="alert"
                  className="px-3 py-2.5 text-xs font-medium text-rose-800 bg-rose-50 border border-rose-200 rounded-xl flex items-start gap-2"
                >
                  <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                  <span>{aiError}</span>
                </div>
              )}

              {aiResult && (
                <div className="space-y-2.5 pt-1">
                  {/* Overall Status Banner */}
                  <div
                    className={`p-3 rounded-xl border flex items-start gap-2.5 ${
                      aiResult.overallStatus === 'valid'
                        ? 'bg-emerald-50/90 border-emerald-200 text-emerald-950'
                        : aiResult.overallStatus === 'error'
                          ? 'bg-rose-50/90 border-rose-200 text-rose-950'
                          : 'bg-amber-50/90 border-amber-200 text-amber-950'
                    }`}
                  >
                    {aiResult.overallStatus === 'valid' ? (
                      <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                    ) : aiResult.overallStatus === 'error' ? (
                      <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                    ) : (
                      <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                    )}
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-xs font-bold">
                          {aiResult.overallStatus === 'valid'
                            ? 'Data Konsisten & Siap Dicetak'
                            : aiResult.overallStatus === 'error'
                              ? `Ditemukan Kesalahan Input (${aiResult.issues.length} catatan)`
                              : `Perlu Pemeriksaan Tambahan (${aiResult.issues.length} catatan)`}
                        </span>
                        {isAiResultStale && (
                          <span className="text-[10px] font-semibold px-2 py-0.5 bg-white/80 border border-current/20 rounded-md">
                            Form diubah · Klik Periksa Ulang
                          </span>
                        )}
                      </div>
                      <p className="text-[11px] leading-relaxed opacity-90">{aiResult.summary}</p>
                    </div>
                  </div>

                  {/* Detailed Issues List */}
                  {aiResult.issues.length > 0 && (
                    <div className="space-y-2">
                      {aiResult.issues.map((issue, idx) => (
                        <div
                          key={`${issue.field}-${idx}-${issue.title}`}
                          className={`p-3 rounded-xl border bg-white space-y-1.5 ${
                            issue.severity === 'error'
                              ? 'border-rose-200/90'
                              : issue.severity === 'warning'
                                ? 'border-amber-200/90'
                                : 'border-slate-200'
                          }`}
                        >
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span
                              className={`inline-flex items-center gap-1 px-2 py-0.5 text-[10px] font-bold uppercase rounded-md ${
                                issue.severity === 'error'
                                  ? 'bg-rose-100 text-rose-800'
                                  : issue.severity === 'warning'
                                    ? 'bg-amber-100 text-amber-900'
                                    : 'bg-slate-100 text-slate-700'
                              }`}
                            >
                              {issue.severity === 'error' ? (
                                <AlertCircle className="w-3 h-3" />
                              ) : issue.severity === 'warning' ? (
                                <AlertTriangle className="w-3 h-3" />
                              ) : (
                                <Info className="w-3 h-3" />
                              )}
                              {issue.severity === 'error'
                                ? 'Kesalahan'
                                : issue.severity === 'warning'
                                  ? 'Peringatan'
                                  : 'Saran'}
                            </span>
                            <span className="px-2 py-0.5 text-[10px] font-semibold bg-mqc-50 text-mqc-800 border border-mqc-200/80 rounded-md">
                              {FIELD_LABELS_ID[issue.field] ?? issue.field}
                            </span>
                            <span className="text-xs font-bold text-slate-900">{issue.title}</span>
                          </div>
                          <p className="text-[11px] text-slate-700 leading-relaxed">
                            {issue.detail}
                          </p>
                          <p className="text-[11px] text-slate-500 leading-relaxed">
                            <strong className="text-slate-700">Saran:</strong> {issue.suggestion}
                          </p>
                          {canApplyAiSuggestion(issue) && issue.suggestedValue && (
                            <div className="pt-1 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100">
                              <span className="text-[11px] font-mono text-mqc-800 truncate">
                                Nilai disarankan: <strong>{issue.suggestedValue}</strong>
                              </span>
                              <button
                                type="button"
                                onClick={() => handleApplyAiFix(issue)}
                                className="inline-flex items-center gap-1 px-2.5 py-1 min-h-[30px] text-[11px] font-semibold text-mqc-900 bg-mqc-100 hover:bg-mqc-200 rounded-lg transition-colors whitespace-nowrap shrink-0"
                              >
                                <Wand2 className="w-3 h-3" />
                                Terapkan Perbaikan
                              </button>
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Unified Primary Action: SIMPAN DATA (Data Masuk Dulu -> Baru Download PDF) */}
            <div className="pt-3 border-t border-slate-200 space-y-3">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={isUploadingDrive || isGeneratingPdf}
                  onClick={handleClickDriveUpload}
                  className="flex-1 min-h-[48px] inline-flex items-center justify-center gap-2 px-4 py-3 text-sm font-bold text-white bg-mqc-600 hover:bg-mqc-700 rounded-xl shadow-xs transition-colors disabled:opacity-60"
                >
                  {isUploadingDrive ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <CloudUpload className="w-4 h-4" />
                  )}
                  {isUploadingDrive
                    ? 'Menyimpan Data & Upload PDF...'
                    : editingCertId
                      ? `PERBARUI & SIMPAN DATA (${attachedCount} File)`
                      : `SIMPAN DATA (${attachedCount} File)`}
                </button>
                <button
                  type="button"
                  disabled={isUploadingDrive}
                  onClick={onResetForm}
                  title="Reset formulir"
                  aria-label="Reset formulir"
                  className="min-h-[48px] min-w-[48px] inline-flex items-center justify-center text-slate-600 hover:text-slate-900 bg-slate-100 hover:bg-slate-200/80 rounded-xl transition-colors disabled:opacity-50"
                >
                  <RotateCcw className="w-4 h-4" />
                </button>
              </div>

              <p className="text-[11px] text-slate-500 leading-relaxed">
                1 tombol otomatis: buat folder Google Drive + unggah PDF Sertifikat → masuk ke
                Spreadsheet → konfirmasi Japri WA Admin MQC (link PDF tersemat).
              </p>

              {/* Unlocked Post-Save Bar vs Pre-Save Lock Hint */}
              {canDownloadCurrentCert ? (
                <div className="p-3.5 bg-emerald-50 border border-emerald-200 rounded-2xl space-y-2.5">
                  <div className="flex items-center gap-2 text-xs font-bold text-emerald-900">
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                    <span>Data Sudah Tersimpan — Sertifikat Siap Diunduh</span>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={isGeneratingPdf}
                      onClick={onDownloadCurrentPdf}
                      className="flex-1 sm:flex-none min-h-[42px] inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-xl transition-colors whitespace-nowrap disabled:opacity-60"
                    >
                      {isGeneratingPdf ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : (
                        <Download className="w-4 h-4" />
                      )}
                      {isGeneratingPdf ? 'Menyiapkan PDF...' : 'Download PDF Sertifikat'}
                    </button>
                    <button
                      type="button"
                      onClick={onPrintOnly}
                      className="min-h-[42px] inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-xl transition-colors whitespace-nowrap"
                    >
                      <Printer className="w-3.5 h-3.5" />
                      Print
                    </button>
                    {savedDriveFolderUrl && (
                      <a
                        href={savedDriveFolderUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="min-h-[42px] inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-mqc-900 bg-white border border-emerald-300 hover:bg-emerald-100/70 rounded-xl transition-colors whitespace-nowrap"
                      >
                        <FolderOpen className="w-3.5 h-3.5" />
                        Buka Drive
                        <ExternalLink className="w-3 h-3" />
                      </a>
                    )}
                    <button
                      type="button"
                      onClick={handleClickWhatsAppNotif}
                      className="min-h-[42px] inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-mqc-900 bg-white border border-emerald-300 hover:bg-emerald-100/70 rounded-xl transition-colors whitespace-nowrap"
                    >
                      <MessageCircle className="w-3.5 h-3.5 text-mqc-700" />
                      WA Admin
                    </button>
                    <button
                      type="button"
                      onClick={onResetForm}
                      className="min-h-[42px] inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-xl transition-colors whitespace-nowrap"
                    >
                      <FilePlus2 className="w-3.5 h-3.5" />
                      Input Baru
                    </button>
                  </div>
                </div>
              ) : (
                <div className="flex items-center gap-2 px-3 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-[11px] text-slate-600">
                  <Lock className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                  <span>
                    Tombol <strong>Download PDF</strong> &amp; <strong>Print</strong> terbuka
                    otomatis setelah Anda klik <strong>SIMPAN DATA</strong> agar data masuk ke
                    Drive &amp; Spreadsheet terlebih dahulu.
                  </span>
                </div>
              )}
            </div>
          </div>
        </section>

        {/* Right Pane: Live 210x330mm Certificate Preview */}
        <section
          className={`flex-1 min-w-0 w-full flex-col ${
            mobilePane === 'preview' ? 'flex' : 'hidden lg:flex'
          }`}
        >
          {/* Preview Toolbar */}
          <div className="no-print flex flex-wrap items-center justify-between gap-2.5 px-4 py-3 mb-4 bg-white border border-slate-200/80 rounded-2xl shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
            <div className="flex items-center gap-2 text-xs sm:text-sm font-semibold text-slate-800">
              <FileText className="w-4 h-4 text-mqc-700 shrink-0" />
              <span>Pratinjau Sertifikat</span>
              <span className="hidden sm:inline text-xs font-normal text-slate-500 tabular-nums">
                · 210 × 330 mm (F4 · Anteb)
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <div className="flex items-center gap-1 p-0.5 bg-slate-100 rounded-xl">
                <button
                  type="button"
                  onClick={() => setZoomMode('fit')}
                  className={`px-2.5 py-1.5 min-h-[36px] text-xs font-medium rounded-lg transition-colors whitespace-nowrap ${
                    zoomMode === 'fit'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Fit ({Math.round(fitScale * 100)}%)
                </button>
                <button
                  type="button"
                  onClick={() => setZoomMode('actual')}
                  className={`px-2.5 py-1.5 min-h-[36px] text-xs font-medium rounded-lg transition-colors whitespace-nowrap ${
                    zoomMode === 'actual'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  100%
                </button>
              </div>
              <button
                type="button"
                disabled={isGeneratingPdf}
                onClick={onDownloadCurrentPdf}
                title={
                  canDownloadCurrentCert
                    ? 'Unduh PDF Sertifikat (210×330 mm)'
                    : 'Klik SIMPAN DATA terlebih dahulu agar data masuk ke Drive & Spreadsheet'
                }
                className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 min-h-[38px] text-xs font-semibold rounded-xl transition-colors whitespace-nowrap disabled:opacity-60 ${
                  canDownloadCurrentCert
                    ? 'text-white bg-mqc-600 hover:bg-mqc-700'
                    : 'text-slate-500 bg-slate-100 hover:bg-slate-200/80 border border-slate-200'
                }`}
              >
                {isGeneratingPdf ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : canDownloadCurrentCert ? (
                  <Download className="w-3.5 h-3.5" />
                ) : (
                  <Lock className="w-3.5 h-3.5" />
                )}
                {canDownloadCurrentCert ? 'Download PDF' : 'Simpan Dulu'}
              </button>
              <button
                type="button"
                onClick={onPrintOnly}
                title={
                  canDownloadCurrentCert
                    ? 'Cetak Sertifikat'
                    : 'Klik SIMPAN DATA terlebih dahulu sebelum mencetak'
                }
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[38px] text-xs font-medium rounded-xl transition-colors whitespace-nowrap ${
                  canDownloadCurrentCert
                    ? 'text-slate-700 bg-white border border-slate-300 hover:bg-slate-50'
                    : 'text-slate-400 bg-slate-50 border border-slate-200'
                }`}
              >
                {canDownloadCurrentCert ? (
                  <Printer className="w-3.5 h-3.5" />
                ) : (
                  <Lock className="w-3.5 h-3.5" />
                )}
                Print
              </button>
            </div>
          </div>

          {/* Scaled 210x330mm Certificate Canvas */}
          <div
            ref={previewContainerRef}
            className="print-only-container w-full overflow-x-auto bg-mqc-100/50 border border-mqc-200/70 rounded-2xl p-3 sm:p-4 flex justify-center"
          >
            <div
              className="print-only-container"
              style={{
                width: `${CERT_WIDTH_PX * activeScale}px`,
                height: `${CERT_HEIGHT_PX * activeScale}px`,
              }}
            >
              <div
                className="print-only-container origin-top-left"
                style={{
                  width: `${CERT_WIDTH_PX}px`,
                  height: `${CERT_HEIGHT_PX}px`,
                  transform: `scale(${activeScale})`,
                }}
              >
                <CertificatePreview
                  data={formData}
                  registrationNumber={effectiveRegNumber}
                />
              </div>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
};
