import { getApp, getApps, initializeApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import firebaseConfig from '../../firebase-applet-config.json';

export const MQC_DRIVE_PARENT_FOLDER_ID = '1IKLKzVwhg3trkIzo0JRoANqH-anuZw0f';
export const MQC_DRIVE_PARENT_FOLDER_URL =
  'https://drive.google.com/drive/folders/1IKLKzVwhg3trkIzo0JRoANqH-anuZw0f';

// Combined Workspace scopes (Drive + Sheets) preserved together
export const WORKSPACE_SCOPES = [
  'https://www.googleapis.com/auth/drive',
  'https://www.googleapis.com/auth/spreadsheets',
] as const;

const firebaseApp = getApps().length > 0 ? getApp() : initializeApp(firebaseConfig);
export const auth = getAuth(firebaseApp);

// Access token is strictly kept in memory only (never localStorage or sessionStorage)
let inMemoryAccessToken: string | null = null;
let inMemoryTokenExpiresAt = 0;

const tokenListeners = new Set<() => void>();
function notifyTokenListeners() {
  tokenListeners.forEach((fn) => fn());
}

onAuthStateChanged(auth, (user) => {
  if (!user) {
    inMemoryAccessToken = null;
    inMemoryTokenExpiresAt = 0;
  }
  notifyTokenListeners();
});

export function subscribeDriveAuth(listener: () => void): () => void {
  tokenListeners.add(listener);
  return () => {
    tokenListeners.delete(listener);
  };
}

export function getDriveAuthState(): {
  user: User | null;
  hasAccessToken: boolean;
} {
  const validToken = Boolean(inMemoryAccessToken && Date.now() < inMemoryTokenExpiresAt);
  return {
    user: auth.currentUser,
    hasAccessToken: validToken,
  };
}

export const FIREBASE_PROJECT_ID = firebaseConfig.projectId;
export const FIREBASE_AUTH_DOMAINS_URL = `https://console.firebase.google.com/project/${firebaseConfig.projectId}/authentication/settings`;
export const GCP_OAUTH_CONSENT_URL = `https://console.cloud.google.com/apis/credentials/consent?project=${firebaseConfig.projectId}`;
export const GCP_OAUTH_AUDIENCE_URL = `https://console.cloud.google.com/auth/audience?project=${firebaseConfig.projectId}`;

export class UnauthorizedDomainError extends Error {
  readonly hostname: string;
  readonly consoleUrl: string;

  constructor(hostname: string, consoleUrl: string = FIREBASE_AUTH_DOMAINS_URL) {
    super(
      `Domain "${hostname}" belum didaftarkan di Firebase Authorized Domains. Tambahkan domain tersebut di Firebase Console atau gunakan Mode Apps Script Web App.`
    );
    this.name = 'UnauthorizedDomainError';
    this.hostname = hostname;
    this.consoleUrl = consoleUrl;
  }
}

export class OAuthAccessBlockedError extends Error {
  readonly projectId: string;
  readonly consentUrl: string;
  readonly audienceUrl: string;

  constructor(
    projectId: string = FIREBASE_PROJECT_ID,
    consentUrl: string = GCP_OAUTH_CONSENT_URL,
    audienceUrl: string = GCP_OAUTH_AUDIENCE_URL
  ) {
    super(
      'Login Google diblokir (Error 403: access_denied) karena status OAuth Google Cloud masih "Testing". Buka Google Cloud Console → OAuth Consent Screen / Audience lalu klik "Publish App" (atau tambahkan email penguji), ATAU aktifkan Apps Script Web App agar semua akun dapat menyimpan ke Spreadsheet tanpa login Google.'
    );
    this.name = 'OAuthAccessBlockedError';
    this.projectId = projectId;
    this.consentUrl = consentUrl;
    this.audienceUrl = audienceUrl;
  }
}

export function parseAllowedGoogleEmails(raw?: string): string[] {
  return (raw || '')
    .split(/[\s,;]+/)
    .map((e) => e.trim().toLowerCase())
    .filter((e) => e.includes('@'));
}

export function isEmailAuthorizedForRegional(
  userEmail: string | null | undefined,
  allowedRaw?: string
): boolean {
  const allowed = parseAllowedGoogleEmails(allowedRaw);
  if (allowed.length === 0) return true; // No restriction set yet -> allow any signed-in account
  const current = (userEmail || '').trim().toLowerCase();
  if (!current) return false;
  return allowed.includes(current);
}

function mapFirebaseGooglePopupError(err: unknown): Error {
  const code = (err as { code?: string })?.code ?? '';
  const rawMsg = err instanceof Error ? err.message : '';
  const combined = `${code} ${rawMsg}`.toLowerCase();

  if (code === 'auth/unauthorized-domain' || rawMsg.includes('auth/unauthorized-domain')) {
    const host = typeof window !== 'undefined' ? window.location.hostname : 'domain-anda';
    return new UnauthorizedDomainError(host, FIREBASE_AUTH_DOMAINS_URL);
  }
  if (
    combined.includes('access_denied') ||
    combined.includes('403') ||
    code === 'auth/admin-restricted-operation' ||
    code === 'auth/operation-not-allowed'
  ) {
    return new OAuthAccessBlockedError(
      FIREBASE_PROJECT_ID,
      GCP_OAUTH_CONSENT_URL,
      GCP_OAUTH_AUDIENCE_URL
    );
  }
  if (code === 'auth/popup-blocked') {
    return new Error(
      'Popup login Google diblokir browser. Izinkan popup untuk situs ini lalu coba lagi.'
    );
  }
  if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
    return new Error(
      'Jendela login Google ditutup sebelum selesai. Jika muncul pesan "Error 403: access_denied", pemilik project perlu mengklik "Publish App" di Google Cloud OAuth Audience agar semua akun Google dapat masuk.'
    );
  }
  return err instanceof Error ? err : new Error('Gagal masuk dengan akun Google.');
}

