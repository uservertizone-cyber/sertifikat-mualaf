import type {
  CertificateRecord,
  GenderOption,
  NationalityType,
  PortalUserAccount,
  Regional,
} from '../types/mqc';
import {
  formatIndonesianDateUppercase,
  formatNationalityLabel,
  getTodayIsoDate,
} from '../utils/certificateUtils';
import { clearInMemoryWorkspaceToken } from './googleDrive';

export const DEFAULT_DATA_SHEET_NAME = 'Data_Mualaf';
export const DEFAULT_USER_SHEET_NAME = 'User';

export const DATA_MUALAF_HEADERS = [
  'No. Registrasi',
  'Tanggal Terbit',
  'Tanggal Ikrar',
  'Kode Regional',
  'Wilayah Regional',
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
  'Waktu Input',
] as const;

export const USER_SHEET_HEADERS = [
  'Kode_Regional',
  'Wilayah',
  'Role',
  'Nama_PIC',
  'Password',
  'Status',
  'Email_Google',
] as const;

export function extractSpreadsheetId(input: string): string | null {
  const trimmed = (input || '').trim();
  if (!trimmed) return null;
  const urlMatch = /\/spreadsheets\/d\/([a-zA-Z0-9-_]+)/i.exec(trimmed);
  if (urlMatch?.[1]) return urlMatch[1];
  if (/^[a-zA-Z0-9-_]{20,}$/.test(trimmed)) return trimmed;
  return null;
}

async function sheetsFetchJson<T>(
  url: string,
  accessToken: string,
  init?: RequestInit
): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: {
      Authorization: `Bearer ${accessToken}`,
      ...(init?.headers ?? {}),
    },
  });

  if (res.status === 401) {
    clearInMemoryWorkspaceToken();
    throw new Error('Sesi Google Sheets berakhir. Silakan masuk ulang dengan akun Google.');
  }

  if (!res.ok) {
    let detail = '';
    try {
      const body = (await res.json()) as { error?: { message?: string } };
      detail = body?.error?.message ?? '';
    } catch {
      // ignore
    }
    throw new Error(detail || `Gagal mengakses Google Sheets (HTTP ${res.status}).`);
  }

  return (await res.json()) as T;
}

export interface SpreadsheetMetadata {
  spreadsheetId: string;
  title: string;
  sheetNames: string[];
}

export async function inspectSpreadsheetMetadata(
  accessToken: string,
  spreadsheetId: string
): Promise<SpreadsheetMetadata> {
  const url = `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
    spreadsheetId
  )}?fields=spreadsheetId,properties.title,sheets.properties.title`;

  const data = await sheetsFetchJson<{
    spreadsheetId: string;
    properties?: { title?: string };
    sheets?: { properties?: { title?: string } }[];
  }>(url, accessToken);

  return {
    spreadsheetId: data.spreadsheetId || spreadsheetId,
    title: data.properties?.title || 'Spreadsheet MQC',
    sheetNames: (data.sheets ?? [])
      .map((s) => s.properties?.title)
      .filter((t): t is string => Boolean(t)),
  };
}

function normalizeSheetKey(name: string): string {
  return (name || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '')
    .trim();
}

export function resolveBestSheetTab(
  sheetNames: string[],
  preferredName: string,
  kind: 'data' | 'user'
): string | null {
  if (!Array.isArray(sheetNames) || sheetNames.length === 0) return null;

  // 1. Exact case-insensitive match
  const exact = sheetNames.find(
    (s) => s.trim().toLowerCase() === preferredName.trim().toLowerCase()
  );
  if (exact) return exact;

  // 2. Normalized alphanumeric match (e.g. "Data Mualaf" matches "Data_Mualaf")
  const prefNorm = normalizeSheetKey(preferredName);
  if (prefNorm) {
    const normMatch = sheetNames.find((s) => normalizeSheetKey(s) === prefNorm);
    if (normMatch) return normMatch;
  }

  if (kind === 'user') {
    // Only match an explicit portal User/Akun tab, never a website Data_Users/Penulis table
    const userHint = sheetNames.find((s) =>
      /^(user|users|akun|akun_portal|portal_user|login_regional)$/i.test(s.trim())
    );
    return userHint ?? null;
  }

  // 3. Data tab keyword match
  const dataHint = sheetNames.find((s) =>
    /mualaf|sertifikat|database|rekap|master|arsip|data|form/i.test(s) &&
    !/^user(s)?$|^akun$/i.test(s.trim())
  );
  if (dataHint) return dataHint;

  // 4. Fallback: first tab that is not the User sheet
  const nonUser = sheetNames.find((s) => !/^user(s)?$|^akun$/i.test(s.trim()));
  return nonUser ?? sheetNames[0] ?? null;
}

export async function ensureSheetTabExists(
  accessToken: string,
  spreadsheetId: string,
  sheetName: string,
  headers: readonly string[]
): Promise<{ created: boolean; actualSheetName: string }> {
  const meta = await inspectSpreadsheetMetadata(accessToken, spreadsheetId);
  const kind: 'data' | 'user' =
    sheetName.trim().toLowerCase() === DEFAULT_USER_SHEET_NAME.toLowerCase() ? 'user' : 'data';
  const exactOrCaseMatch =
    meta.sheetNames.find((s) => s.trim().toLowerCase() === sheetName.trim().toLowerCase()) ??
    meta.sheetNames.find((s) => normalizeSheetKey(s) === normalizeSheetKey(sheetName)) ??
    (kind === 'data' ? resolveBestSheetTab(meta.sheetNames, sheetName, 'data') : null);

  if (exactOrCaseMatch) {
    // Check if row 1 is empty; if so, initialize headers
    const checkUrl = `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
      spreadsheetId
    )}/values/${encodeURIComponent(`'${exactOrCaseMatch}'!A1:Z1`)}`;
    const row1 = await sheetsFetchJson<{ values?: string[][] }>(checkUrl, accessToken);
    if (!row1.values || row1.values.length === 0 || row1.values[0].length === 0) {
      const updateUrl = `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
        spreadsheetId
      )}/values/${encodeURIComponent(`'${exactOrCaseMatch}'!A1`)}?valueInputOption=USER_ENTERED`;
      await sheetsFetchJson(updateUrl, accessToken, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ values: [Array.from(headers)] }),
      });
    }
    return { created: false, actualSheetName: exactOrCaseMatch };
  }

  // Create new sheet tab via batchUpdate
  const batchUrl = `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
    spreadsheetId
  )}:batchUpdate`;
  await sheetsFetchJson(batchUrl, accessToken, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      requests: [
        {
          addSheet: {
            properties: {
              title: sheetName,
            },
          },
        },
      ],
    }),
  });

  // Write header row
  const headerUrl = `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
    spreadsheetId
  )}/values/${encodeURIComponent(`'${sheetName}'!A1`)}?valueInputOption=USER_ENTERED`;
  await sheetsFetchJson(headerUrl, accessToken, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ values: [Array.from(headers)] }),
  });

  return { created: true, actualSheetName: sheetName };
}

