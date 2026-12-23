import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpDown,
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  CopyCheck,
  Download,
  Edit3,
  ExternalLink,
  Eye,
  FileSpreadsheet,
  FileText,
  Filter,
  FolderOpen,
  Link2,
  Loader2,
  MessageCircle,
  Plus,
  Printer,
  RefreshCw,
  RotateCcw,
  Search,
  Table2,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { buildDriveSearchUrlForCertificate } from '../services/googleDrive';
import type { CertificateRecord, PortalSession, Regional } from '../types/mqc';
import {
  buildDatabaseMqc2026Tsv,
  buildSpreadsheetTsv,
  exportCertificatesToCsv,
  formatNationalityLabel,
} from '../utils/certificateUtils';
import {
  analyzeDuplicates,
  DUPLICATE_REASON_LABELS,
} from '../utils/duplicateDetection';
import { CertificatePreview } from './CertificatePreview';
import {
  DuplicateCleanupModal,
  type DuplicateResolvePayload,
} from './DuplicateCleanupModal';

type SortOption =
  | 'input_newest'
  | 'newest'
  | 'oldest'
  | 'name_asc'
  | 'name_desc'
  | 'reg_desc'
  | 'reg_asc';

type GenderFilter = 'ALL' | 'Laki-laki' | 'Perempuan' | 'EMPTY';
type NationalityFilter = 'ALL' | 'WNI' | 'WNA';
type DriveFilter = 'ALL' | 'UPLOADED' | 'NOT_UPLOADED';
type DuplicateFilter = 'ALL' | 'DUPLICATES_ONLY';
type PageSizeOption = 25 | 50 | 100 | 'ALL';

interface ArchiveViewProps {
  portalSession: PortalSession;
  certificates: CertificateRecord[];
  regionals: Regional[];
  sheetsConnected: boolean;
  sheetsSupportsDelete: boolean;
  dataSheetName?: string;
  isSyncingSheets?: boolean;
  isDeletingDatabase?: boolean;
  isMatchingDriveLinks?: boolean;
  onSyncSheetsNow?: () => void;
  onAutoMatchDriveLinks?: () => Promise<void>;
  onUpdateCertificateDriveUrl?: (certId: string, driveUrl: string) => void;
  onEditCertificate: (cert: CertificateRecord) => void;
  onDownloadCertificatePdf: (cert: CertificateRecord) => void;
  onReprintCertificate: (cert: CertificateRecord) => void;
  onDeleteCertificate: (id: string, alsoDeleteInSheets?: boolean) => Promise<void> | void;
  onClearDatabase?: (alsoClearSheets: boolean) => Promise<void> | void;
  onResolveDuplicates: (payload: DuplicateResolvePayload) => void;
  onExportJson: () => void;
  onImportJson: (jsonText: string) => void;
  onOpenSheetsModal: () => void;
  onSyncRecordsToSheets?: (records: CertificateRecord[]) => void;
  onGoToGenerator: () => void;
  onNotifyAdminWhatsApp: (cert: CertificateRecord) => void;
  downloadingId: string | null;
}

function getNumericRegOrder(cert: CertificateRecord): number {
  if (typeof cert.globalNumber === 'number' && !Number.isNaN(cert.globalNumber)) {
    return cert.globalNumber;
  }
  const match = /^\s*(\d+)/.exec(cert.registrationNumber || '');
  return match ? Number(match[1]) || 0 : 0;
}

function getComparableDateScore(cert: CertificateRecord): number {
  const dateStr = (cert.ikrarDate || cert.issueDate || '').trim();
  const parsed = Date.parse(dateStr);
  if (!Number.isNaN(parsed)) return parsed;
  const created = Date.parse(cert.createdAt || '');
  return Number.isNaN(created) ? 0 : created;
}

function getInputTimestampScore(cert: CertificateRecord): number {
  const created = Date.parse(cert.createdAt || '');
  if (!Number.isNaN(created)) return created;
  return getComparableDateScore(cert);
}

