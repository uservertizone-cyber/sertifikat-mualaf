import {
  matchCertificatesWithDriveItems,
  MQC_DRIVE_PARENT_FOLDER_ID,
  type DriveArchiveItem,
} from '../services/googleDrive';
import {
  DEFAULT_DATA_SHEET_NAME,
  DEFAULT_USER_SHEET_NAME,
  parseDataMualafValues,
  parseRegNumberCounters,
  parseUserSheetValues,
} from '../services/googleSheets';
import type {
  CertificateRecord,
  MqcDatabase,
  PortalUserAccount,
  Regional,
} from '../types/mqc';
import { formatNationalityLabel } from './certificateUtils';

export type SheetsConnectionMode = 'google_api' | 'apps_script';

export interface SheetsSyncConfig {
  mode: SheetsConnectionMode;
  spreadsheetId: string;
  spreadsheetTitle?: string;
  dataSheetName: string;
  userSheetName: string;
  webhookUrl: string;
  autoSync: boolean;
  locked?: boolean;
  lastSyncedAt?: string;
}

export const APPS_SCRIPT_TEMPLATE = `// MQC Certify — Sinkronisasi 2 Arah (Sheet: Data_Mualaf & User + Link Drive)
var DATA_SHEET = "Data_Mualaf";
var USER_SHEET = "User";
var DRIVE_FOLDER_ID = "${MQC_DRIVE_PARENT_FOLDER_ID}";

function normKey(s) {
  return String(s || "").toLowerCase().replace(/[^a-z0-9]+/g, "");
}

function findOrCreateSheet(ss, preferredName, headers, isDataSheet) {
  var sheets = ss.getSheets();
  var prefNorm = normKey(preferredName);
  var found = null;
  for (var i = 0; i < sheets.length; i++) {
    if (normKey(sheets[i].getName()) === prefNorm) {
      found = sheets[i];
      break;
    }
  }
  // Jika tab Data_Mualaf kosong (<= 1 baris) atau belum ada, cari tab non-User dengan baris data terbanyak
  if (isDataSheet && (!found || found.getLastRow() <= 1)) {
    var bestSheet = found;
    var bestRows = found ? found.getLastRow() : 0;
    for (var j = 0; j < sheets.length; j++) {
      var nm = sheets[j].getName().trim();
      if (/^user(s)?$|^akun$/i.test(nm)) continue;
      var lr = sheets[j].getLastRow();
      if (lr > bestRows) {
        bestRows = lr;
        bestSheet = sheets[j];
      }
    }
    if (bestSheet) found = bestSheet;
  }
  if (!found) {
    found = ss.insertSheet(preferredName);
  }
  if (found.getLastRow() === 0 && headers && headers.length > 0) {
    found.appendRow(headers);
  }
  return found;
}

function listDriveItemsSafe(folderId) {
  var items = [];
  try {
    var root = DriveApp.getFolderById(folderId);
    var subFolders = root.getFolders();
    var containerFolders = [];
    while (subFolders.hasNext() && items.length < 800) {
      var f = subFolders.next();
      items.push({ id: f.getId(), name: f.getName(), webViewLink: f.getUrl(), isFolder: true });
      if (!/\\d+[_\\/\\-\\s]+MQC[_\\/\\-\\s]+/i.test(f.getName()) && containerFolders.length < 20) {
        containerFolders.push(f);
      }
    }
    var files = root.getFiles();
    while (files.hasNext() && items.length < 800) {
      var fl = files.next();
      items.push({ id: fl.getId(), name: fl.getName(), webViewLink: fl.getUrl(), isFolder: false });
    }
    for (var k = 0; k < containerFolders.length && items.length < 1000; k++) {
      var cf = containerFolders[k];
      var nf = cf.getFolders();
      while (nf.hasNext() && items.length < 1000) {
        var sub = nf.next();
        items.push({ id: sub.getId(), name: sub.getName(), webViewLink: sub.getUrl(), isFolder: true });
      }
      var nfl = cf.getFiles();
      while (nfl.hasNext() && items.length < 1000) {
        var sfl = nfl.next();
        items.push({ id: sfl.getId(), name: sfl.getName(), webViewLink: sfl.getUrl(), isFolder: false });
      }
    }
  } catch (err) {
    // Abaikan jika izin DriveApp belum diberikan
  }
  return items;
}

function doGet(e) {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var dataSh = findOrCreateSheet(ss, DATA_SHEET, [
    "No. Registrasi", "Tanggal Terbit", "Tanggal Ikrar", "Kode Regional",
    "Wilayah Regional", "Lokasi Ikrar", "Nama Lahir", "Jenis Kelamin",
    "Kewarganegaraan", "Tempat Lahir", "Tanggal Lahir", "Alamat",
    "Agama Sebelumnya", "NIK / SIM / Passport", "Pengurus", "Saksi",
    "Kolom KUA", "Link Google Drive", "Waktu Input"
  ], true);
  var userSh = findOrCreateSheet(ss, USER_SHEET, [
    "Kode_Regional", "Wilayah", "Role", "Nama_PIC", "Password", "Status"
  ], false);

  var allNames = ss.getSheets().map(function(s) { return s.getName(); });
  var dataVals = dataSh.getDataRange().getDisplayValues();
  var userVals = userSh.getDataRange().getDisplayValues();

  var payload = {
    status: "ok",
    spreadsheetId: ss.getId(),
    spreadsheetTitle: ss.getName(),
    dataSheetName: dataSh.getName(),
    userSheetName: userSh.getName(),
    allSheetNames: allNames,
    dataMualaf: dataVals,
    users: userVals,
    driveItems: listDriveItemsSafe(DRIVE_FOLDER_ID)
  };

  return ContentService
    .createTextOutput(JSON.stringify(payload))
    .setMimeType(ContentService.MimeType.JSON);
}

function doPost(e) {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var body = JSON.parse(e.postData.contents || "{}");
  var action = body.action || "append_mualaf";

  if (action === "upsert_users" || action === "upsert_user") {
    var userSh = findOrCreateSheet(ss, USER_SHEET, [
      "Kode_Regional", "Wilayah", "Role", "Nama_PIC", "Password", "Status"
    ], false);
    var items = Array.isArray(body.users) ? body.users : (body.user ? [body.user] : []);
    var existing = userSh.getDataRange().getDisplayValues();

    items.forEach(function(u) {
      var code = String(u.regionalCode || "").toUpperCase().trim();
      if (!code) return;
      var rowVals = [
        code,
        u.wilayah || code,
        u.role || "regional",
        u.pic || "-",
        u.password || code,
        u.active === false ? "Nonaktif" : "Aktif"
      ];
      var foundRow = -1;
      for (var i = 1; i < existing.length; i++) {
        if (String(existing[i][0] || "").toUpperCase().trim() === code) {
          foundRow = i + 1;
          break;
        }
      }
      if (foundRow > 0) {
        userSh.getRange(foundRow, 1, 1, 6).setValues([rowVals]);
      } else {
        userSh.appendRow(rowVals);
        existing.push(rowVals);
      }
    });

    return ContentService
      .createTextOutput(JSON.stringify({ status: "ok", updatedUsers: items.length }))
      .setMimeType(ContentService.MimeType.JSON);
  }

  var dataSh = findOrCreateSheet(ss, DATA_SHEET, [
    "No. Registrasi", "Tanggal Terbit", "Tanggal Ikrar", "Kode Regional",
    "Wilayah Regional", "Lokasi Ikrar", "Nama Lahir", "Jenis Kelamin",
    "Kewarganegaraan", "Tempat Lahir", "Tanggal Lahir", "Alamat",
    "Agama Sebelumnya", "NIK / SIM / Passport", "Pengurus", "Saksi",
    "Kolom KUA", "Link Google Drive", "Waktu Input"
  ], true);
  var rows = Array.isArray(body.rows) ? body.rows : [body];

  rows.forEach(function(item) {
    dataSh.appendRow([
      item.registrationNumber || "",
      item.issueDate || "",
      item.ikrarDate || "",
      item.regionalCode || "",
      item.regionalName || "",
      item.ikrarLocation || "",
      item.birthName || "",
      item.gender || "",
      item.nationalityLabel || "",
      item.birthPlace || "",
      item.birthDateText || "",
      item.address || "",
      item.formerReligion || "",
      item.idNumber || "",
      item.pengurusName || "",
      item.saksiName || "",
      item.showKuaColumn ? "Ya" : "Tidak",
      item.driveFolderUrl || "",
      item.createdAt || new Date().toISOString()
    ]);
  });

  return ContentService
    .createTextOutput(JSON.stringify({ status: "ok", inserted: rows.length }))
    .setMimeType(ContentService.MimeType.JSON);
}`;

