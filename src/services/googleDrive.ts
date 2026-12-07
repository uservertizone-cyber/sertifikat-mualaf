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

export async function signInWithGoogleDrive(): Promise<{
  user: User;
  accessToken: string;
}> {
  const provider = new GoogleAuthProvider();
  for (const scope of WORKSPACE_SCOPES) {
    provider.addScope(scope);
  }
  provider.setCustomParameters({ prompt: 'select_account' });

  let result;
  try {
    result = await signInWithPopup(auth, provider);
  } catch (err: unknown) {
    const code = (err as { code?: string })?.code ?? '';
    const rawMsg = err instanceof Error ? err.message : '';
    if (code === 'auth/unauthorized-domain' || rawMsg.includes('auth/unauthorized-domain')) {
      const host = typeof window !== 'undefined' ? window.location.hostname : 'domain-anda';
      throw new UnauthorizedDomainError(host, FIREBASE_AUTH_DOMAINS_URL);
    }
    if (code === 'auth/popup-blocked') {
      throw new Error(
        'Popup login Google diblokir browser. Izinkan popup untuk situs ini lalu coba lagi.'
      );
    }
    if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
      throw new Error('Jendela login Google ditutup sebelum selesai.');
    }
    throw err;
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

export function buildDriveFolderName(registrationNumber: string): string {
  return (registrationNumber || 'DRAFT_MQC')
    .trim()
    .replace(/[/\\]+/g, '_')
    .replace(/\s+/g, '_')
    .replace(/[^A-Za-z0-9_\-.]/g, '');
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
