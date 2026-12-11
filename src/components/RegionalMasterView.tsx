import React, { useMemo, useState } from 'react';
import {
  Check,
  Copy,
  Edit3,
  ExternalLink,
  FolderOpen,
  KeyRound,
  Mail,
  MessageCircle,
  Plus,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Table2,
  X,
} from 'lucide-react';
import { INITIAL_GLOBAL_COUNTER } from '../data/seedRegionals';
import {
  GCP_OAUTH_AUDIENCE_URL,
  MQC_DRIVE_PARENT_FOLDER_URL,
  parseAllowedGoogleEmails,
} from '../services/googleDrive';
import type { Regional } from '../types/mqc';
import { formatWhatsAppUrl } from '../utils/certificateUtils';

interface RegionalMasterViewProps {
  regionals: Regional[];
  lastGlobalCounter: number;
  pusatAccessCode: string;
  sheetsConnected: boolean;
  userSheetName: string;
  isSyncingSheets: boolean;
  onPullFromSheets: () => void;
  onRequestSeedUserSheet: () => void;
  onOpenSheetsModal: () => void;
  onUpdateGlobalCounter: (nextValue: number) => void;
  onUpdatePusatAccessCode: (nextCode: string) => void;
  onUpdateRegional: (updated: Regional) => void;
  onAddRegional: (created: Regional) => void;
  onResetToSeed: () => void;
}