function normalizeSheetMatrix(input: unknown): string[][] {
  if (!Array.isArray(input) || input.length === 0) return [];
  if (Array.isArray(input[0])) {
    return (input as unknown[][]).map((row) =>
      Array.isArray(row) ? row.map((cell) => String(cell ?? '')) : []
    );
  }
  // Support Apps Script returning array of plain objects (e.g. [{ "No. Registrasi": "...", ... }])
  if (typeof input[0] === 'object' && input[0] !== null) {
    const objRows = input as Record<string, unknown>[];
    const headerSet = new Set<string>();
    for (const r of objRows.slice(0, 20)) {
      Object.keys(r).forEach((k) => headerSet.add(k));
    }
    const headers = Array.from(headerSet);
    return [
      headers,
      ...objRows.map((r) => headers.map((h) => String(r[h] ?? ''))),
    ];
  }
  return [];
}

async function fetchAppsScriptTextWithFallback(cleanUrl: string): Promise<string> {
  // 1. Direct browser fetch first
  try {
    const res = await fetch(cleanUrl, { method: 'GET', redirect: 'follow' });
    if (res.ok) {
      return await res.text();
    }
  } catch {
    // Fall through to server-side proxy to bypass browser CORS/302 restrictions
  }

  // 2. Server-side proxy fallback (/api/sheets/apps-script)
  const proxyRes = await fetch(
    `/api/sheets/apps-script?url=${encodeURIComponent(cleanUrl)}`,
    { method: 'GET' }
  );
  if (!proxyRes.ok) {
    let errText = '';
    try {
      const errJson = (await proxyRes.json()) as { error?: string };
      errText = errJson.error || '';
    } catch {
      // ignore
    }
    throw new Error(
      errText || `Gagal membaca data dari Google Sheets Web App (HTTP ${proxyRes.status}).`
    );
  }
  return await proxyRes.text();
}

