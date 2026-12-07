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
  lastSyncedAt?: string;
}

export const APPS_SCRIPT_TEMPLATE = `// MQC Certify — Sinkronisasi 2 Arah (Sheet: Data_Mualaf & User)
var DATA_SHEET = "Data_Mualaf";
var USER_SHEET = "User";

function getOrCreateSheet(ss, name, headers) {
  var sh = ss.getSheetByName(name);
  if (!sh) {
    sh = ss.insertSheet(name);
  }
  if (sh.getLastRow() === 0 && headers && headers.length > 0) {
    sh.appendRow(headers);
  }
  return sh;
}

function doGet(e) {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var dataSh = getOrCreateSheet(ss, DATA_SHEET, [
    "No. Registrasi", "Tanggal Terbit", "Tanggal Ikrar", "Kode Regional",
    "Wilayah Regional", "Lokasi Ikrar", "Nama Lahir", "Jenis Kelamin",
    "Kewarganegaraan", "Tempat Lahir", "Tanggal Lahir", "Alamat",
    "Agama Sebelumnya", "NIK / SIM / Passport", "Pengurus", "Saksi",
    "Kolom KUA", "Link Google Drive", "Waktu Input"
  ]);
  var userSh = getOrCreateSheet(ss, USER_SHEET, [
    "Kode_Regional", "Wilayah", "Role", "Nama_PIC", "Password", "Status"
  ]);

  var payload = {
    status: "ok",
    spreadsheetTitle: ss.getName(),
    dataMualaf: dataSh.getDataRange().getDisplayValues(),
    users: userSh.getDataRange().getDisplayValues()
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
    var userSh = getOrCreateSheet(ss, USER_SHEET, [
      "Kode_Regional", "Wilayah", "Role", "Nama_PIC", "Password", "Status"
    ]);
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

  var dataSh = getOrCreateSheet(ss, DATA_SHEET, [
    "No. Registrasi", "Tanggal Terbit", "Tanggal Ikrar", "Kode Regional",
    "Wilayah Regional", "Lokasi Ikrar", "Nama Lahir", "Jenis Kelamin",
    "Kewarganegaraan", "Tempat Lahir", "Tanggal Lahir", "Alamat",
    "Agama Sebelumnya", "NIK / SIM / Passport", "Pengurus", "Saksi",
    "Kolom KUA", "Link Google Drive", "Waktu Input"
  ]);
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

export async function fetchAllFromAppsScript(webhookUrl: string): Promise<{
  title: string;
  records: CertificateRecord[];
  users: PortalUserAccount[];
}> {
  const cleanUrl = webhookUrl.trim();
  if (!cleanUrl || !/^https:\/\/script\.google\.com\//i.test(cleanUrl)) {
    throw new Error(
      'URL harus berasal dari Google Apps Script Web App (https://script.google.com/...).'
    );
  }

  const res = await fetch(cleanUrl, { method: 'GET' });
  if (!res.ok) {
    throw new Error(`Gagal membaca data dari Google Sheets Web App (HTTP ${res.status}).`);
  }

  const json = (await res.json()) as {
    spreadsheetTitle?: string;
    dataMualaf?: string[][];
    users?: string[][];
  };

  return {
    title: json.spreadsheetTitle || 'Spreadsheet MQC',
    records: parseDataMualafValues(json.dataMualaf ?? []),
    users: parseUserSheetValues(json.users ?? []),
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
  // 1. Merge certificates by registrationNumber (sheet rows take precedence for shared reg numbers, preserve local-only drafts/photos)
  const localByReg = new Map<string, CertificateRecord>();
  for (const cert of prev.certificates) {
    const key = (cert.registrationNumber || cert.id).trim().toUpperCase();
    localByReg.set(key, cert);
  }

  const seenKeys = new Set<string>();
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

  for (const sheetCert of sheetRecords) {
    const key = (sheetCert.registrationNumber || sheetCert.id).trim().toUpperCase();
    const firstMatchForKey = !seenKeys.has(key);
    seenKeys.add(key);
    const localMatch = firstMatchForKey ? localByReg.get(key) : undefined;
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
    const key = (localCert.registrationNumber || localCert.id).trim().toUpperCase();
    if (!seenKeys.has(key)) {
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