function normalizeHeader(h: string): string {
  return (h || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

export function parseRegNumberCounters(regNumber: string): {
  globalNumber: number | null;
  regionalCode: string | null;
  regionalNumber: number | null;
} {
  const match = /(?:^|[^\d])(\d+)\s*\/\s*MQC\s*\/\s*([A-Za-z0-9_-]+)\s*\/\s*(\d+)/i.exec(
    regNumber || ''
  );
  if (!match) {
    return { globalNumber: null, regionalCode: null, regionalNumber: null };
  }
  return {
    globalNumber: Number(match[1]) || null,
    regionalCode: match[2].toUpperCase(),
    regionalNumber: Number(match[3]) || null,
  };
}

const MONTH_NAME_TO_NUMBER: Record<string, number> = {
  januari: 1,
  january: 1,
  jan: 1,
  februari: 2,
  february: 2,
  pebruari: 2,
  feb: 2,
  maret: 3,
  march: 3,
  mar: 3,
  april: 4,
  apr: 4,
  mei: 5,
  may: 5,
  juni: 6,
  june: 6,
  jun: 6,
  juli: 7,
  july: 7,
  jul: 7,
  agustus: 8,
  august: 8,
  agu: 8,
  ags: 8,
  aug: 8,
  september: 9,
  sept: 9,
  sep: 9,
  oktober: 10,
  october: 10,
  okt: 10,
  oct: 10,
  november: 11,
  nopember: 11,
  nov: 11,
  nop: 11,
  desember: 12,
  december: 12,
  des: 12,
  dec: 12,
};

function normalizeIsoDateString(raw: string): string {
  const s = (raw || '').trim();
  if (!s) return getTodayIsoDate();
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);

  // Handle DD/MM/YYYY or DD-MM-YYYY
  const dmy = /^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/.exec(s);
  if (dmy) {
    const d = dmy[1].padStart(2, '0');
    const m = dmy[2].padStart(2, '0');
    return `${dmy[3]}-${m}-${d}`;
  }

  // Handle Indonesian / English "07 DESEMBER 2026" or "15 November 2026"
  const idDate = /^(\d{1,2})(?:st|nd|rd|th)?[\s,.-]+([A-Za-z]+)[\s,.-]+(\d{4})$/i.exec(s);
  if (idDate) {
    const monthNum = MONTH_NAME_TO_NUMBER[idDate[2].toLowerCase()];
    if (monthNum) {
      const dd = idDate[1].padStart(2, '0');
      const mm = String(monthNum).padStart(2, '0');
      return `${idDate[3]}-${mm}-${dd}`;
    }
  }

  // Handle English "APRIL 14TH, 2000" or "November 15, 2026"
  const mdyText = /^([A-Za-z]+)[\s,.-]+(\d{1,2})(?:st|nd|rd|th)?[\s,.-]+(\d{4})$/i.exec(s);
  if (mdyText) {
    const monthNum = MONTH_NAME_TO_NUMBER[mdyText[1].toLowerCase()];
    if (monthNum) {
      const dd = mdyText[2].padStart(2, '0');
      const mm = String(monthNum).padStart(2, '0');
      return `${mdyText[3]}-${mm}-${dd}`;
    }
  }

  const parsed = new Date(s);
  if (!Number.isNaN(parsed.getTime())) {
    const yyyy = parsed.getFullYear();
    const mm = String(parsed.getMonth() + 1).padStart(2, '0');
    const dd = String(parsed.getDate()).padStart(2, '0');
    return `${yyyy}-${mm}-${dd}`;
  }
  return getTodayIsoDate();
}

function parseGenderValue(raw: string): GenderOption {
  const v = (raw || '').trim().toLowerCase();
  if (!v) return '';
  if (v === 'l' || v.includes('laki') || v.includes('pria') || v === 'male' || v === 'ikhwan') {
    return 'Laki-laki';
  }
  if (
    v === 'p' ||
    v.includes('perempuan') ||
    v.includes('wanita') ||
    v === 'female' ||
    v === 'akhwat'
  ) {
    return 'Perempuan';
  }
  return '';
}

function parseNationalityValue(raw: string, rawCountry = ''): {
  nationality: NationalityType;
  countryName: string;
} {
  const v = (raw || '').trim();
  const lower = v.toLowerCase();
  if (lower.includes('wna') || (rawCountry && rawCountry.toLowerCase() !== 'indonesia')) {
    const paren = /\(([^)]+)\)/.exec(v);
    return {
      nationality: 'WNA',
      countryName: rawCountry.trim() || paren?.[1]?.trim() || '',
    };
  }
  if (lower && !lower.includes('wni') && !lower.includes('indonesia')) {
    return { nationality: 'WNA', countryName: v };
  }
  return { nationality: 'WNI', countryName: 'Indonesia' };
}

const INDONESIAN_MONTHS = [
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
];

const RECOGNIZED_HEADER_PATTERNS: RegExp[] = [
  /\b(no|nomor|kode)\b.*(reg|surat|sertif|mqc)|registration\s*(no|number)|^no\s*reg$|^no\s*sertif|^no\s*surat$/,
  /nama.*lahir|nama.*mualaf|nama.*lengkap|nama.*asli|nama.*sebelum|nama.*peserta|nama.*ktp|birth.*name|^nama$|^name$|^mualaf$/,
  /alamat|address|domisili/,
  /nik|ktp|passport|paspor|sim|identitas/,
  /tgl.*ikrar|tanggal.*ikrar|tgl.*syahadat|tanggal.*syahadat|tgl.*masuk.*islam|tanggal.*masuk.*islam|hari.*tanggal|ikrar.*date|^tanggal$|^tgl$/,
  /kode.*reg|^regional$|cabang|wilayah|tempat.*masuk.*islam/,
  /agama/,
  /tempat.*lahir|tanggal.*lahir|tgl.*lahir|^ttl$/,
  /jenis.*kelamin|gender|kelamin|^jk$/,
];

const EXCLUDED_REG_HEADER_RE =
  /alamat|address|domisili|link|url|drive|folder|foto|gambar|file|lampiran|status|kirim|pengiriman|tanggal|tgl|waktu|nama|tempat|lokasi|agama|nik|ktp|hp|wa|telp|email|keterangan|catatan/;

const EXCLUDED_NAME_HEADER_RE =
  /pengurus|saksi|witness|regional|cabang|wilayah|pic|petugas|ustadz|pembimbing|negara|country|kua|kota|kabupaten|provinsi|tempat|lokasi|agama|alamat|address|domisili/;

function detectDataHeaderRowIndex(rows: string[][]): number {
  const maxCheck = Math.min(rows.length, 15);
  let bestIdx = 0;
  let bestScore = -1;

  for (let i = 0; i < maxCheck; i += 1) {
    const row = rows[i];
    if (!Array.isArray(row) || row.length === 0) continue;
    let score = 0;
    for (const cell of row) {
      const h = normalizeHeader(String(cell ?? ''));
      if (!h) continue;
      if (RECOGNIZED_HEADER_PATTERNS.some((pat) => pat.test(h))) {
        score += 1;
      }
    }
    if (score > bestScore) {
      bestScore = score;
      bestIdx = i;
    }
  }

  return bestScore >= 2 ? bestIdx : 0;
}

