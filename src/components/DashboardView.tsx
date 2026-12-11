import React, { useMemo, useState } from 'react';
import {
  ArrowUpRight,
  Building2,
  Download,
  ExternalLink,
  FilePlus2,
  FolderOpen,
  Globe2,
  Link2,
  Loader2,
  RefreshCw,
  TrendingUp,
  Users,
} from 'lucide-react';
import type { CertificateRecord, PortalSession, Regional } from '../types/mqc';

interface DashboardViewProps {
  portalSession: PortalSession;
  certificates: CertificateRecord[];
  regionals: Regional[];
  lastGlobalCounter: number;
  sheetsConnected: boolean;
  sheetsTitle?: string;
  dataSheetName?: string;
  lastSyncedAt?: string;
  isSyncingSheets: boolean;
  onSyncSheetsNow: () => void;
  onGoToGenerator: () => void;
  onGoToArchive: () => void;
  onOpenSheetsModal: () => void;
  onDownloadCertificatePdf: (cert: CertificateRecord) => void;
  downloadingId: string | null;
}

const MONTH_SHORT_ID = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'Mei',
  'Jun',
  'Jul',
  'Agu',
  'Sep',
  'Okt',
  'Nov',
  'Des',
];

const DONUT_COLORS = [
  '#448736', // calm logo green
  '#6FAF67', // soft sage green
  '#C79955', // certificate gold
  '#3B7A8C', // calm slate teal
  '#8C6A4A', // warm earth
  '#94A3B8', // neutral slate
];