/**
 * Basic Google Account sign-in (OpenID profile & email ONLY — zero restricted Drive/Sheets scopes).
 * Lets every regional & central user sign in with their own personal Google account without
 * triggering restricted Workspace API verification walls.
 */
export async function signInWithGoogleAccount(): Promise<{ user: User }> {
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });

  try {
    const result = await signInWithPopup(auth, provider);
    notifyTokenListeners();
    return { user: result.user };
  } catch (err: unknown) {
    throw mapFirebaseGooglePopupError(err);
  }
}

export async function signInWithGoogleDrive(loginHint?: string): Promise<{
  user: User;
  accessToken: string;
}> {
  const provider = new GoogleAuthProvider();
  for (const scope of WORKSPACE_SCOPES) {
    provider.addScope(scope);
  }
  const cleanHint = parseAllowedGoogleEmails(loginHint)[0];
  provider.setCustomParameters(
    cleanHint ? { prompt: 'select_account', login_hint: cleanHint } : { prompt: 'select_account' }
  );

  let result;
  try {
    result = await signInWithPopup(auth, provider);
  } catch (err: unknown) {
    throw mapFirebaseGooglePopupError(err);
  }

  const credential = GoogleAuthProvider.credentialFromResult(result);
  const token = credential?.accessToken;

  if (!token) {
    throw new Error(
      'Gagal mendapatkan izin akses Google Drive & Sheets. Silakan coba masuk kembali.'
    );
  }

  inMemoryAccessToken = token;
  inMemoryTokenExpiresAt = Date.now() + 50 * 60 * 1000;
  notifyTokenListeners();

  return { user: result.user, accessToken: token };
}

export async function signOutGoogleDrive(): Promise<void> {
  inMemoryAccessToken = null;
  inMemoryTokenExpiresAt = 0;
  await signOut(auth);
  notifyTokenListeners();
}

