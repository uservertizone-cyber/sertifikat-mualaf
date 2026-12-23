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
const UNSYNCED_VAULT_KEY = 'mqc_certify_unsynced_vault_v1';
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
        googleEmail: typeof parsed.googleEmail === 'string' ? parsed.googleEmail : undefined,
        googlePhotoUrl:
          typeof parsed.googlePhotoUrl === 'string' ? parsed.googlePhotoUrl : undefined,
      };
    }
    if (parsed.role === 'regional' && typeof parsed.regionalCode === 'string' && parsed.regionalCode) {
      return {
        role: 'regional',
        regionalCode: parsed.regionalCode,
        displayName: parsed.displayName || `Admin Regional ${parsed.regionalCode}`,
        googleEmail: typeof parsed.googleEmail === 'string' ? parsed.googleEmail : undefined,
        googlePhotoUrl:
          typeof parsed.googlePhotoUrl === 'string' ? parsed.googlePhotoUrl : undefined,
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

function makeVaultMatchKeys(rec: {
  id?: string;
  registrationNumber?: string;
  birthName?: string;
  idNumber?: string;
}): { idKey: string; regKey: string; nameIdKey: string } {
  const idKey = (rec.id || '').trim();
  const regKey = (rec.registrationNumber || '').trim().toUpperCase();
  const nameClean = (rec.birthName || '').trim().toUpperCase();
  const idNumClean = (rec.idNumber || '').trim().toUpperCase();
  const nameIdKey = nameClean ? `${nameClean}|${idNumClean}` : '';
  return { idKey, regKey, nameIdKey };
}

/**
 * Dedicated lightweight backup vault for locally created/edited certificates that have NOT yet
 * been verified as written into Google Sheets. Stored separately from STORAGE_KEY so quota
 * overflows, sheet sync refreshes, or browser reloads never lose unsynced local entries.
 */
export function loadUnsyncedVaultRecords(): CertificateRecord[] {
  try {
    const raw = localStorage.getItem(UNSYNCED_VAULT_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return ensureUniqueCertificateIds(
      parsed.map((item) => ({
        ...normalizeCertificate(item as Partial<CertificateRecord>),
        source: 'local' as const,
      }))
    );
  } catch {
    return [];
  }
}

export function saveRecordToUnsyncedVault(record: CertificateRecord): void {
  try {
    const existing = loadUnsyncedVaultRecords();
    const leanRecord: CertificateRecord = {
      ...record,
      photoDataUrl: '', // Keep vault tiny so it never hits localStorage quota
      source: 'local',
    };
    const { idKey, regKey } = makeVaultMatchKeys(leanRecord);
    const filtered = existing.filter((item) => {
      const k = makeVaultMatchKeys(item);
      if (idKey && k.idKey === idKey) return false;
      if (regKey && k.regKey === regKey) return false;
      return true;
    });
    localStorage.setItem(UNSYNCED_VAULT_KEY, JSON.stringify([leanRecord, ...filtered]));
  } catch {
    // ignore storage errors
  }
}

export function removeRecordsFromUnsyncedVault(
  targets: Array<{
    id?: string;
    registrationNumber?: string;
    birthName?: string;
    idNumber?: string;
  }>
): void {
  if (!targets || targets.length === 0) return;
  try {
    const existing = loadUnsyncedVaultRecords();
    if (existing.length === 0) return;

    const targetIds = new Set<string>();
    const targetRegs = new Set<string>();
    const targetNameIds = new Set<string>();
    for (const t of targets) {
      const k = makeVaultMatchKeys(t);
      if (k.idKey) targetIds.add(k.idKey);
      if (k.regKey) targetRegs.add(k.regKey);
      if (k.nameIdKey) targetNameIds.add(k.nameIdKey);
    }

    const remaining = existing.filter((item) => {
      const k = makeVaultMatchKeys(item);
      if (k.idKey && targetIds.has(k.idKey)) return false;
      if (k.regKey && targetRegs.has(k.regKey)) return false;
      if (k.nameIdKey && targetNameIds.has(k.nameIdKey)) return false;
      return true;
    });

    if (remaining.length === 0) {
      localStorage.removeItem(UNSYNCED_VAULT_KEY);
    } else {
      localStorage.setItem(UNSYNCED_VAULT_KEY, JSON.stringify(remaining));
    }
  } catch {
    // ignore storage errors
  }
}

export function clearUnsyncedVault(): void {
  try {
    localStorage.removeItem(UNSYNCED_VAULT_KEY);
  } catch {
    // ignore storage errors
  }
}

function hydrateMissingVaultRecords(records: CertificateRecord[]): CertificateRecord[] {
  const vault = loadUnsyncedVaultRecords();
  if (vault.length === 0) return records;

  const existingRegs = new Set(
    records.map((r) => (r.registrationNumber || '').trim().toUpperCase()).filter(Boolean)
  );
  const existingIds = new Set(records.map((r) => r.id));

  const missingFromDb = vault.filter((v) => {
    const reg = (v.registrationNumber || '').trim().toUpperCase();
    if (existingIds.has(v.id)) return false;
    if (reg && existingRegs.has(reg)) return false;
    return true;
  });

  if (missingFromDb.length === 0) return records;
  return ensureUniqueCertificateIds([...missingFromDb, ...records]);
}

export function loadDatabase(): MqcDatabase {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      const seed = createSeedDatabase();
      const restored = hydrateMissingVaultRecords(seed.certificates);
      const nextSeed = { ...seed, certificates: restored };
      saveDatabase(nextSeed);
      return nextSeed;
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
      const restored = hydrateMissingVaultRecords(upgraded.certificates);
      const nextUpgraded = { ...upgraded, certificates: restored };
      saveDatabase(nextUpgraded);
      return nextUpgraded;
    }

    const normalizedCerts = Array.isArray(parsed.certificates)
      ? ensureUniqueCertificateIds(parsed.certificates.map((c) => normalizeCertificate(c)))
      : [];

    return {
      version: 2,
      lastGlobalCounter:
        typeof parsed.lastGlobalCounter === 'number' && !Number.isNaN(parsed.lastGlobalCounter)
          ? parsed.lastGlobalCounter
          : INITIAL_GLOBAL_COUNTER,
      pusatAccessCode: parsed.pusatAccessCode || DEFAULT_PUSAT_ACCESS_CODE,
      regionals: validRegionals,
      certificates: hydrateMissingVaultRecords(normalizedCerts),
    };
  } catch {
    const fallback = createSeedDatabase();
    return {
      ...fallback,
      certificates: hydrateMissingVaultRecords(fallback.certificates),
    };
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
      isActive: typeof r.isActive === 'boolean' ? r.isActive : true,
      googleEmail:
        typeof r.googleEmail === 'string' && r.googleEmail.trim()
          ? r.googleEmail.trim()
          : undefined,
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
    pusatGoogleEmail:
      typeof parsed.pusatGoogleEmail === 'string' && parsed.pusatGoogleEmail.trim()
        ? parsed.pusatGoogleEmail.trim()
        : undefined,
    regionals: sanitizedRegionals,
    certificates: ensureUniqueCertificateIds(
      parsed.certificates.map((c) => normalizeCertificate(c))
    ),
  };
}