export const DashboardView: React.FC<DashboardViewProps> = ({
  portalSession,
  certificates,
  regionals,
  lastGlobalCounter,
  sheetsConnected,
  sheetsTitle,
  dataSheetName = 'Data_Mualaf',
  lastSyncedAt,
  isSyncingSheets,
  onSyncSheetsNow,
  onGoToGenerator,
  onGoToArchive,
  onOpenSheetsModal,
  onDownloadCertificatePdf,
  downloadingId,
}) => {
  const isPusat = portalSession.role === 'pusat';
  const [selectedPusatFilter, setSelectedPusatFilter] = useState<string>('ALL');
  const [hoveredMonthIdx, setHoveredMonthIdx] = useState<number | null>(null);
  const [hoveredReligionIdx, setHoveredReligionIdx] = useState<number | null>(null);

  const activeRegionalCode = isPusat
    ? selectedPusatFilter === 'ALL'
      ? null
      : selectedPusatFilter
    : portalSession.regionalCode;

  const activeRegional = useMemo(
    () => (activeRegionalCode ? regionals.find((r) => r.code === activeRegionalCode) ?? null : null),
    [regionals, activeRegionalCode]
  );

  const scopedCertificates = useMemo(() => {
    if (!activeRegionalCode) return certificates;
    const normActive = activeRegionalCode.trim().toUpperCase();
    return certificates.filter(
      (c) => (c.regionalCode || '').trim().toUpperCase() === normActive
    );
  }, [certificates, activeRegionalCode]);

  const regionalStats = useMemo(() => {
    const liveCounts = new Map<string, number>();
    for (const cert of certificates) {
      liveCounts.set(cert.regionalCode, (liveCounts.get(cert.regionalCode) ?? 0) + 1);
    }

    const enriched = regionals.map((r) => ({
      ...r,
      effectiveCount: Math.max(r.lastCounter, liveCounts.get(r.code) ?? 0),
    }));

    const sorted = [...enriched].sort((a, b) => b.effectiveCount - a.effectiveCount);
    const totalRegionalSum = sorted.reduce((acc, r) => acc + r.effectiveCount, 0);
    const activeCount = sorted.filter((r) => r.effectiveCount > 0).length;
    const topRegional = sorted[0] ?? null;
    const topTen = sorted.slice(0, 10);
    const maxCounter = Math.max(1, topTen[0]?.effectiveCount ?? 1);

    return {
      sorted,
      totalRegionalSum,
      activeCount,
      topRegional,
      topTen,
      maxCounter,
    };
  }, [regionals, certificates]);

  const docStats = useMemo(() => {
    const totalDb = scopedCertificates.length;
    const maleCount = scopedCertificates.filter((c) => c.gender === 'Laki-laki').length;
    const femaleCount = scopedCertificates.filter((c) => c.gender === 'Perempuan').length;
    const wnaCount = scopedCertificates.filter((c) => c.nationality === 'WNA').length;
    const wniCount = totalDb - wnaCount;
    const driveSyncedCount = scopedCertificates.filter((c) => Boolean(c.driveFolderUrl)).length;
    const kuaCount = scopedCertificates.filter((c) => c.showKuaColumn).length;
    return {
      totalDb,
      maleCount,
      femaleCount,
      wniCount,
      wnaCount,
      driveSyncedCount,
      kuaCount,
    };
  }, [scopedCertificates]);

  const hasLiveRecords = certificates.length > 0;

  const monthlySeries = useMemo(() => {
    const now = new Date();
    const countsByMonth = new Map<string, number>();
    for (const cert of scopedCertificates) {
      const dateStr = cert.issueDate || cert.ikrarDate || '';
      const ym = dateStr.slice(0, 7);
      if (/^\d{4}-\d{2}$/.test(ym)) {
        countsByMonth.set(ym, (countsByMonth.get(ym) ?? 0) + 1);
      }
    }

    // Use live Data_Mualaf records directly whenever data exists; only show archive baseline when completely empty
    const useBaselineFallback = !hasLiveRecords && !activeRegionalCode;
    const baselineGlobalCounts: Record<string, number> = {
      '2026-06': 31,
      '2026-07': 28,
      '2026-08': 36,
      '2026-09': 42,
      '2026-10': 48,
      '2026-11': 26,
    };

    const points: { key: string; label: string; dbCount: number; totalCount: number }[] = [];
    for (let offset = 6; offset >= 0; offset -= 1) {
      const d = new Date(now.getFullYear(), now.getMonth() - offset, 1);
      const yyyy = d.getFullYear();
      const mm = String(d.getMonth() + 1).padStart(2, '0');
      const key = `${yyyy}-${mm}`;
      const label = `${MONTH_SHORT_ID[d.getMonth()]} ${String(yyyy).slice(2)}`;
      const dbCount = countsByMonth.get(key) ?? 0;
      const base = useBaselineFallback ? (baselineGlobalCounts[key] ?? 0) : 0;
      points.push({
        key,
        label,
        dbCount,
        totalCount: base + dbCount,
      });
    }
    return points;
  }, [scopedCertificates, activeRegionalCode, hasLiveRecords]);

  const chartGeometry = useMemo(() => {
    const width = 560;
    const height = 215;
    const padLeft = 36;
    const padRight = 18;
    const padTop = 18;
    const padBottom = 30;
    const plotW = width - padLeft - padRight;
    const plotH = height - padTop - padBottom;

    const maxVal = Math.max(5, ...monthlySeries.map((p) => p.totalCount));
    const yMax = Math.ceil(maxVal / 5) * 5;

    const coords = monthlySeries.map((pt, i) => {
      const x =
        monthlySeries.length > 1
          ? padLeft + (i / (monthlySeries.length - 1)) * plotW
          : padLeft + plotW / 2;
      const y = padTop + plotH - (pt.totalCount / yMax) * plotH;
      return { x, y, ...pt };
    });

    const buildSmoothPath = (pts: typeof coords) => {
      if (pts.length === 0) return '';
      if (pts.length === 1) return `M ${pts[0].x} ${pts[0].y}`;
      let d = `M ${pts[0].x} ${pts[0].y}`;
      for (let i = 0; i < pts.length - 1; i += 1) {
        const p0 = pts[i];
        const p1 = pts[i + 1];
        const cx = (p0.x + p1.x) / 2;
        d += ` C ${cx} ${p0.y}, ${cx} ${p1.y}, ${p1.x} ${p1.y}`;
      }
      return d;
    };

    const linePath = buildSmoothPath(coords);
    const areaPath =
      coords.length > 0
        ? `${linePath} L ${coords[coords.length - 1].x} ${padTop + plotH} L ${coords[0].x} ${padTop + plotH} Z`
        : '';

    const yTicks = [0, 0.25, 0.5, 0.75, 1].map((ratio) => ({
      value: Math.round(yMax * ratio),
      y: padTop + plotH - ratio * plotH,
    }));

    return {
      width,
      height,
      padLeft,
      padRight,
      padTop,
      padBottom,
      plotH,
      coords,
      linePath,
      areaPath,
      yTicks,
    };
  }, [monthlySeries]);

  const religionBreakdown = useMemo(() => {
    const counts = new Map<string, number>();
    for (const cert of scopedCertificates) {
      const raw = (cert.formerReligion || '').trim().toUpperCase();
      const label = !raw || raw === '-' ? 'TIDAK DIISI' : raw;
      counts.set(label, (counts.get(label) ?? 0) + 1);
    }
    const entries = Array.from(counts.entries())
      .map(([label, count]) => ({ label, count }))
      .sort((a, b) => b.count - a.count);

    const top = entries.slice(0, 5);
    const rest = entries.slice(5).reduce((acc, e) => acc + e.count, 0);
    if (rest > 0) {
      top.push({ label: 'LAINNYA', count: rest });
    }

    const total = top.reduce((acc, item) => acc + item.count, 0);
    const radius = 56;
    const circumference = 2 * Math.PI * radius;
    let cumulativePct = 0;

    const segments = top.map((item, idx) => {
      const pct = total > 0 ? item.count / total : 0;
      const strokeLength = pct * circumference;
      const dashOffset = -cumulativePct * circumference;
      cumulativePct += pct;
      return {
        ...item,
        pct: Math.round(pct * 100),
        color: DONUT_COLORS[idx % DONUT_COLORS.length],
        strokeLength,
        dashOffset,
        circumference,
      };
    });

    return { total, radius, segments };
  }, [scopedCertificates]);

  const recentCertificates = useMemo(() => scopedCertificates.slice(0, 6), [scopedCertificates]);

  const primaryTotalDisplay = activeRegional
    ? Math.max(activeRegional.lastCounter, docStats.totalDb)
    : Math.max(lastGlobalCounter, docStats.totalDb);

  return (
    <div className="space-y-5">
      {/* Executive Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900">
            {activeRegional
              ? `Dashboard Regional ${activeRegional.code} — ${activeRegional.name}`
              : 'Dashboard Nasional MQC'}
          </h1>
          <p className="text-xs sm:text-sm text-slate-500 mt-0.5">
            {sheetsConnected
              ? `Sumber: Sheet ${dataSheetName}${sheetsTitle ? ` · ${sheetsTitle}` : ''}${
                  lastSyncedAt
                    ? ` (Sinkron ${new Date(lastSyncedAt).toLocaleTimeString('id-ID', {
                        hour: '2-digit',
                        minute: '2-digit',
                      })})`
                    : ''
                }`
              : activeRegional
              ? `Koordinator: ${activeRegional.pic} · Counter arsip cabang: #${activeRegional.lastCounter}`
              : 'Ringkasan penerbitan global seluruh cabang regional Mualaf Quran Center Indonesia'}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {isPusat && (
            <select
              aria-label="Filter dashboard berdasarkan regional"
              value={selectedPusatFilter}
              onChange={(e) => setSelectedPusatFilter(e.target.value)}
              className="px-3 py-2 min-h-[42px] text-xs font-semibold bg-white border border-slate-200 text-slate-700 rounded-xl focus:outline-none focus:ring-2 focus:ring-mqc-600/20 focus:border-mqc-600"
            >
              <option value="ALL">Semua Regional (Nasional)</option>
              {regionals.map((r) => (
                <option key={r.code} value={r.code}>
                  {r.code} — {r.name}
                </option>
              ))}
            </select>
          )}
          {sheetsConnected && (
            <button
              type="button"
              disabled={isSyncingSheets}
              onClick={onSyncSheetsNow}
              className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 min-h-[42px] text-xs font-semibold text-mqc-900 bg-mqc-100 hover:bg-mqc-200 rounded-xl transition-colors whitespace-nowrap disabled:opacity-60"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isSyncingSheets ? 'animate-spin' : ''}`} />
              Sinkronkan {dataSheetName}
            </button>
          )}
          <button
            type="button"
            onClick={onOpenSheetsModal}
            className={`inline-flex items-center justify-center gap-1.5 px-3.5 py-2 min-h-[42px] text-xs font-semibold rounded-xl border transition-colors whitespace-nowrap ${
              sheetsConnected
                ? 'bg-mqc-50 border-mqc-200 text-mqc-900 hover:bg-mqc-100'
                : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
            }`}
          >
            <Link2 className="w-3.5 h-3.5" />
            {sheetsConnected ? 'Atur Sheets' : 'Hubungkan Sheets'}
          </button>
          <button
            type="button"
            onClick={onGoToGenerator}
            className="inline-flex items-center justify-center gap-1.5 px-4 py-2 min-h-[42px] text-xs font-semibold text-white bg-mqc-600 hover:bg-mqc-700 rounded-xl transition-colors whitespace-nowrap"
          >
            <FilePlus2 className="w-3.5 h-3.5" />
            Input Sertifikat
          </button>
        </div>
      </div>

      {/* Row 1: 4 Dribbble KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <div className="bg-white border border-slate-200/80 rounded-2xl p-4 sm:p-5 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-slate-500">
              {activeRegional ? `Total ${activeRegional.code}` : 'Total Sertifikat'}
            </span>
            <span className="w-8 h-8 rounded-xl bg-mqc-50 text-mqc-700 flex items-center justify-center shrink-0">
              <TrendingUp className="w-4 h-4" />
            </span>
          </div>
          <div className="mt-3 text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 tabular-nums">
            {primaryTotalDisplay.toLocaleString('id-ID')}
          </div>
          <div className="mt-1 text-xs text-slate-500 tabular-nums truncate">
            {docStats.totalDb} baris di {sheetsConnected ? `Sheet ${dataSheetName}` : 'database digital'}
          </div>
        </div>

        <div className="bg-white border border-slate-200/80 rounded-2xl p-4 sm:p-5 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-slate-500">
              {activeRegional ? 'Nomor Urut Global' : 'Regional Aktif'}
            </span>
            <span className="w-8 h-8 rounded-xl bg-mqc-100/70 text-mqc-800 flex items-center justify-center shrink-0">
              <Building2 className="w-4 h-4" />
            </span>
          </div>
          <div className="mt-3 text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 tabular-nums">
            {activeRegional ? (
              <>#{lastGlobalCounter + 1}</>
            ) : (
              <>
                {regionalStats.activeCount}
                <span className="text-sm font-medium text-slate-400">/{regionals.length}</span>
              </>
            )}
          </div>
          <div className="mt-1 text-xs text-slate-500 tabular-nums truncate">
            {activeRegional
              ? `Next regional: #${activeRegional.lastCounter + 1}`
              : `${regionalStats.totalRegionalSum.toLocaleString('id-ID')} ikrar terakumulasi`}
          </div>
        </div>

        <div className="bg-white border border-slate-200/80 rounded-2xl p-4 sm:p-5 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-slate-500">Gender Mualaf</span>
            <span className="w-8 h-8 rounded-xl bg-amber-50 text-amber-700 flex items-center justify-center shrink-0">
              <Users className="w-4 h-4" />
            </span>
          </div>
          <div className="mt-3 text-xl sm:text-2xl font-bold tracking-tight text-slate-900 tabular-nums">
            {docStats.maleCount}L · {docStats.femaleCount}P
          </div>
          <div className="mt-1 text-xs text-slate-500 truncate tabular-nums">
            {docStats.totalDb > 0
              ? `${docStats.maleCount} Laki-laki · ${docStats.femaleCount} Perempuan`
              : `Terisi dari sheet ${dataSheetName}`}
          </div>
        </div>

        <div className="bg-white border border-slate-200/80 rounded-2xl p-4 sm:p-5 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-slate-500">WNI / WNA &amp; Drive</span>
            <span className="w-8 h-8 rounded-xl bg-sky-50 text-sky-700 flex items-center justify-center shrink-0">
              <Globe2 className="w-4 h-4" />
            </span>
          </div>
          <div className="mt-3 text-xl sm:text-2xl font-bold tracking-tight text-slate-900 tabular-nums">
            {docStats.wniCount} <span className="text-xs font-medium text-slate-400">WNI</span> ·{' '}
            {docStats.wnaCount} <span className="text-xs font-medium text-slate-400">WNA</span>
          </div>
          <div className="mt-1 text-xs text-slate-500 tabular-nums truncate">
            {docStats.driveSyncedCount} folder tersimpan di Drive
          </div>
        </div>
      </div>

      {/* Row 2: Area Spline + Donut Composition */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 sm:gap-5">
        <div className="lg:col-span-7 bg-white border border-slate-200/80 rounded-2xl p-4 sm:p-6 shadow-[0_1px_2px_rgba(15,23,42,0.03)] flex flex-col">
          <div className="flex flex-wrap items-start justify-between gap-2 mb-4">
            <div>
              <h2 className="text-sm sm:text-base font-bold text-slate-900">
                {activeRegional
                  ? `Tren Penerbitan Regional ${activeRegional.code}`
                  : 'Tren Penerbitan Bulanan'}
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                {hasLiveRecords
                  ? `Data aktual dari ${sheetsConnected ? `Sheet ${dataSheetName}` : 'Database Mualaf'} (7 bulan terakhir)`
                  : 'Baseline arsip nasional — hubungkan Sheet Data_Mualaf untuk data live'}
              </p>
            </div>
            <div className="text-xs text-slate-500 tabular-nums">
              Bulan Ini:{' '}
              <strong className="text-mqc-700">
                {monthlySeries[monthlySeries.length - 1]?.dbCount ?? 0}
              </strong>
            </div>
          </div>

          <div className="relative flex-1 min-h-[190px] sm:min-h-[215px]">
            <svg
              viewBox={`0 0 ${chartGeometry.width} ${chartGeometry.height}`}
              className="w-full h-full overflow-visible"
              role="img"
              aria-label="Grafik tren penerbitan sertifikat bulanan"
            >
              <defs>
                <linearGradient id="mqcAreaGrad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#448736" stopOpacity="0.22" />
                  <stop offset="100%" stopColor="#448736" stopOpacity="0.01" />
                </linearGradient>
              </defs>

              {chartGeometry.yTicks.map((tick) => (
                <g key={tick.value}>
                  <line
                    x1={chartGeometry.padLeft}
                    x2={chartGeometry.width - chartGeometry.padRight}
                    y1={tick.y}
                    y2={tick.y}
                    stroke="#E2E8F0"
                    strokeDasharray="3 3"
                  />
                  <text
                    x={chartGeometry.padLeft - 8}
                    y={tick.y + 3.5}
                    textAnchor="end"
                    className="fill-slate-400 text-[10px] font-mono tabular-nums"
                  >
                    {tick.value}
                  </text>
                </g>
              ))}

              {chartGeometry.areaPath && (
                <path d={chartGeometry.areaPath} fill="url(#mqcAreaGrad)" />
              )}

              {chartGeometry.linePath && (
                <path
                  d={chartGeometry.linePath}
                  fill="none"
                  stroke="#448736"
                  strokeWidth="2.6"
                  strokeLinecap="round"
                />
              )}

              {chartGeometry.coords.map((pt, idx) => {
                const isHovered = hoveredMonthIdx === idx;
                return (
                  <g key={pt.key}>
                    {isHovered && (
                      <line
                        x1={pt.x}
                        x2={pt.x}
                        y1={chartGeometry.padTop}
                        y2={chartGeometry.padTop + chartGeometry.plotH}
                        stroke="#6FAF67"
                        strokeWidth="1"
                        strokeDasharray="2 2"
                      />
                    )}
                    <circle
                      cx={pt.x}
                      cy={pt.y}
                      r={isHovered ? 5.5 : 3.5}
                      fill={isHovered ? '#448736' : '#FFFFFF'}
                      stroke="#448736"
                      strokeWidth="2.2"
                      className="transition-all duration-150"
                    />
                    <text
                      x={pt.x}
                      y={chartGeometry.height - 8}
                      textAnchor="middle"
                      className={`text-[10.5px] ${
                        isHovered ? 'fill-slate-900 font-semibold' : 'fill-slate-500'
                      }`}
                    >
                      {pt.label}
                    </text>

                    <rect
                      x={pt.x - 24}
                      y={chartGeometry.padTop}
                      width={48}
                      height={chartGeometry.plotH + 22}
                      fill="transparent"
                      className="cursor-pointer"
                      onMouseEnter={() => setHoveredMonthIdx(idx)}
                      onMouseLeave={() => setHoveredMonthIdx(null)}
                      onClick={() => setHoveredMonthIdx(isHovered ? null : idx)}
                    />
                  </g>
                );
              })}
            </svg>

            {hoveredMonthIdx !== null && chartGeometry.coords[hoveredMonthIdx] && (
              <div className="pointer-events-none absolute top-2 right-3 bg-mqc-950 text-white px-3 py-2 rounded-xl shadow-lg text-xs space-y-0.5">
                <div className="font-semibold">
                  {chartGeometry.coords[hoveredMonthIdx].label}
                </div>
                <div className="text-slate-300 tabular-nums">
                  Total:{' '}
                  <strong className="text-white">
                    {chartGeometry.coords[hoveredMonthIdx].totalCount}
                  </strong>
                </div>
                <div className="text-mqc-300 tabular-nums">
                  {dataSheetName}: {chartGeometry.coords[hoveredMonthIdx].dbCount}
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Former Religion Donut Chart */}
        <div className="lg:col-span-5 bg-white border border-slate-200/80 rounded-2xl p-4 sm:p-6 shadow-[0_1px_2px_rgba(15,23,42,0.03)] flex flex-col">
          <div className="mb-4">
            <h2 className="text-sm sm:text-base font-bold text-slate-900">
              Agama Sebelumnya
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              {activeRegional
                ? `Komposisi latar belakang agama Regional ${activeRegional.code}`
                : `Komposisi latar belakang agama dari ${sheetsConnected ? `Sheet ${dataSheetName}` : 'Database Mualaf'}`}
            </p>
          </div>

          {religionBreakdown.total === 0 ? (
            <div className="flex-1 flex flex-col items-center justify-center text-center py-6">
              <svg className="w-28 h-28 text-slate-200" viewBox="0 0 140 140">
                <circle
                  cx="70"
                  cy="70"
                  r="52"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="16"
                />
                <text
                  x="70"
                  y="74"
                  textAnchor="middle"
                  className="fill-slate-400 text-sm font-semibold tabular-nums"
                >
                  0 Data
                </text>
              </svg>
              <p className="mt-3 text-xs text-slate-500 max-w-xs">
                Hubungkan &amp; sinkronkan Sheet {dataSheetName} atau input sertifikat baru untuk
                melihat komposisi grafik ini.
              </p>
            </div>
          ) : (
            <div className="flex-1 flex flex-col sm:flex-row items-center gap-5">
              <div className="relative w-36 h-36 shrink-0">
                <svg viewBox="0 0 140 140" className="w-full h-full -rotate-90">
                  {religionBreakdown.segments.map((seg, idx) => {
                    const isHovered = hoveredReligionIdx === idx;
                    return (
                      <circle
                        key={seg.label}
                        cx="70"
                        cy="70"
                        r={religionBreakdown.radius}
                        fill="none"
                        stroke={seg.color}
                        strokeWidth={isHovered ? 20 : 16}
                        strokeDasharray={`${seg.strokeLength} ${seg.circumference}`}
                        strokeDashoffset={seg.dashOffset}
                        className="transition-all duration-150 cursor-pointer"
                        onMouseEnter={() => setHoveredReligionIdx(idx)}
                        onMouseLeave={() => setHoveredReligionIdx(null)}
                        onClick={() => setHoveredReligionIdx(isHovered ? null : idx)}
                      />
                    );
                  })}
                </svg>
                <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
                  <span className="text-xl font-bold text-slate-900 tabular-nums">
                    {hoveredReligionIdx !== null
                      ? religionBreakdown.segments[hoveredReligionIdx]?.count
                      : religionBreakdown.total}
                  </span>
                  <span className="text-[11px] text-slate-500">
                    {hoveredReligionIdx !== null
                      ? `${religionBreakdown.segments[hoveredReligionIdx]?.pct}%`
                      : 'Mualaf'}
                  </span>
                </div>
              </div>

              <div className="flex-1 w-full space-y-1.5">
                {religionBreakdown.segments.map((seg, idx) => (
                  <button
                    type="button"
                    key={seg.label}
                    onMouseEnter={() => setHoveredReligionIdx(idx)}
                    onMouseLeave={() => setHoveredReligionIdx(null)}
                    onClick={() => setHoveredReligionIdx(hoveredReligionIdx === idx ? null : idx)}
                    className={`w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-xl text-xs transition-colors ${
                      hoveredReligionIdx === idx ? 'bg-slate-100' : 'hover:bg-slate-50'
                    }`}
                  >
                    <span className="flex items-center gap-2 min-w-0">
                      <span
                        className="w-2.5 h-2.5 rounded-xs shrink-0"
                        style={{ backgroundColor: seg.color }}
                      />
                      <span className="font-medium text-slate-800 truncate">{seg.label}</span>
                    </span>
                    <span className="font-mono text-slate-700 tabular-nums shrink-0">
                      {seg.count}{' '}
                      <span className="text-slate-400">({seg.pct}%)</span>
                    </span>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Row 3: Regional Ranking (Admin Pusat) OR Regional Profile Card (Admin Regional) + Recent Database */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 sm:gap-5">
        {isPusat && !activeRegional ? (
          <div className="lg:col-span-6 bg-white border border-slate-200/80 rounded-2xl p-4 sm:p-6 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
            <div className="mb-4">
              <h2 className="text-sm sm:text-base font-bold text-slate-900">
                10 Regional Teraktif
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Akumulasi counter seluruh cabang Mualaf Quran Center
              </p>
            </div>

            <div className="space-y-3">
              {regionalStats.topTen.map((reg, index) => {
                const widthPct = Math.max(
                  reg.effectiveCount > 0 ? 4 : 0,
                  Math.round((reg.effectiveCount / regionalStats.maxCounter) * 100)
                );
                const sharePct =
                  regionalStats.totalRegionalSum > 0
                    ? ((reg.effectiveCount / regionalStats.totalRegionalSum) * 100).toFixed(1)
                    : '0.0';

                return (
                  <div key={reg.code} className="space-y-1">
                    <div className="flex items-center justify-between text-xs gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="w-4 text-slate-400 font-mono tabular-nums">
                          {index + 1}.
                        </span>
                        <span className="font-mono font-semibold text-mqc-900">
                          {reg.code}
                        </span>
                        <span className="text-slate-600 truncate">{reg.name}</span>
                      </div>
                      <div className="font-mono tabular-nums text-slate-800 shrink-0">
                        <strong>{reg.effectiveCount}</strong>{' '}
                        <span className="text-slate-400">({sharePct}%)</span>
                      </div>
                    </div>
                    <div className="h-2 w-full bg-slate-100 rounded-full overflow-hidden">
                      <div
                        className={`h-full rounded-full transition-all duration-300 ${
                          index < 3 ? 'bg-mqc-600' : 'bg-mqc-400'
                        }`}
                        style={{ width: `${widthPct}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        ) : (
          <div className="lg:col-span-5 bg-white border border-slate-200/80 rounded-2xl p-4 sm:p-6 shadow-[0_1px_2px_rgba(15,23,42,0.03)] space-y-4">
            <div>
              <h2 className="text-sm sm:text-base font-bold text-slate-900">
                Ringkasan Regional {activeRegional?.code}
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Informasi operasional &amp; arsip cabang wilayah Anda
              </p>
            </div>
            {activeRegional && (
              <div className="space-y-2.5 text-xs">
                <div className="flex items-center justify-between py-2 border-b border-slate-100">
                  <span className="text-slate-500">Wilayah</span>
                  <span className="font-semibold text-slate-900">{activeRegional.name}</span>
                </div>
                <div className="flex items-center justify-between py-2 border-b border-slate-100">
                  <span className="text-slate-500">Default Lokasi Ikrar</span>
                  <span className="font-medium text-slate-800">
                    {activeRegional.defaultLocation}
                  </span>
                </div>
                <div className="flex items-center justify-between py-2 border-b border-slate-100">
                  <span className="text-slate-500">Koordinator (PIC)</span>
                  <span className="font-semibold text-slate-900">{activeRegional.pic}</span>
                </div>
                <div className="flex items-center justify-between py-2 border-b border-slate-100">
                  <span className="text-slate-500">WhatsApp PIC</span>
                  <span className="font-mono text-slate-800">{activeRegional.wa}</span>
                </div>
                <div className="flex items-center justify-between py-2 border-b border-slate-100">
                  <span className="text-slate-500">Nomor Urut Berikutnya</span>
                  <span className="font-mono font-bold text-mqc-700">
                    #{activeRegional.lastCounter + 1}
                  </span>
                </div>
                <div className="flex items-center justify-between py-2">
                  <span className="text-slate-500">Berkas KUA Tercatat</span>
                  <span className="font-mono font-semibold text-slate-800">
                    {docStats.kuaCount} dari {docStats.totalDb}
                  </span>
                </div>
              </div>
            )}
          </div>
        )}

        <div
          className={`${
            isPusat && !activeRegional ? 'lg:col-span-6' : 'lg:col-span-7'
          } bg-white border border-slate-200/80 rounded-2xl p-4 sm:p-6 shadow-[0_1px_2px_rgba(15,23,42,0.03)] flex flex-col`}
        >
          <div className="flex items-center justify-between gap-2 mb-4">
            <div>
              <h2 className="text-sm sm:text-base font-bold text-slate-900">
                {sheetsConnected ? `Data Terbaru (${dataSheetName})` : 'Database Mualaf Terbaru'}
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Entri sertifikat terbaru yang otomatis tersinkron
              </p>
            </div>
            <button
              type="button"
              onClick={onGoToArchive}
              className="inline-flex items-center gap-1 text-xs font-semibold text-mqc-700 hover:underline whitespace-nowrap shrink-0"
            >
              Semua ({scopedCertificates.length})
              <ArrowUpRight className="w-3.5 h-3.5" />
            </button>
          </div>

          {recentCertificates.length === 0 ? (
            <div className="flex-1 flex flex-col items-center justify-center text-center py-8 px-4 border border-dashed border-slate-200 rounded-2xl bg-slate-50/50">
              <p className="text-xs text-slate-600 max-w-xs">
                Belum ada sertifikat di wilayah ini. Tarik data dari Sheet {dataSheetName} atau
                input sertifikat baru di Generator.
              </p>
              <div className="mt-3 flex flex-wrap items-center justify-center gap-2">
                {sheetsConnected && (
                  <button
                    type="button"
                    disabled={isSyncingSheets}
                    onClick={onSyncSheetsNow}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[40px] text-xs font-semibold text-mqc-900 bg-mqc-100 hover:bg-mqc-200 rounded-xl"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${isSyncingSheets ? 'animate-spin' : ''}`} />
                    Tarik {dataSheetName}
                  </button>
                )}
                <button
                  type="button"
                  onClick={onGoToGenerator}
                  className="inline-flex items-center gap-1.5 px-4 py-2 min-h-[40px] text-xs font-semibold text-white bg-mqc-600 hover:bg-mqc-700 rounded-xl"
                >
                  <FilePlus2 className="w-3.5 h-3.5" />
                  Buat Sertifikat
                </button>
              </div>
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {recentCertificates.map((cert) => {
                const isLoading = downloadingId === cert.id;
                return (
                  <div
                    key={cert.id}
                    className="py-3 flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-mono font-semibold text-mqc-800 tabular-nums truncate">
                        {cert.registrationNumber}
                      </div>
                      <div className="text-sm font-semibold text-slate-900 uppercase truncate mt-0.5">
                        {cert.birthName}
                      </div>
                      <div className="text-xs text-slate-500 mt-0.5 flex flex-wrap items-center gap-x-1.5">
                        <span>{cert.regionalCode}</span>
                        <span>·</span>
                        <span className="tabular-nums">{cert.ikrarDate}</span>
                        {cert.gender && (
                          <>
                            <span>·</span>
                            <span>{cert.gender}</span>
                          </>
                        )}
                        {cert.nationality && (
                          <>
                            <span>·</span>
                            <span>{cert.nationality}</span>
                          </>
                        )}
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      {cert.driveFolderUrl && (
                        <a
                          href={cert.driveFolderUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          title={`Buka berkas Google Drive ${cert.birthName}`}
                          className="inline-flex items-center gap-1 px-2.5 py-2 min-h-[40px] text-xs font-semibold text-white bg-mqc-600 hover:bg-mqc-700 rounded-xl transition-colors whitespace-nowrap shrink-0"
                        >
                          <FolderOpen className="w-3.5 h-3.5 shrink-0" />
                          Drive
                          <ExternalLink className="w-3 h-3 shrink-0" />
                        </a>
                      )}
                      <button
                        type="button"
                        disabled={isLoading}
                        onClick={() => onDownloadCertificatePdf(cert)}
                        className="inline-flex items-center gap-1.5 px-3 py-2 min-h-[40px] text-xs font-semibold text-mqc-900 bg-mqc-50 hover:bg-mqc-100 rounded-xl transition-colors whitespace-nowrap shrink-0 disabled:opacity-50"
                      >
                        {isLoading ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Download className="w-3.5 h-3.5" />
                        )}
                        PDF
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