export function getInMemoryDriveToken(): string | null {
  if (!inMemoryAccessToken || Date.now() >= inMemoryTokenExpiresAt) {
    return null;
  }
  return inMemoryAccessToken;
}

export function clearInMemoryWorkspaceToken(): void {
  inMemoryAccessToken = null;
  inMemoryTokenExpiresAt = 0;
  notifyTokenListeners();
}

export function buildDriveFolderName(registrationNumber: string, birthName?: string): string {
  const cleanReg = (registrationNumber || 'DRAFT_MQC')
    .trim()
    .replace(/[/\\]+/g, '_')
    .replace(/\s+/g, '_')
    .replace(/[^A-Za-z0-9_\-.]/g, '');

  const cleanName = (birthName || '')
    .trim()
    .toUpperCase()
    .replace(/\s+/g, '_')
    .replace(/[^A-Z0-9_\-.]/g, '')
    .slice(0, 48);

  return cleanName ? `${cleanReg}_-_${cleanName}` : cleanReg;
}

export function buildDriveSearchUrlForCertificate(
  registrationNumber: string,
  birthName: string
): string {
  const cleanName = (birthName || '').trim();
  const cleanReg = (registrationNumber || '').trim();
  // Prefer clean name or reg prefix so Drive web search finds both folders & PDFs cleanly
  const regFirstNum = /^\s*(\d+)/.exec(cleanReg)?.[1] ?? '';
  const queryParts: string[] = [];
  if (cleanName) {
    queryParts.push(cleanName);
  } else if (cleanReg) {
    queryParts.push(cleanReg);
  }
  if (regFirstNum && !cleanName.includes(regFirstNum)) {
    queryParts.push(regFirstNum);
  }
  const q = queryParts.join(' ').trim();
  if (!q) return MQC_DRIVE_PARENT_FOLDER_URL;
  return `https://drive.google.com/drive/search?q=${encodeURIComponent(q)}`;
}

export interface DriveFolderResult {
  id: string;
  name: string;
  webViewLink: string;
}

export interface DriveUploadedFileResult {
  id: string;
  label: string;
  name: string;
  webViewLink: string;
}

export interface DriveSpreadsheetCandidate {
  id: string;
  name: string;
  webViewLink: string;
  modifiedTime?: string;
  inMqcFolder: boolean;
}

export interface DriveArchiveItem {
  id: string;
  name: string;
  webViewLink: string;
  isFolder: boolean;
  mimeType?: string;
}

async function driveFetchJson<T>(url: string, accessToken: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: {
      Authorization: `Bearer ${accessToken}`,
      ...(init?.headers ?? {}),
    },
  });

  if (res.status === 401) {
    clearInMemoryWorkspaceToken();
    throw new Error(
      'Sesi Google Workspace telah berakhir. Silakan masuk ulang dengan akun Google.'
    );
  }

  if (!res.ok) {
    let detail = '';
    try {
      const errBody = (await res.json()) as { error?: { message?: string } };
      detail = errBody?.error?.message ?? '';
    } catch {
      // ignore
    }
    throw new Error(detail || `Gagal mengakses Google Drive (HTTP ${res.status}).`);
  }

  return (await res.json()) as T;
}