export const ArchiveView: React.FC<ArchiveViewProps> = ({
  portalSession,
  certificates,
  regionals,
  sheetsConnected,
  sheetsSupportsDelete,
  dataSheetName = 'Data_Mualaf',
  isSyncingSheets = false,
  isDeletingDatabase = false,
  isMatchingDriveLinks = false,
  onSyncSheetsNow,
  onAutoMatchDriveLinks,
  onUpdateCertificateDriveUrl,
  onEditCertificate,
  onDownloadCertificatePdf,
  onReprintCertificate,
  onDeleteCertificate,
  onClearDatabase,
  onResolveDuplicates,
  onExportJson,
  onImportJson,
  onOpenSheetsModal,
  onSyncRecordsToSheets,
  onGoToGenerator,
  onNotifyAdminWhatsApp,
  downloadingId,
}) => {
  const isPusat = portalSession.role === 'pusat';
  const [searchQuery, setSearchQuery] = useState('');
  const [regionalFilter, setRegionalFilter] = useState<string>('ALL');
  const [sortBy, setSortBy] = useState<SortOption>('reg_desc');
  const [yearFilter, setYearFilter] = useState<string>('ALL');
  const [genderFilter, setGenderFilter] = useState<GenderFilter>('ALL');
  const [nationalityFilter, setNationalityFilter] = useState<NationalityFilter>('ALL');
  const [driveFilter, setDriveFilter] = useState<DriveFilter>('ALL');
  const [duplicateFilter, setDuplicateFilter] = useState<DuplicateFilter>('ALL');
  const [showAdvancedFilters, setShowAdvancedFilters] = useState(false);

  const [pageSize, setPageSize] = useState<PageSizeOption>(25);
  const [currentPage, setCurrentPage] = useState(1);

  const [pendingDelete, setPendingDelete] = useState<CertificateRecord | null>(null);
  const [deleteInSheetsChecked, setDeleteInSheetsChecked] = useState(true);
  const [showClearDbModal, setShowClearDbModal] = useState(false);
  const [clearSheetsChecked, setClearSheetsChecked] = useState(true);
  const [clearConfirmText, setClearConfirmText] = useState('');
  const [previewCert, setPreviewCert] = useState<CertificateRecord | null>(null);
  const [editingDriveCert, setEditingDriveCert] = useState<CertificateRecord | null>(null);
  const [driveLinkInput, setDriveLinkInput] = useState('');
  const [driveLinkError, setDriveLinkError] = useState<string | null>(null);
  const [copiedDriveId, setCopiedDriveId] = useState<string | null>(null);
  const [showDuplicateModal, setShowDuplicateModal] = useState(false);
  const [focusedDupGroupId, setFocusedDupGroupId] = useState<string | null>(null);
  const [copiedTsv, setCopiedTsv] = useState(false);
  const [copiedUnsyncedTsv, setCopiedUnsyncedTsv] = useState(false);
  const [copiedRegId, setCopiedRegId] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const openSingleDeleteModal = (cert: CertificateRecord) => {
    if (!isPusat) return;
    setDeleteInSheetsChecked(sheetsConnected && cert.source === 'sheet');
    setPendingDelete(cert);
  };

  const openClearDatabaseModal = () => {
    if (!isPusat) return;
    setClearSheetsChecked(sheetsConnected);
    setClearConfirmText('');
    setShowClearDbModal(true);
  };

  const regionalNameMap = useMemo(
    () => new Map(regionals.map((r) => [r.code, r.name])),
    [regionals]
  );

  // Scope strictly to logged-in regional when not Admin Pusat
  const normalizedSessionRegional = (portalSession.regionalCode || '').trim().toUpperCase();
  const roleScopedCertificates = useMemo(() => {
    if (isPusat || !normalizedSessionRegional) return certificates;
    return certificates.filter(
      (c) => (c.regionalCode || '').trim().toUpperCase() === normalizedSessionRegional
    );
  }, [certificates, isPusat, normalizedSessionRegional]);

  const duplicateAnalysis = useMemo(
    () => analyzeDuplicates(roleScopedCertificates),
    [roleScopedCertificates]
  );

  const availableYears = useMemo(() => {
    const years = new Set<string>();
    for (const cert of roleScopedCertificates) {
      const y = (cert.ikrarDate || cert.issueDate || '').slice(0, 4);
      if (/^\d{4}$/.test(y)) {
        years.add(y);
      }
    }
    return Array.from(years).sort((a, b) => Number(b) - Number(a));
  }, [roleScopedCertificates]);

  const activeFilterCount = useMemo(() => {
    let count = 0;
    if (isPusat && regionalFilter !== 'ALL') count += 1;
    if (yearFilter !== 'ALL') count += 1;
    if (genderFilter !== 'ALL') count += 1;
    if (nationalityFilter !== 'ALL') count += 1;
    if (driveFilter !== 'ALL') count += 1;
    if (duplicateFilter !== 'ALL') count += 1;
    return count;
  }, [
    isPusat,
    regionalFilter,
    yearFilter,
    genderFilter,
    nationalityFilter,
    driveFilter,
    duplicateFilter,
  ]);

  const filteredAndSortedCertificates = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const filtered = roleScopedCertificates.filter((cert) => {
      if (isPusat && regionalFilter !== 'ALL' && cert.regionalCode !== regionalFilter) {
        return false;
      }
      if (yearFilter !== 'ALL') {
        const y = (cert.ikrarDate || cert.issueDate || '').slice(0, 4);
        if (y !== yearFilter) return false;
      }
      if (genderFilter === 'EMPTY') {
        if (cert.gender) return false;
      } else if (genderFilter !== 'ALL' && cert.gender !== genderFilter) {
        return false;
      }
      if (nationalityFilter !== 'ALL' && (cert.nationality || 'WNI') !== nationalityFilter) {
        return false;
      }
      if (driveFilter === 'UPLOADED' && !cert.driveFolderUrl) return false;
      if (driveFilter === 'NOT_UPLOADED' && cert.driveFolderUrl) return false;
      if (duplicateFilter === 'DUPLICATES_ONLY' && !duplicateAnalysis.recordMetaMap.has(cert.id)) {
        return false;
      }

      if (!q) return true;
      return (
        cert.birthName.toLowerCase().includes(q) ||
        cert.registrationNumber.toLowerCase().includes(q) ||
        cert.idNumber.toLowerCase().includes(q) ||
        cert.ikrarLocation.toLowerCase().includes(q) ||
        cert.address.toLowerCase().includes(q) ||
        (cert.formerReligion || '').toLowerCase().includes(q) ||
        (cert.gender || '').toLowerCase().includes(q) ||
        (cert.countryName || '').toLowerCase().includes(q) ||
        (cert.pengurusName || '').toLowerCase().includes(q)
      );
    });

    const sorted = [...filtered];
    sorted.sort((a, b) => {
      switch (sortBy) {
        case 'name_asc':
          return (a.birthName || '').localeCompare(b.birthName || '', 'id', {
            sensitivity: 'base',
          });
        case 'name_desc':
          return (b.birthName || '').localeCompare(a.birthName || '', 'id', {
            sensitivity: 'base',
          });
        case 'reg_desc': {
          const diff = getNumericRegOrder(b) - getNumericRegOrder(a);
          return diff !== 0
            ? diff
            : (b.registrationNumber || '').localeCompare(a.registrationNumber || '');
        }
        case 'reg_asc': {
          const diff = getNumericRegOrder(a) - getNumericRegOrder(b);
          return diff !== 0
            ? diff
            : (a.registrationNumber || '').localeCompare(b.registrationNumber || '');
        }
        case 'oldest': {
          const diff = getComparableDateScore(a) - getComparableDateScore(b);
          return diff !== 0 ? diff : getNumericRegOrder(a) - getNumericRegOrder(b);
        }
        case 'newest': {
          const diff = getComparableDateScore(b) - getComparableDateScore(a);
          if (diff !== 0) return diff;
          const createdDiff = getInputTimestampScore(b) - getInputTimestampScore(a);
          return createdDiff !== 0 ? createdDiff : getNumericRegOrder(b) - getNumericRegOrder(a);
        }
        case 'input_newest':
        default: {
          const createdDiff = getInputTimestampScore(b) - getInputTimestampScore(a);
          if (createdDiff !== 0) return createdDiff;
          const dateDiff = getComparableDateScore(b) - getComparableDateScore(a);
          return dateDiff !== 0 ? dateDiff : getNumericRegOrder(b) - getNumericRegOrder(a);
        }
      }
    });

    return sorted;
  }, [
    roleScopedCertificates,
    isPusat,
    regionalFilter,
    yearFilter,
    genderFilter,
    nationalityFilter,
    driveFilter,
    duplicateFilter,
    duplicateAnalysis.recordMetaMap,
    searchQuery,
    sortBy,
  ]);

  // Reset to page 1 when filters or sort change
  useEffect(() => {
    setCurrentPage(1);
  }, [
    searchQuery,
    regionalFilter,
    yearFilter,
    genderFilter,
    nationalityFilter,
    driveFilter,
    duplicateFilter,
    sortBy,
    pageSize,
  ]);

  const totalPages =
    pageSize === 'ALL'
      ? 1
      : Math.max(1, Math.ceil(filteredAndSortedCertificates.length / pageSize));

  const safePage = Math.min(currentPage, totalPages);

  const visibleCertificates = useMemo(() => {
    if (pageSize === 'ALL') return filteredAndSortedCertificates;
    const start = (safePage - 1) * pageSize;
    return filteredAndSortedCertificates.slice(start, start + pageSize);
  }, [filteredAndSortedCertificates, pageSize, safePage]);

  const pageOffset = pageSize === 'ALL' ? 0 : (safePage - 1) * pageSize;

  const filteredSummary = useMemo(() => {
    let male = 0;
    let female = 0;
    let wna = 0;
    let driveCount = 0;
    for (const c of filteredAndSortedCertificates) {
      if (c.gender === 'Laki-laki') male += 1;
      if (c.gender === 'Perempuan') female += 1;
      if (c.nationality === 'WNA') wna += 1;
      if (c.driveFolderUrl) driveCount += 1;
    }
    return {
      total: filteredAndSortedCertificates.length,
      male,
      female,
      wni: filteredAndSortedCertificates.length - wna,
      wna,
      driveCount,
    };
  }, [filteredAndSortedCertificates]);

  const unsyncedLocalRecords = useMemo(
    () => roleScopedCertificates.filter((c) => c.source !== 'sheet'),
    [roleScopedCertificates]
  );

  const handleResetFilters = () => {
    setSearchQuery('');
    setRegionalFilter('ALL');
    setYearFilter('ALL');
    setGenderFilter('ALL');
    setNationalityFilter('ALL');
    setDriveFilter('ALL');
    setDuplicateFilter('ALL');
    setSortBy('reg_desc');
  };

  const openDuplicateModalForGroup = (groupId: string | null = null) => {
    setFocusedDupGroupId(groupId);
    setShowDuplicateModal(true);
  };

  const handleCopySpreadsheet = async () => {
    if (filteredAndSortedCertificates.length === 0) return;
    const tsv = buildSpreadsheetTsv(filteredAndSortedCertificates, regionals);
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
    setCopiedTsv(true);
    window.setTimeout(() => setCopiedTsv(false), 2500);
  };

  const handleCopyUnsyncedForDatabaseMqc = async () => {
    if (unsyncedLocalRecords.length === 0) return;
    const tsv = buildDatabaseMqc2026Tsv(unsyncedLocalRecords);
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
    setCopiedUnsyncedTsv(true);
    window.setTimeout(() => setCopiedUnsyncedTsv(false), 2800);
  };

  const handleCopyRegNumber = async (cert: CertificateRecord) => {
    try {
      await navigator.clipboard.writeText(cert.registrationNumber);
    } catch {
      const ta = document.createElement('textarea');
      ta.value = cert.registrationNumber;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
    }
    setCopiedRegId(cert.id);
    window.setTimeout(() => setCopiedRegId(null), 1800);
  };

  const handleCopyDriveUrl = async (cert: CertificateRecord) => {
    if (!cert.driveFolderUrl) return;
    try {
      await navigator.clipboard.writeText(cert.driveFolderUrl);
    } catch {
      const ta = document.createElement('textarea');
      ta.value = cert.driveFolderUrl;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
    }
    setCopiedDriveId(cert.id);
    window.setTimeout(() => setCopiedDriveId(null), 1800);
  };

  const openEditDriveLinkModal = (cert: CertificateRecord) => {
    setEditingDriveCert(cert);
    setDriveLinkInput(cert.driveFolderUrl || '');
    setDriveLinkError(null);
  };

  const handleSaveDriveLinkModal = () => {
    if (!editingDriveCert || !onUpdateCertificateDriveUrl) return;
    const trimmed = driveLinkInput.trim();
    if (trimmed && !/^https?:\/\//i.test(trimmed)) {
      setDriveLinkError('Link harus diawali https:// (contoh: https://drive.google.com/...).');
      return;
    }
    onUpdateCertificateDriveUrl(editingDriveCert.id, trimmed);
    setEditingDriveCert(null);
    setDriveLinkError(null);
  };

  const handleImportFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        onImportJson(reader.result);
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  return (
    <div className="space-y-4">
      {/* Toolbar: Search, Sort & Filters */}
      <div className="bg-white border border-slate-200/80 rounded-2xl p-4 shadow-[0_1px_2px_rgba(15,23,42,0.03)] space-y-3">
        {/* Row 1: Search + Sort + Regional Scope */}
        <div className="flex flex-col lg:flex-row items-stretch lg:items-center gap-2.5">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Cari nama, no. surat, NIK/Passport, agama asal, alamat, pengurus..."
              className="w-full pl-10 pr-3 py-2.5 min-h-[44px] text-base sm:text-sm bg-white border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-mqc-600/20 focus:border-mqc-600"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:flex items-center gap-2">
            {/* Sort Dropdown */}
            <div className="relative flex items-center">
              <ArrowUpDown className="w-3.5 h-3.5 text-mqc-700 absolute left-3 pointer-events-none" />
              <select
                aria-label="Urutkan data mualaf"
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as SortOption)}
                className="w-full lg:w-auto pl-8 pr-8 py-2.5 min-h-[44px] text-xs sm:text-sm font-semibold text-slate-800 bg-mqc-50/70 border border-mqc-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-mqc-600/20 focus:border-mqc-600"
              >
                <option value="input_newest">Terbaru (Baru Diinput)</option>
                <option value="newest">Terbaru (Tgl Ikrar)</option>
                <option value="oldest">Terlawas (Tgl Ikrar)</option>
                <option value="name_asc">Nama Mualaf (A → Z)</option>
                <option value="name_desc">Nama Mualaf (Z → A)</option>
                <option value="reg_desc">No. Sertifikat (Terbesar)</option>
                <option value="reg_asc">No. Sertifikat (Terkecil)</option>
              </select>
            </div>

            {isPusat ? (
              <select
                aria-label="Filter berdasarkan regional"
                value={regionalFilter}
                onChange={(e) => setRegionalFilter(e.target.value)}
                className="px-3.5 py-2.5 min-h-[44px] text-xs sm:text-sm bg-white border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-mqc-600/20 focus:border-mqc-600"
              >
                <option value="ALL">Semua Regional ({roleScopedCertificates.length})</option>
                {regionals.map((r) => (
                  <option key={r.code} value={r.code}>
                    {r.code} — {r.name}
                  </option>
                ))}
              </select>
            ) : (
              <div className="px-3.5 py-2.5 min-h-[44px] inline-flex items-center justify-center text-xs font-semibold text-mqc-900 bg-mqc-50 border border-mqc-200 rounded-xl whitespace-nowrap">
                Regional {portalSession.regionalCode} ({roleScopedCertificates.length} data)
              </div>
            )}

            <button
              type="button"
              onClick={() => setShowAdvancedFilters((v) => !v)}
              className={`inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 min-h-[44px] text-xs font-semibold rounded-xl border transition-colors whitespace-nowrap ${
                showAdvancedFilters || activeFilterCount > 0
                  ? 'bg-mqc-600 text-white border-mqc-600 hover:bg-mqc-700'
                  : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
              }`}
            >
              <Filter className="w-3.5 h-3.5" />
              Filter{activeFilterCount > 0 ? ` (${activeFilterCount})` : ''}
            </button>
          </div>
        </div>

        {/* Row 2 (Expandable): Supporting Filters (Tahun, Gender, WNI/WNA, Drive, Reset) */}
        {showAdvancedFilters && (
          <div className="p-3 bg-slate-50 border border-slate-200/80 rounded-2xl grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-5 gap-2.5">
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                Tahun Ikrar
              </label>
              <select
                value={yearFilter}
                onChange={(e) => setYearFilter(e.target.value)}
                className="w-full px-2.5 py-2 min-h-[40px] text-xs bg-white border border-slate-300 rounded-xl"
              >
                <option value="ALL">Semua Tahun</option>
                {availableYears.map((yr) => (
                  <option key={yr} value={yr}>
                    Tahun {yr}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                Jenis Kelamin
              </label>
              <select
                value={genderFilter}
                onChange={(e) => setGenderFilter(e.target.value as GenderFilter)}
                className="w-full px-2.5 py-2 min-h-[40px] text-xs bg-white border border-slate-300 rounded-xl"
              >
                <option value="ALL">Semua Gender</option>
                <option value="Laki-laki">Laki-laki</option>
                <option value="Perempuan">Perempuan</option>
                <option value="EMPTY">Belum Diisi</option>
              </select>
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                Kewarganegaraan
              </label>
              <select
                value={nationalityFilter}
                onChange={(e) => setNationalityFilter(e.target.value as NationalityFilter)}
                className="w-full px-2.5 py-2 min-h-[40px] text-xs bg-white border border-slate-300 rounded-xl"
              >
                <option value="ALL">Semua (WNI &amp; WNA)</option>
                <option value="WNI">WNI (Indonesia)</option>
                <option value="WNA">WNA (Asing)</option>
              </select>
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                Status Google Drive
              </label>
              <select
                value={driveFilter}
                onChange={(e) => setDriveFilter(e.target.value as DriveFilter)}
                className="w-full px-2.5 py-2 min-h-[40px] text-xs bg-white border border-slate-300 rounded-xl"
              >
                <option value="ALL">Semua Status</option>
                <option value="UPLOADED">Sudah di Drive</option>
                <option value="NOT_UPLOADED">Belum di Drive</option>
              </select>
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                Indikasi Duplikasi
              </label>
              <select
                value={duplicateFilter}
                onChange={(e) => setDuplicateFilter(e.target.value as DuplicateFilter)}
                className="w-full px-2.5 py-2 min-h-[40px] text-xs bg-white border border-slate-300 rounded-xl"
              >
                <option value="ALL">Semua Data</option>
                <option value="DUPLICATES_ONLY">
                  Hanya Data Ganda ({duplicateAnalysis.totalInvolvedRows})
                </option>
              </select>
            </div>

            <div className="col-span-2 sm:col-span-4 lg:col-span-5 flex items-end justify-end">
              <button
                type="button"
                onClick={handleResetFilters}
                className="inline-flex items-center justify-center gap-1.5 px-4 py-2 min-h-[40px] text-xs font-semibold text-slate-700 bg-white border border-slate-300 hover:bg-slate-100 rounded-xl transition-colors"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Reset Filter
              </button>
            </div>
          </div>
        )}

        {/* Row 3: Quick Actions & Export Tools */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={onOpenSheetsModal}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[40px] text-xs font-semibold rounded-xl border transition-colors whitespace-nowrap ${
                sheetsConnected
                  ? 'text-mqc-950 bg-mqc-100 border-mqc-300 hover:bg-mqc-200/70'
                  : 'text-mqc-900 bg-mqc-50 border-mqc-200 hover:bg-mqc-100'
              }`}
            >
              <Link2 className="w-3.5 h-3.5" />
              {sheetsConnected ? 'Google Sheets Terhubung' : 'Hubungkan Google Sheets'}
            </button>

            {sheetsConnected && onSyncSheetsNow && (
              <button
                type="button"
                disabled={isSyncingSheets}
                onClick={onSyncSheetsNow}
                className="inline-flex items-center gap-1.5 px-3 py-2 min-h-[40px] text-xs font-semibold text-mqc-900 bg-white border border-mqc-300 hover:bg-mqc-50 rounded-xl transition-colors whitespace-nowrap disabled:opacity-50"
              >
                {isSyncingSheets ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <RefreshCw className="w-3.5 h-3.5" />
                )}
                Tarik Data
              </button>
            )}

            {onAutoMatchDriveLinks && roleScopedCertificates.length > 0 && (
              <button
                type="button"
                disabled={isMatchingDriveLinks}
                onClick={() => void onAutoMatchDriveLinks()}
                title={
                  isPusat
                    ? 'Pindai folder arsip Google Drive MQC dan cocokkan link berdasarkan Nama & No. Sertifikat'
                    : `Cocokkan link berkas Google Drive khusus data Regional ${portalSession.regionalCode}`
                }
                className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[40px] text-xs font-semibold text-mqc-900 bg-mqc-50 border border-mqc-200 hover:bg-mqc-100 rounded-xl transition-colors whitespace-nowrap disabled:opacity-50"
              >
                {isMatchingDriveLinks ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <FolderOpen className="w-3.5 h-3.5" />
                )}
                {isMatchingDriveLinks
                  ? 'Mencocokkan Drive...'
                  : isPusat
                    ? 'Cocokkan Link Drive'
                    : 'Sinkron Link Drive Regional'}
              </button>
            )}

            <button
              type="button"
              disabled={filteredAndSortedCertificates.length === 0}
              onClick={handleCopySpreadsheet}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[40px] text-xs font-medium text-slate-800 bg-slate-100 hover:bg-slate-200 rounded-xl transition-colors whitespace-nowrap disabled:opacity-45 disabled:cursor-not-allowed"
            >
              {copiedTsv ? (
                <Check className="w-3.5 h-3.5 text-mqc-700" />
              ) : (
                <Copy className="w-3.5 h-3.5" />
              )}
              {copiedTsv ? 'Tersalin (Siap Paste)' : 'Salin Tabel'}
            </button>

            <button
              type="button"
              disabled={filteredAndSortedCertificates.length === 0}
              onClick={() => exportCertificatesToCsv(filteredAndSortedCertificates, regionals)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[40px] text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-xl transition-colors whitespace-nowrap disabled:opacity-45 disabled:cursor-not-allowed"
            >
              <FileSpreadsheet className="w-3.5 h-3.5" />
              Excel (.csv)
            </button>

            {isPusat && (
              <>
                <button
                  type="button"
                  onClick={onExportJson}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[40px] text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-xl transition-colors whitespace-nowrap"
                >
                  <Download className="w-3.5 h-3.5" />
                  Backup JSON
                </button>

                <input
                  ref={fileInputRef}
                  type="file"
                  accept="application/json,.json"
                  onChange={handleImportFileChange}
                  className="hidden"
                />
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[40px] text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-xl transition-colors whitespace-nowrap"
                >
                  <Upload className="w-3.5 h-3.5" />
                  Import JSON
                </button>

                {onClearDatabase && (
                  <button
                    type="button"
                    disabled={isDeletingDatabase || (certificates.length === 0 && !sheetsConnected)}
                    onClick={openClearDatabaseModal}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[40px] text-xs font-semibold text-red-700 bg-red-50 border border-red-200 hover:bg-red-100 rounded-xl transition-colors whitespace-nowrap disabled:opacity-45 disabled:cursor-not-allowed"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    Hapus Database
                  </button>
                )}
              </>
            )}
          </div>

          {/* Filtered Dataset Quick Stats */}
          {roleScopedCertificates.length > 0 && (
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-600 tabular-nums">
              <span>
                Hasil: <strong className="text-slate-900">{filteredSummary.total}</strong>
              </span>
              <span className="text-slate-300">|</span>
              <span>
                {filteredSummary.male}L · {filteredSummary.female}P
              </span>
              <span className="text-slate-300">|</span>
              <span>
                {filteredSummary.wni} WNI · {filteredSummary.wna} WNA
              </span>
              <span className="text-slate-300">|</span>
              <span>Drive: {filteredSummary.driveCount}</span>
              {duplicateAnalysis.groups.length > 0 && (
                <>
                  <span className="text-slate-300">|</span>
                  <button
                    type="button"
                    onClick={() => openDuplicateModalForGroup(null)}
                    className="font-semibold text-rose-700 hover:underline"
                  >
                    Duplikat: {duplicateAnalysis.groups.length} grup ({duplicateAnalysis.removableCount} ganda)
                  </button>
                </>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Duplicate Detection Alert Banner -> Inspect, Fix, Merge & Delete Duplicates */}
      {duplicateAnalysis.groups.length > 0 && (
        <div className="bg-rose-50 border border-rose-200 rounded-2xl px-4 py-3.5 flex flex-col lg:flex-row lg:items-center justify-between gap-3 text-xs">
          <div className="flex items-start gap-2.5 text-rose-950">
            <AlertTriangle className="w-4 h-4 text-rose-700 shrink-0 mt-0.5" />
            <div className="leading-relaxed">
              <strong className="font-bold">
                Indikasi Duplikasi Terdeteksi: {duplicateAnalysis.groups.length} kelompok data
                ganda
              </strong>{' '}
              ({duplicateAnalysis.totalInvolvedRows} baris terlibat,{' '}
              <strong className="text-rose-800">{duplicateAnalysis.removableCount} baris ganda</strong>{' '}
              dapat digabung atau dihapus berdasarkan No. Registrasi, NIK/Passport, atau Nama &amp;
              Tanggal Ikrar yang sama).
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() =>
                setDuplicateFilter((prev) =>
                  prev === 'DUPLICATES_ONLY' ? 'ALL' : 'DUPLICATES_ONLY'
                )
              }
              className={`inline-flex items-center justify-center gap-1.5 px-3.5 py-2 min-h-[38px] text-xs font-semibold rounded-xl border transition-colors whitespace-nowrap ${
                duplicateFilter === 'DUPLICATES_ONLY'
                  ? 'bg-rose-700 text-white border-rose-700 hover:bg-rose-800'
                  : 'bg-white text-rose-900 border-rose-300 hover:bg-rose-100/70'
              }`}
            >
              <Filter className="w-3.5 h-3.5" />
              {duplicateFilter === 'DUPLICATES_ONLY'
                ? 'Tampilkan Semua Data'
                : `Lihat Hanya Duplikat (${duplicateAnalysis.totalInvolvedRows})`}
            </button>
            {isPusat && (
              <button
                type="button"
                onClick={() => openDuplicateModalForGroup(null)}
                className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 min-h-[38px] text-xs font-semibold text-white bg-rose-700 hover:bg-rose-800 rounded-xl transition-colors whitespace-nowrap"
              >
                <CopyCheck className="w-3.5 h-3.5" />
                Perbaiki &amp; Hapus Data Ganda
              </button>
            )}
          </div>
        </div>
      )}

      {/* Unsynced Local Records Banner -> Protected in Local Vault + 1-click push or paste to Database MQC 2026 */}
      {unsyncedLocalRecords.length > 0 && (
        <div className="bg-amber-50 border border-amber-300/90 rounded-2xl px-4 py-3.5 flex flex-col lg:flex-row lg:items-center justify-between gap-3 text-xs">
          <div className="flex items-start gap-2.5 text-amber-950 leading-relaxed">
            <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
            <div>
              <strong className="font-bold">
                {unsyncedLocalRecords.length} data baru tersimpan aman di perangkat ini
              </strong>{' '}
              namun belum masuk ke tab <span className="font-mono font-semibold">Data_Mualaf</span>{' '}
              Google Sheets. Data ini dikunci di brankas lokal agar tidak hilang saat refresh atau
              tarik data, sampai berhasil terkirim ke Spreadsheet.
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => void handleCopyUnsyncedForDatabaseMqc()}
              title="Salin format 12 kolom sesuai Database MQC 2026 untuk ditempel langsung ke Spreadsheet"
              className="inline-flex items-center justify-center gap-1.5 px-3 py-2 min-h-[38px] text-xs font-semibold text-amber-950 bg-white border border-amber-300 hover:bg-amber-100/70 rounded-xl transition-colors whitespace-nowrap"
            >
              {copiedUnsyncedTsv ? (
                <Check className="w-3.5 h-3.5 text-mqc-700" />
              ) : (
                <Copy className="w-3.5 h-3.5" />
              )}
              {copiedUnsyncedTsv ? 'Baris Tersalin (Siap Paste)!' : 'Salin Baris (Tempel ke Sheets)'}
            </button>
            {sheetsConnected && onSyncRecordsToSheets ? (
              <button
                type="button"
                onClick={() => onSyncRecordsToSheets([...unsyncedLocalRecords].reverse())}
                className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 min-h-[38px] text-xs font-semibold text-white bg-mqc-600 hover:bg-mqc-700 rounded-xl transition-colors whitespace-nowrap"
              >
                <Table2 className="w-3.5 h-3.5" />
                Kirim {unsyncedLocalRecords.length} Data ke Data_Mualaf
              </button>
            ) : (
              <button
                type="button"
                onClick={onOpenSheetsModal}
                className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 min-h-[38px] text-xs font-semibold text-amber-950 bg-white border border-amber-300 hover:bg-amber-100/70 rounded-xl transition-colors whitespace-nowrap"
              >
                <Link2 className="w-3.5 h-3.5" />
                Hubungkan Google Sheets
              </button>
            )}
          </div>
        </div>
      )}

      {/* Empty States */}
      {roleScopedCertificates.length === 0 ? (
        <div className="bg-white border border-slate-200/80 rounded-2xl p-8 sm:p-12 text-center shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
          <h3 className="text-base font-bold text-slate-900">
            Database Mualaf {isPusat ? '' : `Regional ${portalSession.regionalCode} `}masih kosong
          </h3>
          <p className="mt-1.5 text-sm text-slate-600 max-w-md mx-auto">
            Setiap data yang Anda input lalu disimpan, diunduh PDF, atau diunggah ke Google Drive
            akan otomatis tercatat di sini.
          </p>
          <div className="mt-5 flex flex-wrap justify-center gap-2.5">
            <button
              type="button"
              onClick={onGoToGenerator}
              className="inline-flex items-center gap-2 px-5 py-2.5 min-h-[44px] text-sm font-semibold text-white bg-mqc-600 hover:bg-mqc-700 rounded-xl transition-colors whitespace-nowrap"
            >
              <Plus className="w-4 h-4" />
              Input Data Pertama
            </button>
            <button
              type="button"
              onClick={onOpenSheetsModal}
              className="inline-flex items-center gap-2 px-4 py-2.5 min-h-[44px] text-sm font-medium text-mqc-900 bg-mqc-50 hover:bg-mqc-100 rounded-xl transition-colors whitespace-nowrap"
            >
              <Link2 className="w-4 h-4" />
              Hubungkan Google Sheets
            </button>
          </div>
        </div>
      ) : filteredAndSortedCertificates.length === 0 ? (
        <div className="bg-white border border-slate-200/80 rounded-2xl p-10 text-center space-y-3">
          <h3 className="text-sm font-bold text-slate-900">
            Tidak ditemukan data mualaf yang cocok
          </h3>
          <p className="text-xs text-slate-600">
            Coba ubah kata kunci pencarian atau reset filter aktif.
          </p>
          <button
            type="button"
            onClick={handleResetFilters}
            className="inline-flex items-center gap-1.5 px-4 py-2 min-h-[40px] text-xs font-semibold text-mqc-900 bg-mqc-100 hover:bg-mqc-200 rounded-xl"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Reset Semua Filter
          </button>
        </div>
      ) : (
        <>
          {/* Mobile Tap Cards (< md) */}
          <div className="md:hidden space-y-3">
            {visibleCertificates.map((cert, index) => {
              const isDownloading = downloadingId === cert.id;
              const dupMeta = duplicateAnalysis.recordMetaMap.get(cert.id);
              return (
                <div
                  key={cert.id}
                  className={`border rounded-2xl p-4 shadow-[0_1px_2px_rgba(15,23,42,0.03)] space-y-3 ${
                    dupMeta
                      ? 'bg-rose-50/40 border-rose-200'
                      : 'bg-white border-slate-200/80'
                  }`}
                >
                  {dupMeta && (
                    <div className="flex items-center justify-between gap-2 px-2.5 py-1.5 bg-rose-100/80 border border-rose-200 rounded-xl text-[11px]">
                      <span className="inline-flex items-center gap-1 font-semibold text-rose-900">
                        <AlertTriangle className="w-3 h-3 shrink-0" />
                        Duplikat: {dupMeta.reasons.map((r) => DUPLICATE_REASON_LABELS[r]).join(', ')}
                      </span>
                      <button
                        type="button"
                        onClick={() => openDuplicateModalForGroup(dupMeta.groupId)}
                        className="font-bold text-rose-800 underline underline-offset-2 shrink-0"
                      >
                        Perbaiki
                      </button>
                    </div>
                  )}
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="font-mono text-xs font-bold text-mqc-800 tabular-nums truncate">
                          #{pageOffset + index + 1} · {cert.registrationNumber}
                        </span>
                        <button
                          type="button"
                          onClick={() => void handleCopyRegNumber(cert)}
                          aria-label="Salin nomor registrasi"
                          className="p-1 text-slate-400 hover:text-mqc-700 rounded"
                        >
                          {copiedRegId === cert.id ? (
                            <Check className="w-3 h-3 text-mqc-700" />
                          ) : (
                            <Copy className="w-3 h-3" />
                          )}
                        </button>
                      </div>
                      <div className="text-base font-bold text-slate-900 uppercase mt-0.5">
                        {cert.birthName}
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      {cert.source !== 'sheet' && sheetsConnected && onSyncRecordsToSheets && (
                        <button
                          type="button"
                          onClick={() => onSyncRecordsToSheets([cert])}
                          className="inline-flex items-center gap-1 text-[11px] font-semibold text-amber-900 bg-amber-100 hover:bg-amber-200 px-2 py-0.5 rounded-lg"
                        >
                          <Table2 className="w-3 h-3" />
                          Kirim Sheet
                        </button>
                      )}
                      <span className="text-xs font-semibold text-mqc-800 bg-mqc-50 px-2 py-0.5 rounded-lg">
                        {cert.regionalCode}
                      </span>
                    </div>
                  </div>

                  <div className="text-xs text-slate-600 space-y-1">
                    <div className="tabular-nums">
                      Ikrar: <strong className="text-slate-800">{cert.ikrarDate}</strong> ·{' '}
                      {cert.ikrarLocation}
                    </div>
                    <div>
                      Gender: <strong className="text-slate-800">{cert.gender || '-'}</strong> ·{' '}
                      {formatNationalityLabel(cert)}
                    </div>
                    <div className="font-mono tabular-nums">
                      ID: {cert.idNumber || '-'} · Asal:{' '}
                      {cert.hideFormerReligion ? '(Disembunyikan)' : cert.formerReligion || '-'}
                    </div>
                    <div className="pt-1.5 space-y-1.5">
                      {cert.driveFolderUrl ? (
                        <>
                          <div className="flex flex-wrap items-center gap-1.5">
                            <a
                              href={cert.driveFolderUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-[11px] font-semibold text-white bg-mqc-600 hover:bg-mqc-700 rounded-lg max-w-full transition-colors"
                            >
                              <FolderOpen className="w-3.5 h-3.5 shrink-0" />
                              <span className="truncate">Buka Berkas Google Drive</span>
                              <ExternalLink className="w-3 h-3 shrink-0" />
                            </a>
                            <button
                              type="button"
                              onClick={() => void handleCopyDriveUrl(cert)}
                              aria-label="Salin link Google Drive"
                              className="inline-flex items-center gap-1 px-2 py-1.5 text-[11px] font-medium text-slate-600 bg-slate-100 hover:bg-slate-200 rounded-lg"
                            >
                              {copiedDriveId === cert.id ? (
                                <Check className="w-3 h-3 text-mqc-700" />
                              ) : (
                                <Copy className="w-3 h-3" />
                              )}
                            </button>
                            {isPusat && onUpdateCertificateDriveUrl && (
                              <button
                                type="button"
                                onClick={() => openEditDriveLinkModal(cert)}
                                aria-label="Ubah link Google Drive"
                                className="inline-flex items-center px-2 py-1.5 text-[11px] font-medium text-slate-600 bg-slate-100 hover:bg-slate-200 rounded-lg"
                              >
                                <Edit3 className="w-3 h-3" />
                              </button>
                            )}
                          </div>
                          {cert.driveUploadedFiles && cert.driveUploadedFiles.length > 0 && (
                            <div className="flex flex-wrap items-center gap-1">
                              {cert.driveUploadedFiles.map((file) => (
                                <a
                                  key={`${cert.id}-${file.id}-${file.label}`}
                                  href={file.webViewLink}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  title={`Buka file ${file.name} di Google Drive`}
                                  className="inline-flex items-center gap-1 px-2 py-0.5 text-[10px] font-semibold text-mqc-900 bg-mqc-50 hover:bg-mqc-100 border border-mqc-200/80 rounded-md"
                                >
                                  <FileText className="w-2.5 h-2.5 shrink-0 text-mqc-700" />
                                  <span>{file.label}</span>
                                  <ExternalLink className="w-2.5 h-2.5 shrink-0 opacity-70" />
                                </a>
                              ))}
                            </div>
                          )}
                        </>
                      ) : isPusat ? (
                        <div className="flex flex-wrap items-center gap-1.5">
                          <a
                            href={buildDriveSearchUrlForCertificate(
                              cert.registrationNumber,
                              cert.birthName
                            )}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-mqc-800 bg-slate-100 hover:bg-mqc-50 border border-slate-200 rounded-lg"
                          >
                            <FolderOpen className="w-3.5 h-3.5 shrink-0" />
                            Cari di Drive ({cert.registrationNumber})
                            <ExternalLink className="w-3 h-3 shrink-0" />
                          </a>
                          {onUpdateCertificateDriveUrl && (
                            <button
                              type="button"
                              onClick={() => openEditDriveLinkModal(cert)}
                              className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold text-mqc-900 bg-mqc-50 hover:bg-mqc-100 border border-mqc-200 rounded-lg"
                            >
                              <Link2 className="w-3 h-3" />
                              Atur Link
                            </button>
                          )}
                        </div>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-[11px] text-slate-400">
                          <FolderOpen className="w-3 h-3 shrink-0" />
                          Belum ada berkas diunggah
                        </span>
                      )}
                    </div>
                  </div>

                  <div
                    className={`grid ${
                      isPusat ? 'grid-cols-6' : 'grid-cols-5'
                    } gap-1.5 pt-2 border-t border-slate-100`}
                  >
                    <button
                      type="button"
                      disabled={isDownloading}
                      onClick={() => onDownloadCertificatePdf(cert)}
                      className="col-span-2 min-h-[44px] inline-flex items-center justify-center gap-1 text-xs font-semibold text-white bg-mqc-600 hover:bg-mqc-700 rounded-xl transition-colors disabled:opacity-50"
                    >
                      {isDownloading ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Download className="w-3.5 h-3.5" />
                      )}
                      PDF
                    </button>
                    <button
                      type="button"
                      onClick={() => setPreviewCert(cert)}
                      aria-label={`Pratinjau ${cert.birthName}`}
                      className="min-h-[44px] inline-flex items-center justify-center text-mqc-900 bg-mqc-50 hover:bg-mqc-100 rounded-xl"
                    >
                      <Eye className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onNotifyAdminWhatsApp(cert)}
                      title="Kirim Notif WA ke Admin MQC"
                      aria-label={`Kirim notifikasi WA untuk ${cert.birthName}`}
                      className="min-h-[44px] inline-flex items-center justify-center text-mqc-900 bg-mqc-100 hover:bg-mqc-200 rounded-xl"
                    >
                      <MessageCircle className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onEditCertificate(cert)}
                      aria-label={`Edit ${cert.birthName}`}
                      className="min-h-[44px] inline-flex items-center justify-center text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-xl"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                    </button>
                    {isPusat && (
                      <button
                        type="button"
                        onClick={() => openSingleDeleteModal(cert)}
                        aria-label={`Hapus ${cert.birthName}`}
                        className="min-h-[44px] inline-flex items-center justify-center text-red-700 bg-red-50 hover:bg-red-100 rounded-xl"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          {/* Desktop Spreadsheet Table (md+) */}
          <div className="hidden md:block bg-white border border-slate-200/80 rounded-2xl overflow-hidden shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
            <div className="px-5 py-3 border-b border-slate-200 bg-slate-50/70 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
              <span>
                Menampilkan{' '}
                <strong className="text-slate-900 tabular-nums">
                  {pageOffset + 1}–{pageOffset + visibleCertificates.length}
                </strong>{' '}
                dari{' '}
                <strong className="text-slate-900 tabular-nums">
                  {filteredAndSortedCertificates.length}
                </strong>{' '}
                data mualaf
              </span>
              <div className="flex items-center gap-2">
                <span className="text-slate-500">Baris per halaman:</span>
                <select
                  aria-label="Jumlah baris per halaman"
                  value={String(pageSize)}
                  onChange={(e) => {
                    const val = e.target.value;
                    setPageSize(val === 'ALL' ? 'ALL' : (Number(val) as PageSizeOption));
                  }}
                  className="px-2 py-1 text-xs font-semibold bg-white border border-slate-300 rounded-lg"
                >
                  <option value="25">25</option>
                  <option value="50">50</option>
                  <option value="100">100</option>
                  <option value="ALL">Semua</option>
                </select>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200 font-semibold text-slate-700 bg-slate-100/70">
                    <th className="py-3 px-3 border-r border-slate-200 whitespace-nowrap text-center">
                      No
                    </th>
                    <th className="py-3 px-3 border-r border-slate-200 whitespace-nowrap">
                      No. Registrasi
                    </th>
                    <th className="py-3 px-3 border-r border-slate-200 whitespace-nowrap">
                      Tgl Ikrar
                    </th>
                    <th className="py-3 px-3 border-r border-slate-200 whitespace-nowrap">
                      Regional
                    </th>
                    <th className="py-3 px-3 border-r border-slate-200 whitespace-nowrap">
                      Nama Lahir
                    </th>
                    <th className="py-3 px-3 border-r border-slate-200 whitespace-nowrap">
                      Gender
                    </th>
                    <th className="py-3 px-3 border-r border-slate-200 whitespace-nowrap">
                      Kewarganegaraan
                    </th>
                    <th className="py-3 px-3 border-r border-slate-200 whitespace-nowrap">
                      Tempat, Tgl Lahir
                    </th>
                    <th className="py-3 px-3 border-r border-slate-200 whitespace-nowrap">
                      NIK / SIM / Passport
                    </th>
                    <th className="py-3 px-3 border-r border-slate-200 whitespace-nowrap">
                      Agama Asal
                    </th>
                    <th className="py-3 px-3 border-r border-slate-200 min-w-[180px]">
                      Alamat
                    </th>
                    <th className="py-3 px-3 border-r border-slate-200 whitespace-nowrap">
                      Berkas Google Drive
                    </th>
                    <th className="py-3 px-3 text-right whitespace-nowrap sticky right-0 bg-slate-100/95 border-l border-slate-200">
                      Aksi
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {visibleCertificates.map((cert, index) => {
                    const isDownloading = downloadingId === cert.id;
                    const dupMeta = duplicateAnalysis.recordMetaMap.get(cert.id);
                    return (
                      <tr
                        key={cert.id}
                        className={`transition-colors ${
                          dupMeta
                            ? 'bg-rose-50/45 hover:bg-rose-50/80'
                            : 'hover:bg-mqc-50/40'
                        }`}
                      >
                        <td className="py-2.5 px-3 border-r border-slate-100 text-center text-slate-500 font-mono tabular-nums">
                          {pageOffset + index + 1}
                        </td>
                        <td className="py-2.5 px-3 border-r border-slate-100 font-mono font-semibold text-mqc-900 tabular-nums whitespace-nowrap">
                          <div className="inline-flex items-center gap-1.5">
                            <span>{cert.registrationNumber}</span>
                            <button
                              type="button"
                              onClick={() => void handleCopyRegNumber(cert)}
                              title="Salin nomor surat"
                              className="p-0.5 text-slate-400 hover:text-mqc-700 rounded"
                            >
                              {copiedRegId === cert.id ? (
                                <Check className="w-3 h-3 text-mqc-700" />
                              ) : (
                                <Copy className="w-3 h-3" />
                              )}
                            </button>
                            {dupMeta && (
                              <button
                                type="button"
                                onClick={() => openDuplicateModalForGroup(dupMeta.groupId)}
                                title={`Indikasi Duplikasi (${dupMeta.reasons
                                  .map((r) => DUPLICATE_REASON_LABELS[r])
                                  .join(', ')}) — Klik untuk perbaiki atau hapus ganda`}
                                className="inline-flex items-center gap-1 px-1.5 py-0.5 text-[10px] font-sans font-bold text-rose-800 bg-rose-100 hover:bg-rose-200 border border-rose-200 rounded"
                              >
                                <AlertTriangle className="w-2.5 h-2.5" />
                                Duplikat ({dupMeta.groupSize})
                              </button>
                            )}
                            {cert.source !== 'sheet' && sheetsConnected && onSyncRecordsToSheets && (
                              <button
                                type="button"
                                onClick={() => onSyncRecordsToSheets([cert])}
                                title="Belum masuk Google Sheets — klik untuk kirim ke Data_Mualaf"
                                className="inline-flex items-center gap-1 px-1.5 py-0.5 text-[10px] font-sans font-semibold text-amber-900 bg-amber-100 hover:bg-amber-200 rounded"
                              >
                                <Table2 className="w-2.5 h-2.5" />
                                Kirim Sheet
                              </button>
                            )}
                          </div>
                        </td>
                        <td className="py-2.5 px-3 border-r border-slate-100 text-slate-700 tabular-nums whitespace-nowrap">
                          {cert.ikrarDate}
                        </td>
                        <td className="py-2.5 px-3 border-r border-slate-100 whitespace-nowrap">
                          <span className="font-semibold text-slate-900">{cert.regionalCode}</span>{' '}
                          <span className="text-slate-500">
                            · {regionalNameMap.get(cert.regionalCode) ?? ''}
                          </span>
                        </td>
                        <td className="py-2.5 px-3 border-r border-slate-100 font-semibold text-slate-900 uppercase whitespace-nowrap">
                          {cert.birthName}
                        </td>
                        <td className="py-2.5 px-3 border-r border-slate-100 text-slate-700 whitespace-nowrap">
                          {cert.gender || '-'}
                        </td>
                        <td className="py-2.5 px-3 border-r border-slate-100 text-slate-700 whitespace-nowrap">
                          {formatNationalityLabel(cert)}
                        </td>
                        <td className="py-2.5 px-3 border-r border-slate-100 text-slate-700 uppercase whitespace-nowrap tabular-nums">
                          {[cert.birthPlace, cert.birthDateText].filter(Boolean).join(', ') || '-'}
                        </td>
                        <td className="py-2.5 px-3 border-r border-slate-100 font-mono text-slate-800 uppercase tabular-nums whitespace-nowrap">
                          {cert.idNumber || '-'}
                        </td>
                        <td className="py-2.5 px-3 border-r border-slate-100 text-slate-700 uppercase whitespace-nowrap">
                          {cert.hideFormerReligion
                            ? '(Disembunyikan)'
                            : cert.formerReligion || '-'}
                        </td>
                        <td className="py-2.5 px-3 border-r border-slate-100 text-slate-700 uppercase max-w-[240px] truncate">
                          {cert.address || '-'}
                        </td>
                        <td className="py-2.5 px-3 border-r border-slate-100 whitespace-nowrap">
                          {cert.driveFolderUrl ? (
                            <div className="space-y-1">
                              <div className="inline-flex items-center gap-1 max-w-[240px]">
                                <a
                                  href={cert.driveFolderUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  title={`Buka folder berkas Google Drive untuk ${cert.birthName} (${cert.registrationNumber})\n${cert.driveFolderUrl}`}
                                  className="inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-semibold text-white bg-mqc-600 hover:bg-mqc-700 rounded-lg transition-colors min-w-0"
                                >
                                  <FolderOpen className="w-3 h-3 shrink-0" />
                                  <span className="truncate max-w-[140px]">Buka Folder Drive</span>
                                  <ExternalLink className="w-2.5 h-2.5 shrink-0" />
                                </a>
                                <button
                                  type="button"
                                  onClick={() => void handleCopyDriveUrl(cert)}
                                  title="Salin link Google Drive"
                                  className="p-1 text-slate-400 hover:text-mqc-700 hover:bg-slate-100 rounded"
                                >
                                  {copiedDriveId === cert.id ? (
                                    <Check className="w-3 h-3 text-mqc-700" />
                                  ) : (
                                    <Copy className="w-3 h-3" />
                                  )}
                                </button>
                                {isPusat && onUpdateCertificateDriveUrl && (
                                  <button
                                    type="button"
                                    onClick={() => openEditDriveLinkModal(cert)}
                                    title="Ubah link Google Drive sertifikat ini"
                                    className="p-1 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded"
                                  >
                                    <Edit3 className="w-3 h-3" />
                                  </button>
                                )}
                              </div>
                              {cert.driveUploadedFiles && cert.driveUploadedFiles.length > 0 && (
                                <div className="flex flex-wrap items-center gap-1 max-w-[260px]">
                                  {cert.driveUploadedFiles.map((file) => (
                                    <a
                                      key={`${cert.id}-${file.id}-${file.label}`}
                                      href={file.webViewLink}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      title={`Buka langsung file ${file.name} di Google Drive`}
                                      className="inline-flex items-center gap-1 px-1.5 py-0.5 text-[10px] font-semibold text-mqc-900 bg-mqc-50 hover:bg-mqc-100 border border-mqc-200/80 rounded"
                                    >
                                      <FileText className="w-2.5 h-2.5 shrink-0 text-mqc-700" />
                                      <span>{file.label}</span>
                                      <ExternalLink className="w-2 h-2 shrink-0 opacity-70" />
                                    </a>
                                  ))}
                                </div>
                              )}
                            </div>
                          ) : isPusat ? (
                            <div className="inline-flex items-center gap-1">
                              <a
                                href={buildDriveSearchUrlForCertificate(
                                  cert.registrationNumber,
                                  cert.birthName
                                )}
                                target="_blank"
                                rel="noopener noreferrer"
                                title={`Cari berkas "${cert.birthName}" (${cert.registrationNumber}) di Google Drive MQC`}
                                className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-mqc-800 bg-slate-100 hover:bg-mqc-50 border border-slate-200 rounded-lg transition-colors"
                              >
                                <FolderOpen className="w-3 h-3 shrink-0" />
                                Cari di Drive
                                <ExternalLink className="w-2.5 h-2.5 shrink-0" />
                              </a>
                              {onUpdateCertificateDriveUrl && (
                                <button
                                  type="button"
                                  onClick={() => openEditDriveLinkModal(cert)}
                                  title={`Tempel link Google Drive untuk ${cert.birthName} (${cert.registrationNumber})`}
                                  className="inline-flex items-center gap-0.5 px-2 py-1 text-[11px] font-semibold text-mqc-900 bg-mqc-50 hover:bg-mqc-100 border border-mqc-200 rounded-lg"
                                >
                                  <Link2 className="w-2.5 h-2.5" />
                                  Link
                                </button>
                              )}
                            </div>
                          ) : (
                            <span className="text-[11px] text-slate-400">Belum diunggah</span>
                          )}
                        </td>
                        <td className="py-2 px-3 text-right whitespace-nowrap sticky right-0 bg-white border-l border-slate-200">
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => setPreviewCert(cert)}
                              title="Pratinjau sertifikat 210x330 mm"
                              className="inline-flex items-center px-2 py-1.5 text-[11px] font-medium text-mqc-900 bg-mqc-50 hover:bg-mqc-100 rounded-lg transition-colors"
                            >
                              <Eye className="w-3 h-3" />
                            </button>
                            <button
                              type="button"
                              disabled={isDownloading}
                              onClick={() => onDownloadCertificatePdf(cert)}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-semibold text-white bg-mqc-600 hover:bg-mqc-700 rounded-lg transition-colors disabled:opacity-50"
                            >
                              {isDownloading ? (
                                <Loader2 className="w-3 h-3 animate-spin" />
                              ) : (
                                <Download className="w-3 h-3" />
                              )}
                              PDF
                            </button>
                            <button
                              type="button"
                              onClick={() => onNotifyAdminWhatsApp(cert)}
                              title="Kirim Notif Japri WA ke Admin MQC (0813-9999-0475)"
                              className="inline-flex items-center gap-1 px-2 py-1.5 text-[11px] font-semibold text-mqc-900 bg-mqc-100 hover:bg-mqc-200 rounded-lg transition-colors"
                            >
                              <MessageCircle className="w-3 h-3" />
                              WA
                            </button>
                            <button
                              type="button"
                              onClick={() => onReprintCertificate(cert)}
                              title="Cetak lewat dialog print browser"
                              className="inline-flex items-center px-2 py-1.5 text-[11px] font-medium text-mqc-900 bg-mqc-50 hover:bg-mqc-100 rounded-lg transition-colors"
                            >
                              <Printer className="w-3 h-3" />
                            </button>
                            <button
                              type="button"
                              onClick={() => onEditCertificate(cert)}
                              title="Edit data mualaf"
                              className="inline-flex items-center px-2 py-1.5 text-[11px] font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors"
                            >
                              <Edit3 className="w-3 h-3" />
                            </button>
                            {isPusat && (
                              <button
                                type="button"
                                onClick={() => openSingleDeleteModal(cert)}
                                title="Hapus data mualaf (Khusus Admin Pusat)"
                                aria-label={`Hapus data ${cert.birthName}`}
                                className="inline-flex items-center px-2 py-1.5 text-[11px] font-medium text-red-700 hover:bg-red-50 rounded-lg transition-colors"
                              >
                                <Trash2 className="w-3 h-3" />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {/* Pagination Bar (Desktop & Mobile) */}
          {totalPages > 1 && (
            <div className="bg-white border border-slate-200/80 rounded-2xl px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="text-slate-600 tabular-nums">
                Halaman <strong className="text-slate-900">{safePage}</strong> dari{' '}
                <strong className="text-slate-900">{totalPages}</strong> (
                {filteredAndSortedCertificates.length} data)
              </span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={safePage <= 1}
                  onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                  className="inline-flex items-center gap-1 px-3 py-2 min-h-[38px] font-semibold text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-xl disabled:opacity-40"
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                  Sebelumnya
                </button>
                <button
                  type="button"
                  disabled={safePage >= totalPages}
                  onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                  className="inline-flex items-center gap-1 px-3 py-2 min-h-[38px] font-semibold text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-xl disabled:opacity-40"
                >
                  Berikutnya
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          )}
        </>
      )}

      {/* Quick Detail & Live 210x330mm Certificate Preview Modal (Past & New Records) */}
      {previewCert && (
        <div
          role="dialog"
          aria-modal="true"
          className="no-print fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/55 backdrop-blur-[2px] p-0 sm:p-4"
        >
          <div className="w-full sm:max-w-3xl bg-white border border-slate-200 rounded-t-3xl sm:rounded-2xl shadow-xl max-h-[94vh] flex flex-col overflow-hidden">
            <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-200">
              <div className="min-w-0">
                <div className="text-xs font-mono font-bold text-mqc-800 truncate">
                  {previewCert.registrationNumber}
                </div>
                <h3 className="text-base font-bold text-slate-900 uppercase truncate">
                  {previewCert.birthName}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setPreviewCert(null)}
                aria-label="Tutup pratinjau"
                className="min-h-[40px] min-w-[40px] flex items-center justify-center text-slate-500 hover:text-slate-900 rounded-xl hover:bg-slate-100"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex-1 overflow-auto bg-mqc-100/50 p-4 flex justify-center">
              <div
                style={{
                  width: `${793.7 * 0.62}px`,
                  height: `${1247.24 * 0.62}px`,
                }}
              >
                <div
                  className="origin-top-left"
                  style={{
                    width: '793.7px',
                    height: '1247.24px',
                    transform: 'scale(0.62)',
                  }}
                >
                  <CertificatePreview
                    data={previewCert}
                    registrationNumber={previewCert.registrationNumber}
                    id="archive-quick-preview"
                  />
                </div>
              </div>
            </div>

            <div className="px-5 py-3.5 border-t border-slate-200 bg-white flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                {previewCert.driveFolderUrl && (
                  <a
                    href={previewCert.driveFolderUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[40px] text-xs font-semibold text-mqc-900 bg-mqc-50 border border-mqc-200 hover:bg-mqc-100 rounded-xl"
                  >
                    <FolderOpen className="w-3.5 h-3.5 text-mqc-700" />
                    Berkas Drive
                    <ExternalLink className="w-3 h-3" />
                  </a>
                )}
                <button
                  type="button"
                  onClick={() => {
                    const target = previewCert;
                    setPreviewCert(null);
                    onNotifyAdminWhatsApp(target);
                  }}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[40px] text-xs font-semibold text-mqc-900 bg-mqc-100 hover:bg-mqc-200 rounded-xl"
                >
                  <MessageCircle className="w-3.5 h-3.5" />
                  Notif WA Admin
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const target = previewCert;
                    setPreviewCert(null);
                    onEditCertificate(target);
                  }}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[40px] text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-xl"
                >
                  <Edit3 className="w-3.5 h-3.5" />
                  Edit Data
                </button>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    const target = previewCert;
                    setPreviewCert(null);
                    onReprintCertificate(target);
                  }}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[40px] text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-xl"
                >
                  <Printer className="w-3.5 h-3.5" />
                  Print
                </button>
                <button
                  type="button"
                  disabled={downloadingId === previewCert.id}
                  onClick={() => onDownloadCertificatePdf(previewCert)}
                  className="inline-flex items-center gap-1.5 px-4 py-2 min-h-[40px] text-xs font-semibold text-white bg-mqc-600 hover:bg-mqc-700 rounded-xl disabled:opacity-50"
                >
                  {downloadingId === previewCert.id ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Download className="w-3.5 h-3.5" />
                  )}
                  Download PDF
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Confirmation Modal for Single-Row Delete (Admin Pusat Only) */}
      {isPusat && pendingDelete && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/45 backdrop-blur-[2px] p-4"
        >
          <div className="w-full max-w-md bg-white border border-slate-200 rounded-2xl p-5 shadow-xl space-y-4">
            <div className="flex items-start gap-3">
              <span className="w-9 h-9 rounded-xl bg-red-50 text-red-700 flex items-center justify-center shrink-0">
                <Trash2 className="w-4 h-4" />
              </span>
              <div className="min-w-0">
                <h3 className="text-base font-bold text-slate-900">
                  Hapus Data dari Database Mualaf?
                </h3>
                <p className="mt-1 text-xs text-slate-600 leading-relaxed">
                  Data sertifikat atas nama{' '}
                  <strong className="text-slate-900 uppercase">{pendingDelete.birthName}</strong> (
                  <span className="font-mono">{pendingDelete.registrationNumber}</span>) akan
                  dihapus.
                </p>
              </div>
            </div>

            {sheetsConnected && (
              <label className="flex items-start gap-2.5 p-3 bg-rose-50/70 border border-rose-200 rounded-xl cursor-pointer text-xs text-slate-800">
                <input
                  type="checkbox"
                  checked={deleteInSheetsChecked}
                  disabled={isDeletingDatabase}
                  onChange={(e) => setDeleteInSheetsChecked(e.target.checked)}
                  className="mt-0.5 rounded border-rose-300 text-red-700 focus:ring-red-600"
                />
                <span className="leading-relaxed">
                  <strong className="text-rose-950">
                    Hapus permanen juga di Google Spreadsheet ({dataSheetName})
                  </strong>
                  <span className="block text-[11px] text-slate-600 mt-0.5">
                    Baris yang cocok di tab <span className="font-mono">{dataSheetName}</span> akan
                    dihapus agar tidak muncul kembali saat sinkronisasi.
                  </span>
                </span>
              </label>
            )}

            <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl text-[11px] text-slate-600 leading-relaxed">
              <strong>Nomor data lain tetap aman:</strong> Penghapusan ini tidak akan menggeser
              atau mengubah nomor registrasi sertifikat lain di database.
            </div>

            <div className="flex justify-end gap-2">
              <button
                type="button"
                disabled={isDeletingDatabase}
                onClick={() => setPendingDelete(null)}
                className="px-4 py-2.5 min-h-[44px] text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-xl disabled:opacity-50"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={isDeletingDatabase}
                onClick={async () => {
                  const targetId = pendingDelete.id;
                  const shouldDeleteSheets = sheetsConnected && deleteInSheetsChecked;
                  await onDeleteCertificate(targetId, shouldDeleteSheets);
                  setPendingDelete(null);
                }}
                className="inline-flex items-center gap-1.5 px-4 py-2.5 min-h-[44px] text-xs font-semibold text-white bg-red-700 hover:bg-red-800 rounded-xl disabled:opacity-50"
              >
                {isDeletingDatabase ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Trash2 className="w-3.5 h-3.5" />
                )}
                {isDeletingDatabase ? 'Menghapus...' : 'Hapus Data'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Confirmation Modal for Full Database Clear (Admin Pusat Only) */}
      {isPusat && showClearDbModal && onClearDatabase && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 backdrop-blur-[2px] p-4"
        >
          <div className="w-full max-w-lg bg-white border border-slate-200 rounded-2xl shadow-xl overflow-hidden">
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 bg-red-50/60">
              <div className="flex items-center gap-2.5">
                <span className="w-9 h-9 rounded-xl bg-red-100 text-red-700 flex items-center justify-center shrink-0">
                  <AlertTriangle className="w-4 h-4" />
                </span>
                <div>
                  <h3 className="text-base font-bold text-slate-900">
                    Hapus / Kosongkan Seluruh Database?
                  </h3>
                  <p className="text-xs text-red-800">
                    Akses Khusus Admin Pusat · Tindakan ini tidak dapat dibatalkan
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={isDeletingDatabase}
                onClick={() => setShowClearDbModal(false)}
                aria-label="Tutup konfirmasi hapus database"
                className="min-h-[38px] min-w-[38px] flex items-center justify-center text-slate-500 hover:text-slate-900 rounded-xl disabled:opacity-50"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 space-y-4 text-xs">
              <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-xl space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-slate-600">Total Data Lokal Saat Ini:</span>
                  <span className="font-mono font-bold text-slate-900">
                    {certificates.length} sertifikat
                  </span>
                </div>
                {sheetsConnected && (
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-slate-600">Tab Google Spreadsheet:</span>
                    <span className="font-mono font-bold text-red-700">{dataSheetName}</span>
                  </div>
                )}
              </div>

              {sheetsConnected && (
                <label className="flex items-start gap-2.5 p-3.5 bg-rose-50/75 border border-rose-200 rounded-xl cursor-pointer text-slate-800">
                  <input
                    type="checkbox"
                    checked={clearSheetsChecked}
                    disabled={isDeletingDatabase}
                    onChange={(e) => setClearSheetsChecked(e.target.checked)}
                    className="mt-0.5 rounded border-rose-300 text-red-700 focus:ring-red-600"
                  />
                  <span className="leading-relaxed">
                    <strong className="text-rose-950">
                      Kosongkan juga seluruh baris di Google Spreadsheet ({dataSheetName})
                    </strong>
                    <span className="block text-[11px] text-slate-600 mt-0.5">
                      Baris judul kolom (header baris 1) tetap dipertahankan. Seluruh baris data
                      mualaf di bawahnya akan dihapus bersih.
                    </span>
                  </span>
                </label>
              )}

              <div className="p-3 bg-mqc-50/80 border border-mqc-200 rounded-xl text-[11px] text-mqc-950 leading-relaxed">
                <strong>Aturan Penomoran Baru:</strong> Setelah database dikosongkan, counter akan
                direset ke <strong>0</strong>. Saat sertifikat pertama dibuat kembali (otomatis
                mulai nomor baru atau nomor manual yang ditentukan), nomor tersebut akan terisi
                permanen dan nomor data di database tidak akan berubah setelahnya.
              </div>

              <div>
                <label
                  htmlFor="confirm-clear-db-input"
                  className="block text-xs font-semibold text-slate-800 mb-1.5"
                >
                  Ketik <span className="font-mono font-bold text-red-700">HAPUS</span> untuk
                  mengonfirmasi:
                </label>
                <input
                  id="confirm-clear-db-input"
                  type="text"
                  value={clearConfirmText}
                  disabled={isDeletingDatabase}
                  onChange={(e) => setClearConfirmText(e.target.value)}
                  placeholder="Ketik HAPUS"
                  autoComplete="off"
                  className="w-full px-3.5 py-2.5 min-h-[44px] text-sm font-mono uppercase bg-white border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-red-600/20 focus:border-red-600"
                />
              </div>
            </div>

            <div className="px-5 py-4 border-t border-slate-200 bg-slate-50/70 flex items-center justify-end gap-2">
              <button
                type="button"
                disabled={isDeletingDatabase}
                onClick={() => setShowClearDbModal(false)}
                className="px-4 py-2.5 min-h-[44px] text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-xl disabled:opacity-50"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={
                  isDeletingDatabase || clearConfirmText.trim().toUpperCase() !== 'HAPUS'
                }
                onClick={async () => {
                  const shouldClearSheets = sheetsConnected && clearSheetsChecked;
                  await onClearDatabase(shouldClearSheets);
                  setShowClearDbModal(false);
                  setClearConfirmText('');
                }}
                className="inline-flex items-center gap-2 px-5 py-2.5 min-h-[44px] text-xs font-semibold text-white bg-red-700 hover:bg-red-800 rounded-xl transition-colors disabled:opacity-45 disabled:cursor-not-allowed"
              >
                {isDeletingDatabase ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Trash2 className="w-4 h-4" />
                )}
                {isDeletingDatabase ? 'Mengosongkan...' : 'Konfirmasi & Kosongkan Database'}
              </button>
            </div>
          </div>
        </div>
      )}
      {/* Edit / Attach Per-Certificate Google Drive Link Modal */}
      {editingDriveCert && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/45 p-4"
        >
          <div className="w-full max-w-lg bg-white border border-slate-200 rounded-2xl shadow-xl overflow-hidden">
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200">
              <div className="min-w-0">
                <h3 className="text-base font-bold text-slate-900">
                  Link Google Drive Sertifikat
                </h3>
                <p className="text-xs text-slate-500 truncate">
                  {editingDriveCert.birthName} ·{' '}
                  <span className="font-mono">{editingDriveCert.registrationNumber}</span>
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditingDriveCert(null)}
                aria-label="Tutup"
                className="min-h-[38px] min-w-[38px] flex items-center justify-center text-slate-500 hover:text-slate-900 rounded-xl"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 space-y-3 text-xs">
              {isPusat && (
                <div className="p-3 bg-mqc-50/70 border border-mqc-200/80 rounded-xl flex items-center justify-between gap-2">
                  <span className="text-slate-700">
                    Belum tahu link-nya? Cari otomatis berkas atas nama ini di Google Drive:
                  </span>
                  <a
                    href={buildDriveSearchUrlForCertificate(
                      editingDriveCert.registrationNumber,
                      editingDriveCert.birthName
                    )}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-semibold text-mqc-900 bg-white border border-mqc-300 hover:bg-mqc-100 rounded-lg shrink-0"
                  >
                    Cari di Drive
                    <ExternalLink className="w-3 h-3" />
                  </a>
                </div>
              )}

              <div>
                <label
                  htmlFor="edit-cert-drive-url"
                  className="block text-xs font-semibold text-slate-700 mb-1.5"
                >
                  URL Folder / File Google Drive
                </label>
                <input
                  id="edit-cert-drive-url"
                  type="url"
                  value={driveLinkInput}
                  onChange={(e) => {
                    setDriveLinkInput(e.target.value);
                    setDriveLinkError(null);
                  }}
                  placeholder="https://drive.google.com/drive/folders/... atau https://drive.google.com/file/d/..."
                  className="w-full px-3.5 py-2.5 min-h-[44px] text-sm font-mono bg-white border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-mqc-600/20 focus:border-mqc-600"
                />
                {driveLinkError && (
                  <p className="mt-1 text-xs font-medium text-red-700">{driveLinkError}</p>
                )}
              </div>
            </div>

            <div className="px-5 py-3.5 border-t border-slate-200 bg-slate-50/70 flex items-center justify-between gap-2">
              {editingDriveCert.driveFolderUrl ? (
                <button
                  type="button"
                  onClick={() => {
                    onUpdateCertificateDriveUrl?.(editingDriveCert.id, '');
                    setEditingDriveCert(null);
                  }}
                  className="px-3 py-2 min-h-[40px] text-xs font-medium text-red-700 hover:bg-red-50 rounded-xl"
                >
                  Hapus Link
                </button>
              ) : (
                <span />
              )}
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setEditingDriveCert(null)}
                  className="px-4 py-2 min-h-[40px] text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-xl"
                >
                  Batal
                </button>
                <button
                  type="button"
                  onClick={handleSaveDriveLinkModal}
                  className="px-4 py-2 min-h-[40px] text-xs font-semibold text-white bg-mqc-600 hover:bg-mqc-700 rounded-xl"
                >
                  Simpan Link Drive
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Duplicate Review, Merge & Delete Modal (Admin Pusat Only) */}
      {isPusat && showDuplicateModal && (
        <DuplicateCleanupModal
          groups={duplicateAnalysis.groups}
          focusedGroupId={focusedDupGroupId}
          sheetsSupportsDelete={sheetsSupportsDelete}
          onEditCertificate={onEditCertificate}
          onResolveDuplicates={onResolveDuplicates}
          onClose={() => {
            setShowDuplicateModal(false);
            setFocusedDupGroupId(null);
          }}
        />
      )}
    </div>
  );
};
