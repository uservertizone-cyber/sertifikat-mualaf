import type {
  CertificateRecord,
  GenderOption,
  NationalityType,
  PortalUserAccount,
  Regional,
} from '../types/mqc';
import { formatNationalityLabel, getTodayIsoDate } from '../utils/certificateUtils';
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

export async function ensureSheetTabExists(
  accessToken: string,
  spreadsheetId: string,
  sheetName: string,
  headers: readonly string[]
): Promise<{ created: boolean; actualSheetName: string }> {
  const meta = await inspectSpreadsheetMetadata(accessToken, spreadsheetId);
  const exactOrCaseMatch = meta.sheetNames.find(
    (s) => s.trim().toLowerCase() === sheetName.trim().toLowerCase()
  );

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
  const match = /^\s*(\d+)\s*\/\s*MQC\s*\/\s*([A-Za-z0-9_-]+)\s*\/\s*(\d+)/i.exec(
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

export function parseDataMualafValues(rows: string[][]): CertificateRecord[] {
  if (!Array.isArray(rows) || rows.length < 2) return [];
  const headers = rows[0].map((h) => normalizeHeader(String(h ?? '')));

  const findCol = (patterns: RegExp[]): number => {
    for (const pat of patterns) {
      const idx = headers.findIndex((h) => pat.test(h));
      if (idx !== -1) return idx;
    }
    return -1;
  };

  const colIdx = {
    regNumber: findCol([/no.*reg/, /nomor.*reg/, /nomor.*surat/, /no.*sertifikat/, /registration/]),
    issueDate: findCol([/tgl.*terbit/, /tanggal.*terbit/, /issue.*date/]),
    ikrarDate: findCol([/tgl.*ikrar/, /tanggal.*ikrar/, /tanggal.*syahadat/, /ikrar.*date/, /^tanggal$/]),
    regionalCode: findCol([/kode.*reg/, /^regional$/, /cabang/]),
    ikrarLocation: findCol([/lokasi.*ikrar/, /tempat.*ikrar/, /lokasi/]),
    birthName: findCol([/nama.*lahir/, /nama.*mualaf/, /nama.*lengkap/, /birth.*name/, /^nama$/]),
    gender: findCol([/jenis.*kelamin/, /gender/, /kelamin/, /^jk$/]),
    nationality: findCol([/kewarganegaraan/, /nationality/, /warga.*negara/, /wni.*wna/]),
    country: findCol([/^negara$/, /negara.*asal/, /country/]),
    birthPlace: findCol([/tempat.*lahir/, /place.*birth/]),
    birthDate: findCol([/tanggal.*lahir/, /tgl.*lahir/, /date.*birth/]),
    address: findCol([/alamat/, /address/, /domisili/]),
    formerReligion: findCol([/agama.*sebelum/, /agama.*asal/, /former.*religion/, /^agama$/]),
    idNumber: findCol([/nik/, /ktp/, /passport/, /paspor/, /sim/, /identitas/]),
    pengurus: findCol([/pengurus/, /team/, /pembimbing/, /ustadz/]),
    saksi: findCol([/saksi/, /witness/]),
    kua: findCol([/kua/]),
    driveUrl: findCol([/drive/, /folder/, /dokumen/, /berkas/, /link/]),
    createdAt: findCol([/waktu.*input/, /created/, /timestamp/]),
  };

  const getCell = (row: string[], idx: number): string =>
    idx >= 0 && idx < row.length ? String(row[idx] ?? '').trim() : '';

  const parsedRecords: CertificateRecord[] = [];

  for (let i = 1; i < rows.length; i += 1) {
    const row = rows[i];
    if (!row || row.every((cell) => !String(cell ?? '').trim())) continue;

    const birthName = getCell(row, colIdx.birthName);
    const regNumber = getCell(row, colIdx.regNumber);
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

    const driveUrl = getCell(row, colIdx.driveUrl);
    const createdAtRaw = getCell(row, colIdx.createdAt);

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
      birthPlace: getCell(row, colIdx.birthPlace).toUpperCase(),
      birthDateText: getCell(row, colIdx.birthDate).toUpperCase(),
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

  return parsedRecords.reverse();
}

export function parseUserSheetValues(rows: string[][]): PortalUserAccount[] {
  if (!Array.isArray(rows) || rows.length < 2) return [];
  const headers = rows[0].map((h) => normalizeHeader(String(h ?? '')));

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

    users.push({
      regionalCode,
      wilayah: getCell(row, idxWilayah) || regionalCode,
      role,
      pic: getCell(row, idxPic) || '-',
      password,
      active,
    });
  }

  return users;
}

export async function fetchDataMualafFromGoogleApi(
  accessToken: string,
  spreadsheetId: string,
  sheetName: string = DEFAULT_DATA_SHEET_NAME
): Promise<{ records: CertificateRecord[]; actualSheetName: string }> {
  const meta = await inspectSpreadsheetMetadata(accessToken, spreadsheetId);
  const matched = meta.sheetNames.find(
    (s) => s.trim().toLowerCase() === sheetName.trim().toLowerCase()
  );
  if (!matched) {
    return { records: [], actualSheetName: sheetName };
  }

  const url = `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
    spreadsheetId
  )}/values/${encodeURIComponent(`'${matched}'!A1:Z5000`)}`;

  const data = await sheetsFetchJson<{ values?: string[][] }>(url, accessToken);
  return {
    records: parseDataMualafValues(data.values ?? []),
    actualSheetName: matched,
  };
}

export async function fetchPortalUsersFromGoogleApi(
  accessToken: string,
  spreadsheetId: string,
  sheetName: string = DEFAULT_USER_SHEET_NAME
): Promise<{ users: PortalUserAccount[]; exists: boolean; actualSheetName: string }> {
  const meta = await inspectSpreadsheetMetadata(accessToken, spreadsheetId);
  const matched = meta.sheetNames.find(
    (s) => s.trim().toLowerCase() === sheetName.trim().toLowerCase()
  );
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

function buildRecordRowByHeaders(
  headers: string[],
  cert: CertificateRecord,
  regionalMap: Map<string, string>
): string[] {
  const regionalName = regionalMap.get(cert.regionalCode) ?? cert.regionalCode;
  const natLabel = formatNationalityLabel(cert);
  const addressClean = (cert.address || '').replace(/\r?\n/g, ' ');
  const religionVal = cert.hideFormerReligion ? '(Disembunyikan)' : cert.formerReligion || '';

  if (headers.length === 0) {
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
      cert.idNumber,
      cert.pengurusName,
      cert.saksiName,
      cert.showKuaColumn ? 'Ya' : 'Tidak',
      cert.driveFolderUrl || '',
      cert.createdAt,
    ];
  }

  return headers.map((rawHeader) => {
    const h = normalizeHeader(rawHeader);
    if (/no.*reg|nomor.*reg|nomor.*surat|no.*sertifikat|registration/.test(h)) {
      return cert.registrationNumber;
    }
    if (/tgl.*terbit|tanggal.*terbit|issue.*date/.test(h)) return cert.issueDate;
    if (/tgl.*ikrar|tanggal.*ikrar|tanggal.*syahadat|ikrar.*date|^tanggal$/.test(h)) {
      return cert.ikrarDate;
    }
    if (/kode.*reg|^regional$|cabang/.test(h)) return cert.regionalCode;
    if (/wilayah/.test(h)) return regionalName;
    if (/lokasi.*ikrar|tempat.*ikrar|lokasi/.test(h)) return cert.ikrarLocation;
    if (/nama.*lahir|nama.*mualaf|nama.*lengkap|birth.*name|^nama$/.test(h)) return cert.birthName;
    if (/jenis.*kelamin|gender|kelamin|^jk$/.test(h)) return cert.gender || '-';
    if (/kewarganegaraan|nationality|warga.*negara|wni.*wna/.test(h)) return natLabel;
    if (/^negara$|negara.*asal|country/.test(h)) return cert.countryName || 'Indonesia';
    if (/tempat.*lahir|place.*birth/.test(h)) return cert.birthPlace;
    if (/tanggal.*lahir|tgl.*lahir|date.*birth/.test(h)) return cert.birthDateText;
    if (/alamat|address|domisili/.test(h)) return addressClean;
    if (/agama.*sebelum|agama.*asal|former.*religion|^agama$/.test(h)) return religionVal;
    if (/nik|ktp|passport|paspor|sim|identitas/.test(h)) return cert.idNumber;
    if (/pengurus|team|pembimbing|ustadz/.test(h)) return cert.pengurusName;
    if (/saksi|witness/.test(h)) return cert.saksiName;
    if (/kua/.test(h)) return cert.showKuaColumn ? 'Ya' : 'Tidak';
    if (/drive|folder|dokumen|berkas|link/.test(h)) return cert.driveFolderUrl || '';
    if (/waktu.*input|created|timestamp/.test(h)) return cert.createdAt;
    return '';
  });
}

export async function appendMualafRowsToGoogleApi(params: {
  accessToken: string;
  spreadsheetId: string;
  sheetName?: string;
  records: CertificateRecord[];
  regionals: Regional[];
}): Promise<{ inserted: number; actualSheetName: string }> {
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

  // Read existing header row so we align columns even on custom existing Data_Mualaf sheets
  const headerUrl = `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
    spreadsheetId
  )}/values/${encodeURIComponent(`'${actualSheetName}'!A1:Z1`)}`;
  const headerRes = await sheetsFetchJson<{ values?: string[][] }>(headerUrl, accessToken);
  const existingHeaders = headerRes.values?.[0] ?? [];

  const regionalMap = new Map(regionals.map((r) => [r.code, r.name]));
  const rowsToAppend = records.map((rec) =>
    buildRecordRowByHeaders(existingHeaders, rec, regionalMap)
  );

  const appendUrl = `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
    spreadsheetId
  )}/values/${encodeURIComponent(`'${actualSheetName}'!A1`)}:append?valueInputOption=USER_ENTERED&insertDataOption=INSERT_ROWS`;

  await sheetsFetchJson(appendUrl, accessToken, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ values: rowsToAppend }),
  });

  return { inserted: rowsToAppend.length, actualSheetName };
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
  )}/values/${encodeURIComponent(`'${actualSheetName}'!A1:F500`)}`;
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
    )}/values/${encodeURIComponent(`'${actualSheetName}'!A${foundRowNum}:F${foundRowNum}`)}?valueInputOption=USER_ENTERED`;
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