export async function discoverMqcSpreadsheetsInDrive(
  accessToken: string,
  parentFolderId: string = MQC_DRIVE_PARENT_FOLDER_ID
): Promise<DriveSpreadsheetCandidate[]> {
  const folderQuery = `'${parentFolderId}' in parents and mimeType = 'application/vnd.google-apps.spreadsheet' and trashed = false`;
  const globalQuery = `mimeType = 'application/vnd.google-apps.spreadsheet' and trashed = false`;

  const [inFolderRes, globalRes] = await Promise.all([
    driveFetchJson<{
      files?: { id: string; name: string; webViewLink?: string; modifiedTime?: string }[];
    }>(
      `https://www.googleapis.com/drive/v3/files?q=${encodeURIComponent(
        folderQuery
      )}&orderBy=modifiedTime desc&pageSize=20&fields=files(id,name,webViewLink,modifiedTime)&supportsAllDrives=true&includeItemsFromAllDrives=true`,
      accessToken
    ).catch(() => ({ files: [] })),
    driveFetchJson<{
      files?: { id: string; name: string; webViewLink?: string; modifiedTime?: string }[];
    }>(
      `https://www.googleapis.com/drive/v3/files?q=${encodeURIComponent(
        globalQuery
      )}&orderBy=modifiedTime desc&pageSize=40&fields=files(id,name,webViewLink,modifiedTime)&supportsAllDrives=true&includeItemsFromAllDrives=true`,
      accessToken
    ).catch(() => ({ files: [] })),
  ]);

  const byId = new Map<string, DriveSpreadsheetCandidate>();
  for (const f of inFolderRes.files ?? []) {
    byId.set(f.id, {
      id: f.id,
      name: f.name,
      webViewLink: f.webViewLink || `https://docs.google.com/spreadsheets/d/${f.id}/edit`,
      modifiedTime: f.modifiedTime,
      inMqcFolder: true,
    });
  }

  for (const f of globalRes.files ?? []) {
    if (byId.has(f.id)) continue;
    byId.set(f.id, {
      id: f.id,
      name: f.name,
      webViewLink: f.webViewLink || `https://docs.google.com/spreadsheets/d/${f.id}/edit`,
      modifiedTime: f.modifiedTime,
      inMqcFolder: false,
    });
  }

  const scoreSpreadsheet = (c: DriveSpreadsheetCandidate): number => {
    const n = c.name.toLowerCase();
    let score = c.inMqcFolder ? 100 : 0;
    if (n.includes('mualaf')) score += 45;
    if (n.includes('mqc')) score += 40;
    if (n.includes('sertifikat')) score += 30;
    if (n.includes('database') || n.includes('data_mualaf') || n.includes('data mualaf')) {
      score += 25;
    }
    return score;
  };

  return Array.from(byId.values()).sort((a, b) => {
    const diff = scoreSpreadsheet(b) - scoreSpreadsheet(a);
    if (diff !== 0) return diff;
    return (b.modifiedTime || '').localeCompare(a.modifiedTime || '');
  });
}

async function listDirectDriveChildren(
  accessToken: string,
  folderId: string
): Promise<DriveArchiveItem[]> {
  const results: DriveArchiveItem[] = [];
  let pageToken: string | undefined;

  for (let page = 0; page < 4; page += 1) {
    const query = `'${folderId}' in parents and trashed = false`;
    const url =
      `https://www.googleapis.com/drive/v3/files?q=${encodeURIComponent(query)}` +
      `&pageSize=200&fields=nextPageToken,files(id,name,mimeType,webViewLink)` +
      `&supportsAllDrives=true&includeItemsFromAllDrives=true` +
      (pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : '');

    const res = await driveFetchJson<{
      nextPageToken?: string;
      files?: { id: string; name: string; mimeType?: string; webViewLink?: string }[];
    }>(url, accessToken);

    for (const f of res.files ?? []) {
      const isFolder = f.mimeType === 'application/vnd.google-apps.folder';
      results.push({
        id: f.id,
        name: f.name,
        isFolder,
        mimeType: f.mimeType,
        webViewLink:
          f.webViewLink ||
          (isFolder
            ? `https://drive.google.com/drive/folders/${f.id}`
            : `https://drive.google.com/file/d/${f.id}/view`),
      });
    }

    if (!res.nextPageToken || results.length >= 800) break;
    pageToken = res.nextPageToken;
  }

  return results;
}