export async function fetchAllFromAppsScript(webhookUrl: string): Promise<{
  spreadsheetId?: string;
  dataSheetName?: string;
  userSheetName?: string;
  title: string;
  records: CertificateRecord[];
  users: PortalUserAccount[];
  matchedDriveCount: number;
  rawRowCount: number;
}> {
  const cleanUrl = webhookUrl.trim();
  if (!cleanUrl || !/^https:\/\/script\.google\.com\//i.test(cleanUrl)) {
    throw new Error(
      'URL harus berasal dari Google Apps Script Web App (https://script.google.com/...).'
    );
  }
  if (/\/dev(\?|$)/i.test(cleanUrl)) {
    throw new Error(
      'URL Apps Script masih berakhiran "/dev". Gunakan URL deployment produksi yang berakhiran "/exec" dengan akses "Siapa saja (Anyone)".'
    );
  }

  const rawText = await fetchAppsScriptTextWithFallback(cleanUrl);
  const trimmed = rawText.trimStart();
  if (
    trimmed.startsWith('<!DOCTYPE') ||
    trimmed.startsWith('<html') ||
    trimmed.startsWith('<HTML')
  ) {
    throw new Error(
      'Apps Script mengembalikan halaman login/HTML, bukan data JSON. Pastikan di Apps Script Anda sudah klik Terapkan → Deployment Baru → Aplikasi Web, set "Yang memiliki akses" ke "Siapa saja (Anyone)", dan tempel URL /exec terbaru.'
    );
  }

  let json: {
    spreadsheetId?: string;
    spreadsheetTitle?: string;
    dataSheetName?: string;
    userSheetName?: string;
    dataMualaf?: unknown;
    data?: unknown;
    rows?: unknown;
    records?: unknown;
    values?: unknown;
    users?: unknown;
    driveItems?: DriveArchiveItem[];
    error?: string;
  };
  try {
    json = JSON.parse(rawText);
  } catch {
    throw new Error(
      'Respons dari Apps Script tidak berformat JSON valid. Perbarui kode Apps Script menggunakan tombol "Salin Script 2 Arah" lalu lakukan Deployment Baru.'
    );
  }

  if (json.error) {
    throw new Error(`Apps Script melaporkan kesalahan: ${json.error}`);
  }

  const rawDataMatrix = normalizeSheetMatrix(
    json.dataMualaf ?? json.data ?? json.rows ?? json.records ?? json.values ?? []
  );
  const rawUserMatrix = normalizeSheetMatrix(json.users ?? []);

  let records = parseDataMualafValues(rawDataMatrix);
  let matchedDriveCount = 0;

  if (Array.isArray(json.driveItems) && json.driveItems.length > 0 && records.length > 0) {
    const driveMap = matchCertificatesWithDriveItems(records, json.driveItems);
    records = records.map((rec) => {
      if (rec.driveFolderUrl) return rec;
      const found = driveMap.get(rec.id);
      if (!found) return rec;
      matchedDriveCount += 1;
      return {
        ...rec,
        driveFolderId: found.id,
        driveFolderUrl: found.webViewLink,
      };
    });
  }

  return {
    spreadsheetId: json.spreadsheetId || undefined,
    dataSheetName: json.dataSheetName || undefined,
    userSheetName: json.userSheetName || undefined,
    title: json.spreadsheetTitle || 'Spreadsheet MQC',
    records,
    users: parseUserSheetValues(rawUserMatrix),
    matchedDriveCount,
    rawRowCount: rawDataMatrix.length,
  };
}