export const RegionalMasterView: React.FC<RegionalMasterViewProps> = ({
  regionals,
  lastGlobalCounter,
  pusatAccessCode,
  sheetsConnected,
  userSheetName,
  isSyncingSheets,
  onPullFromSheets,
  onRequestSeedUserSheet,
  onOpenSheetsModal,
  onUpdateGlobalCounter,
  onUpdatePusatAccessCode,
  onUpdateRegional,
  onAddRegional,
  onResetToSeed,
}) => {
  const [editingGlobal, setEditingGlobal] = useState(false);
  const [globalInput, setGlobalInput] = useState(String(lastGlobalCounter));

  const [editingPusatCode, setEditingPusatCode] = useState(false);
  const [pusatCodeInput, setPusatCodeInput] = useState(pusatAccessCode);

  const [editingRegionalCode, setEditingRegionalCode] = useState<string | null>(null);
  const [editRegionalDraft, setEditRegionalDraft] = useState<Regional | null>(null);

  const [showAddModal, setShowAddModal] = useState(false);
  const [addError, setAddError] = useState<string | null>(null);
  const [newRegional, setNewRegional] = useState<Regional>({
    code: '',
    name: '',
    defaultLocation: '',
    lastCounter: 0,
    pic: '',
    wa: '',
    accessCode: '',
    googleEmail: '',
    isActive: true,
  });

  const [showResetConfirm, setShowResetConfirm] = useState(false);
  const [copiedAllEmails, setCopiedAllEmails] = useState(false);

  const regionalGoogleEmailSummary = useMemo(() => {
    const unique = new Set<string>();
    let regionalsWithEmail = 0;
    for (const reg of regionals) {
      const parsed = parseAllowedGoogleEmails(reg.googleEmail);
      if (parsed.length > 0) {
        regionalsWithEmail += 1;
        parsed.forEach((em) => unique.add(em));
      }
    }
    return {
      emails: Array.from(unique),
      regionalsWithEmail,
    };
  }, [regionals]);

  const handleCopyAllRegionalEmails = async () => {
    if (regionalGoogleEmailSummary.emails.length === 0) return;
    const text = regionalGoogleEmailSummary.emails.join(', ');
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
    setCopiedAllEmails(true);
    window.setTimeout(() => setCopiedAllEmails(false), 2500);
  };

  const handleSaveGlobalCounter = () => {
    const parsed = Math.max(0, Math.floor(Number(globalInput) || 0));
    onUpdateGlobalCounter(parsed);
    setEditingGlobal(false);
  };

  const handleSavePusatCode = () => {
    const clean = pusatCodeInput.trim();
    if (!clean) return;
    onUpdatePusatAccessCode(clean);
    setEditingPusatCode(false);
  };

  const startEditRegional = (reg: Regional) => {
    setEditingRegionalCode(reg.code);
    setEditRegionalDraft({
      ...reg,
      accessCode: reg.accessCode || reg.code,
      googleEmail: reg.googleEmail || '',
      isActive: reg.isActive !== false,
    });
  };

  const handleSaveRegionalEdit = () => {
    if (!editRegionalDraft) return;
    onUpdateRegional({
      ...editRegionalDraft,
      lastCounter: Math.max(0, Math.floor(Number(editRegionalDraft.lastCounter) || 0)),
      accessCode: (editRegionalDraft.accessCode || editRegionalDraft.code).trim(),
      googleEmail: (editRegionalDraft.googleEmail || '').trim(),
      isActive: editRegionalDraft.isActive !== false,
    });
    setEditingRegionalCode(null);
    setEditRegionalDraft(null);
  };

  const handleCreateRegional = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanCode = newRegional.code.trim().toUpperCase().replace(/\s+/g, '');
    const cleanName = newRegional.name.trim();
    if (!cleanCode || !cleanName) {
      setAddError('Kode Regional dan Nama Wilayah wajib diisi.');
      return;
    }
    if (regionals.some((r) => r.code === cleanCode)) {
      setAddError(`Kode Regional "${cleanCode}" sudah terdaftar.`);
      return;
    }
    setAddError(null);
    onAddRegional({
      code: cleanCode,
      name: cleanName,
      defaultLocation: newRegional.defaultLocation.trim() || `${cleanName}, Indonesia`,
      lastCounter: Math.max(0, Math.floor(Number(newRegional.lastCounter) || 0)),
      pic: newRegional.pic.trim() || '-',
      wa: newRegional.wa.trim() || '-',
      accessCode: (newRegional.accessCode || cleanCode).trim(),
      googleEmail: (newRegional.googleEmail || '').trim(),
      isActive: true,
    });
    setShowAddModal(false);
    setNewRegional({
      code: '',
      name: '',
      defaultLocation: '',
      lastCounter: 0,
      pic: '',
      wa: '',
      accessCode: '',
      googleEmail: '',
      isActive: true,
    });
  };

  return (
    <div className="space-y-4 sm:space-y-5">
      {/* Global Counter & Portal Access Card */}
      <div className="bg-white border border-slate-200/80 rounded-2xl p-4 sm:p-5 shadow-[0_1px_2px_rgba(15,23,42,0.03)] space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="flex flex-col sm:flex-row sm:items-center gap-5">
            <div className="space-y-1">
              <div className="text-xs font-medium text-slate-500">
                Penghitung Sekuensial Global
              </div>
              <div className="flex flex-wrap items-center gap-2.5">
                {editingGlobal ? (
                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      type="number"
                      min={0}
                      value={globalInput}
                      onChange={(e) => setGlobalInput(e.target.value)}
                      aria-label="Nilai Last Global Counter"
                      className="w-28 px-3 py-2 min-h-[42px] text-base sm:text-sm font-mono tabular-nums bg-white border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-mqc-600/20 focus:border-mqc-600"
                    />
                    <button
                      type="button"
                      onClick={handleSaveGlobalCounter}
                      className="inline-flex items-center gap-1 px-3.5 py-2 min-h-[42px] text-xs font-semibold text-white bg-mqc-600 hover:bg-mqc-700 rounded-xl"
                    >
                      <Check className="w-3.5 h-3.5" />
                      Simpan
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setGlobalInput(String(lastGlobalCounter));
                        setEditingGlobal(false);
                      }}
                      className="inline-flex items-center gap-1 px-3 py-2 min-h-[42px] text-xs font-medium text-slate-600 hover:bg-slate-100 rounded-xl"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ) : (
                  <>
                    <span className="text-2xl sm:text-3xl font-bold text-slate-900 font-mono tabular-nums">
                      {lastGlobalCounter}
                    </span>
                    <span className="text-xs text-slate-500 tabular-nums">
                      · Next:{' '}
                      <strong className="text-mqc-800">#{lastGlobalCounter + 1}</strong>
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setGlobalInput(String(lastGlobalCounter));
                        setEditingGlobal(true);
                      }}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[36px] text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-xl transition-colors"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                      Edit
                    </button>
                  </>
                )}
              </div>
            </div>

            <div className="hidden sm:block w-px h-10 bg-slate-200" />

            <div className="space-y-1">
              <div className="text-xs font-medium text-slate-500">
                Password Admin Pusat (Sheet {userSheetName})
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {editingPusatCode ? (
                  <>
                    <input
                      type="text"
                      value={pusatCodeInput}
                      onChange={(e) => setPusatCodeInput(e.target.value)}
                      aria-label="Password Admin Pusat"
                      className="w-40 px-3 py-1.5 min-h-[38px] text-xs font-mono bg-white border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-mqc-600/20 focus:border-mqc-600"
                    />
                    <button
                      type="button"
                      onClick={handleSavePusatCode}
                      className="inline-flex items-center gap-1 px-3 py-1.5 min-h-[38px] text-xs font-semibold text-white bg-mqc-600 hover:bg-mqc-700 rounded-xl"
                    >
                      <Check className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setPusatCodeInput(pusatAccessCode);
                        setEditingPusatCode(false);
                      }}
                      className="inline-flex items-center px-2 py-1.5 min-h-[38px] text-xs text-slate-600 hover:bg-slate-100 rounded-xl"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </>
                ) : (
                  <>
                    <span className="inline-flex items-center gap-1.5 px-2.5 py-1 bg-mqc-50 border border-mqc-200 text-mqc-900 rounded-lg font-mono text-xs font-semibold">
                      <KeyRound className="w-3 h-3" />
                      {pusatAccessCode}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setPusatCodeInput(pusatAccessCode);
                        setEditingPusatCode(true);
                      }}
                      className="text-xs font-medium text-mqc-700 hover:underline"
                    >
                      Ubah
                    </button>
                  </>
                )}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setShowResetConfirm(true)}
              className="flex-1 sm:flex-none inline-flex items-center justify-center gap-1.5 px-3.5 py-2 min-h-[42px] text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-xl transition-colors whitespace-nowrap"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Reset Master
            </button>
            <button
              type="button"
              onClick={() => setShowAddModal(true)}
              className="flex-1 sm:flex-none inline-flex items-center justify-center gap-1.5 px-4 py-2 min-h-[42px] text-xs font-semibold text-white bg-mqc-600 hover:bg-mqc-700 rounded-xl transition-colors whitespace-nowrap"
            >
              <Plus className="w-4 h-4" />
              Tambah Regional
            </button>
          </div>
        </div>

        {/* Sheet User Sync Bar */}
        <div className="pt-3 border-t border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
          <div className="flex items-center gap-2 text-xs text-slate-600">
            <Table2 className="w-4 h-4 text-mqc-700 shrink-0" />
            <span>
              {sheetsConnected
                ? `Password login per regional disinkronkan dengan tab "${userSheetName}" di Google Sheets.`
                : `Hubungkan Google Sheets untuk mengatur & menyinkronkan password per regional dari tab "${userSheetName}".`}
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {sheetsConnected ? (
              <>
                <button
                  type="button"
                  disabled={isSyncingSheets}
                  onClick={onPullFromSheets}
                  className="inline-flex items-center gap-1.5 px-3 py-2 min-h-[38px] text-xs font-semibold text-mqc-900 bg-mqc-50 border border-mqc-200 hover:bg-mqc-100 rounded-xl transition-colors disabled:opacity-50"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${isSyncingSheets ? 'animate-spin' : ''}`} />
                  Tarik Sheet {userSheetName}
                </button>
                <button
                  type="button"
                  onClick={onRequestSeedUserSheet}
                  className="inline-flex items-center gap-1.5 px-3 py-2 min-h-[38px] text-xs font-semibold text-white bg-mqc-700 hover:bg-mqc-800 rounded-xl transition-colors"
                >
                  <KeyRound className="w-3.5 h-3.5" />
                  Buat / Seed Sheet {userSheetName}
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={onOpenSheetsModal}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[38px] text-xs font-semibold text-mqc-900 bg-mqc-100 hover:bg-mqc-200 rounded-xl transition-colors"
              >
                <Table2 className="w-3.5 h-3.5" />
                Hubungkan Google Sheets
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Per-Regional Google Account Upload Access Panel */}
      <div className="bg-white border border-mqc-200/90 rounded-2xl p-4 sm:p-5 shadow-[0_1px_2px_rgba(15,23,42,0.03)] space-y-3">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex items-start gap-2.5 min-w-0">
            <span className="w-9 h-9 rounded-xl bg-mqc-50 border border-mqc-200 text-mqc-700 flex items-center justify-center shrink-0 mt-0.5">
              <ShieldCheck className="w-4 h-4" />
            </span>
            <div className="min-w-0">
              <h3 className="text-sm font-bold text-slate-900">
                Akses Akun Google Upload Drive (Per Regional)
              </h3>
              <p className="text-xs text-slate-600 leading-relaxed mt-0.5">
                Daftarkan alamat Gmail tiap regional pada tabel di bawah (kolom{' '}
                <strong className="text-slate-800">Email Google Drive</strong>, bisa pisah koma jika
                lebih dari 1 akun). Saat regional klik login Google, sistem otomatis mengarahkan ke
                email resminya dan memverifikasi hak akses unggah berkas KTP/KK/PDF.
              </p>
              <div className="mt-1.5 text-[11px] font-medium text-mqc-800">
                Terdaftar:{' '}
                <strong>
                  {regionalGoogleEmailSummary.regionalsWithEmail} dari {regionals.length} regional
                </strong>{' '}
                ({regionalGoogleEmailSummary.emails.length} alamat email Google unik)
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              disabled={regionalGoogleEmailSummary.emails.length === 0}
              onClick={() => void handleCopyAllRegionalEmails()}
              className="inline-flex items-center gap-1.5 px-3 py-2 min-h-[38px] text-xs font-semibold text-mqc-900 bg-mqc-50 border border-mqc-200 hover:bg-mqc-100 rounded-xl transition-colors disabled:opacity-45"
            >
              {copiedAllEmails ? (
                <Check className="w-3.5 h-3.5 text-mqc-700" />
              ) : (
                <Copy className="w-3.5 h-3.5" />
              )}
              {copiedAllEmails ? 'Email Tersalin' : 'Salin Semua Email Regional'}
            </button>
            <a
              href={GCP_OAUTH_AUDIENCE_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 px-3 py-2 min-h-[38px] text-xs font-semibold text-white bg-amber-700 hover:bg-amber-800 rounded-xl transition-colors"
            >
              OAuth Audience (Publish / Test Users)
              <ExternalLink className="w-3.5 h-3.5" />
            </a>
            <a
              href={MQC_DRIVE_PARENT_FOLDER_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 px-3 py-2 min-h-[38px] text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-xl transition-colors"
            >
              <FolderOpen className="w-3.5 h-3.5" />
              Bagikan Folder Drive (Editor)
              <ExternalLink className="w-3 h-3" />
            </a>
          </div>
        </div>
      </div>

      {/* Mobile Cards View (< md) */}
      <div className="md:hidden space-y-3">
        {regionals.map((reg) => {
          const isEditing = editingRegionalCode === reg.code && editRegionalDraft;
          const waUrl = formatWhatsAppUrl(reg.wa);
          const isActive = reg.isActive !== false;

          return (
            <div
              key={reg.code}
              className="bg-white border border-slate-200/80 rounded-2xl p-4 shadow-[0_1px_2px_rgba(15,23,42,0.03)] space-y-3"
            >
              {isEditing ? (
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="font-mono text-xs font-bold text-mqc-900">{reg.code}</span>
                    <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700">
                      <input
                        type="checkbox"
                        checked={editRegionalDraft.isActive !== false}
                        onChange={(e) =>
                          setEditRegionalDraft({
                            ...editRegionalDraft,
                            isActive: e.target.checked,
                          })
                        }
                        className="w-4 h-4 rounded border-slate-300 text-mqc-600 focus:ring-mqc-600"
                      />
                      Akses Aktif
                    </label>
                  </div>
                  <input
                    type="text"
                    value={editRegionalDraft.name}
                    onChange={(e) =>
                      setEditRegionalDraft({ ...editRegionalDraft, name: e.target.value })
                    }
                    placeholder="Nama Wilayah"
                    className="w-full px-3 py-2 min-h-[42px] text-base bg-white border border-slate-300 rounded-xl"
                  />
                  <input
                    type="text"
                    value={editRegionalDraft.defaultLocation}
                    onChange={(e) =>
                      setEditRegionalDraft({
                        ...editRegionalDraft,
                        defaultLocation: e.target.value,
                      })
                    }
                    placeholder="Default Lokasi Ikrar"
                    className="w-full px-3 py-2 min-h-[42px] text-base bg-white border border-slate-300 rounded-xl"
                  />
                  <div className="grid grid-cols-2 gap-2">
                    <input
                      type="number"
                      min={0}
                      value={editRegionalDraft.lastCounter}
                      onChange={(e) =>
                        setEditRegionalDraft({
                          ...editRegionalDraft,
                          lastCounter: Number(e.target.value),
                        })
                      }
                      placeholder="Counter"
                      className="w-full px-3 py-2 min-h-[42px] text-base font-mono bg-white border border-slate-300 rounded-xl"
                    />
                    <input
                      type="text"
                      value={editRegionalDraft.accessCode || ''}
                      onChange={(e) =>
                        setEditRegionalDraft({
                          ...editRegionalDraft,
                          accessCode: e.target.value,
                        })
                      }
                      placeholder="Password Portal"
                      className="w-full px-3 py-2 min-h-[42px] text-base font-mono bg-white border border-slate-300 rounded-xl"
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <input
                      type="text"
                      value={editRegionalDraft.pic}
                      onChange={(e) =>
                        setEditRegionalDraft({ ...editRegionalDraft, pic: e.target.value })
                      }
                      placeholder="PIC"
                      className="w-full px-3 py-2 min-h-[42px] text-base bg-white border border-slate-300 rounded-xl"
                    />
                    <input
                      type="text"
                      value={editRegionalDraft.wa}
                      onChange={(e) =>
                        setEditRegionalDraft({ ...editRegionalDraft, wa: e.target.value })
                      }
                      placeholder="WhatsApp PIC"
                      className="w-full px-3 py-2 min-h-[42px] text-base font-mono bg-white border border-slate-300 rounded-xl"
                    />
                  </div>
                  <input
                    type="text"
                    value={editRegionalDraft.googleEmail || ''}
                    onChange={(e) =>
                      setEditRegionalDraft({ ...editRegionalDraft, googleEmail: e.target.value })
                    }
                    placeholder="Email Google Upload Drive (mis: regional@gmail.com)"
                    className="w-full px-3 py-2 min-h-[42px] text-base bg-white border border-slate-300 rounded-xl"
                  />
                  <div className="flex gap-2 pt-1">
                    <button
                      type="button"
                      onClick={handleSaveRegionalEdit}
                      className="flex-1 min-h-[44px] inline-flex items-center justify-center gap-1.5 text-xs font-semibold text-white bg-mqc-600 rounded-xl"
                    >
                      <Check className="w-4 h-4" />
                      Simpan
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setEditingRegionalCode(null);
                        setEditRegionalDraft(null);
                      }}
                      className="px-4 min-h-[44px] text-xs font-medium text-slate-700 bg-slate-100 rounded-xl"
                    >
                      Batal
                    </button>
                  </div>
                </div>
              ) : (
                <>
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-mono text-xs font-bold text-mqc-800">{reg.code}</span>
                        <span className="text-[11px] font-mono text-slate-600">
                          Pass: {reg.accessCode || reg.code}
                        </span>
                        {!isActive && (
                          <span className="text-[11px] font-semibold text-red-700">Nonaktif</span>
                        )}
                      </div>
                      <div className="text-sm font-bold text-slate-900 mt-0.5">{reg.name}</div>
                      <div className="text-xs text-slate-500 mt-0.5">
                        PIC: {reg.pic} · WA: <span className="font-mono">{reg.wa}</span>
                      </div>
                      <div className="text-[11px] text-mqc-800 mt-1 flex items-center gap-1 break-all">
                        <Mail className="w-3 h-3 shrink-0" />
                        <span>
                          {reg.googleEmail?.trim()
                            ? reg.googleEmail
                            : 'Belum ada email Google Drive'}
                        </span>
                      </div>
                    </div>
                    <div className="text-right shrink-0">
                      <div className="text-lg font-bold font-mono text-slate-900 tabular-nums">
                        {reg.lastCounter}
                      </div>
                      <div className="text-[11px] text-slate-400 tabular-nums">
                        Next #{reg.lastCounter + 1}
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 pt-1 border-t border-slate-100">
                    {waUrl && (
                      <a
                        href={waUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="flex-1 min-h-[42px] inline-flex items-center justify-center gap-1.5 text-xs font-semibold text-mqc-900 bg-mqc-50 hover:bg-mqc-100 rounded-xl transition-colors"
                      >
                        <MessageCircle className="w-3.5 h-3.5" />
                        Chat WhatsApp
                      </a>
                    )}
                    <button
                      type="button"
                      onClick={() => startEditRegional(reg)}
                      className="flex-1 min-h-[42px] inline-flex items-center justify-center gap-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-xl transition-colors"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                      Edit Data
                    </button>
                  </div>
                </>
              )}
            </div>
          );
        })}
      </div>

      {/* Desktop Table View (md+) */}
      <div className="hidden md:block bg-white border border-slate-200/80 rounded-2xl overflow-hidden shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
        <div className="px-5 py-3 border-b border-slate-200 bg-slate-50/70 flex items-center justify-between text-xs text-slate-600">
          <span>
            Daftar Regional, Koordinator &amp; Password Portal ({regionals.length} Cabang)
          </span>
          <span className="text-slate-500">
            Perubahan password dapat langsung disinkronkan ke sheet {userSheetName}
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 text-xs font-semibold text-slate-600 bg-slate-50/40">
                <th className="py-3 px-4 whitespace-nowrap">No</th>
                <th className="py-3 px-4 whitespace-nowrap">Kode</th>
                <th className="py-3 px-4">Wilayah / Default Lokasi Ikrar</th>
                <th className="py-3 px-4 text-right whitespace-nowrap">Last Counter</th>
                <th className="py-3 px-4 whitespace-nowrap">Password ({userSheetName})</th>
                <th className="py-3 px-4 whitespace-nowrap">Email Google (Drive)</th>
                <th className="py-3 px-4 whitespace-nowrap">Status</th>
                <th className="py-3 px-4 whitespace-nowrap">Koordinator (PIC)</th>
                <th className="py-3 px-4 whitespace-nowrap">WhatsApp PIC</th>
                <th className="py-3 px-4 text-right whitespace-nowrap">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 text-sm">
              {regionals.map((reg, index) => {
                const isEditing = editingRegionalCode === reg.code && editRegionalDraft;
                const waUrl = formatWhatsAppUrl(reg.wa);
                const isActive = reg.isActive !== false;

                return (
                  <tr key={reg.code} className="hover:bg-mqc-50/40 transition-colors">
                    <td className="py-3 px-4 text-xs text-slate-500 tabular-nums">{index + 1}</td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      <span className="font-mono text-xs font-semibold text-mqc-900">
                        {reg.code}
                      </span>
                    </td>
                    <td className="py-3 px-4">
                      {isEditing ? (
                        <div className="space-y-1">
                          <input
                            type="text"
                            value={editRegionalDraft.name}
                            onChange={(e) =>
                              setEditRegionalDraft({ ...editRegionalDraft, name: e.target.value })
                            }
                            className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-lg"
                          />
                          <input
                            type="text"
                            value={editRegionalDraft.defaultLocation}
                            onChange={(e) =>
                              setEditRegionalDraft({
                                ...editRegionalDraft,
                                defaultLocation: e.target.value,
                              })
                            }
                            className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-lg text-slate-600"
                          />
                        </div>
                      ) : (
                        <>
                          <div className="font-semibold text-slate-900">{reg.name}</div>
                          <div className="text-xs text-slate-500">{reg.defaultLocation}</div>
                        </>
                      )}
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap font-mono tabular-nums">
                      {isEditing ? (
                        <input
                          type="number"
                          min={0}
                          value={editRegionalDraft.lastCounter}
                          onChange={(e) =>
                            setEditRegionalDraft({
                              ...editRegionalDraft,
                              lastCounter: Number(e.target.value),
                            })
                          }
                          className="w-20 px-2.5 py-1.5 text-xs text-right bg-white border border-slate-300 rounded-lg font-mono tabular-nums"
                        />
                      ) : (
                        <div>
                          <span className="font-semibold text-slate-900">{reg.lastCounter}</span>
                          <span className="text-xs text-slate-400 ml-1.5">
                            (Next #{reg.lastCounter + 1})
                          </span>
                        </div>
                      )}
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap font-mono text-xs">
                      {isEditing ? (
                        <input
                          type="text"
                          value={editRegionalDraft.accessCode || ''}
                          onChange={(e) =>
                            setEditRegionalDraft({
                              ...editRegionalDraft,
                              accessCode: e.target.value,
                            })
                          }
                          className="w-32 px-2.5 py-1.5 text-xs font-mono bg-white border border-slate-300 rounded-lg"
                        />
                      ) : (
                        <span className="px-2 py-0.5 bg-slate-100 text-slate-700 rounded font-semibold">
                          {reg.accessCode || reg.code}
                        </span>
                      )}
                    </td>
                    <td className="py-3 px-4 text-xs">
                      {isEditing ? (
                        <input
                          type="text"
                          value={editRegionalDraft.googleEmail || ''}
                          onChange={(e) =>
                            setEditRegionalDraft({
                              ...editRegionalDraft,
                              googleEmail: e.target.value,
                            })
                          }
                          placeholder="regional@gmail.com"
                          className="w-48 px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-lg"
                        />
                      ) : reg.googleEmail?.trim() ? (
                        <span className="inline-flex items-center gap-1 text-mqc-900 font-medium break-all max-w-[210px]">
                          <Mail className="w-3 h-3 text-mqc-600 shrink-0" />
                          <span>{reg.googleEmail}</span>
                        </span>
                      ) : (
                        <span className="text-slate-400 italic">Belum diatur</span>
                      )}
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap text-xs">
                      {isEditing ? (
                        <label className="inline-flex items-center gap-1.5 cursor-pointer text-slate-700">
                          <input
                            type="checkbox"
                            checked={editRegionalDraft.isActive !== false}
                            onChange={(e) =>
                              setEditRegionalDraft({
                                ...editRegionalDraft,
                                isActive: e.target.checked,
                              })
                            }
                            className="w-3.5 h-3.5 rounded border-slate-300 text-mqc-600 focus:ring-mqc-600"
                          />
                          {editRegionalDraft.isActive !== false ? 'Aktif' : 'Nonaktif'}
                        </label>
                      ) : (
                        <span
                          className={`font-semibold ${
                            isActive ? 'text-mqc-700' : 'text-red-700'
                          }`}
                        >
                          {isActive ? 'Aktif' : 'Nonaktif'}
                        </span>
                      )}
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      {isEditing ? (
                        <input
                          type="text"
                          value={editRegionalDraft.pic}
                          onChange={(e) =>
                            setEditRegionalDraft({ ...editRegionalDraft, pic: e.target.value })
                          }
                          className="w-32 px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-lg"
                        />
                      ) : (
                        <span className="text-slate-800">{reg.pic}</span>
                      )}
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      {isEditing ? (
                        <input
                          type="text"
                          value={editRegionalDraft.wa}
                          onChange={(e) =>
                            setEditRegionalDraft({ ...editRegionalDraft, wa: e.target.value })
                          }
                          className="w-32 px-2.5 py-1.5 text-xs font-mono bg-white border border-slate-300 rounded-lg"
                        />
                      ) : (
                        <div className="inline-flex items-center gap-2">
                          <span className="text-xs font-mono tabular-nums text-slate-700">
                            {reg.wa}
                          </span>
                          {waUrl && (
                            <a
                              href={waUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-mqc-900 bg-mqc-50 hover:bg-mqc-100 rounded-lg transition-colors whitespace-nowrap"
                            >
                              <MessageCircle className="w-3 h-3" />
                              Chat WA
                            </a>
                          )}
                        </div>
                      )}
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      {isEditing ? (
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={handleSaveRegionalEdit}
                            className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-white bg-mqc-600 hover:bg-mqc-700 rounded-lg"
                          >
                            <Check className="w-3.5 h-3.5" />
                            Simpan
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setEditingRegionalCode(null);
                              setEditRegionalDraft(null);
                            }}
                            className="inline-flex items-center px-2 py-1.5 text-xs text-slate-600 hover:bg-slate-100 rounded-lg"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => startEditRegional(reg)}
                          className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors"
                        >
                          <Edit3 className="w-3 h-3" />
                          Edit
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Add Regional Modal */}
      {showAddModal && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/40 p-0 sm:p-4"
        >
          <form
            onSubmit={handleCreateRegional}
            className="w-full sm:max-w-md bg-white border border-slate-200 rounded-t-3xl sm:rounded-2xl p-5 shadow-xl space-y-4"
          >
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <h3 className="text-base font-bold text-slate-900">Tambah Regional Baru</h3>
              <button
                type="button"
                onClick={() => setShowAddModal(false)}
                className="min-h-[40px] min-w-[40px] flex items-center justify-center text-slate-500 hover:text-slate-900 rounded-xl"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {addError && (
              <div className="px-3 py-2 text-xs text-red-800 bg-red-50 border border-red-200 rounded-xl">
                {addError}
              </div>
            )}

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Kode Regional *
                </label>
                <input
                  type="text"
                  required
                  value={newRegional.code}
                  onChange={(e) =>
                    setNewRegional({ ...newRegional, code: e.target.value.toUpperCase() })
                  }
                  placeholder="Contoh: SBY"
                  className="w-full px-3 py-2.5 min-h-[44px] text-base sm:text-sm font-mono uppercase border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-mqc-600/20 focus:border-mqc-600"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Last Counter Awal
                </label>
                <input
                  type="number"
                  min={0}
                  value={newRegional.lastCounter}
                  onChange={(e) =>
                    setNewRegional({ ...newRegional, lastCounter: Number(e.target.value) })
                  }
                  className="w-full px-3 py-2.5 min-h-[44px] text-base sm:text-sm font-mono tabular-nums border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-mqc-600/20 focus:border-mqc-600"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Nama Wilayah *
              </label>
              <input
                type="text"
                required
                value={newRegional.name}
                onChange={(e) => setNewRegional({ ...newRegional, name: e.target.value })}
                placeholder="Contoh: Surabaya"
                className="w-full px-3 py-2.5 min-h-[44px] text-base sm:text-sm border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-mqc-600/20 focus:border-mqc-600"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Default Lokasi Ikrar
                </label>
                <input
                  type="text"
                  value={newRegional.defaultLocation}
                  onChange={(e) =>
                    setNewRegional({ ...newRegional, defaultLocation: e.target.value })
                  }
                  placeholder="Surabaya, Indonesia"
                  className="w-full px-3 py-2.5 min-h-[44px] text-base sm:text-sm border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-mqc-600/20 focus:border-mqc-600"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Password Portal
                </label>
                <input
                  type="text"
                  value={newRegional.accessCode || ''}
                  onChange={(e) =>
                    setNewRegional({ ...newRegional, accessCode: e.target.value })
                  }
                  placeholder="Default: Kode Regional"
                  className="w-full px-3 py-2.5 min-h-[44px] text-base sm:text-sm font-mono border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-mqc-600/20 focus:border-mqc-600"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Koordinator (PIC)
                </label>
                <input
                  type="text"
                  value={newRegional.pic}
                  onChange={(e) => setNewRegional({ ...newRegional, pic: e.target.value })}
                  placeholder="Ust. Ahmad"
                  className="w-full px-3 py-2.5 min-h-[44px] text-base sm:text-sm border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-mqc-600/20 focus:border-mqc-600"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  WhatsApp PIC
                </label>
                <input
                  type="text"
                  value={newRegional.wa}
                  onChange={(e) => setNewRegional({ ...newRegional, wa: e.target.value })}
                  placeholder="0812-xxxx-xxxx"
                  className="w-full px-3 py-2.5 min-h-[44px] text-base sm:text-sm font-mono border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-mqc-600/20 focus:border-mqc-600"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Email Google Akses Upload Drive (Opsional)
              </label>
              <input
                type="text"
                value={newRegional.googleEmail || ''}
                onChange={(e) => setNewRegional({ ...newRegional, googleEmail: e.target.value })}
                placeholder="contoh: regional.jambi@gmail.com (pisah koma jika lebih dari 1)"
                className="w-full px-3 py-2.5 min-h-[44px] text-base sm:text-sm border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-mqc-600/20 focus:border-mqc-600"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-slate-200">
              <button
                type="button"
                onClick={() => setShowAddModal(false)}
                className="px-4 py-2.5 min-h-[44px] text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-xl"
              >
                Batal
              </button>
              <button
                type="submit"
                className="px-5 py-2.5 min-h-[44px] text-xs font-semibold text-white bg-mqc-600 hover:bg-mqc-700 rounded-xl"
              >
                Simpan Regional
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Reset Seed Confirmation Modal */}
      {showResetConfirm && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/40 p-4"
        >
          <div className="w-full max-w-md bg-white border border-slate-200 rounded-2xl p-5 shadow-xl space-y-4">
            <div>
              <h3 className="text-base font-bold text-slate-900">
                Kembalikan Master Regional &amp; Counter Awal?
              </h3>
              <p className="mt-1 text-sm text-slate-600">
                Tindakan ini akan mengembalikan 22 Regional MQC dan Global Counter ke nilai awal (
                {INITIAL_GLOBAL_COUNTER}). Database Mualaf tidak akan dihapus.
              </p>
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowResetConfirm(false)}
                className="px-4 py-2.5 min-h-[44px] text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-xl"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={() => {
                  onResetToSeed();
                  setShowResetConfirm(false);
                }}
                className="px-4 py-2.5 min-h-[44px] text-xs font-semibold text-white bg-amber-700 hover:bg-amber-800 rounded-xl"
              >
                Reset Master
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
