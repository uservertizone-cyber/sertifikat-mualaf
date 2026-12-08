import {
  consumeAutoLockConfigFromUrl,
  getDeploymentLockedSheetsConfig,
} from '../config/sheetsDefaults';
import {
  DEFAULT_PUSAT_ACCESS_CODE,
  INITIAL_GLOBAL_COUNTER,
  SEED_REGIONALS,
} from '../data/seedRegionals';
import type {
  CertificateFormData,
  CertificateRecord,
  MqcDatabase,
  PortalSession,
  Regional,
} from '../types/mqc';
import { getTodayIsoDate } from '../utils/certificateUtils';
import type { SheetsSyncConfig } from '../utils/sheetsSync';

const STORAGE_KEY = 'mqc_certify_db_v1';
const DRAFT_KEY = 'mqc_certify_draft_v1';
const SHEETS_CONFIG_KEY = 'mqc_certify_sheets_v1';
const PORTAL_SESSION_KEY = 'mqc_certify_portal_session_v1';

export function loadPortalSession(): PortalSession | null {
  try {
    const raw = sessionStorage.getItem(PORTAL_SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<PortalSession>;
    if (parsed.role === 'pusat') {
      return {
        role: 'pusat',
        regionalCode: null,
        displayName: parsed.displayName || 'Admin Pusat MQC',
      };
    }
    if (parsed.role === 'regional' && typeof parsed.regionalCode === 'string' && parsed.regionalCode) {
      return {
        role: 'regional',
        regionalCode: parsed.regionalCode,
        displayName: parsed.displayName || `Admin Regional ${parsed.regionalCode}`,
      };
    }
    return null;
  } catch {
    return null;
  }
}

export function savePortalSession(session: PortalSession | null): void {
  if (!session) {
    sessionStorage.removeItem(PORTAL_SESSION_KEY);
    return;
  }
  sessionStorage.setItem(PORTAL_SESSION_KEY, JSON.stringify(session));
}

let loadedFromAutoLockLink = false;

export function wasLoadedFromAutoLockLink(): boolean {
  return loadedFromAutoLockLink;
}

export function loadSheetsConfig(): SheetsSyncConfig {
  let savedLocal: Partial<SheetsSyncConfig> | null = null;
  try {
    const raw = localStorage.getItem(SHEETS_CONFIG_KEY);
    if (raw) {
      savedLocal = JSON.parse(raw) as Partial<SheetsSyncConfig>;
    }
  } catch {
    savedLocal = null;
  }

  // 1. Check deployment-locked defaults (Vercel Env Vars or src/config/sheetsDefaults.ts)
  const deployment = getDeploymentLockedSheetsConfig();
  if (deployment.config && deployment.isDeploymentLocked) {
    const mergedLocked: SheetsSyncConfig = {
      ...deployment.config,
      spreadsheetTitle:
        typeof savedLocal?.spreadsheetTitle === 'string' && savedLocal.spreadsheetTitle
          ? savedLocal.spreadsheetTitle
          : deployment.config.spreadsheetTitle,
      lastSyncedAt:
        typeof savedLocal?.lastSyncedAt === 'string' ? savedLocal.lastSyncedAt : undefined,
      locked: true,
    };
    saveSheetsConfig(mergedLocked);
    return mergedLocked;
  }

  // 2. Check one-time ?mqc_lock=... shareable auto-lock URL (for instant cross-device setup)
  const urlLocked = consumeAutoLockConfigFromUrl();
  if (urlLocked) {
    loadedFromAutoLockLink = true;
    saveSheetsConfig(urlLocked);
    return urlLocked;
  }

  // 3. Fallback to saved localStorage config, or unlocked deployment defaults if present
  const fallback = deployment.config;
  if (!savedLocal) {
    return (
      fallback ?? {
        mode: 'apps_script',
        spreadsheetId: '',
        spreadsheetTitle: '',
        dataSheetName: 'Data_Mualaf',
        userSheetName: 'User',
        webhookUrl: '',
        autoSync: true,
        locked: false,
      }
    );
  }

  return {
    mode: savedLocal.mode === 'google_api' ? 'google_api' : 'apps_script',
    spreadsheetId:
      typeof savedLocal.spreadsheetId === 'string' && savedLocal.spreadsheetId.trim()
        ? savedLocal.spreadsheetId.trim()
        : fallback?.spreadsheetId ?? '',
    spreadsheetTitle:
      typeof savedLocal.spreadsheetTitle === 'string' ? savedLocal.spreadsheetTitle : '',
    dataSheetName:
      typeof savedLocal.dataSheetName === 'string' && savedLocal.dataSheetName.trim()
        ? savedLocal.dataSheetName.trim()
        : fallback?.dataSheetName ?? 'Data_Mualaf',
    userSheetName:
      typeof savedLocal.userSheetName === 'string' && savedLocal.userSheetName.trim()
        ? savedLocal.userSheetName.trim()
        : fallback?.userSheetName ?? 'User',
    webhookUrl:
      typeof savedLocal.webhookUrl === 'string' && savedLocal.webhookUrl.trim()
        ? savedLocal.webhookUrl.trim()
        : fallback?.webhookUrl ?? '',
    autoSync: typeof savedLocal.autoSync === 'boolean' ? savedLocal.autoSync : true,
    locked: typeof savedLocal.locked === 'boolean' ? savedLocal.locked : false,
    lastSyncedAt:
      typeof savedLocal.lastSyncedAt === 'string' ? savedLocal.lastSyncedAt : undefined,
  };
}

export function saveSheetsConfig(cfg: SheetsSyncConfig): void {
  try {
    localStorage.setItem(SHEETS_CONFIG_KEY, JSON.stringify(cfg));
  } catch {
    // ignore storage errors
  }
}

export function loadDraftForm(): CertificateFormData | null {
  try {
    const raw = localStorage.getItem(DRAFT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<CertificateFormData>;
    if (!parsed || typeof parsed !== 'object' || !parsed.regionalCode) return null;
    return {
      gender: '',
      nationality: 'WNI',
      countryName: 'Indonesia',
      ...parsed,
    } as CertificateFormData;
  } catch {
    return null;
  }
}

export function saveDraftForm(draft: CertificateFormData): void {
  try {
    localStorage.setItem(DRAFT_KEY, JSON.stringify(draft));
  } catch {
    // Ignore storage quota errors for optional photo drafts
  }
}

export function clearDraftForm(): void {
  localStorage.removeItem(DRAFT_KEY);
}

export function createSeedDatabase(): MqcDatabase {
  return {
    version: 2,
    lastGlobalCounter: INITIAL_GLOBAL_COUNTER,
    pusatAccessCode: DEFAULT_PUSAT_ACCESS_CODE,
    regionals: SEED_REGIONALS.map((r) => ({ ...r })),
    certificates: [],
  };
}

function normalizeCertificate(raw: Partial<CertificateRecord>): CertificateRecord {
  return {
    regionalCode: raw.regionalCode || 'PST',
    issueDate: raw.issueDate || getTodayIsoDate(),
    isManualRegNumber: Boolean(raw.isManualRegNumber),
    manualRegNumber: raw.manualRegNumber || '',
    incrementCountersOnManual: Boolean(raw.incrementCountersOnManual),
    birthName: raw.birthName || '',
    birthPlace: raw.birthPlace || '',
    birthDateText: raw.birthDateText || '',
    address: raw.address || '',
    formerReligion: raw.formerReligion || '',
    hideFormerReligion: Boolean(raw.hideFormerReligion),
    idNumber: raw.idNumber || '',
    gender: raw.gender === 'Laki-laki' || raw.gender === 'Perempuan' ? raw.gender : '',
    nationality: raw.nationality === 'WNA' ? 'WNA' : 'WNI',
    countryName: raw.countryName || (raw.nationality === 'WNA' ? '' : 'Indonesia'),
    photoDataUrl: raw.photoDataUrl || '',
    photoPosition: raw.photoPosition || 'none',
    ikrarDate: raw.ikrarDate || getTodayIsoDate(),
    sundayWord: raw.sundayWord === 'Minggu' ? 'Minggu' : 'Ahad',
    ikrarLocation: raw.ikrarLocation || 'Yogyakarta, Indonesia',
    pengurusName: raw.pengurusName || '',
    saksiName: raw.saksiName || '',
    showKuaColumn: typeof raw.showKuaColumn === 'boolean' ? raw.showKuaColumn : true,
    id: raw.id || `mqc-${Date.now()}`,
    registrationNumber: raw.registrationNumber || '',
    globalNumber: typeof raw.globalNumber === 'number' ? raw.globalNumber : null,
    regionalNumber: typeof raw.regionalNumber === 'number' ? raw.regionalNumber : null,
    driveFolderId: raw.driveFolderId,
    driveFolderUrl: raw.driveFolderUrl,
    driveUploadedFiles: Array.isArray(raw.driveUploadedFiles) ? raw.driveUploadedFiles : undefined,
    source: raw.source === 'sheet' ? 'sheet' : 'local',
    createdAt: raw.createdAt || new Date().toISOString(),
    updatedAt: raw.updatedAt || new Date().toISOString(),
  };
}

function ensureUniqueCertificateIds(records: CertificateRecord[]): CertificateRecord[] {
  const seen = new Set<string>();
  return records.map((rec, idx) => {
    const base = (rec.id || `mqc-${idx + 1}`).trim();
    if (!seen.has(base)) {
      seen.add(base);
      return rec;
    }
    let suffix = 2;
    while (seen.has(`${base}-${suffix}`)) {
      suffix += 1;
    }
    const uniqueId = `${base}-${suffix}`;
    seen.add(uniqueId);
    return { ...rec, id: uniqueId };
  });
}

export function loadDatabase(): MqcDatabase {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      const seed = createSeedDatabase();
      saveDatabase(seed);
      return seed;
    }
    const parsed = JSON.parse(raw) as Partial<MqcDatabase>;
    const validRegionals: Regional[] =
      Array.isArray(parsed.regionals) && parsed.regionals.length > 0
        ? parsed.regionals.map((r) => ({
            ...r,
            accessCode: r.accessCode || r.code,
          }))
        : SEED_REGIONALS.map((r) => ({ ...r }));

    // Migrate old v1 default counters upward only if still at untouched v1 seed
    const isUntouchedV1 =
      (parsed.version ?? 1) < 2 &&
      parsed.lastGlobalCounter === 576 &&
      (!Array.isArray(parsed.certificates) || parsed.certificates.length === 0);

    if (isUntouchedV1) {
      const upgraded = createSeedDatabase();
      saveDatabase(upgraded);
      return upgraded;
    }

    return {
      version: 2,
      lastGlobalCounter:
        typeof parsed.lastGlobalCounter === 'number' && !Number.isNaN(parsed.lastGlobalCounter)
          ? parsed.lastGlobalCounter
          : INITIAL_GLOBAL_COUNTER,
      pusatAccessCode: parsed.pusatAccessCode || DEFAULT_PUSAT_ACCESS_CODE,
      regionals: validRegionals,
      certificates: Array.isArray(parsed.certificates)
        ? ensureUniqueCertificateIds(parsed.certificates.map((c) => normalizeCertificate(c)))
        : [],
    };
  } catch {
    return createSeedDatabase();
  }
}