export async function listMqcDriveArchiveItems(
  accessToken: string,
  parentFolderId: string = MQC_DRIVE_PARENT_FOLDER_ID
): Promise<DriveArchiveItem[]> {
  const rootChildren = await listDirectDriveChildren(accessToken, parentFolderId);
  const allItems: DriveArchiveItem[] = [...rootChildren];

  // Also scan 1 level deeper for grouping folders (e.g., year/regional subfolders like 2024, 2025, 2026, JMB, YOG)
  const candidateContainerFolders = rootChildren.filter((item) => {
    if (!item.isFolder) return false;
    const upper = item.name.toUpperCase();
    // Skip folders that already look like individual certificate folders (containing /MQC/ or _MQC_)
    if (/\d+[_/\-\s]+MQC[_/\-\s]+/i.test(upper)) return false;
    return true;
  });

  // Cap subfolder traversal to 25 container folders to stay fast and quota-safe
  const foldersToScan = candidateContainerFolders.slice(0, 25);
  for (const sub of foldersToScan) {
    try {
      const nested = await listDirectDriveChildren(accessToken, sub.id);
      allItems.push(...nested);
      if (allItems.length >= 1200) break;
    } catch {
      // Ignore individual inaccessible subfolder
    }
  }

  return allItems;
}

function normalizeMatchText(raw: string): string {
  return (raw || '')
    .toUpperCase()
    .replace(/\.[A-Z0-9]{2,5}$/i, '') // strip file extension (.pdf, .jpg, etc.)
    .replace(/[^A-Z0-9]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function extractNameTokens(birthName: string): string[] {
  const stopWords = new Set(['BIN', 'BINTI', 'AL', 'EL', 'DA', 'DE', 'VAN', 'VON']);
  return normalizeMatchText(birthName)
    .split(' ')
    .filter((tok) => tok.length >= 3 && !stopWords.has(tok));
}

export function matchCertificatesWithDriveItems<
  T extends { id: string; registrationNumber: string; birthName: string; regionalCode?: string }
>(certificates: T[], items: DriveArchiveItem[]): Map<string, DriveArchiveItem> {
  const matched = new Map<string, DriveArchiveItem>();
  if (certificates.length === 0 || items.length === 0) return matched;

  const indexedItems = items
    .filter((it) => it.mimeType !== 'application/vnd.google-apps.spreadsheet')
    .map((item) => {
      const norm = normalizeMatchText(item.name);
      const compact = norm.replace(/\s+/g, '');
      const tokenSet = new Set(norm.split(' ').filter(Boolean));
      return { item, norm, compact, tokenSet };
    });

  for (const cert of certificates) {
    const regNorm = normalizeMatchText(cert.registrationNumber);
    const regCompact = regNorm.replace(/\s+/g, '');
    const nameNorm = normalizeMatchText(cert.birthName);
    const nameTokens = extractNameTokens(cert.birthName);

    const regParts = /^\s*(\d+)\s*\/\s*MQC\s*\/\s*([A-Z0-9_-]+)\s*\/\s*(\d+)/i.exec(
      cert.registrationNumber || ''
    );
    const globalSeq = regParts?.[1] ?? (/^\s*(\d+)/.exec(cert.registrationNumber || '')?.[1] ?? '');
    const regCode = (regParts?.[2] || cert.regionalCode || '').toUpperCase();
    const regionalSeq = regParts?.[3] ?? '';

    let bestItem: DriveArchiveItem | null = null;
    let bestScore = 0;

    for (const entry of indexedItems) {
      // Never link a Drive folder/file tagged with a different MQC regional code
      const itemRegMatch = /\bMQC\s+([A-Z0-9_-]+)\b/.exec(entry.norm);
      if (regCode && itemRegMatch && itemRegMatch[1] !== regCode) {
        continue;
      }

      let score = 0;

      // 1. Exact or contained full registration number (e.g. "602 MQC JMB 153 XII 2026")
      if (regCompact.length >= 8 && entry.compact.includes(regCompact)) {
        score += 120;
      } else if (globalSeq && regCode && regionalSeq) {
        // Match core triplet (e.g. "602 MQC JMB 153")
        const coreCompact = `${globalSeq}MQC${regCode}${regionalSeq}`;
        if (entry.compact.includes(coreCompact)) {
          score += 95;
        } else if (
          entry.tokenSet.has(globalSeq) &&
          entry.tokenSet.has(regCode) &&
          entry.tokenSet.has(regionalSeq)
        ) {
          score += 75;
        }
      }

      // 2. Full birth name match
      if (nameNorm.length >= 5 && entry.norm.includes(nameNorm)) {
        score += 70;
      } else if (nameTokens.length >= 2) {
        const hitCount = nameTokens.filter((tok) => entry.tokenSet.has(tok)).length;
        if (hitCount === nameTokens.length) {
          score += 62;
        } else if (hitCount >= 2 && hitCount / nameTokens.length >= 0.65) {
          score += 42;
        }
      } else if (nameTokens.length === 1 && nameTokens[0].length >= 5) {
        if (entry.tokenSet.has(nameTokens[0]) && globalSeq && entry.tokenSet.has(globalSeq)) {
          score += 60;
        }
      }

      // 3. Sequence number reinforcement when name already partially matched
      if (score >= 40 && globalSeq && entry.tokenSet.has(globalSeq)) {
        score += 18;
      }

      // 4. Prefer folder over single file on equal match quality
      if (score >= 55 && entry.item.isFolder) {
        score += 8;
      }

      if (score > bestScore) {
        bestScore = score;
        bestItem = entry.item;
      }
    }

    if (bestItem && bestScore >= 58) {
      matched.set(cert.id, bestItem);
    }
  }

  return matched;
}

export async function findOrCreateMualafDriveFolder(
  accessToken: string,
  folderName: string,
  parentFolderId: string = MQC_DRIVE_PARENT_FOLDER_ID
): Promise<DriveFolderResult> {
  const escapedName = folderName.replace(/'/g, "\\'");
  const query = `name = '${escapedName}' and '${parentFolderId}' in parents and mimeType = 'application/vnd.google-apps.folder' and trashed = false`;

  const searchUrl = `https://www.googleapis.com/drive/v3/files?q=${encodeURIComponent(query)}&fields=files(id,name,webViewLink)&supportsAllDrives=true&includeItemsFromAllDrives=true`;
  const searchData = await driveFetchJson<{
    files?: { id: string; name: string; webViewLink?: string }[];
  }>(searchUrl, accessToken);

  const existing = searchData.files?.[0];
  if (existing) {
    return {
      id: existing.id,
      name: existing.name,
      webViewLink: existing.webViewLink || `https://drive.google.com/drive/folders/${existing.id}`,
    };
  }

  const createUrl =
    'https://www.googleapis.com/drive/v3/files?fields=id,name,webViewLink&supportsAllDrives=true';
  const created = await driveFetchJson<{ id: string; name: string; webViewLink?: string }>(
    createUrl,
    accessToken,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        name: folderName,
        mimeType: 'application/vnd.google-apps.folder',
        parents: [parentFolderId],
      }),
    }
  );

  return {
    id: created.id,
    name: created.name,
    webViewLink: created.webViewLink || `https://drive.google.com/drive/folders/${created.id}`,
  };
}

export async function uploadBlobToDriveFolder(params: {
  accessToken: string;
  folderId: string;
  blob: Blob;
  fileName: string;
  label: string;
}): Promise<DriveUploadedFileResult> {
  const { accessToken, folderId, blob, fileName, label } = params;

  const metadata = {
    name: fileName,
    parents: [folderId],
  };

  const form = new FormData();
  form.append('metadata', new Blob([JSON.stringify(metadata)], { type: 'application/json' }));
  form.append('file', blob, fileName);

  const uploadUrl =
    'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,webViewLink&supportsAllDrives=true';

  const uploaded = await driveFetchJson<{ id: string; name: string; webViewLink?: string }>(
    uploadUrl,
    accessToken,
    {
      method: 'POST',
      body: form,
    }
  );

  return {
    id: uploaded.id,
    label,
    name: uploaded.name,
    webViewLink: uploaded.webViewLink || `https://drive.google.com/file/d/${uploaded.id}/view`,
  };
}