function isMqcRegNumberText(val: string): boolean {
  const s = (val || '').trim();
  if (!s || /^https?:\/\//i.test(s)) return false;
  return /(?:^|[^\d])\d+\s*\/\s*MQC\s*\//i.test(s);
}

function inferRegNumberColumnFromContent(
  rows: string[][],
  startRow: number,
  headers: string[]
): number {
  const counts = new Map<number, number>();
  const sampleIndices = new Set<number>();

  // Sample both first 80 data rows AND last 150 data rows (to catch recent #500-#605 entries)
  const topEnd = Math.min(rows.length, startRow + 80);
  for (let i = startRow; i < topEnd; i += 1) {
    sampleIndices.add(i);
  }
  const bottomStart = Math.max(startRow, rows.length - 150);
  for (let i = bottomStart; i < rows.length; i += 1) {
    sampleIndices.add(i);
  }

  for (const i of sampleIndices) {
    const row = rows[i];
    if (!Array.isArray(row)) continue;
    for (let c = 0; c < row.length; c += 1) {
      const header = headers[c] ?? '';
      if (/\b(alamat|address|domisili|link|url|drive)\b/.test(header)) continue;
      const val = String(row[c] ?? '').trim();
      if (isMqcRegNumberText(val)) {
        counts.set(c, (counts.get(c) ?? 0) + 1);
      }
    }
  }

  let bestCol = -1;
  let bestCount = 0;
  for (const [col, count] of counts.entries()) {
    if (count > bestCount) {
      bestCount = count;
      bestCol = col;
    }
  }
  return bestCount >= 1 ? bestCol : -1;
}

function inferBirthNameColumnFromHeadersOrContent(
  headers: string[],
  rows: string[][],
  startRow: number,
  regCol: number
): number {
  // 1. Any header containing "nama" or "name" that isn't pengurus/saksi/regional/alamat/etc.
  const broadHeaderIdx = headers.findIndex(
    (h) => /\bnama\b|\bname\b|\bmualaf\b/.test(h) && !EXCLUDED_NAME_HEADER_RE.test(h)
  );
  if (broadHeaderIdx !== -1) return broadHeaderIdx;

  // 2. Fallback by content: find column with alphabetic multi-letter strings (not dates, URLs, or pure numbers)
  const sampleEnd = Math.min(rows.length, startRow + 40);
  const colScores = new Map<number, number>();
  for (let i = startRow; i < sampleEnd; i += 1) {
    const row = rows[i];
    if (!Array.isArray(row)) continue;
    for (let c = 0; c < row.length; c += 1) {
      if (c === regCol) continue;
      const val = String(row[c] ?? '').trim();
      if (val.length < 3 || val.length > 80) continue;
      if (/^https?:\/\//i.test(val) || /^\d+$/.test(val) || /\//.test(val)) continue;
      if (/^[A-Za-zÀ-ÿ'.,\-\s]+$/.test(val) && /[A-Za-z]{3,}/.test(val)) {
        colScores.set(c, (colScores.get(c) ?? 0) + 1);
      }
    }
  }

  let bestCol = -1;
  let bestScore = 0;
  for (const [col, score] of colScores.entries()) {
    if (score > bestScore) {
      bestScore = score;
      bestCol = col;
    }
  }
  return bestScore >= 2 ? bestCol : -1;
}

export function parseDataMualafValues(rows: string[][]): CertificateRecord[] {
  if (!Array.isArray(rows) || rows.length < 2) return [];
  const headerRowIdx = detectDataHeaderRowIndex(rows);
  if (headerRowIdx >= rows.length - 1) return [];

  const headers = rows[headerRowIdx].map((h) => normalizeHeader(String(h ?? '')));

  const findCol = (patterns: RegExp[], exclude?: RegExp): number => {
    for (const pat of patterns) {
      const idx = headers.findIndex((h) => pat.test(h) && (!exclude || !exclude.test(h)));
      if (idx !== -1) return idx;
    }
    return -1;
  };

  // 1. Prefer content-based detection of the actual /MQC/ registration number column first
  // so headers like "Alamat Pengiriman Sertifikat" can NEVER be mistaken for No. Registrasi.
  let regNumberCol = inferRegNumberColumnFromContent(rows, headerRowIdx + 1, headers);

  // 2. Fallback to strict header matching (explicitly excluding alamat/link/tanggal/etc.)
  if (regNumberCol === -1) {
    regNumberCol = findCol(
      [
        /\bno\b.*\breg/,
        /\bnomor\b.*\breg/,
        /\bno\b.*\bsurat/,
        /\bnomor\b.*\bsurat/,
        /\bno\b.*\bsertif/,
        /\bnomor\b.*\bsertif/,
        /\bno\b.*\bmqc/,
        /\bkode\b.*\bsertif/,
        /registration\s*(no|number)/,
        /^registration$/,
        /^nomor$/,
      ],
      EXCLUDED_REG_HEADER_RE
    );
  }

  let birthNameCol = findCol(
    [
      /nama.*lahir/,
      /nama.*mualaf/,
      /nama.*lengkap/,
      /nama.*asli/,
      /nama.*sebelum/,
      /nama.*peserta/,
      /nama.*ktp/,
      /nama.*sesuai/,
      /birth.*name/,
      /^nama$/,
      /^mualaf$/,
    ],
    EXCLUDED_NAME_HEADER_RE
  );
  if (birthNameCol === -1) {
    birthNameCol = inferBirthNameColumnFromHeadersOrContent(
      headers,
      rows,
      headerRowIdx + 1,
      regNumberCol
    );
  }

  const colIdx = {
    regNumber: regNumberCol,
    issueDate: findCol([/tgl.*terbit/, /tanggal.*terbit/, /issue.*date/]),
    ikrarDate: findCol([
      /tgl.*ikrar/,
      /tanggal.*ikrar/,
      /tgl.*syahadat/,
      /tanggal.*syahadat/,
      /tgl.*masuk.*islam/,
      /tanggal.*masuk.*islam/,
      /masuk.*islam/,
      /hari.*tanggal/,
      /ikrar.*date/,
      /^tanggal$/,
      /^tgl$/,
    ], /tempat|lokasi/),
    regionalCode: findCol([/kode.*reg/, /^regional$/, /cabang/, /mqc.*reg/]),
    ikrarLocation: findCol([
      /lokasi.*ikrar/,
      /tempat.*ikrar/,
      /tempat.*masuk.*islam/,
      /lokasi.*masuk.*islam/,
      /tempat.*syahadat/,
      /lokasi/,
    ]),
    birthName: birthNameCol,
    gender: findCol([/jenis.*kelamin/, /gender/, /kelamin/, /^jk$/, /^l\s*p$/]),
    nationality: findCol([/kewarganegaraan/, /nationality/, /warga.*negara/, /wni.*wna/]),
    country: findCol([/^negara$/, /negara.*asal/, /asal.*negara/, /country/]),
    ttlCombined: findCol([/^ttl$/, /tempat.*(tgl|tanggal).*lahir/]),
    birthPlace: findCol([/tempat.*lahir/, /place.*birth/]),
    birthDate: findCol([/tanggal.*lahir/, /tgl.*lahir/, /date.*birth/]),
    address: findCol(
      [
        /^alamat$/,
        /alamat.*lengkap/,
        /alamat.*ktp/,
        /alamat.*domisili/,
        /alamat.*tinggal/,
        /^address$/,
        /alamat/,
        /address/,
        /domisili/,
      ],
      /email/
    ),
    formerReligion: findCol([
      /agama.*sebelum/,
      /agama.*asal/,
      /agama.*lama/,
      /former.*religion/,
      /^agama$/,
    ]),
    idNumber: findCol([/nik/, /ktp/, /passport/, /paspor/, /sim/, /identitas/], /alamat|address/),
    pengurus: findCol([/pengurus/, /team/, /pembimbing/, /ustadz/, /petugas/]),
    saksi: findCol([/saksi/, /witness/]),
    kua: findCol([/kua/]),
    driveUrl: findCol([/drive/, /folder/, /dokumen/, /berkas/, /link/, /lampiran/]),
    createdAt: findCol([/waktu.*input/, /created/, /timestamp/, /tgl.*input/, /tanggal.*input/]),
  };

  // Never allow regNumber column to collide with the address column
  if (colIdx.regNumber !== -1 && colIdx.regNumber === colIdx.address) {
    colIdx.regNumber = -1;
  }

  const getCell = (row: string[], idx: number): string =>
    idx >= 0 && idx < row.length ? String(row[idx] ?? '').trim() : '';

  const parsedRecords: CertificateRecord[] = [];

  for (let i = headerRowIdx + 1; i < rows.length; i += 1) {
    const row = rows[i];
    if (!row || row.every((cell) => !String(cell ?? '').trim())) continue;

    const birthName = getCell(row, colIdx.birthName);
    let regNumber = getCell(row, colIdx.regNumber);

    // Secondary row-level scan for an MQC registration number if column shifted or was blank
    if (!regNumber || !isMqcRegNumberText(regNumber)) {
      const mqcCell = row
        .map((c) => String(c ?? '').trim())
        .find((val) => isMqcRegNumberText(val));
      if (mqcCell) regNumber = mqcCell;
    }

    if (!birthName && !regNumber) continue;

    const regParsed = parseRegNumberCounters(regNumber);
    const regionalCode = (getCell(row, colIdx.regionalCode) || regParsed.regionalCode || 'PST')
      .toUpperCase()
      .trim();

    const rawIssue = getCell(row, colIdx.issueDate);
    const rawIkrar = getCell(row, colIdx.ikrarDate);
    const ikrarDate = normalizeIsoDateString(rawIkrar || rawIssue);
    const issueDate = normalizeIsoDateString(rawIssue || rawIkrar);

    const rawReligion = getCell(row, colIdx.formerReligion);
    const hideFormerReligion = rawReligion.toLowerCase().includes('disembunyikan');

    const { nationality, countryName } = parseNationalityValue(
      getCell(row, colIdx.nationality),
      getCell(row, colIdx.country)
    );

    const rawKua = getCell(row, colIdx.kua).toLowerCase();
    const showKuaColumn = rawKua ? rawKua === 'ya' || rawKua === 'yes' || rawKua === 'true' : true;

    const rawDriveCell = getCell(row, colIdx.driveUrl);
    const detectedDriveUrl = /^https?:\/\//i.test(rawDriveCell)
      ? rawDriveCell
      : row
          .map((cell) => String(cell ?? '').trim())
          .find((val) => /^https?:\/\/(drive|docs)\.google\.com\//i.test(val)) ?? '';
    const driveUrl = detectedDriveUrl;
    const createdAtRaw = getCell(row, colIdx.createdAt);

    let parsedBirthPlace = getCell(row, colIdx.birthPlace);
    let parsedBirthDate = getCell(row, colIdx.birthDate);
    if ((!parsedBirthPlace || !parsedBirthDate) && colIdx.ttlCombined >= 0) {
      const ttlRaw = getCell(row, colIdx.ttlCombined);
      if (ttlRaw.includes(',')) {
        const [p, ...rest] = ttlRaw.split(',');
        if (!parsedBirthPlace) parsedBirthPlace = p.trim();
        if (!parsedBirthDate) parsedBirthDate = rest.join(',').trim();
      } else if (!parsedBirthPlace) {
        parsedBirthPlace = ttlRaw;
      }
    }

    parsedRecords.push({
      id: `sheet-r${i + 1}-${regNumber || 'row'}-${birthName.slice(0, 18)}`.replace(/\s+/g, '_'),
      registrationNumber: regNumber || `ROW-${i}`,
      globalNumber: regParsed.globalNumber,
      regionalNumber: regParsed.regionalNumber,
      regionalCode,
      issueDate,
      isManualRegNumber: false,
      manualRegNumber: '',
      incrementCountersOnManual: false,
      birthName: birthName.toUpperCase(),
      birthPlace: parsedBirthPlace.toUpperCase(),
      birthDateText: parsedBirthDate.toUpperCase(),
      address: getCell(row, colIdx.address).toUpperCase(),
      formerReligion: hideFormerReligion ? '' : rawReligion.toUpperCase(),
      hideFormerReligion,
      idNumber: getCell(row, colIdx.idNumber).toUpperCase(),
      gender: parseGenderValue(getCell(row, colIdx.gender)),
      nationality,
      countryName,
      photoDataUrl: '',
      photoPosition: 'none',
      ikrarDate,
      sundayWord: 'Ahad',
      ikrarLocation: getCell(row, colIdx.ikrarLocation) || 'Indonesia',
      pengurusName: getCell(row, colIdx.pengurus).toUpperCase(),
      saksiName: getCell(row, colIdx.saksi).toUpperCase(),
      showKuaColumn,
      driveFolderUrl: /^https?:\/\//i.test(driveUrl) ? driveUrl : undefined,
      source: 'sheet',
      createdAt: createdAtRaw || `${issueDate}T00:00:00.000Z`,
      updatedAt: createdAtRaw || `${issueDate}T00:00:00.000Z`,
    });
  }

  // Preserve sheet order if already newest-first (e.g. #605 at row 2 down to older rows);
  // only reverse if the sheet is stored oldest-first (#1 at row 2 up to #605 at bottom).
  const firstWithNum = parsedRecords.find((r) => typeof r.globalNumber === 'number');
  const lastWithNum = [...parsedRecords].reverse().find((r) => typeof r.globalNumber === 'number');
  const isAlreadyDescending =
    firstWithNum?.globalNumber !== undefined &&
    firstWithNum.globalNumber !== null &&
    lastWithNum?.globalNumber !== undefined &&
    lastWithNum.globalNumber !== null &&
    firstWithNum.globalNumber > lastWithNum.globalNumber;

  return isAlreadyDescending ? parsedRecords : parsedRecords.reverse();
}

export function parseUserSheetValues(rows: string[][]): PortalUserAccount[] {
  if (!Array.isArray(rows) || rows.length < 2) return [];
  const headers = rows[0].map((h) => normalizeHeader(String(h ?? '')));

  // Guard: ignore website/CMS user tables (e.g. Data_Users with ID_User / Email / Penulis)
  const hasPortalRegionalCol = headers.some((h) =>
    /kode.*reg|^regional$|^cabang$|^wilayah$/.test(h)
  );
  const looksLikeCmsUsersTable =
    headers.some((h) => /\bemail\b|foto.*profil|id.*user/.test(h)) && !hasPortalRegionalCol;
  if (looksLikeCmsUsersTable) {
    return [];
  }

  const findCol = (patterns: RegExp[], fallback: number): number => {
    for (const pat of patterns) {
      const idx = headers.findIndex((h) => pat.test(h));
      if (idx !== -1) return idx;
    }
    return fallback;
  };

  const idxCode = findCol([/kode/, /regional/, /cabang/, /username/], 0);
  const idxWilayah = findCol([/wilayah/, /nama.*cabang/, /region.*name/], 1);
  const idxRole = findCol([/role/, /akses/, /level/, /peran/], 2);
  const idxPic = findCol([/pic/, /koordinator/, /nama.*user/, /admin/], 3);
  const idxPass = findCol([/pass/, /sandi/, /pin/, /kode.*akses/], 4);
  const idxStatus = findCol([/status/, /aktif/, /active/], 5);
  const idxEmail = findCol([/email.*google/, /google.*email/, /email/, /gmail/, /akun.*drive/], 6);

  const getCell = (row: string[], idx: number): string =>
    idx >= 0 && idx < row.length ? String(row[idx] ?? '').trim() : '';

  const users: PortalUserAccount[] = [];
  for (let i = 1; i < rows.length; i += 1) {
    const row = rows[i];
    if (!row || row.every((c) => !String(c ?? '').trim())) continue;

    const regionalCode = getCell(row, idxCode).toUpperCase();
    const password = getCell(row, idxPass);
    if (!regionalCode || !password) continue;

    const rawRole = getCell(row, idxRole).toLowerCase();
    const role = rawRole.includes('pusat') || regionalCode === 'PUSAT' ? 'pusat' : 'regional';

    const rawStatus = getCell(row, idxStatus).toLowerCase();
    const active =
      rawStatus === '' ||
      rawStatus === 'aktif' ||
      rawStatus === 'active' ||
      rawStatus === 'ya' ||
      rawStatus === 'true';

    const googleEmail = getCell(row, idxEmail);

    users.push({
      regionalCode,
      wilayah: getCell(row, idxWilayah) || regionalCode,
      role,
      pic: getCell(row, idxPic) || '-',
      password,
      active,
      googleEmail: googleEmail || undefined,
    });
  }

  return users;
}

export async function fetchDataMualafFromGoogleApi(
  accessToken: string,
  spreadsheetId: string,
  sheetName: string = DEFAULT_DATA_SHEET_NAME
): Promise<{
  records: CertificateRecord[];
  actualSheetName: string;
  rawRowCount: number;
  allSheetNames: string[];
}> {
  const meta = await inspectSpreadsheetMetadata(accessToken, spreadsheetId);
  const preferredTab = resolveBestSheetTab(meta.sheetNames, sheetName, 'data');
  if (!preferredTab) {
    return {
      records: [],
      actualSheetName: sheetName,
      rawRowCount: 0,
      allSheetNames: meta.sheetNames,
    };
  }

  const readTab = async (tabName: string): Promise<{ rows: string[][]; records: CertificateRecord[] }> => {
    const url = `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
      spreadsheetId
    )}/values/${encodeURIComponent(`'${tabName}'!A1:AZ10000`)}`;
    const data = await sheetsFetchJson<{ values?: string[][] }>(url, accessToken);
    const rows = data.values ?? [];
    return { rows, records: parseDataMualafValues(rows) };
  };

  let bestTab = preferredTab;
  const primary = await readTab(preferredTab);
  let bestRecords = primary.records;
  let bestRawCount = primary.rows.length;

  // If the preferred tab has very few or 0 rows, automatically scan other non-User tabs in the spreadsheet
  // so a spreadsheet whose 605+ records live on a differently named tab (e.g., "Database", "Form Responses 1", "2026") is always found!
  const otherCandidateTabs = meta.sheetNames.filter(
    (name) => name !== preferredTab && !/^user(s)?$|^akun$/i.test(name.trim())
  );

  if (bestRecords.length === 0 && otherCandidateTabs.length > 0) {
    const rangesQuery = otherCandidateTabs
      .slice(0, 8)
      .map((name) => `ranges=${encodeURIComponent(`'${name}'!A1:AZ10000`)}`)
      .join('&');
    try {
      const batchUrl = `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
        spreadsheetId
      )}/values:batchGet?${rangesQuery}`;
      const batchRes = await sheetsFetchJson<{
        valueRanges?: { range?: string; values?: string[][] }[];
      }>(batchUrl, accessToken);

      const valueRanges = batchRes.valueRanges ?? [];
      for (let i = 0; i < valueRanges.length; i += 1) {
        const candidateName = otherCandidateTabs[i];
        if (!candidateName) continue;
        const rows = valueRanges[i]?.values ?? [];
        const parsed = parseDataMualafValues(rows);
        if (parsed.length > bestRecords.length) {
          bestRecords = parsed;
          bestTab = candidateName;
          bestRawCount = rows.length;
        }
      }
    } catch {
      // Fallback gracefully to primary result if batchGet fails
    }
  }

  return {
    records: bestRecords,
    actualSheetName: bestTab,
    rawRowCount: bestRawCount,
    allSheetNames: meta.sheetNames,
  };
}

export async function fetchPortalUsersFromGoogleApi(
  accessToken: string,
  spreadsheetId: string,
  sheetName: string = DEFAULT_USER_SHEET_NAME
): Promise<{ users: PortalUserAccount[]; exists: boolean; actualSheetName: string }> {
  const meta = await inspectSpreadsheetMetadata(accessToken, spreadsheetId);
  const matched = resolveBestSheetTab(meta.sheetNames, sheetName, 'user');
  if (!matched) {
    return { users: [], exists: false, actualSheetName: sheetName };
  }

  const url = `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
    spreadsheetId
  )}/values/${encodeURIComponent(`'${matched}'!A1:G500`)}`;

  const data = await sheetsFetchJson<{ values?: string[][] }>(url, accessToken);
  return {
    users: parseUserSheetValues(data.values ?? []),
    exists: true,
    actualSheetName: matched,
  };
}

function parseCsvToRows(csvText: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let inQuotes = false;

  for (let i = 0; i < csvText.length; i += 1) {
    const ch = csvText[i];
    const next = csvText[i + 1];

    if (inQuotes) {
      if (ch === '"' && next === '"') {
        cell += '"';
        i += 1;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        cell += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(cell);
      cell = '';
    } else if (ch === '\r' && next === '\n') {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
      i += 1;
    } else if (ch === '\n' || ch === '\r') {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else {
      cell += ch;
    }
  }

  if (cell.length > 0 || row.length > 0) {
    row.push(cell);
    rows.push(row);
  }

  return rows;
}

function isHtmlPayload(contentType: string, text: string): boolean {
  const trimmed = text.trimStart();
  return (
    contentType.includes('text/html') ||
    trimmed.startsWith('<!DOCTYPE') ||
    trimmed.startsWith('<html') ||
    trimmed.startsWith('<HTML')
  );
}

async function fetchPublicSheetCsvRows(
  spreadsheetId: string,
  sheetName?: string
): Promise<string[][] | null> {
  const sheetParam = sheetName ? `&sheet=${encodeURIComponent(sheetName)}` : '';
  // CRITICAL: Always pass &headers=1 so Google gviz never merges top data rows into row 1!
  const directUrl = `https://docs.google.com/spreadsheets/d/${encodeURIComponent(
    spreadsheetId
  )}/gviz/tq?tqx=out:csv&headers=1${sheetParam}`;

  // 1. Attempt direct browser fetch first
  try {
    const res = await fetch(directUrl, { method: 'GET' });
    if (res.ok) {
      const contentType = (res.headers.get('content-type') || '').toLowerCase();
      const text = await res.text();
      if (!isHtmlPayload(contentType, text) && text.trim().length > 0) {
        return parseCsvToRows(text);
      }
    }
  } catch {
    // Fall through to server-side proxy (handles CORS/redirect restrictions cleanly)
  }

  // 2. Fallback via server-side proxy (/api/sheets/public-csv)
  try {
    const proxyParams = new URLSearchParams({ spreadsheetId });
    if (sheetName) proxyParams.set('sheet', sheetName);
    const proxyRes = await fetch(`/api/sheets/public-csv?${proxyParams.toString()}`, {
      method: 'GET',
    });
    if (!proxyRes.ok) return null;
    const contentType = (proxyRes.headers.get('content-type') || '').toLowerCase();
    const text = await proxyRes.text();
    if (isHtmlPayload(contentType, text) || !text.trim()) return null;
    return parseCsvToRows(text);
  } catch {
    return null;
  }
}

export async function fetchPublicMualafAndUsersFallback(
  spreadsheetId: string,
  dataSheetName: string = DEFAULT_DATA_SHEET_NAME,
  userSheetName: string = DEFAULT_USER_SHEET_NAME
): Promise<{
  records: CertificateRecord[];
  users: PortalUserAccount[];
  reachable: boolean;
  actualSheetName?: string;
}> {
  try {
    // Try configured tab, default first sheet, and common Indonesian MQC sheet tab names
    const candidateTabNames = Array.from(
      new Set([
        dataSheetName,
        '',
        'Data_Mualaf',
        'Data Mualaf',
        'Database Mualaf',
        'Database',
        'Sertifikat',
        'Form Responses 1',
      ])
    );

    const [primaryDataRows, firstSheetRows, userRows] = await Promise.all([
      fetchPublicSheetCsvRows(spreadsheetId, dataSheetName),
      fetchPublicSheetCsvRows(spreadsheetId),
      fetchPublicSheetCsvRows(spreadsheetId, userSheetName),
    ]);

    let bestRows: string[][] | null = primaryDataRows ?? firstSheetRows;
    let bestRecords = primaryDataRows ? parseDataMualafValues(primaryDataRows) : [];
    let bestTabName = dataSheetName;

    if (firstSheetRows) {
      const firstParsed = parseDataMualafValues(firstSheetRows);
      if (firstParsed.length > bestRecords.length) {
        bestRecords = firstParsed;
        bestRows = firstSheetRows;
        bestTabName = 'Tab Utama';
      }
    }

    // If still 0 records, probe the remaining common tab names
    if (bestRecords.length === 0) {
      for (const tab of candidateTabNames.slice(2)) {
        const rows = await fetchPublicSheetCsvRows(spreadsheetId, tab);
        if (!rows) continue;
        const parsed = parseDataMualafValues(rows);
        if (parsed.length > bestRecords.length) {
          bestRecords = parsed;
          bestRows = rows;
          bestTabName = tab;
        }
      }
    }

    if (!bestRows && !userRows) {
      return { records: [], users: [], reachable: false };
    }

    return {
      records: bestRecords,
      users: userRows ? parseUserSheetValues(userRows) : [],
      reachable: true,
      actualSheetName: bestTabName,
    };
  } catch {
    return { records: [], users: [], reachable: false };
  }
}

function buildStandardMualafRow(
  cert: CertificateRecord,
  regionalMap: Map<string, string>
): string[] {
  const regionalName = regionalMap.get(cert.regionalCode) ?? cert.regionalCode;
  const natLabel = formatNationalityLabel(cert);
  const addressClean = (cert.address || '').replace(/\r?\n/g, ' ');
  const religionVal = cert.hideFormerReligion ? '(Disembunyikan)' : cert.formerReligion || '';
  const safeIdNumber = /^\d{12,}$/.test((cert.idNumber || '').trim())
    ? `'${cert.idNumber.trim()}`
    : cert.idNumber || '';

  return [
    cert.registrationNumber,
    cert.issueDate,
    cert.ikrarDate,
    cert.regionalCode,
    regionalName,
    cert.ikrarLocation,
    cert.birthName,
    cert.gender || '-',
    natLabel,
    cert.birthPlace,
    cert.birthDateText,
    addressClean,
    religionVal,
    safeIdNumber,
    cert.pengurusName,
    cert.saksiName,
    cert.showKuaColumn ? 'Ya' : 'Tidak',
    cert.driveFolderUrl || '',
    cert.createdAt,
  ];
}

function buildRecordRowByHeaders(
  headers: string[],
  cert: CertificateRecord,
  regionalMap: Map<string, string>,
  rowSeqNumber: number
): string[] {
  const regionalName = regionalMap.get(cert.regionalCode) ?? cert.regionalCode;
  const natLabel = formatNationalityLabel(cert);
  const addressClean = (cert.address || '').replace(/\r?\n/g, ' ');
  const religionVal = cert.hideFormerReligion ? '(Disembunyikan)' : cert.formerReligion || '';
  const safeIdNumber = /^\d{12,}$/.test((cert.idNumber || '').trim())
    ? `'${cert.idNumber.trim()}`
    : cert.idNumber || '';

  const ikrarDateObj = cert.ikrarDate ? new Date(`${cert.ikrarDate}T00:00:00`) : new Date();
  const validIkrarDate = !Number.isNaN(ikrarDateObj.getTime());
  const ikrarMonthId = validIkrarDate ? INDONESIAN_MONTHS[ikrarDateObj.getMonth()] || '' : '';
  const ikrarYear = validIkrarDate ? String(ikrarDateObj.getFullYear()) : '';

  if (headers.length === 0) {
    return buildStandardMualafRow(cert, regionalMap);
  }

  let matchedCoreField = false;

  const mapped = headers.map((rawHeader) => {
    const h = normalizeHeader(rawHeader);
    if (!h) return '';

    if (/^no$|^no\s*urut$|^nomor\s*urut$/.test(h)) {
      return String(rowSeqNumber);
    }
    if (/alamat|address|domisili/.test(h) && !/email/.test(h)) {
      return addressClean;
    }
    if (
      !EXCLUDED_REG_HEADER_RE.test(h) &&
      /\bno\b.*\breg|\bnomor\b.*\breg|\bno\b.*\bsurat|\bnomor\b.*\bsurat|\bno\b.*\bsertif|\bnomor\b.*\bsertif|\bno\b.*\bmqc|registration/.test(
        h
      )
    ) {
      matchedCoreField = true;
      return cert.registrationNumber;
    }
    if (/tgl.*terbit|tanggal.*terbit|issue.*date/.test(h)) return cert.issueDate;
    if (
      /tgl.*ikrar|tanggal.*ikrar|tgl.*syahadat|tanggal.*syahadat|tgl.*masuk.*islam|tanggal.*masuk.*islam|hari.*tanggal|ikrar.*date|^tanggal$|^tgl$/.test(
        h
      ) &&
      !/tempat|lokasi/.test(h)
    ) {
      return cert.ikrarDate;
    }
    if (/^bulan$/.test(h)) return ikrarMonthId;
    if (/^tahun$/.test(h)) return ikrarYear;
    if (/kode.*reg|^regional$|cabang|mqc.*reg/.test(h)) return cert.regionalCode;
    if (/wilayah|nama.*regional|daerah/.test(h)) return regionalName;
    if (/lokasi.*ikrar|tempat.*ikrar|tempat.*masuk.*islam|lokasi.*masuk.*islam|lokasi/.test(h)) {
      return cert.ikrarLocation;
    }
    if (/status.*verifikasi/.test(h)) return 'Terverifikasi';
    if (/nama.*lahir|nama.*mualaf|nama.*lengkap|birth.*name|^nama$/.test(h)) {
      matchedCoreField = true;
      return cert.birthName;
    }
    if (/jenis.*kelamin|gender|kelamin|^jk$|^l\s*p$/.test(h)) return cert.gender || '-';
    if (/kewarganegaraan|nationality|warga.*negara|wni.*wna/.test(h)) return natLabel;
    if (/^negara$|negara.*asal|asal.*negara|country/.test(h)) return cert.countryName || 'Indonesia';
    if (/^ttl$|tempat.*(tgl|tanggal).*lahir/.test(h)) {
      return [cert.birthPlace, cert.birthDateText].filter(Boolean).join(', ');
    }
    if (/tempat.*lahir|place.*birth/.test(h)) return cert.birthPlace;
    if (/tanggal.*lahir|tgl.*lahir|date.*birth/.test(h)) return cert.birthDateText;
    if (/alamat|address|domisili/.test(h)) return addressClean;
    if (/agama.*sebelum|agama.*asal|agama.*lama|former.*religion|^agama$/.test(h)) {
      return religionVal;
    }
    if (/nik|ktp|passport|paspor|sim|identitas/.test(h)) return safeIdNumber;
    if (/pengurus|team|pembimbing|ustadz|petugas/.test(h)) return cert.pengurusName;
    if (/saksi|witness/.test(h)) return cert.saksiName;
    if (/kua/.test(h)) return cert.showKuaColumn ? 'Ya' : 'Tidak';
    if (/drive|folder|dokumen|berkas|link|lampiran/.test(h)) return cert.driveFolderUrl || '';
    if (/waktu.*input|created|timestamp|tgl.*input|tanggal.*input/.test(h)) return cert.createdAt;
    return '';
  });

  // Safeguard: never append an empty row if custom headers had zero recognized core columns
  if (!matchedCoreField) {
    return buildStandardMualafRow(cert, regionalMap);
  }

  return mapped;
}

export async function appendMualafRowsToGoogleApi(params: {
  accessToken: string;
  spreadsheetId: string;
  sheetName?: string;
  records: CertificateRecord[];
  regionals: Regional[];
}): Promise<{ inserted: number; actualSheetName: string; updatedRange?: string }> {
  const {
    accessToken,
    spreadsheetId,
    sheetName = DEFAULT_DATA_SHEET_NAME,
    records,
    regionals,
  } = params;

  const { actualSheetName } = await ensureSheetTabExists(
    accessToken,
    spreadsheetId,
    sheetName,
    DATA_MUALAF_HEADERS
  );

  // Read top 6 rows (A1:AZ6) so we detect the true header row even if row 1 is a title banner,
  // and read column A to calculate auto-increment No if the sheet has a "No" column.
  const [headerPreviewRes, colARes] = await Promise.all([
    sheetsFetchJson<{ values?: string[][] }>(
      `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
        spreadsheetId
      )}/values/${encodeURIComponent(`'${actualSheetName}'!A1:AZ6`)}`,
      accessToken
    ),
    sheetsFetchJson<{ values?: string[][] }>(
      `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
        spreadsheetId
      )}/values/${encodeURIComponent(`'${actualSheetName}'!A1:A5000`)}`,
      accessToken
    ),
  ]);

  const previewRows = headerPreviewRes.values ?? [];
  const headerRowIdx = detectDataHeaderRowIndex(previewRows);
  const existingHeaders = previewRows[headerRowIdx] ?? [];
  const colAValues = colARes.values ?? [];
  let maxSeqInColA = 0;
  for (let r = headerRowIdx + 1; r < colAValues.length; r += 1) {
    const rawCell = String(colAValues[r]?.[0] ?? '').trim();
    if (/^\d+$/.test(rawCell)) {
      const n = Number(rawCell);
      if (n > maxSeqInColA) maxSeqInColA = n;
    }
  }
  const baseSeq =
    maxSeqInColA > 0
      ? maxSeqInColA
      : Math.max(0, colAValues.length - (headerRowIdx + 1));

  const regionalMap = new Map(regionals.map((r) => [r.code, r.name]));
  const rowsToAppend = records.map((rec, idx) =>
    buildRecordRowByHeaders(existingHeaders, rec, regionalMap, baseSeq + idx + 1)
  );

  const appendRange = `'${actualSheetName}'!A${headerRowIdx + 1}:AZ`;
  const appendUrl = `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
    spreadsheetId
  )}/values/${encodeURIComponent(appendRange)}:append?valueInputOption=USER_ENTERED&insertDataOption=INSERT_ROWS`;

  const appendRes = await sheetsFetchJson<{
    updates?: { updatedRange?: string; updatedRows?: number };
  }>(appendUrl, accessToken, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ values: rowsToAppend }),
  });

  return {
    inserted: appendRes.updates?.updatedRows ?? rowsToAppend.length,
    actualSheetName,
    updatedRange: appendRes.updates?.updatedRange,
  };
}

export async function deleteMualafRowsFromGoogleApi(params: {
  accessToken: string;
  spreadsheetId: string;
  sheetName?: string;
  targetRecords: CertificateRecord[];
}): Promise<{ deletedCount: number; actualSheetName: string }> {
  const {
    accessToken,
    spreadsheetId,
    sheetName = DEFAULT_DATA_SHEET_NAME,
    targetRecords,
  } = params;

  if (targetRecords.length === 0) {
    return { deletedCount: 0, actualSheetName: sheetName };
  }

  // Fetch sheetId (integer grid ID) & sheet title
  const metaUrl = `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
    spreadsheetId
  )}?fields=sheets.properties(sheetId,title)`;
  const metaData = await sheetsFetchJson<{
    sheets?: { properties?: { sheetId?: number; title?: string } }[];
  }>(metaUrl, accessToken);

  const matchedSheet = (metaData.sheets ?? []).find(
    (s) => s.properties?.title?.trim().toLowerCase() === sheetName.trim().toLowerCase()
  );
  if (!matchedSheet?.properties || typeof matchedSheet.properties.sheetId !== 'number') {
    throw new Error(`Tab "${sheetName}" tidak ditemukan di Google Sheets.`);
  }

  const actualSheetName = matchedSheet.properties.title || sheetName;
  const sheetId = matchedSheet.properties.sheetId;

  // Read live rows to safely verify row indices before deleting
  const valuesUrl = `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
    spreadsheetId
  )}/values/${encodeURIComponent(`'${actualSheetName}'!A1:AZ5000`)}`;
  const valuesRes = await sheetsFetchJson<{ values?: string[][] }>(valuesUrl, accessToken);
  const allRows = valuesRes.values ?? [];
  if (allRows.length < 2) {
    return { deletedCount: 0, actualSheetName };
  }

  const headerRowIdx = detectDataHeaderRowIndex(allRows);
  const headers = allRows[headerRowIdx].map((h) => normalizeHeader(String(h ?? '')));
  const findCol = (patterns: RegExp[]): number => {
    for (const pat of patterns) {
      const idx = headers.findIndex((h) => pat.test(h));
      if (idx !== -1) return idx;
    }
    return -1;
  };

  const regCol = findCol([
    /no.*reg/,
    /nomor.*reg/,
    /no.*surat/,
    /nomor.*surat/,
    /no.*sertifikat/,
    /nomor.*sertifikat/,
    /registration/,
  ]);
  const nameCol = findCol([/nama.*lahir/, /nama.*mualaf/, /nama.*lengkap/, /birth.*name/, /^nama$/]);

  const norm = (s: string) => (s || '').trim().toUpperCase().replace(/\s+/g, ' ');
  const rowMatchesRecord = (rowIdx: number, rec: CertificateRecord): boolean => {
    const row = allRows[rowIdx];
    if (!row) return false;
    const sheetReg = regCol >= 0 ? norm(String(row[regCol] ?? '')) : '';
    const sheetNameVal = nameCol >= 0 ? norm(String(row[nameCol] ?? '')) : '';
    const targetReg = norm(rec.registrationNumber);
    const targetName = norm(rec.birthName);
    if (regCol >= 0 && nameCol >= 0) {
      return sheetReg === targetReg && sheetNameVal === targetName;
    }
    if (regCol >= 0) return sheetReg === targetReg;
    if (nameCol >= 0) return sheetNameVal === targetName;
    return false;
  };

  const zeroBasedRowsToDelete = new Set<number>();

  for (const target of targetRecords) {
    // 1. Prefer exact row number encoded in sheet-r{1-based-row}-... ID when still verified
    const rowMatch = /^sheet-r(\d+)-/i.exec(target.id);
    if (rowMatch) {
      const candidateZeroIdx = Number(rowMatch[1]) - 1;
      if (
        candidateZeroIdx > headerRowIdx &&
        candidateZeroIdx < allRows.length &&
        !zeroBasedRowsToDelete.has(candidateZeroIdx) &&
        rowMatchesRecord(candidateZeroIdx, target)
      ) {
        zeroBasedRowsToDelete.add(candidateZeroIdx);
        continue;
      }
    }

    // 2. Fallback: find matching row scanning from bottom to top (preserve earlier original row)
    for (let i = allRows.length - 1; i > headerRowIdx; i -= 1) {
      if (zeroBasedRowsToDelete.has(i)) continue;
      if (rowMatchesRecord(i, target)) {
        zeroBasedRowsToDelete.add(i);
        break;
      }
    }
  }

  if (zeroBasedRowsToDelete.size === 0) {
    return { deletedCount: 0, actualSheetName };
  }

  // CRITICAL: Sort descending so deleting lower rows never shifts earlier row indices
  const sortedDesc = Array.from(zeroBasedRowsToDelete).sort((a, b) => b - a);
  const requests = sortedDesc.map((rowIndex) => ({
    deleteDimension: {
      range: {
        sheetId,
        dimension: 'ROWS',
        startIndex: rowIndex,
        endIndex: rowIndex + 1,
      },
    },
  }));

  const batchUrl = `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
    spreadsheetId
  )}:batchUpdate`;

  await sheetsFetchJson(batchUrl, accessToken, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ requests }),
  });

  return { deletedCount: sortedDesc.length, actualSheetName };
}