export async function pushRowsToGoogleSheets(
  webhookUrl: string,
  certificates: CertificateRecord[],
  regionals: Regional[]
): Promise<void> {
  const cleanUrl = webhookUrl.trim();
  if (!cleanUrl || !/^https:\/\/script\.google\.com\//i.test(cleanUrl)) {
    throw new Error(
      'URL harus berasal dari Google Apps Script Web App (https://script.google.com/...).'
    );
  }

  const regionalMap = new Map(regionals.map((r) => [r.code, r.name]));

  const rows = certificates.map((cert) => ({
    registrationNumber: cert.registrationNumber,
    issueDate: cert.issueDate,
    ikrarDate: cert.ikrarDate,
    regionalCode: cert.regionalCode,
    regionalName: regionalMap.get(cert.regionalCode) ?? cert.regionalCode,
    ikrarLocation: cert.ikrarLocation,
    birthName: cert.birthName,
    gender: cert.gender || '-',
    nationalityLabel: formatNationalityLabel(cert),
    birthPlace: cert.birthPlace,
    birthDateText: cert.birthDateText,
    address: cert.address.replace(/\r?\n/g, ' '),
    formerReligion: cert.hideFormerReligion ? '(Disembunyikan)' : cert.formerReligion,
    idNumber: cert.idNumber,
    pengurusName: cert.pengurusName,
    saksiName: cert.saksiName,
    showKuaColumn: cert.showKuaColumn,
    driveFolderUrl: cert.driveFolderUrl || '',
    createdAt: cert.createdAt,
  }));

  await fetch(cleanUrl, {
    method: 'POST',
    mode: 'no-cors',
    headers: {
      'Content-Type': 'text/plain;charset=utf-8',
    },
    body: JSON.stringify({ action: 'append_mualaf', rows }),
  });
}