export function saveDatabase(db: MqcDatabase): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(db));
  } catch {
    // Fallback if large base64 pas foto exceeds browser localStorage quota (~5MB):
    // strip embedded photoDataUrl from older records so certificate data is never lost
    try {
      const compactDb: MqcDatabase = {
        ...db,
        certificates: db.certificates.map((cert, idx) =>
          idx === 0 ? cert : { ...cert, photoDataUrl: '' }
        ),
      };
      localStorage.setItem(STORAGE_KEY, JSON.stringify(compactDb));
    } catch {
      try {
        const minimalDb: MqcDatabase = {
          ...db,
          certificates: db.certificates.map((cert) => ({ ...cert, photoDataUrl: '' })),
        };
        localStorage.setItem(STORAGE_KEY, JSON.stringify(minimalDb));
      } catch {
        // Storage unavailable
      }
    }
  }
}

export function exportDatabaseJson(db: MqcDatabase): void {
  const payload = JSON.stringify(db, null, 2);
  const blob = new Blob([payload], { type: 'application/json;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `mqc-certify-backup-${getTodayIsoDate()}.json`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export function parseImportedDatabaseJson(jsonText: string): MqcDatabase {
  const parsed = JSON.parse(jsonText) as Partial<MqcDatabase>;
  if (!parsed || typeof parsed !== 'object') {
    throw new Error('Format file JSON tidak valid.');
  }
  if (!Array.isArray(parsed.regionals) || !Array.isArray(parsed.certificates)) {
    throw new Error('Struktur JSON harus memiliki array "regionals" dan "certificates".');
  }

  const sanitizedRegionals: Regional[] = parsed.regionals
    .filter((r) => r && typeof r.code === 'string' && typeof r.name === 'string')
    .map((r) => ({
      code: r.code.trim().toUpperCase(),
      name: r.name.trim(),
      defaultLocation:
        typeof r.defaultLocation === 'string' && r.defaultLocation.trim()
          ? r.defaultLocation.trim()
          : `${r.name.trim()}, Indonesia`,
      lastCounter:
        typeof r.lastCounter === 'number' && r.lastCounter >= 0 ? Math.floor(r.lastCounter) : 0,
      pic: typeof r.pic === 'string' ? r.pic : '-',
      wa: typeof r.wa === 'string' ? r.wa : '-',
      accessCode:
        typeof r.accessCode === 'string' && r.accessCode.trim()
          ? r.accessCode.trim().toUpperCase()
          : r.code.trim().toUpperCase(),
    }));

  if (sanitizedRegionals.length === 0) {
    throw new Error('Data regional di dalam file JSON kosong atau tidak valid.');
  }

  return {
    version: 2,
    lastGlobalCounter:
      typeof parsed.lastGlobalCounter === 'number' && parsed.lastGlobalCounter >= 0
        ? Math.floor(parsed.lastGlobalCounter)
        : INITIAL_GLOBAL_COUNTER,
    pusatAccessCode:
      typeof parsed.pusatAccessCode === 'string' && parsed.pusatAccessCode.trim()
        ? parsed.pusatAccessCode.trim()
        : DEFAULT_PUSAT_ACCESS_CODE,
    regionals: sanitizedRegionals,
    certificates: ensureUniqueCertificateIds(
      parsed.certificates.map((c) => normalizeCertificate(c))
    ),
  };
}