export async function clearMualafSheetInGoogleApi(params: {
  accessToken: string;
  spreadsheetId: string;
  sheetName?: string;
}): Promise<{ deletedCount: number; actualSheetName: string }> {
  const { accessToken, spreadsheetId, sheetName = DEFAULT_DATA_SHEET_NAME } = params;

  const meta = await inspectSpreadsheetMetadata(accessToken, spreadsheetId);
  const actualSheetName = resolveBestSheetTab(meta.sheetNames, sheetName, 'data') || sheetName;

  const readUrl = `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
    spreadsheetId
  )}/values/${encodeURIComponent(`'${actualSheetName}'!A1:AZ10000`)}`;
  const readRes = await sheetsFetchJson<{ values?: string[][] }>(readUrl, accessToken);
  const allRows = readRes.values ?? [];
  if (allRows.length <= 1) {
    return { deletedCount: 0, actualSheetName };
  }

  const headerRowIdx = detectDataHeaderRowIndex(allRows);
  const dataStartRowOneBased = headerRowIdx + 2;
  const deletedCount = Math.max(0, allRows.length - (headerRowIdx + 1));
  if (deletedCount === 0) {
    return { deletedCount: 0, actualSheetName };
  }

  const clearRange = `'${actualSheetName}'!A${dataStartRowOneBased}:AZ10000`;
  const clearUrl = `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
    spreadsheetId
  )}/values/${encodeURIComponent(clearRange)}:clear`;

  await sheetsFetchJson(clearUrl, accessToken, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({}),
  });

  return { deletedCount, actualSheetName };
}