export async function pushUsersToAppsScript(
  webhookUrl: string,
  users: PortalUserAccount[]
): Promise<void> {
  const cleanUrl = webhookUrl.trim();
  if (!cleanUrl || !/^https:\/\/script\.google\.com\//i.test(cleanUrl)) {
    throw new Error(
      'URL harus berasal dari Google Apps Script Web App (https://script.google.com/...).'
    );
  }

  await fetch(cleanUrl, {
    method: 'POST',
    mode: 'no-cors',
    headers: {
      'Content-Type': 'text/plain;charset=utf-8',
    },
    body: JSON.stringify({ action: 'upsert_users', users }),
  });
}

export function mergeSyncedSheetData(
  prev: MqcDatabase,
  sheetRecords: CertificateRecord[],
  sheetUsers: PortalUserAccount[]
): MqcDatabase {
  // 1. Index existing records to preserve local-only photos & Drive links
  const localByReg = new Map<string, CertificateRecord>();
  const localByNameKey = new Map<string, CertificateRecord>();
  for (const cert of prev.certificates) {
    const regKey = (cert.registrationNumber || cert.id).trim().toUpperCase();
    localByReg.set(regKey, cert);
    const nameKey = `${(cert.birthName || '').trim().toUpperCase()}|${(cert.idNumber || '').trim().toUpperCase()}`;
    if (cert.birthName.trim()) {
      localByNameKey.set(nameKey, cert);
    }
  }

  const seenKeys = new Set<string>();
  const seenNameKeys = new Set<string>();
  const usedIds = new Set<string>();
  const makeUniqueId = (candidate: string): string => {
    const base = candidate || `mqc-${Date.now()}`;
    if (!usedIds.has(base)) {
      usedIds.add(base);
      return base;
    }
    let suffix = 2;
    while (usedIds.has(`${base}-${suffix}`)) {
      suffix += 1;
    }
    const unique = `${base}-${suffix}`;
    usedIds.add(unique);
    return unique;
  };

  const mergedCertificates: CertificateRecord[] = [];
  const hasFreshSheetData = sheetRecords.length > 0;

  for (const sheetCert of sheetRecords) {
    const key = (sheetCert.registrationNumber || sheetCert.id).trim().toUpperCase();
    const nameKey = `${(sheetCert.birthName || '').trim().toUpperCase()}|${(sheetCert.idNumber || '').trim().toUpperCase()}`;
    const firstMatchForKey = !seenKeys.has(key);
    seenKeys.add(key);
    if (sheetCert.birthName.trim()) {
      seenNameKeys.add(nameKey);
    }
    const localMatch = firstMatchForKey
      ? localByReg.get(key) ?? localByNameKey.get(nameKey)
      : undefined;
    mergedCertificates.push({
      ...sheetCert,
      id: makeUniqueId(localMatch?.id || sheetCert.id),
      photoDataUrl: localMatch?.photoDataUrl || '',
      photoPosition: localMatch?.photoPosition || 'none',
      driveFolderId: localMatch?.driveFolderId || sheetCert.driveFolderId,
      driveFolderUrl: sheetCert.driveFolderUrl || localMatch?.driveFolderUrl,
      driveUploadedFiles: localMatch?.driveUploadedFiles,
    });
  }

  for (const localCert of prev.certificates) {
    // When a fresh authoritative pull from Google Sheets succeeded, drop stale previous 'sheet' rows
    // so corrected column parsing or deleted spreadsheet rows take effect cleanly.
    if (hasFreshSheetData && localCert.source === 'sheet') {
      continue;
    }
    const key = (localCert.registrationNumber || localCert.id).trim().toUpperCase();
    const nameKey = `${(localCert.birthName || '').trim().toUpperCase()}|${(localCert.idNumber || '').trim().toUpperCase()}`;
    if (!seenKeys.has(key) && !(localCert.birthName.trim() && seenNameKeys.has(nameKey))) {
      mergedCertificates.push({
        ...localCert,
        id: makeUniqueId(localCert.id),
      });
    }
  }

  // 2. Compute highest counters from live Data_Mualaf records
  let maxGlobal = prev.lastGlobalCounter;
  const regionalMaxMap = new Map<string, number>();

  for (const cert of mergedCertificates) {
    const parsed = parseRegNumberCounters(cert.registrationNumber);
    const gNum = cert.globalNumber ?? parsed.globalNumber;
    const rNum = cert.regionalNumber ?? parsed.regionalNumber;
    const rCode = (cert.regionalCode || parsed.regionalCode || '').toUpperCase();

    if (typeof gNum === 'number' && gNum > maxGlobal) {
      maxGlobal = gNum;
    }
    if (rCode && typeof rNum === 'number') {
      regionalMaxMap.set(rCode, Math.max(regionalMaxMap.get(rCode) ?? 0, rNum));
    }
  }

  // 3. Apply password & active status from sheet "User"
  let nextPusatPassword = prev.pusatAccessCode;
  const userByCode = new Map<string, PortalUserAccount>();
  for (const u of sheetUsers) {
    const code = u.regionalCode.trim().toUpperCase();
    if (u.role === 'pusat' || code === 'PUSAT') {
      if (u.password.trim()) {
        nextPusatPassword = u.password.trim();
      }
    } else {
      userByCode.set(code, u);
    }
  }

  const nextRegionals: Regional[] = prev.regionals.map((reg) => {
    const code = reg.code.toUpperCase();
    const sheetUser = userByCode.get(code);
    const syncedCounter = regionalMaxMap.get(code);
    return {
      ...reg,
      lastCounter:
        typeof syncedCounter === 'number' ? Math.max(reg.lastCounter, syncedCounter) : reg.lastCounter,
      pic: sheetUser?.pic && sheetUser.pic !== '-' ? sheetUser.pic : reg.pic,
      accessCode: sheetUser?.password ? sheetUser.password : reg.accessCode,
      isActive: sheetUser ? sheetUser.active : reg.isActive ?? true,
    };
  });

  // Add any brand-new regional defined in sheet "User" that isn't in local seed yet
  for (const [code, sheetUser] of userByCode.entries()) {
    if (!nextRegionals.some((r) => r.code.toUpperCase() === code)) {
      nextRegionals.push({
        code,
        name: sheetUser.wilayah || code,
        defaultLocation: `${sheetUser.wilayah || code}, Indonesia`,
        lastCounter: regionalMaxMap.get(code) ?? 0,
        pic: sheetUser.pic || '-',
        wa: '-',
        accessCode: sheetUser.password,
        isActive: sheetUser.active,
      });
    }
  }

  return {
    ...prev,
    lastGlobalCounter: maxGlobal,
    pusatAccessCode: nextPusatPassword,
    regionals: nextRegionals,
    certificates: mergedCertificates,
  };
}

export function createDefaultSheetsConfig(): SheetsSyncConfig {
  return {
    mode: 'google_api',
    spreadsheetId: '',
    spreadsheetTitle: '',
    dataSheetName: DEFAULT_DATA_SHEET_NAME,
    userSheetName: DEFAULT_USER_SHEET_NAME,
    webhookUrl: '',
    autoSync: true,
  };
}
