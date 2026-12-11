import type { CertificateFormData, CertificateRecord, Regional, SundayWord } from '../types/mqc';

const ROMAN_MONTHS = [
  'I',
  'II',
  'III',
  'IV',
  'V',
  'VI',
  'VII',
  'VIII',
  'IX',
  'X',
  'XI',
  'XII',
] as const;

const DAYS_ID = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'] as const;
const DAYS_EN = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'] as const;

const MONTHS_ID = [
  'Januari',
  'Februari',
  'Maret',
  'April',
  'Mei',
  'Juni',
  'Juli',
  'Agustus',
  'September',
  'Oktober',
  'November',
  'Desember',
] as const;

const MONTHS_EN = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
] as const;

export function getTodayIsoDate(): string {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function parseIsoDateParts(isoDate: string): { year: number; month: number; day: number } {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec((isoDate || '').trim());
  if (!match) {
    const now = new Date();
    return {
      year: now.getFullYear(),
      month: now.getMonth() + 1,
      day: now.getDate(),
    };
  }
  return {
    year: Number(match[1]),
    month: Number(match[2]),
    day: Number(match[3]),
  };
}

export function toRomanMonth(monthNumber1To12: number): string {
  const idx = Math.max(0, Math.min(11, monthNumber1To12 - 1));
  return ROMAN_MONTHS[idx];
}

export function getOrdinalSuffix(day: number): string {
  const mod100 = day % 100;
  if (mod100 >= 11 && mod100 <= 13) {
    return `${String(day).padStart(2, '0')}th`;
  }
  const padded = String(day).padStart(2, '0');
  switch (day % 10) {
    case 1:
      return `${padded}st`;
    case 2:
      return `${padded}nd`;
    case 3:
      return `${padded}rd`;
    default:
      return `${padded}th`;
  }
}

export function formatIkrarDateParts(
  isoDate: string,
  sundayWord: SundayWord
): {
  dayId: string;
  dayEn: string;
  dateTwoDigit: string;
  dateOrdinal: string;
  monthId: string;
  monthEn: string;
  year: string;
} {
  const { year, month, day } = parseIsoDateParts(isoDate);
  const dateObj = new Date(year, month - 1, day);
  const dayOfWeek = dateObj.getDay();

  const dayId = dayOfWeek === 0 ? sundayWord : DAYS_ID[dayOfWeek];
  const dayEn = DAYS_EN[dayOfWeek];
  const monthId = MONTHS_ID[Math.max(0, Math.min(11, month - 1))];
  const monthEn = MONTHS_EN[Math.max(0, Math.min(11, month - 1))];

  return {
    dayId,
    dayEn,
    dateTwoDigit: String(day).padStart(2, '0'),
    dateOrdinal: getOrdinalSuffix(day),
    monthId,
    monthEn,
    year: String(year),
  };
}

export function formatBirthDateFromIso(isoDate: string): string {
  const { year, month, day } = parseIsoDateParts(isoDate);
  const monthId = MONTHS_ID[Math.max(0, Math.min(11, month - 1))].toUpperCase();
  return `${String(day).padStart(2, '0')} ${monthId} ${year}`;
}

export function buildRegistrationNumber(params: {
  globalNumber: number;
  regionalCode: string;
  regionalNumber: number;
  issueDate: string;
}): string {
  const { year, month } = parseIsoDateParts(params.issueDate);
  const romanMonth = toRomanMonth(month);
  // No leading zero for counters under 10 (e.g., 4, 5, 9)
  return `${params.globalNumber}/MQC/${params.regionalCode}/${params.regionalNumber}/${romanMonth}/${year}`;
}

export function formatWhatsAppUrl(wa: string): string | null {
  const digits = (wa || '').replace(/\D/g, '');
  if (!digits || digits.length < 7) return null;
  const normalized = digits.startsWith('0')
    ? `62${digits.slice(1)}`
    : digits.startsWith('62')
      ? digits
      : `62${digits}`;
  return `https://wa.me/${normalized}`;
}

export function createInitialFormData(
  regionals: Regional[],
  forcedRegionalCode?: string | null
): CertificateFormData {
  const defaultRegional =
    (forcedRegionalCode ? regionals.find((r) => r.code === forcedRegionalCode) : null) ??
    regionals.find((r) => r.code === 'PST') ??
    regionals[0];
  const today = getTodayIsoDate();
  return {
    regionalCode: defaultRegional?.code ?? 'PST',
    issueDate: today,
    isManualRegNumber: false,
    manualRegNumber: '',
    incrementCountersOnManual: false,

    birthName: '',
    birthPlace: '',
    birthDateText: '',
    address: '',
    formerReligion: 'KRISTEN',
    hideFormerReligion: false,
    idNumber: '',

    gender: '',
    nationality: 'WNI',
    countryName: 'Indonesia',

    photoDataUrl: '',
    photoPosition: 'none',

    ikrarDate: today,
    sundayWord: 'Ahad',
    ikrarLocation: defaultRegional?.defaultLocation ?? 'Yogyakarta, Indonesia',
    pengurusName: '',
    saksiName: '',
    showKuaColumn: true,
  };
}

export function formatNationalityLabel(cert: Pick<CertificateFormData, 'nationality' | 'countryName'>): string {
  if (cert.nationality === 'WNA') {
    return cert.countryName.trim() ? `WNA (${cert.countryName.trim()})` : 'WNA';
  }
  return 'WNI (Indonesia)';
}

export function exportCertificatesToCsv(certificates: CertificateRecord[], regionals: Regional[]): void {
  const regionalMap = new Map(regionals.map((r) => [r.code, r.name]));

  const headers = [
    'No. Registrasi',
    'No. Urut Global',
    'Kode Regional',
    'Wilayah Regional',
    'No. Urut Regional',
    'Tanggal Terbit',
    'Tanggal Ikrar',
    'Lokasi Ikrar',
    'Nama Lahir',
    'Jenis Kelamin',
    'Kewarganegaraan',
    'Negara',
    'Tempat Lahir',
    'Tanggal Lahir',
    'Alamat',
    'Agama Sebelumnya',
    'Sembunyikan Agama Sebelumnya',
    'NIK / SIM / Passport',
    'Pengurus / Team',
    'Saksi',
    'Tampilkan Kolom KUA',
    'Link Folder Google Drive',
    'Dibuat Pada',
  ];

  const escapeCsvCell = (value: unknown): string => {
    const str = String(value ?? '');
    if (/[",\n\r]/.test(str)) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };

  const rows = certificates.map((cert) => [
    cert.registrationNumber,
    cert.globalNumber ?? '-',
    cert.regionalCode,
    regionalMap.get(cert.regionalCode) ?? cert.regionalCode,
    cert.regionalNumber ?? '-',
    cert.issueDate,
    cert.ikrarDate,
    cert.ikrarLocation,
    cert.birthName,
    cert.gender || '-',
    cert.nationality || 'WNI',
    cert.countryName || (cert.nationality === 'WNA' ? '-' : 'Indonesia'),
    cert.birthPlace,
    cert.birthDateText,
    cert.address.replace(/\r?\n/g, ' '),
    cert.formerReligion,
    cert.hideFormerReligion ? 'Ya' : 'Tidak',
    cert.idNumber,
    cert.pengurusName,
    cert.saksiName,
    cert.showKuaColumn ? 'Ya' : 'Tidak',
    cert.driveFolderUrl || '',
    cert.createdAt,
  ]);

  const csvContent =
    '\uFEFF' +
    [headers, ...rows]
      .map((row) => row.map(escapeCsvCell).join(','))
      .join('\r\n');

  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `database-mualaf-mqc-${getTodayIsoDate()}.csv`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export function buildSpreadsheetTsv(certificates: CertificateRecord[], regionals: Regional[]): string {
  const regionalMap = new Map(regionals.map((r) => [r.code, r.name]));
  const headers = [
    'No',
    'No. Registrasi',
    'Tanggal Terbit',
    'Tanggal Ikrar',
    'Regional',
    'Wilayah',
    'Lokasi Ikrar',
    'Nama Lahir',
    'Jenis Kelamin',
    'Kewarganegaraan',
    'Tempat Lahir',
    'Tanggal Lahir',
    'Alamat',
    'Agama Sebelumnya',
    'NIK / SIM / Passport',
    'Pengurus',
    'Saksi',
    'Kolom KUA',
    'Link Google Drive',
  ];

  const clean = (val: unknown) => String(val ?? '').replace(/[\t\r\n]+/g, ' ').trim();

  const rows = certificates.map((cert, index) => [
    String(index + 1),
    clean(cert.registrationNumber),
    clean(cert.issueDate),
    clean(cert.ikrarDate),
    clean(cert.regionalCode),
    clean(regionalMap.get(cert.regionalCode) ?? cert.regionalCode),
    clean(cert.ikrarLocation),
    clean(cert.birthName),
    clean(cert.gender || '-'),
    clean(formatNationalityLabel(cert)),
    clean(cert.birthPlace),
    clean(cert.birthDateText),
    clean(cert.address),
    cert.hideFormerReligion ? '(Disembunyikan)' : clean(cert.formerReligion),
    clean(cert.idNumber),
    clean(cert.pengurusName),
    clean(cert.saksiName),
    cert.showKuaColumn ? 'Ya' : 'Tidak',
    clean(cert.driveFolderUrl || ''),
  ]);

  return [headers, ...rows].map((row) => row.join('\t')).join('\n');
}

export function formatIndonesianDateUppercase(isoDate: string): string {
  const trimmed = (isoDate || '').trim();
  if (!trimmed) return '';
  if (!/^\d{4}-\d{2}-\d{2}/.test(trimmed)) return trimmed.toUpperCase();
  const { year, month, day } = parseIsoDateParts(trimmed.slice(0, 10));
  const monthId = MONTHS_ID[Math.max(0, Math.min(11, month - 1))].toUpperCase();
  return `${String(day).padStart(2, '0')} ${monthId} ${year}`;
}

/**
 * Builds exact 12-column tab-separated rows matching "Database MQC 2026" -> Data_Mualaf:
 * Registration Number | Nama Lahir | Tempat Lahir | Tanggal Lahir | Alamat | Agama Sebelumnya |
 * NIK/SIM/PASSPORT No. | Tanggal Masuk Islam | Tempat Masuk Islam | Status Verifikasi |
 * Jenis Kelamin | Kewarganegaraan
 */
export function buildDatabaseMqc2026Tsv(certificates: CertificateRecord[]): string {
  const clean = (val: unknown) => String(val ?? '').replace(/[\t\r\n]+/g, ' ').trim();
  const rows = certificates.map((cert) => [
    clean(cert.registrationNumber),
    clean(cert.birthName).toUpperCase(),
    clean(cert.birthPlace).toUpperCase(),
    clean(cert.birthDateText).toUpperCase(),
    clean(cert.address).toUpperCase(),
    cert.hideFormerReligion ? '(DISEMBUNYIKAN)' : clean(cert.formerReligion).toUpperCase(),
    clean(cert.idNumber),
    formatIndonesianDateUppercase(cert.ikrarDate || cert.issueDate),
    clean(cert.ikrarLocation).toUpperCase(),
    'Terverifikasi',
    clean(cert.gender || '-'),
    clean(cert.nationality === 'WNA' ? cert.countryName || 'WNA' : 'WNI'),
  ]);
  return rows.map((r) => r.join('\t')).join('\n');
}
