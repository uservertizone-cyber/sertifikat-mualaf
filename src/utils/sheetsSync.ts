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
  DriveUploadedFileMeta,
  MqcDatabase,
  PortalUserAccount,
  Regional,
} from '../types/mqc';
import {
  formatIndonesianDateUppercase,
  formatNationalityLabel,
} from './certificateUtils';
import {
  loadUnsyncedVaultRecords,
  removeRecordsFromUnsyncedVault,
} from '../storage/mqcStorage';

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
  appsScriptSupportsDrive?: boolean;
}

export class AppsScriptDriveOutdatedError extends Error {
  constructor(message?: string) {
    super(
      message ||
        'Apps Script Web App yang sedang terhubung masih versi lama sehingga belum memiliki fungsi buat folder & unggah Google Drive. Perbarui kode Apps Script ke v3 lalu pilih Kelola Deployment → Versi Baru.'
    );
    this.name = 'AppsScriptDriveOutdatedError';
  }
}

export const APPS_SCRIPT_TEMPLATE = `// ============================================================================
// GOOGLE APPS SCRIPT: INTEGRASI REAL-TIME 1 SPREADSHEET (4 SHEET) & GOOGLE DRIVE
// MUALAF QURAN CENTER (MQC) INDONESIA - mualaf.net + MQC Certify (Sertifikat)
// ============================================================================
// Folder Google Drive MQC untuk Upload Foto/Media Berita & Campaign (mualaf.net):
const DRIVE_FOLDER_ID = '1bVCJXSQEgA8uHXcoqOuJ4zdBP5gW67nT';

// Folder Google Drive Arsip Sertifikat Mualaf (MQC Certify):
const CERTIFY_DRIVE_FOLDER_ID = '${MQC_DRIVE_PARENT_FOLDER_ID}';
const CERTIFY_USER_SHEET = 'User';
const SCRIPT_VERSION = 4;

const SHEET_NAMES = {
  USERS: 'Data_Users',
  MUALAF: 'Data_Mualaf',
  BERITA: 'Data_Berita',
  CAMPAIGN: 'Data_Campaign'
};

// Jalankan fungsi ini 1x dari editor Apps Script untuk membuat ke-4 Sheet otomatis:
function setupDatabaseMQC() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  ensureFourSheetsExist(ss);
}

function ensureFourSheetsExist(ss) {
  var defaults = [
    {
      name: SHEET_NAMES.USERS,
      headers: ['ID_User', 'Nama_Lengkap', 'Email', 'Password', 'Role', 'Foto_Profil', 'Status'],
      seed: [
        ['USR-001', 'Ust. Ahmad Syauqi', 'admin@mqc.id', 'admin123', 'Admin', 'https://images.unsplash.com/photo-1472099645785-5658abf4ff4e?auto=format&fit=facearea&facepad=2&w=256&h=256&q=80', 'Aktif'],
        ['USR-002', 'M. Fatih (Relawan)', 'mfatih@mqc.id', 'penulis123', 'Penulis', 'https://images.unsplash.com/photo-1535713875002-d1d0cf377fde?auto=format&fit=facearea&facepad=2&w=256&h=256&q=80', 'Aktif'],
        ['USR-003', 'Tim Media Regional', 'redaksi@mqc.id', 'redaksi123', 'Penulis', 'https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?auto=format&fit=facearea&facepad=2&w=256&h=256&q=80', 'Aktif']
      ]
    },
    {
      name: SHEET_NAMES.MUALAF,
      headers: ['Registration Number', 'Nama Lahir', 'Tempat Lahir', 'Tanggal Lahir', 'Alamat', 'Agama Sebelumnya', 'NIK/SIM/PASSPORT No.', 'Tanggal Masuk Islam', 'Tempat Masuk Islam', 'Status Verifikasi'],
      seed: []
    },
    {
      name: SHEET_NAMES.BERITA,
      headers: ['ID Artikel', 'Judul Artikel', 'Kategori', 'Penulis', 'Tanggal', 'Status', 'Views', 'URL Cover (Google Drive)', 'Ringkasan (Excerpt)', 'Konten HTML'],
      seed: []
    },
    {
      name: SHEET_NAMES.CAMPAIGN,
      headers: ['ID Campaign', 'Judul Program Campaign', 'Kategori', 'Tema Warna', 'Status', 'Dana Terkumpul (Rp)', 'Target Dana (Rp)', 'Jumlah Donatur', 'Sisa Hari', 'URL Gambar Sampul (Google Drive)', 'Deskripsi Program (HTML)', 'Icon'],
      seed: []
    }
  ];

  defaults.forEach(function(cfg) {
    var sheet = ss.getSheetByName(cfg.name);
    if (!sheet) {
      sheet = ss.insertSheet(cfg.name);
      sheet.appendRow(cfg.headers);
      sheet.setFrozenRows(1);
      cfg.seed.forEach(function(r) { sheet.appendRow(r); });
    } else if (sheet.getLastRow() === 0) {
      sheet.appendRow(cfg.headers);
      sheet.setFrozenRows(1);
      cfg.seed.forEach(function(r) { sheet.appendRow(r); });
    }
  });
}

function getTargetSpreadsheet(optId) {
  if (optId && optId.length > 15) {
    try { return SpreadsheetApp.openById(optId); } catch (e) {}
  }
  return SpreadsheetApp.getActiveSpreadsheet();
}

function readSheetValues(ss, name) {
  var sheet = ss.getSheetByName(name);
  if (!sheet || sheet.getLastRow() === 0) return [];
  return sheet.getDataRange().getDisplayValues();
}

function writeSheetValues(ss, name, values) {
  if (!values || !values.length) return;
  var sheet = ss.getSheetByName(name);
  if (!sheet) sheet = ss.insertSheet(name);
  sheet.clearContents();
  sheet.getRange(1, 1, values.length, values[0].length).setValues(values);
  sheet.setFrozenRows(1);
}

// ---- Tambahan Helper Khusus MQC Certify (Tidak mengganggu mualaf.net) ----
function normCertifyHeader(h) {
  return String(h || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

function formatDateIdUpper(iso) {
  var s = String(iso || '').trim();
  var m = /^(\\d{4})-(\\d{2})-(\\d{2})/.exec(s);
  if (!m) return s.toUpperCase();
  var months = ['JANUARI','FEBRUARI','MARET','APRIL','MEI','JUNI','JULI','AGUSTUS','SEPTEMBER','OKTOBER','NOVEMBER','DESEMBER'];
  var idx = Math.max(0, Math.min(11, Number(m[2]) - 1));
  return m[3] + ' ' + months[idx] + ' ' + m[1];
}

function extractGlobalSeq(reg) {
  var m = /(?:^|[^\\d])(\\d+)\\s*\\/\\s*MQC\\s*\\//i.exec(String(reg || ''));
  return m ? Number(m[1]) : null;
}

function listCertifyDriveItemsSafe(folderId) {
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
  } catch (err) {}
  return items;
}

function buildCertifyMualafRow(headers, item, rowSeq) {
  var idClean = String(item.idNumber || '').trim();
  var safeId = /^\\d{12,}$/.test(idClean) ? "'" + idClean : idClean;
  var addrClean = String(item.address || '').replace(/\\r?\\n/g, ' ').trim();
  var natVal = item.nationality === 'WNA'
    ? (item.nationalityLabel || item.countryName || 'WNA')
    : 'WNI';

  return headers.map(function(rawH) {
    var h = normCertifyHeader(rawH);
    if (!h) return '';
    if (/^no$|^no\\s*urut$|^nomor\\s*urut$/.test(h)) return String(rowSeq);
    if (/alamat|address|domisili/.test(h) && !/email/.test(h)) return addrClean;
    if (!/alamat|address|link|url|drive|tanggal|tgl|waktu|nama|tempat|lokasi|agama|nik|ktp/.test(h) &&
        /\\bno\\b.*\\breg|\\bnomor\\b.*\\breg|\\bno\\b.*\\bsurat|\\bno\\b.*\\bsertif|registration/.test(h)) {
      return item.registrationNumber || '';
    }
    if (/tgl.*terbit|tanggal.*terbit|issue.*date/.test(h)) return item.issueDate || '';
    if (/tgl.*masuk.*islam|tanggal.*masuk.*islam/.test(h) && !/tempat|lokasi/.test(h)) {
      return formatDateIdUpper(item.ikrarDate || item.issueDate);
    }
    if (/tgl.*ikrar|tanggal.*ikrar|tgl.*syahadat|tanggal.*syahadat|ikrar.*date|^tanggal$|^tgl$/.test(h) && !/tempat|lokasi/.test(h)) {
      return item.ikrarDate || '';
    }
    if (/kode.*reg|^regional$|cabang/.test(h)) return item.regionalCode || '';
    if (/wilayah|nama.*regional|daerah/.test(h)) return item.regionalName || '';
    if (/lokasi.*ikrar|tempat.*ikrar|tempat.*masuk.*islam|lokasi.*masuk.*islam|lokasi/.test(h)) {
      return item.ikrarLocation || '';
    }
    if (/status.*verifikasi/.test(h)) return 'Terverifikasi';
    if (/nama.*lahir|nama.*mualaf|nama.*lengkap|birth.*name|^nama$/.test(h)) {
      return item.birthName || '';
    }
    if (/jenis.*kelamin|gender|kelamin|^jk$/.test(h)) return item.gender || '-';
    if (/kewarganegaraan|nationality|warga.*negara|wni.*wna/.test(h)) return natVal;
    if (/^negara$|country/.test(h)) return item.countryName || 'Indonesia';
    if (/tempat.*lahir|place.*birth/.test(h)) return item.birthPlace || '';
    if (/tanggal.*lahir|tgl.*lahir|date.*birth/.test(h)) return item.birthDateText || '';
    if (/agama/.test(h)) return item.formerReligion || '';
    if (/nik|ktp|passport|paspor|sim|identitas/.test(h)) return safeId;
    if (/pengurus|team|pembimbing|ustadz/.test(h)) return item.pengurusName || '';
    if (/saksi|witness/.test(h)) return item.saksiName || '';
    if (/kua/.test(h)) return item.showKuaColumn ? 'Ya' : 'Tidak';
    if (/drive|folder|link|lampiran/.test(h)) return item.driveFolderUrl || '';
    if (/waktu.*input|created|timestamp/.test(h)) return item.createdAt || new Date().toISOString();
    return '';
  });
}

function doGet(e) {
  try {
    var ss = getTargetSpreadsheet(e && e.parameter ? e.parameter.spreadsheetId : '');
    ensureFourSheetsExist(ss);
    var mualafVals = readSheetValues(ss, SHEET_NAMES.MUALAF);
    var result = {
      // Field asli mualaf.net (tidak diubah):
      status: 'ok',
      spreadsheetId: ss.getId(),
      spreadsheetTitle: ss.getName(),
      users: readSheetValues(ss, SHEET_NAMES.USERS),
      mualaf: mualafVals,
      berita: readSheetValues(ss, SHEET_NAMES.BERITA),
      campaign: readSheetValues(ss, SHEET_NAMES.CAMPAIGN),
      // Field tambahan untuk MQC Certify:
      scriptVersion: SCRIPT_VERSION,
      supportsDriveUpload: true,
      dataSheetName: SHEET_NAMES.MUALAF,
      userSheetName: CERTIFY_USER_SHEET,
      dataMualaf: mualafVals,
      portalUsers: readSheetValues(ss, CERTIFY_USER_SHEET),
      driveItems: listCertifyDriveItemsSafe(CERTIFY_DRIVE_FOLDER_ID)
    };
    return ContentService.createTextOutput(JSON.stringify(result))
      .setMimeType(ContentService.MimeType.JSON);
  } catch (err) {
    return ContentService.createTextOutput(JSON.stringify({ status: 'error', message: err.toString() }))
      .setMimeType(ContentService.MimeType.JSON);
  }
}

function doPost(e) {
  try {
    var body = JSON.parse(e.postData.contents || '{}');
    var action = body.action || '';
    var ss = getTargetSpreadsheet(body.spreadsheetId);
    ensureFourSheetsExist(ss);

    // ---- 1. Action asli mualaf.net (tidak diubah) ----
    if (action === 'pullAll') {
      return ContentService.createTextOutput(JSON.stringify({
        status: 'ok',
        spreadsheetId: ss.getId(),
        spreadsheetTitle: ss.getName(),
        users: readSheetValues(ss, SHEET_NAMES.USERS),
        mualaf: readSheetValues(ss, SHEET_NAMES.MUALAF),
        berita: readSheetValues(ss, SHEET_NAMES.BERITA),
        campaign: readSheetValues(ss, SHEET_NAMES.CAMPAIGN)
      })).setMimeType(ContentService.MimeType.JSON);
    }

    if (action === 'syncSheet') {
      writeSheetValues(ss, body.sheetName, body.values);
      return ContentService.createTextOutput(JSON.stringify({
        status: 'ok',
        sheetName: body.sheetName,
        rowsWritten: (body.values || []).length
      })).setMimeType(ContentService.MimeType.JSON);
    }

    if (action === 'syncAll') {
      if (body.usersValues) writeSheetValues(ss, SHEET_NAMES.USERS, body.usersValues);
      if (body.mualafValues) writeSheetValues(ss, SHEET_NAMES.MUALAF, body.mualafValues);
      if (body.beritaValues) writeSheetValues(ss, SHEET_NAMES.BERITA, body.beritaValues);
      if (body.campaignValues) writeSheetValues(ss, SHEET_NAMES.CAMPAIGN, body.campaignValues);
      return ContentService.createTextOutput(JSON.stringify({
        status: 'ok',
        spreadsheetId: ss.getId(),
        spreadsheetTitle: ss.getName()
      })).setMimeType(ContentService.MimeType.JSON);
    }

    if (action === 'uploadDrive') {
      var folderId = body.driveFolderId || DRIVE_FOLDER_ID;
      var folder = DriveApp.getFolderById(folderId);
      var decoded = Utilities.base64Decode(body.base64Data);
      var blob = Utilities.newBlob(decoded, body.mimeType || 'image/jpeg', body.fileName || ('MQC_' + Date.now() + '.jpg'));
      var file = folder.createFile(blob);
      if (body.description) file.setDescription(body.description);
      file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
      var fileId = file.getId();
      var fileUrl = (body.mimeType && body.mimeType.indexOf('video/') === 0)
        ? ('https://drive.google.com/file/d/' + fileId + '/preview')
        : ('https://lh3.googleusercontent.com/d/' + fileId);

      return ContentService.createTextOutput(JSON.stringify({
        status: 'ok',
        fileId: fileId,
        fileUrl: fileUrl
      })).setMimeType(ContentService.MimeType.JSON);
    }

    // ---- 2. Action tambahan khusus MQC Certify (Buat Folder & Upload KTP/KK/PDF) ----
    if (action === 'upload_drive_files') {
      var parentId = body.parentFolderId || CERTIFY_DRIVE_FOLDER_ID;
      var targetFolder = null;
      try {
        if (body.folderId) {
          targetFolder = DriveApp.getFolderById(body.folderId);
        } else {
          var parentFolder = DriveApp.getFolderById(parentId);
          var targetName = String(body.folderName || '').trim() || ('MQC_' + Date.now());
          var existingFolders = parentFolder.getFoldersByName(targetName);
          targetFolder = existingFolders.hasNext()
            ? existingFolders.next()
            : parentFolder.createFolder(targetName);
        }
      } catch (driveErr) {
        return ContentService.createTextOutput(JSON.stringify({
          status: 'error',
          error: 'Izin Google Drive gagal (' + driveErr.toString() + '). Pastikan pemilik Apps Script memiliki akses Editor ke folder Arsip Sertifikat MQC.'
        })).setMimeType(ContentService.MimeType.JSON);
      }

      var incomingFiles = Array.isArray(body.files) ? body.files : [];
      var uploadedFiles = [];
      incomingFiles.forEach(function(f) {
        if (!f || !f.base64 || !f.name) return;
        var bytes = Utilities.base64Decode(f.base64);
        var fileBlob = Utilities.newBlob(bytes, f.mimeType || 'application/octet-stream', f.name);
        var created = targetFolder.createFile(fileBlob);
        uploadedFiles.push({
          id: created.getId(),
          label: f.label || f.name,
          name: created.getName(),
          webViewLink: created.getUrl()
        });
      });

      return ContentService.createTextOutput(JSON.stringify({
        status: 'ok',
        scriptVersion: SCRIPT_VERSION,
        folderId: targetFolder.getId(),
        folderName: targetFolder.getName(),
        folderUrl: targetFolder.getUrl(),
        uploadedFiles: uploadedFiles
      })).setMimeType(ContentService.MimeType.JSON);
    }

    // ---- 3. Action tambahan khusus MQC Certify (Tambah Data ke Data_Mualaf) ----
    if (action === 'append_mualaf') {
      var dataSh = ss.getSheetByName(SHEET_NAMES.MUALAF);
      var lastCol = Math.max(1, dataSh.getLastColumn());
      var headers = dataSh.getRange(1, 1, 1, lastCol).getDisplayValues()[0];
      var existingVals = dataSh.getDataRange().getDisplayValues();

      var regColIdx = 0;
      for (var hc = 0; hc < headers.length; hc++) {
        var nh = normCertifyHeader(headers[hc]);
        if (/registration|\\bno\\b.*\\breg|\\bno\\b.*\\bsertif|\\bno\\b.*\\bsurat/.test(nh) && !/alamat|address/.test(nh)) {
          regColIdx = hc;
          break;
        }
      }
      var existingRegs = {};
      for (var er = 1; er < existingVals.length; er++) {
        var rv = String(existingVals[er][regColIdx] || '').trim().toUpperCase();
        if (rv) existingRegs[rv] = true;
      }

      var seqRow2 = existingVals.length > 1 ? extractGlobalSeq(existingVals[1][regColIdx]) : null;
      var seqRow3 = existingVals.length > 2 ? extractGlobalSeq(existingVals[2][regColIdx]) : null;
      var insertAtTop = seqRow2 !== null && seqRow3 !== null && seqRow2 > seqRow3;

      var maxNoCol = 0;
      for (var nr = 1; nr < existingVals.length; nr++) {
        var rawNo = String(existingVals[nr][0] || '').trim();
        if (/^\\d+$/.test(rawNo)) {
          var parsedNo = Number(rawNo);
          if (parsedNo > maxNoCol) maxNoCol = parsedNo;
        }
      }
      var baseSeqNo = maxNoCol > 0 ? maxNoCol : Math.max(0, existingVals.length - 1);

      var rows = Array.isArray(body.rows) ? body.rows : [body];
      var inserted = 0;
      var skippedDuplicates = 0;

      rows.forEach(function(item) {
        var regKey = String(item.registrationNumber || '').trim().toUpperCase();
        if (regKey && existingRegs[regKey]) {
          skippedDuplicates++;
          return;
        }
        var rowSeq = baseSeqNo + inserted + 1;
        var newRow = buildCertifyMualafRow(headers, item, rowSeq);
        if (insertAtTop) {
          dataSh.insertRowBefore(2);
          dataSh.getRange(2, 1, 1, newRow.length).setValues([newRow]);
        } else {
          dataSh.appendRow(newRow);
        }
        if (regKey) existingRegs[regKey] = true;
        inserted++;
      });

      return ContentService.createTextOutput(JSON.stringify({
        status: 'ok',
        inserted: inserted,
        skippedDuplicates: skippedDuplicates,
        actualSheetName: dataSh.getName()
      })).setMimeType(ContentService.MimeType.JSON);
    }

    // ---- 3b. Action tambahan khusus MQC Certify (Hapus Baris Tertentu di Data_Mualaf oleh Admin) ----
    if (action === 'delete_mualaf_rows') {
      var delSh = ss.getSheetByName(body.sheetName || SHEET_NAMES.MUALAF) || ss.getSheetByName(SHEET_NAMES.MUALAF);
      if (!delSh || delSh.getLastRow() < 2) {
        return ContentService.createTextOutput(JSON.stringify({
          status: 'ok',
          deletedCount: 0,
          actualSheetName: delSh ? delSh.getName() : SHEET_NAMES.MUALAF
        })).setMimeType(ContentService.MimeType.JSON);
      }

      var allVals = delSh.getDataRange().getDisplayValues();
      var hdrs = allVals[0] || [];
      var rIdx = -1;
      var nIdx = -1;
      for (var ci = 0; ci < hdrs.length; ci++) {
        var nh = normCertifyHeader(hdrs[ci]);
        if (rIdx === -1 && /registration|\\bno\\b.*\\breg|\\bno\\b.*\\bsertif|\\bno\\b.*\\bsurat/.test(nh) && !/alamat|address/.test(nh)) {
          rIdx = ci;
        }
        if (nIdx === -1 && /nama.*lahir|nama.*mualaf|nama.*lengkap|birth.*name|^nama$/.test(nh)) {
          nIdx = ci;
        }
      }

      var targets = Array.isArray(body.targets) ? body.targets : [];
      var rowsToDelete = [];
      for (var t = 0; t < targets.length; t++) {
        var tReg = String(targets[t].registrationNumber || '').trim().toUpperCase().replace(/\\s+/g, ' ');
        var tName = String(targets[t].birthName || '').trim().toUpperCase().replace(/\\s+/g, ' ');
        for (var ri = allVals.length - 1; ri >= 1; ri--) {
          if (rowsToDelete.indexOf(ri + 1) !== -1) continue;
          var sReg = rIdx >= 0 ? String(allVals[ri][rIdx] || '').trim().toUpperCase().replace(/\\s+/g, ' ') : '';
          var sName = nIdx >= 0 ? String(allVals[ri][nIdx] || '').trim().toUpperCase().replace(/\\s+/g, ' ') : '';
          var matched = (rIdx >= 0 && nIdx >= 0)
            ? (sReg === tReg && sName === tName)
            : (rIdx >= 0 ? sReg === tReg : sName === tName);
          if (matched) {
            rowsToDelete.push(ri + 1);
            break;
          }
        }
      }

      rowsToDelete.sort(function(a, b) { return b - a; });
      rowsToDelete.forEach(function(rowNum) {
        delSh.deleteRow(rowNum);
      });

      return ContentService.createTextOutput(JSON.stringify({
        status: 'ok',
        deletedCount: rowsToDelete.length,
        actualSheetName: delSh.getName()
      })).setMimeType(ContentService.MimeType.JSON);
    }

    // ---- 3c. Action tambahan khusus MQC Certify (Kosongkan Database Data_Mualaf oleh Admin, Header Tetap) ----
    if (action === 'clear_mualaf_database') {
      var clrSh = ss.getSheetByName(body.sheetName || SHEET_NAMES.MUALAF) || ss.getSheetByName(SHEET_NAMES.MUALAF);
      if (!clrSh || clrSh.getLastRow() <= 1) {
        return ContentService.createTextOutput(JSON.stringify({
          status: 'ok',
          deletedCount: 0,
          actualSheetName: clrSh ? clrSh.getName() : SHEET_NAMES.MUALAF
        })).setMimeType(ContentService.MimeType.JSON);
      }
      var totalDataRows = clrSh.getLastRow() - 1;
      clrSh.deleteRows(2, totalDataRows);
      return ContentService.createTextOutput(JSON.stringify({
        status: 'ok',
        deletedCount: totalDataRows,
        actualSheetName: clrSh.getName()
      })).setMimeType(ContentService.MimeType.JSON);
    }

    // ---- 4. Action tambahan khusus MQC Certify (Akun Regional & Email Drive di sheet "User") ----
    if (action === 'upsert_users' || action === 'upsert_user') {
      var userSh = ss.getSheetByName(CERTIFY_USER_SHEET);
      if (!userSh) {
        userSh = ss.insertSheet(CERTIFY_USER_SHEET);
        userSh.appendRow(['Kode_Regional', 'Wilayah', 'Role', 'Nama_PIC', 'Password', 'Status', 'Email_Google']);
        userSh.setFrozenRows(1);
      } else if (userSh.getLastRow() === 0) {
        userSh.appendRow(['Kode_Regional', 'Wilayah', 'Role', 'Nama_PIC', 'Password', 'Status', 'Email_Google']);
        userSh.setFrozenRows(1);
      } else if (userSh.getLastColumn() < 7) {
        userSh.getRange(1, 7).setValue('Email_Google');
      }

      var items = Array.isArray(body.users) ? body.users : (body.user ? [body.user] : []);
      var existing = userSh.getDataRange().getDisplayValues();
      items.forEach(function(u) {
        var code = String(u.regionalCode || '').toUpperCase().trim();
        if (!code) return;
        var rowVals = [
          code,
          u.wilayah || code,
          u.role || 'regional',
          u.pic || '-',
          u.password || code,
          u.active === false ? 'Nonaktif' : 'Aktif',
          u.googleEmail || ''
        ];
        var foundRow = -1;
        for (var i = 1; i < existing.length; i++) {
          if (String(existing[i][0] || '').toUpperCase().trim() === code) {
            foundRow = i + 1;
            break;
          }
        }
        if (foundRow > 0) {
          userSh.getRange(foundRow, 1, 1, 7).setValues([rowVals]);
        } else {
          userSh.appendRow(rowVals);
          existing.push(rowVals);
        }
      });

      return ContentService.createTextOutput(JSON.stringify({
        status: 'ok',
        updatedUsers: items.length
      })).setMimeType(ContentService.MimeType.JSON);
    }

    return ContentService.createTextOutput(JSON.stringify({ status: 'error', message: 'Unknown action: ' + action }))
      .setMimeType(ContentService.MimeType.JSON);
  } catch (err) {
    return ContentService.createTextOutput(JSON.stringify({ status: 'error', message: err.toString() }))
      .setMimeType(ContentService.MimeType.JSON);
  }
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
  driveItems: DriveArchiveItem[];
  matchedDriveCount: number;
  rawRowCount: number;
  rawDataMatrix: string[][];
  supportsDriveUpload: boolean;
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
    scriptVersion?: number;
    supportsDriveUpload?: boolean;
    dataMualaf?: unknown;
    mualaf?: unknown;
    berita?: unknown;
    campaign?: unknown;
    data?: unknown;
    rows?: unknown;
    records?: unknown;
    values?: unknown;
    portalUsers?: unknown;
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
    json.dataMualaf ?? json.mualaf ?? json.data ?? json.rows ?? json.records ?? json.values ?? []
  );
  // Avoid mixing mualaf.net's Data_Users (CMS admin/penulis) with MQC Certify's regional portal User tab
  const isMualafNetCombinedPayload =
    json.berita !== undefined || json.campaign !== undefined || json.portalUsers !== undefined;
  const rawUserMatrix = normalizeSheetMatrix(
    json.portalUsers !== undefined
      ? json.portalUsers
      : isMualafNetCombinedPayload
        ? []
        : json.users ?? []
  );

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
    driveItems: Array.isArray(json.driveItems) ? json.driveItems : [],
    matchedDriveCount,
    rawRowCount: rawDataMatrix.length,
    rawDataMatrix,
    supportsDriveUpload: Boolean(
      json.supportsDriveUpload || (typeof json.scriptVersion === 'number' && json.scriptVersion >= 3)
    ),
  };
}

async function postToAppsScriptVerified<
  T extends { status?: string; result?: string; error?: string; message?: string; msg?: string }
>(webhookUrl: string, payload: Record<string, unknown>): Promise<T> {
  const cleanUrl = webhookUrl.trim();
  if (!cleanUrl || !/^https:\/\/script\.google\.com\/macros\/s\//i.test(cleanUrl)) {
    throw new Error(
      'URL harus berasal dari Google Apps Script Web App (https://script.google.com/macros/s/...).'
    );
  }
  if (/\/dev(\?|$)/i.test(cleanUrl)) {
    throw new Error(
      'URL Apps Script masih berakhiran "/dev". Gunakan URL deployment produksi "/exec" dengan akses "Siapa saja (Anyone)".'
    );
  }

  // Always route POST through server-side proxy so Google's 302 redirect & JSON confirmation
  // are verified cleanly (unlike browser `mode: 'no-cors'` which hides HTTP 403/500 errors).
  const proxyRes = await fetch('/api/sheets/apps-script', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      url: cleanUrl,
      payload,
    }),
  });

  let parsed: T & { error?: string; message?: string; msg?: string };
  try {
    parsed = (await proxyRes.json()) as T & { error?: string; message?: string; msg?: string };
  } catch {
    throw new Error(
      `Gagal memverifikasi penyimpanan ke Google Sheets (HTTP ${proxyRes.status}). Data Anda tetap aman di penyimpanan lokal.`
    );
  }

  const normalizedStatus = String(parsed.status || parsed.result || '')
    .trim()
    .toLowerCase();
  const isSuccessStatus =
    !normalizedStatus ||
    normalizedStatus === 'ok' ||
    normalizedStatus === 'success' ||
    normalizedStatus === 'saved';
  const extractedError =
    (typeof parsed.error === 'string' && parsed.error.trim()) ||
    (!isSuccessStatus &&
      ((typeof parsed.message === 'string' && parsed.message.trim()) ||
        (typeof parsed.msg === 'string' && parsed.msg.trim()))) ||
    '';

  if (!proxyRes.ok || extractedError || !isSuccessStatus) {
    throw new Error(
      extractedError ||
        `Apps Script gagal memproses permintaan (HTTP ${proxyRes.status}, status: "${
          parsed.status || parsed.result || 'unknown'
        }"). Data Anda tetap aman di penyimpanan lokal.`
    );
  }

  return parsed;
}