export async function seedUserSheetInGoogleApi(params: {
  accessToken: string;
  spreadsheetId: string;
  sheetName?: string;
  regionals: Regional[];
  pusatPassword: string;
}): Promise<{ addedCount: number; actualSheetName: string }> {
  const {
    accessToken,
    spreadsheetId,
    sheetName = DEFAULT_USER_SHEET_NAME,
    regionals,
    pusatPassword,
  } = params;

  const { actualSheetName } = await ensureSheetTabExists(
    accessToken,
    spreadsheetId,
    sheetName,
    USER_SHEET_HEADERS
  );

  const existing = await fetchPortalUsersFromGoogleApi(
    accessToken,
    spreadsheetId,
    actualSheetName
  );
  const existingCodes = new Set(existing.users.map((u) => u.regionalCode.toUpperCase()));

  const rowsToAdd: string[][] = [];
  if (!existingCodes.has('PUSAT')) {
    rowsToAdd.push([
      'PUSAT',
      'Nasional (Semua Regional)',
      'pusat',
      'Admin Pusat MQC',
      pusatPassword,
      'Aktif',
      '',
    ]);
  }

  for (const reg of regionals) {
    const code = reg.code.toUpperCase();
    if (existingCodes.has(code)) continue;
    rowsToAdd.push([
      code,
      reg.name,
      'regional',
      reg.pic || '-',
      reg.accessCode || code,
      reg.isActive === false ? 'Nonaktif' : 'Aktif',
      reg.googleEmail || '',
    ]);
  }

  if (rowsToAdd.length > 0) {
    const appendUrl = `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
      spreadsheetId
    )}/values/${encodeURIComponent(`'${actualSheetName}'!A1`)}:append?valueInputOption=USER_ENTERED&insertDataOption=INSERT_ROWS`;
    await sheetsFetchJson(appendUrl, accessToken, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ values: rowsToAdd }),
    });
  }

  return { addedCount: rowsToAdd.length, actualSheetName };
}

