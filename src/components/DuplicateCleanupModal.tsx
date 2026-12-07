import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  CopyCheck,
  Edit3,
  FolderOpen,
  Sparkles,
  Table2,
  Trash2,
  X,
} from 'lucide-react';
import type { CertificateRecord } from '../types/mqc';
import {
  DUPLICATE_REASON_LABELS,
  mergeDuplicateRecords,
  scoreCertificateCompleteness,
  type DuplicateGroup,
  type DuplicateReason,
} from '../utils/duplicateDetection';

export interface DuplicateResolvePayload {
  updatedRecords: CertificateRecord[];
  deleteIds: string[];
  deletedRecords: CertificateRecord[];
  alsoDeleteInSheets: boolean;
}

interface DuplicateCleanupModalProps {
  groups: DuplicateGroup[];
  focusedGroupId?: string | null;
  sheetsSupportsDelete: boolean;
  onEditCertificate: (cert: CertificateRecord) => void;
  onResolveDuplicates: (payload: DuplicateResolvePayload) => void;
  onClose: () => void;
}

export const DuplicateCleanupModal: React.FC<DuplicateCleanupModalProps> = ({
  groups,
  focusedGroupId,
  sheetsSupportsDelete,
  onEditCertificate,
  onResolveDuplicates,
  onClose,
}) => {
  const [reasonFilter, setReasonFilter] = useState<'ALL' | DuplicateReason>('ALL');
  const [alsoDeleteInSheets, setAlsoDeleteInSheets] = useState<boolean>(sheetsSupportsDelete);
  const [selectedKeepMap, setSelectedKeepMap] = useState<Record<string, string>>(() => {
    const initial: Record<string, string> = {};
    for (const g of groups) {
      initial[g.groupId] = g.recommendedKeepId;
    }
    return initial;
  });

  // Keep selections synced whenever groups update after single-group cleanup
  useEffect(() => {
    setSelectedKeepMap((prev) => {
      const next: Record<string, string> = { ...prev };
      for (const g of groups) {
        const current = next[g.groupId];
        if (!current || !g.records.some((r) => r.id === current)) {
          next[g.groupId] = g.recommendedKeepId;
        }
      }
      return next;
    });
  }, [groups]);

  const orderedGroups = useMemo(() => {
    const filtered =
      reasonFilter === 'ALL'
        ? groups
        : groups.filter((g) => g.reasons.includes(reasonFilter));

    if (!focusedGroupId) return filtered;
    const focused = filtered.find((g) => g.groupId === focusedGroupId);
    if (!focused) return filtered;
    return [focused, ...filtered.filter((g) => g.groupId !== focusedGroupId)];
  }, [groups, reasonFilter, focusedGroupId]);

  const totalRemovableVisible = useMemo(
    () => orderedGroups.reduce((acc, g) => acc + Math.max(0, g.records.length - 1), 0),
    [orderedGroups]
  );

  const hasSheetRemovables = useMemo(() => {
    return orderedGroups.some((g) => {
      const keepId = selectedKeepMap[g.groupId] || g.recommendedKeepId;
      return g.records.some((r) => r.id !== keepId && r.source === 'sheet');
    });
  }, [orderedGroups, selectedKeepMap]);

  const handleResolveSingleGroup = (group: DuplicateGroup) => {
    const keepId = selectedKeepMap[group.groupId] || group.recommendedKeepId;
    const kept = group.records.find((r) => r.id === keepId) ?? group.records[0];
    const discarded = group.records.filter((r) => r.id !== kept.id);
    if (discarded.length === 0) return;

    const merged = mergeDuplicateRecords(kept, discarded);
    onResolveDuplicates({
      updatedRecords: [merged],
      deleteIds: discarded.map((r) => r.id),
      deletedRecords: discarded,
      alsoDeleteInSheets: sheetsSupportsDelete && alsoDeleteInSheets,
    });
  };

  const handleDeleteSingleRecord = (cert: CertificateRecord) => {
    onResolveDuplicates({
      updatedRecords: [],
      deleteIds: [cert.id],
      deletedRecords: [cert],
      alsoDeleteInSheets: sheetsSupportsDelete && alsoDeleteInSheets,
    });
  };

  const handleResolveAllVisible = () => {
    const updatedRecords: CertificateRecord[] = [];
    const deleteIds: string[] = [];
    const deletedRecords: CertificateRecord[] = [];

    for (const group of orderedGroups) {
      const keepId = selectedKeepMap[group.groupId] || group.recommendedKeepId;
      const kept = group.records.find((r) => r.id === keepId) ?? group.records[0];
      const discarded = group.records.filter((r) => r.id !== kept.id);
      if (discarded.length === 0) continue;

      updatedRecords.push(mergeDuplicateRecords(kept, discarded));
      for (const d of discarded) {
        deleteIds.push(d.id);
        deletedRecords.push(d);
      }
    }

    if (deleteIds.length === 0) return;

    onResolveDuplicates({
      updatedRecords,
      deleteIds,
      deletedRecords,
      alsoDeleteInSheets: sheetsSupportsDelete && alsoDeleteInSheets,
    });
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      className="no-print fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/50 backdrop-blur-[2px] p-0 sm:p-4"
    >
      <div className="w-full sm:max-w-4xl bg-white border border-slate-200 rounded-t-3xl sm:rounded-2xl shadow-xl max-h-[92vh] flex flex-col overflow-hidden">
        {/* Header */}
        <div className="flex items-start justify-between gap-3 px-5 py-4 border-b border-slate-200 bg-white">
          <div className="flex items-start gap-3 min-w-0">
            <span className="w-10 h-10 rounded-xl bg-rose-50 text-rose-700 flex items-center justify-center shrink-0 mt-0.5">
              <AlertTriangle className="w-5 h-5" />
            </span>
            <div className="min-w-0">
              <h3 className="text-base font-bold text-slate-900">
                Perbaiki &amp; Hapus Data Ganda
              </h3>
              <p className="text-xs text-slate-600 mt-0.5 leading-relaxed">
                Pilih 1 data utama yang ingin dipertahankan pada setiap kelompok. Data pendukung
                (link Drive, pas foto, NIK, gender) yang kosong akan otomatis digabungkan agar
                tidak ada informasi hilang.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup dialog data ganda"
            className="min-h-[40px] min-w-[40px] flex items-center justify-center text-slate-500 hover:text-slate-900 rounded-xl hover:bg-slate-100 shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Filter Bar */}
        {groups.length > 0 && (
          <div className="px-5 py-3 border-b border-slate-200 bg-slate-50/80 flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  { id: 'ALL', label: `Semua (${groups.length})` },
                  {
                    id: 'reg_number',
                    label: `No. Registrasi (${groups.filter((g) => g.reasons.includes('reg_number')).length})`,
                  },
                  {
                    id: 'id_number',
                    label: `NIK / ID (${groups.filter((g) => g.reasons.includes('id_number')).length})`,
                  },
                  {
                    id: 'name_ikrar',
                    label: `Nama & Tgl Ikrar (${groups.filter((g) => g.reasons.includes('name_ikrar')).length})`,
                  },
                ] as { id: 'ALL' | DuplicateReason; label: string }[]
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setReasonFilter(tab.id)}
                  className={`px-3 py-1.5 min-h-[34px] rounded-xl font-semibold transition-colors whitespace-nowrap ${
                    reasonFilter === tab.id
                      ? 'bg-mqc-600 text-white'
                      : 'bg-white text-slate-700 border border-slate-300 hover:bg-slate-100'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
            <span className="text-slate-600 tabular-nums">
              Baris ganda siap dibersihkan:{' '}
              <strong className="text-rose-700">{totalRemovableVisible}</strong>
            </span>
          </div>
        )}

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4 bg-[#F7F9F6]">
          {groups.length === 0 ? (
            <div className="bg-white border border-mqc-200 rounded-2xl p-8 text-center space-y-2">
              <CheckCircle2 className="w-10 h-10 text-mqc-600 mx-auto" />
              <h4 className="text-base font-bold text-slate-900">
                Database Bersih — Tidak Ada Data Ganda
              </h4>
              <p className="text-xs text-slate-600">
                Seluruh nomor registrasi, NIK/Passport, dan kombinasi nama + tanggal ikrar sudah
                unik.
              </p>
            </div>
          ) : orderedGroups.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-2xl p-6 text-center text-xs text-slate-600">
              Tidak ada kelompok duplikat untuk kategori filter ini.
            </div>
          ) : (
            orderedGroups.map((group, groupIdx) => {
              const keepId = selectedKeepMap[group.groupId] || group.recommendedKeepId;
              const isFocused = focusedGroupId === group.groupId;

              return (
                <div
                  key={group.groupId}
                  className={`bg-white border rounded-2xl overflow-hidden shadow-[0_1px_2px_rgba(15,23,42,0.03)] ${
                    isFocused ? 'border-rose-400 ring-2 ring-rose-100' : 'border-slate-200'
                  }`}
                >
                  {/* Group Header */}
                  <div className="px-4 py-3 bg-rose-50/70 border-b border-rose-200/70 flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span className="font-bold text-rose-900">
                        Kelompok #{groupIdx + 1} · {group.records.length} baris
                      </span>
                      {group.reasons.map((reason) => (
                        <span
                          key={reason}
                          className="px-2 py-0.5 text-[11px] font-semibold text-rose-800 bg-white border border-rose-200 rounded-lg"
                        >
                          {DUPLICATE_REASON_LABELS[reason]}
                        </span>
                      ))}
                    </div>
                    <button
                      type="button"
                      onClick={() => handleResolveSingleGroup(group)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[34px] text-xs font-semibold text-white bg-mqc-600 hover:bg-mqc-700 rounded-xl transition-colors whitespace-nowrap"
                    >
                      <CopyCheck className="w-3.5 h-3.5" />
                      Gabung &amp; Hapus {group.records.length - 1} Ganda
                    </button>
                  </div>

                  {/* Records in Group */}
                  <div className="divide-y divide-slate-100">
                    {group.records.map((rec) => {
                      const isKept = rec.id === keepId;
                      const isRecommended = rec.id === group.recommendedKeepId;
                      const score = scoreCertificateCompleteness(rec);

                      return (
                        <div
                          key={rec.id}
                          onClick={() =>
                            setSelectedKeepMap((prev) => ({ ...prev, [group.groupId]: rec.id }))
                          }
                          className={`p-3.5 cursor-pointer transition-colors flex flex-col md:flex-row md:items-center justify-between gap-3 ${
                            isKept ? 'bg-mqc-50/60' : 'bg-white hover:bg-slate-50/80'
                          }`}
                        >
                          <div className="flex items-start gap-3 min-w-0 flex-1">
                            <input
                              type="radio"
                              name={`keep-${group.groupId}`}
                              checked={isKept}
                              onChange={() =>
                                setSelectedKeepMap((prev) => ({
                                  ...prev,
                                  [group.groupId]: rec.id,
                                }))
                              }
                              className="mt-1 w-4 h-4 text-mqc-600 focus:ring-mqc-600 shrink-0"
                            />
                            <div className="min-w-0 flex-1 space-y-1 text-xs">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="font-mono font-bold text-mqc-900 tabular-nums">
                                  {rec.registrationNumber}
                                </span>
                                {isKept ? (
                                  <span className="px-2 py-0.5 text-[10px] font-bold text-mqc-900 bg-mqc-100 rounded-md">
                                    DIPERTAHANKAN
                                  </span>
                                ) : (
                                  <span className="px-2 py-0.5 text-[10px] font-bold text-rose-800 bg-rose-100 rounded-md">
                                    AKAN DIHAPUS
                                  </span>
                                )}
                                {isRecommended && (
                                  <span className="inline-flex items-center gap-1 px-2 py-0.5 text-[10px] font-semibold text-amber-900 bg-amber-100 rounded-md">
                                    <Sparkles className="w-2.5 h-2.5" />
                                    Rekomendasi Terlengkap
                                  </span>
                                )}
                                <span className="px-2 py-0.5 text-[10px] font-medium text-slate-600 bg-slate-100 rounded-md">
                                  {rec.source === 'sheet' ? 'Google Sheets' : 'Lokal'}
                                </span>
                                {rec.driveFolderUrl && (
                                  <span className="inline-flex items-center gap-1 px-2 py-0.5 text-[10px] font-semibold text-mqc-800 bg-mqc-50 border border-mqc-200 rounded-md">
                                    <FolderOpen className="w-2.5 h-2.5" />
                                    Ada Drive
                                  </span>
                                )}
                              </div>

                              <div className="font-bold text-slate-900 uppercase">
                                {rec.birthName || '(Tanpa Nama)'}
                              </div>

                              <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] text-slate-600 tabular-nums">
                                <span>
                                  Regional: <strong className="text-slate-800">{rec.regionalCode}</strong>
                                </span>
                                <span>
                                  Ikrar: <strong className="text-slate-800">{rec.ikrarDate}</strong>
                                </span>
                                <span>
                                  NIK/ID:{' '}
                                  <strong className="font-mono text-slate-800">
                                    {rec.idNumber || '-'}
                                  </strong>
                                </span>
                                <span>
                                  Kelengkapan:{' '}
                                  <strong className="text-slate-800">
                                    {score.filledCount}/{score.maxFields}
                                  </strong>
                                </span>
                              </div>

                              {rec.address && (
                                <div className="text-[11px] text-slate-500 uppercase truncate">
                                  Alamat: {rec.address}
                                </div>
                              )}
                            </div>
                          </div>

                          <div
                            className="flex items-center gap-1.5 shrink-0 pl-7 md:pl-0"
                            onClick={(e) => e.stopPropagation()}
                          >
                            <button
                              type="button"
                              onClick={() => {
                                onClose();
                                onEditCertificate(rec);
                              }}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 min-h-[36px] text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-xl whitespace-nowrap"
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                              Perbaiki
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDeleteSingleRecord(rec)}
                              title="Hapus hanya baris ini"
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 min-h-[36px] text-xs font-semibold text-rose-700 bg-rose-50 hover:bg-rose-100 rounded-xl whitespace-nowrap"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                              Hapus
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-4 border-t border-slate-200 bg-white flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            {sheetsSupportsDelete && hasSheetRemovables && (
              <label className="flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={alsoDeleteInSheets}
                  onChange={(e) => setAlsoDeleteInSheets(e.target.checked)}
                  className="w-4 h-4 rounded border-slate-300 text-mqc-600 focus:ring-mqc-600"
                />
                <span className="inline-flex items-center gap-1">
                  <Table2 className="w-3.5 h-3.5 text-mqc-700 shrink-0" />
                  Sekalian ajukan hapus baris ganda di Google Sheets (dengan konfirmasi)
                </span>
              </label>
            )}
          </div>
          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2.5 min-h-[42px] text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-xl"
            >
              Tutup
            </button>
            {totalRemovableVisible > 0 && (
              <button
                type="button"
                onClick={handleResolveAllVisible}
                className="inline-flex items-center gap-1.5 px-4 py-2.5 min-h-[42px] text-xs font-semibold text-white bg-rose-700 hover:bg-rose-800 rounded-xl transition-colors whitespace-nowrap"
              >
                <CopyCheck className="w-4 h-4" />
                Gabung &amp; Hapus Semua ({totalRemovableVisible} Baris Ganda)
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