export async function pushRowsToGoogleSheets(
  webhookUrl: string,
  certificates: CertificateRecord[],
  regionals: Regional[]
): Promise<{ inserted: number; skippedDuplicates: number; actualSheetName?: string }> {
  const regionalMap = new Map(regionals.map((r) => [r.code, r.name]));

  const rows = certificates.map((cert) => ({
    registrationNumber: cert.registrationNumber,
    issueDate: cert.issueDate,
    ikrarDate: cert.ikrarDate,
    ikrarDateIndonesian: formatIndonesianDateUppercase(cert.ikrarDate || cert.issueDate),
    regionalCode: cert.regionalCode,
    regionalName: regionalMap.get(cert.regionalCode) ?? cert.regionalCode,
    ikrarLocation: cert.ikrarLocation,
    birthName: cert.birthName,
    gender: cert.gender || '-',
    nationality: cert.nationality || 'WNI',
    countryName: cert.countryName || (cert.nationality === 'WNA' ? '' : 'Indonesia'),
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

  const res = await postToAppsScriptVerified<{
    status?: string;
    inserted?: number;
    skippedDuplicates?: number;
    actualSheetName?: string;
    error?: string;
  }>(webhookUrl, { action: 'append_mualaf', rows });

  return {
    inserted: typeof res.inserted === 'number' ? res.inserted : rows.length,
    skippedDuplicates: typeof res.skippedDuplicates === 'number' ? res.skippedDuplicates : 0,
    actualSheetName: res.actualSheetName,
  };
}

export async function pushUsersToAppsScript(
  webhookUrl: string,
  users: PortalUserAccount[]
): Promise<{ updatedUsers: number }> {
  const res = await postToAppsScriptVerified<{
    status?: string;
    updatedUsers?: number;
    error?: string;
  }>(webhookUrl, { action: 'upsert_users', users });

  return {
    updatedUsers: typeof res.updatedUsers === 'number' ? res.updatedUsers : users.length,
  };
}

function normalizeHeaderSimple(raw: string): string {
  return String(raw || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

export async function deleteMualafRowsViaAppsScript(params: {
  webhookUrl: string;
  targetRecords: CertificateRecord[];
  sheetName?: string;
}): Promise<{ deletedCount: number; actualSheetName: string }> {
  const { webhookUrl, targetRecords, sheetName = DEFAULT_DATA_SHEET_NAME } = params;
  if (targetRecords.length === 0) {
    return { deletedCount: 0, actualSheetName: sheetName };
  }

  const targets = targetRecords.map((r) => ({
    registrationNumber: r.registrationNumber,
    birthName: r.birthName,
  }));

  try {
    const res = await postToAppsScriptVerified<{
      status?: string;
      deletedCount?: number;
      actualSheetName?: string;
      error?: string;
    }>(webhookUrl, {
      action: 'delete_mualaf_rows',
      sheetName,
      targets,
    });
    return {
      deletedCount: typeof res.deletedCount === 'number' ? res.deletedCount : targets.length,
      actualSheetName: res.actualSheetName || sheetName,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : '';
    if (!/unknown action/i.test(msg)) {
      throw err;
    }

    // Seamless fallback for already-deployed v3 Apps Script using its built-in syncSheet action
    // Preserves header row and all untouched rows verbatim without altering any registration numbers!
    const pulled = await fetchAllFromAppsScript(webhookUrl);
    const matrix = pulled.rawDataMatrix;
    const actualSheetName = pulled.dataSheetName || sheetName;
    if (matrix.length <= 1) {
      return { deletedCount: 0, actualSheetName };
    }

    const headers = matrix[0] ?? [];
    const normHeaders = headers.map((h) => normalizeHeaderSimple(h));
    const regCol = normHeaders.findIndex(
      (h) =>
        (/registration|\bno\b.*\breg|\bno\b.*\bsertif|\bno\b.*\bsurat/.test(h) &&
          !/alamat|address/.test(h)) ||
        h === 'registration number'
    );
    const nameCol = normHeaders.findIndex((h) =>
      /nama.*lahir|nama.*mualaf|nama.*lengkap|birth.*name|^nama$/.test(h)
    );

    const norm = (s: string) => String(s || '').trim().toUpperCase().replace(/\s+/g, ' ');
    const removeRowIndices = new Set<number>();

    for (const target of targets) {
      const tReg = norm(target.registrationNumber);
      const tName = norm(target.birthName);
      for (let i = matrix.length - 1; i >= 1; i -= 1) {
        if (removeRowIndices.has(i)) continue;
        const sReg = regCol >= 0 ? norm(matrix[i]?.[regCol] ?? '') : '';
        const sName = nameCol >= 0 ? norm(matrix[i]?.[nameCol] ?? '') : '';
        const isMatch =
          regCol >= 0 && nameCol >= 0
            ? sReg === tReg && sName === tName
            : regCol >= 0
              ? sReg === tReg
              : sName === tName;
        if (isMatch) {
          removeRowIndices.add(i);
          break;
        }
      }
    }

    if (removeRowIndices.size === 0) {
      return { deletedCount: 0, actualSheetName };
    }

    const colWidth = Math.max(1, headers.length);
    const remainingMatrix = matrix
      .filter((_, idx) => idx === 0 || !removeRowIndices.has(idx))
      .map((row) => {
        const padded = row.slice(0, colWidth);
        while (padded.length < colWidth) padded.push('');
        return padded;
      });

    await postToAppsScriptVerified(webhookUrl, {
      action: 'syncSheet',
      sheetName: actualSheetName,
      values: remainingMatrix,
    });

    return { deletedCount: removeRowIndices.size, actualSheetName };
  }
}

export async function clearMualafDatabaseViaAppsScript(params: {
  webhookUrl: string;
  sheetName?: string;
}): Promise<{ deletedCount: number; actualSheetName: string }> {
  const { webhookUrl, sheetName = DEFAULT_DATA_SHEET_NAME } = params;

  try {
    const res = await postToAppsScriptVerified<{
      status?: string;
      deletedCount?: number;
      actualSheetName?: string;
      error?: string;
    }>(webhookUrl, {
      action: 'clear_mualaf_database',
      sheetName,
    });
    return {
      deletedCount: typeof res.deletedCount === 'number' ? res.deletedCount : 0,
      actualSheetName: res.actualSheetName || sheetName,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : '';
    if (!/unknown action/i.test(msg)) {
      throw err;
    }

    // Seamless fallback for already-deployed v3 Apps Script using its built-in syncSheet action
    const pulled = await fetchAllFromAppsScript(webhookUrl);
    const actualSheetName = pulled.dataSheetName || sheetName;
    const existingHeaders =
      pulled.rawDataMatrix.length > 0 && pulled.rawDataMatrix[0].length > 0
        ? pulled.rawDataMatrix[0]
        : [
            'Registration Number',
            'Nama Lahir',
            'Tempat Lahir',
            'Tanggal Lahir',
            'Alamat',
            'Agama Sebelumnya',
            'NIK/SIM/PASSPORT No.',
            'Tanggal Masuk Islam',
            'Tempat Masuk Islam',
            'Status Verifikasi',
          ];
    const deletedCount = Math.max(0, pulled.rawDataMatrix.length - 1);

    await postToAppsScriptVerified(webhookUrl, {
      action: 'syncSheet',
      sheetName: actualSheetName,
      values: [existingHeaders],
    });

    return { deletedCount, actualSheetName };
  }
}

async function compressImageForAppsScript(
  blob: Blob,
  maxBytes = 2_300_000
): Promise<{ blob: Blob; mimeType: string }> {
  const mime = blob.type || 'application/octet-stream';
  if (!mime.startsWith('image/') || blob.size <= maxBytes) {
    return { blob, mimeType: mime };
  }

  return new Promise((resolve) => {
    const objectUrl = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => {
      try {
        const maxDim = 2000;
        let { width, height } = img;
        if (width > maxDim || height > maxDim) {
          const scale = Math.min(maxDim / width, maxDim / height);
          width = Math.max(1, Math.round(width * scale));
          height = Math.max(1, Math.round(height * scale));
        }
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          URL.revokeObjectURL(objectUrl);
          resolve({ blob, mimeType: mime });
          return;
        }
        ctx.drawImage(img, 0, 0, width, height);
        canvas.toBlob(
          (compressed) => {
            URL.revokeObjectURL(objectUrl);
            if (compressed && compressed.size < blob.size) {
              resolve({ blob: compressed, mimeType: 'image/jpeg' });
            } else {
              resolve({ blob, mimeType: mime });
            }
          },
          'image/jpeg',
          0.84
        );
      } catch {
        URL.revokeObjectURL(objectUrl);
        resolve({ blob, mimeType: mime });
      }
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      resolve({ blob, mimeType: mime });
    };
    img.src = objectUrl;
  });
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const commaIdx = result.indexOf(',');
      if (commaIdx === -1) {
        reject(new Error('Gagal membaca berkas untuk dikirim ke Google Drive.'));
        return;
      }
      resolve(result.slice(commaIdx + 1));
    };
    reader.onerror = () => {
      reject(new Error('Gagal membaca berkas lampiran.'));
    };
    reader.readAsDataURL(blob);
  });
}

export async function findOrCreateDriveFolderViaAppsScript(
  webhookUrl: string,
  folderName: string,
  parentFolderId = MQC_DRIVE_PARENT_FOLDER_ID
): Promise<{ id: string; name: string; webViewLink: string }> {
  const res = await postToAppsScriptVerified<{
    status?: string;
    folderId?: string;
    folderName?: string;
    folderUrl?: string;
    error?: string;
  }>(webhookUrl, {
    action: 'upload_drive_files',
    parentFolderId,
    folderName,
    files: [],
  });

  if (!res.folderId) {
    throw new AppsScriptDriveOutdatedError();
  }

  return {
    id: res.folderId,
    name: res.folderName || folderName,
    webViewLink: res.folderUrl || `https://drive.google.com/drive/folders/${res.folderId}`,
  };
}

export async function uploadSingleFileViaAppsScript(params: {
  webhookUrl: string;
  folderId: string;
  folderName: string;
  blob: Blob;
  fileName: string;
  label: string;
  parentFolderId?: string;
}): Promise<DriveUploadedFileMeta> {
  const prepared = await compressImageForAppsScript(params.blob);
  // Keep each single-file base64 payload comfortably under Vercel's 4.5MB body limit
  if (prepared.blob.size > 3_200_000) {
    throw new Error(
      `Ukuran file "${params.fileName}" terlalu besar (${(prepared.blob.size / (1024 * 1024)).toFixed(1)} MB) untuk mode Apps Script (maks 3 MB/file). Kompres file terlebih dahulu atau gunakan login Google Drive langsung.`
    );
  }

  const base64 = await blobToBase64(prepared.blob);
  const res = await postToAppsScriptVerified<{
    status?: string;
    uploadedFiles?: Array<{
      id: string;
      label: string;
      name: string;
      webViewLink: string;
    }>;
    error?: string;
  }>(params.webhookUrl, {
    action: 'upload_drive_files',
    parentFolderId: params.parentFolderId || MQC_DRIVE_PARENT_FOLDER_ID,
    folderId: params.folderId,
    folderName: params.folderName,
    files: [
      {
        label: params.label,
        name: params.fileName,
        mimeType: prepared.mimeType,
        base64,
      },
    ],
  });

  const first = res.uploadedFiles?.[0];
  if (!first) {
    throw new AppsScriptDriveOutdatedError(
      `Berkas "${params.fileName}" belum terkonfirmasi masuk ke Google Drive. Perbarui kode Apps Script ke versi v3 terbaru lalu pilih Kelola Deployment → Versi Baru.`
    );
  }

  return {
    id: first.id,
    label: first.label || params.label,
    name: first.name || params.fileName,
    webViewLink: first.webViewLink,
  };
}

export function mergeSyncedSheetData(
  prev: MqcDatabase,
  sheetRecords: CertificateRecord[],
  sheetUsers: PortalUserAccount[],
  authoritativeSheetPull = false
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
  const shouldDropStaleSheetRows = authoritativeSheetPull || sheetRecords.length > 0;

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

  // 2. Preserve all unsynced local records (both from prev state AND from the persistent local backup vault)
  // and ONLY remove them from the vault when they are confirmed present in the pulled live Spreadsheet!
  const confirmedSyncedInSheet: CertificateRecord[] = [];
  const vaultRecords = loadUnsyncedVaultRecords();

  const localCandidates: CertificateRecord[] = [...prev.certificates];
  for (const v of vaultRecords) {
    const vReg = (v.registrationNumber || v.id).trim().toUpperCase();
    const vNameKey = `${(v.birthName || '').trim().toUpperCase()}|${(v.idNumber || '').trim().toUpperCase()}`;
    const alreadyInSheet =
      seenKeys.has(vReg) || (Boolean(v.birthName.trim()) && seenNameKeys.has(vNameKey));
    if (alreadyInSheet) {
      confirmedSyncedInSheet.push(v);
      continue;
    }
    const alreadyInPrev = localCandidates.some(
      (c) =>
        c.id === v.id ||
        (vReg && (c.registrationNumber || '').trim().toUpperCase() === vReg)
    );
    if (!alreadyInPrev) {
      localCandidates.unshift(v);
    }
  }

  if (confirmedSyncedInSheet.length > 0) {
    removeRecordsFromUnsyncedVault(confirmedSyncedInSheet);
  }

  const preservedLocalOnly: CertificateRecord[] = [];
  for (const localCert of localCandidates) {
    // When a fresh authoritative pull from Google Sheets succeeded (including an emptied 0-row sheet),
    // drop stale previous 'sheet' rows so deletions in Spreadsheet take effect cleanly.
    // NEVER drop genuinely unsynced 'local' records unless confirmed present in the live sheet!
    if (shouldDropStaleSheetRows && localCert.source === 'sheet') {
      continue;
    }
    const key = (localCert.registrationNumber || localCert.id).trim().toUpperCase();
    const nameKey = `${(localCert.birthName || '').trim().toUpperCase()}|${(localCert.idNumber || '').trim().toUpperCase()}`;
    if (!seenKeys.has(key) && !(localCert.birthName.trim() && seenNameKeys.has(nameKey))) {
      preservedLocalOnly.push({
        ...localCert,
        source: 'local',
        id: makeUniqueId(localCert.id),
      });
    }
  }

  // Place unsynced local records at the very top so admins see them immediately
  if (preservedLocalOnly.length > 0) {
    mergedCertificates.unshift(...preservedLocalOnly);
  }

  // 3. Compute counters cleanly:
  // - If authoritative Spreadsheet pull shows 0 total records (empty database), reset counters to 0
  //   so the first new certificate starts cleanly with the new number.
  // - If Spreadsheet has records, base counters on the actual highest numbers in the live database
  //   (never inflated by hardcoded seed counters when the browser booted fresh without records),
  //   while preserving non-decreasing monotonic counters once records exist so numbers never collide or shift!
  const isDatabaseEmpty = authoritativeSheetPull && mergedCertificates.length === 0;
  const isFreshBootSync = authoritativeSheetPull && prev.certificates.length === 0;

  let maxGlobal = isDatabaseEmpty || isFreshBootSync ? 0 : prev.lastGlobalCounter;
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

  // 4. Apply password, Google email & active status from sheet "User"
  let nextPusatPassword = prev.pusatAccessCode;
  let nextPusatGoogleEmail = prev.pusatGoogleEmail;
  const userByCode = new Map<string, PortalUserAccount>();
  for (const u of sheetUsers) {
    const code = u.regionalCode.trim().toUpperCase();
    if (u.role === 'pusat' || code === 'PUSAT') {
      if (u.password.trim()) {
        nextPusatPassword = u.password.trim();
      }
      if (u.googleEmail && u.googleEmail.trim()) {
        nextPusatGoogleEmail = u.googleEmail.trim();
      }
    } else {
      userByCode.set(code, u);
    }
  }

  const nextRegionals: Regional[] = prev.regionals.map((reg) => {
    const code = reg.code.toUpperCase();
    const sheetUser = userByCode.get(code);
    const syncedCounter = regionalMaxMap.get(code);
    const nextRegionalCounter = isDatabaseEmpty
      ? 0
      : isFreshBootSync
        ? syncedCounter ?? 0
        : typeof syncedCounter === 'number'
          ? Math.max(reg.lastCounter, syncedCounter)
          : reg.lastCounter;
    return {
      ...reg,
      lastCounter: nextRegionalCounter,
      pic: sheetUser?.pic && sheetUser.pic !== '-' ? sheetUser.pic : reg.pic,
      accessCode: sheetUser?.password ? sheetUser.password : reg.accessCode,
      isActive: sheetUser ? sheetUser.active : reg.isActive ?? true,
      googleEmail:
        sheetUser?.googleEmail && sheetUser.googleEmail.trim()
          ? sheetUser.googleEmail.trim()
          : reg.googleEmail,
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
        googleEmail: sheetUser.googleEmail || undefined,
      });
    }
  }

  return {
    ...prev,
    lastGlobalCounter: maxGlobal,
    pusatAccessCode: nextPusatPassword,
    pusatGoogleEmail: nextPusatGoogleEmail,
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