export async function upsertUserRowInGoogleApi(params: {
  accessToken: string;
  spreadsheetId: string;
  sheetName?: string;
  user: PortalUserAccount;
}): Promise<{ updated: boolean; actualSheetName: string }> {
  const { accessToken, spreadsheetId, sheetName = DEFAULT_USER_SHEET_NAME, user } = params;

  const { actualSheetName } = await ensureSheetTabExists(
    accessToken,
    spreadsheetId,
    sheetName,
    USER_SHEET_HEADERS
  );

  const readUrl = `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
    spreadsheetId
  )}/values/${encodeURIComponent(`'${actualSheetName}'!A1:G500`)}`;
  const readRes = await sheetsFetchJson<{ values?: string[][] }>(readUrl, accessToken);
  const allRows = readRes.values ?? [];

  const targetCode = user.regionalCode.trim().toUpperCase();
  const rowPayload = [
    targetCode,
    user.wilayah,
    user.role,
    user.pic,
    user.password,
    user.active ? 'Aktif' : 'Nonaktif',
    user.googleEmail || '',
  ];

  // Find existing row index (1-based for Sheets A1 notation)
  let foundRowNum = -1;
  for (let i = 1; i < allRows.length; i += 1) {
    const code = String(allRows[i]?.[0] ?? '')
      .trim()
      .toUpperCase();
    if (code === targetCode) {
      foundRowNum = i + 1;
      break;
    }
  }

  if (foundRowNum > 0) {
    const updateUrl = `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
      spreadsheetId
    )}/values/${encodeURIComponent(`'${actualSheetName}'!A${foundRowNum}:G${foundRowNum}`)}?valueInputOption=USER_ENTERED`;
    await sheetsFetchJson(updateUrl, accessToken, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ values: [rowPayload] }),
    });
    return { updated: true, actualSheetName };
  }

  const appendUrl = `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
    spreadsheetId
  )}/values/${encodeURIComponent(`'${actualSheetName}'!A1`)}:append?valueInputOption=USER_ENTERED&insertDataOption=INSERT_ROWS`;
  await sheetsFetchJson(appendUrl, accessToken, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ values: [rowPayload] }),
  });

  return { updated: false, actualSheetName };
}
