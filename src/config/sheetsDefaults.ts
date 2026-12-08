import {
  DEFAULT_DATA_SHEET_NAME,
  DEFAULT_USER_SHEET_NAME,
  extractSpreadsheetId,
} from '../services/googleSheets';
import type { SheetsConnectionMode, SheetsSyncConfig } from '../utils/sheetsSync';

/**
 * Konfigurasi Database Google Spreadsheet & Apps Script Terkunci (Default Semua Perangkat).
 *
 * Cara mengunci otomatis di semua perangkat (Vercel / GitHub):
 * Opsi A (Direkomendasikan di Vercel):
 *   Buka Vercel Dashboard -> Project Settings -> Environment Variables, lalu tambahkan:
 *   - VITE_MQC_SPREADSHEET_ID  = <ID atau URL Google Spreadsheet MQC>
 *   - VITE_MQC_APPS_SCRIPT_URL = <URL Web App https://script.google.com/macros/s/.../exec>
 *   Lalu Redeploy.
 *
 * Opsi B (Langsung di kode / repo):
 *   Isi konstanta LOCKED_SPREADSHEET_ID dan LOCKED_APPS_SCRIPT_URL di bawah ini.
 */
export const DEFAULT_MQC_SPREADSHEET_ID = '1AknwGrpaFbJniaX5p2nd5nTf0N-CogK5SUMtJRdPSxE';
export const DEFAULT_MQC_SPREADSHEET_TITLE = 'Database MQC 2026';

export const LOCKED_SPREADSHEET_ID = DEFAULT_MQC_SPREADSHEET_ID;
export const LOCKED_APPS_SCRIPT_URL = '';

function readViteEnv(key: string): string {
  try {
    const env = (import.meta as unknown as { env?: Record<string, string | undefined> }).env;
    return typeof env?.[key] === 'string' ? env[key]!.trim() : '';
  } catch {
    return '';
  }
}

export function getDeploymentLockedSheetsConfig(): {
  config: SheetsSyncConfig | null;
  isDeploymentLocked: boolean;
} {
  const hasExplicitEnvLock = Boolean(
    readViteEnv('VITE_MQC_SPREADSHEET_ID') || readViteEnv('VITE_MQC_APPS_SCRIPT_URL')
  );
  const envSpreadsheetRaw = readViteEnv('VITE_MQC_SPREADSHEET_ID') || LOCKED_SPREADSHEET_ID.trim();
  const envWebhookUrl = readViteEnv('VITE_MQC_APPS_SCRIPT_URL') || LOCKED_APPS_SCRIPT_URL.trim();
  const envDataSheet = readViteEnv('VITE_MQC_DATA_SHEET_NAME') || DEFAULT_DATA_SHEET_NAME;
  const envUserSheet = readViteEnv('VITE_MQC_USER_SHEET_NAME') || DEFAULT_USER_SHEET_NAME;
  const envModeRaw = readViteEnv('VITE_MQC_SHEETS_MODE').toLowerCase();
  const envLockFlag = readViteEnv('VITE_MQC_LOCK_SHEETS_CONFIG').toLowerCase();

  const spreadsheetId = extractSpreadsheetId(envSpreadsheetRaw) ?? envSpreadsheetRaw;
  const webhookUrl = /^https:\/\/script\.google\.com\//i.test(envWebhookUrl) ? envWebhookUrl : '';

  if (!spreadsheetId && !webhookUrl) {
    return { config: null, isDeploymentLocked: false };
  }

  let mode: SheetsConnectionMode;
  if (envModeRaw === 'google_api' && spreadsheetId) {
    mode = 'google_api';
  } else if (envModeRaw === 'apps_script' && webhookUrl) {
    mode = 'apps_script';
  } else {
    // Prefer Apps Script when provided so every regional phone/laptop syncs automatically without OAuth setup
    mode = webhookUrl ? 'apps_script' : 'google_api';
  }

  const isDeploymentLocked = envLockFlag !== 'false';

  return {
    isDeploymentLocked,
    config: {
      mode,
      spreadsheetId,
      spreadsheetTitle: '',
      dataSheetName: envDataSheet,
      userSheetName: envUserSheet,
      webhookUrl,
      autoSync: true,
      locked: isDeploymentLocked,
    },
  };
}

interface CompactLockPayload {
  m?: SheetsConnectionMode;
  s?: string;
  w?: string;
  d?: string;
  u?: string;
}

function toBase64Url(input: string): string {
  const bytes = new TextEncoder().encode(input);
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function fromBase64Url(encoded: string): string {
  const padded = encoded.replace(/-/g, '+').replace(/_/g, '/');
  const padLen = (4 - (padded.length % 4)) % 4;
  const binary = atob(padded + '='.repeat(padLen));
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new TextDecoder().decode(bytes);
}

export function buildAutoLockShareUrl(cfg: SheetsSyncConfig): string | null {
  if (typeof window === 'undefined') return null;
  const cleanId = extractSpreadsheetId(cfg.spreadsheetId) ?? cfg.spreadsheetId.trim();
  const cleanWebhook = cfg.webhookUrl.trim();
  if (!cleanId && !cleanWebhook) return null;

  const payload: CompactLockPayload = {
    m: cleanWebhook ? cfg.mode : 'google_api',
    s: cleanId || undefined,
    w: cleanWebhook || undefined,
    d: cfg.dataSheetName?.trim() || DEFAULT_DATA_SHEET_NAME,
    u: cfg.userSheetName?.trim() || DEFAULT_USER_SHEET_NAME,
  };

  const token = toBase64Url(JSON.stringify(payload));
  const baseUrl = `${window.location.origin}${window.location.pathname}`;
  return `${baseUrl}?mqc_lock=${encodeURIComponent(token)}`;
}

export function consumeAutoLockConfigFromUrl(): SheetsSyncConfig | null {
  if (typeof window === 'undefined') return null;
  try {
    const params = new URLSearchParams(window.location.search);
    const rawToken = params.get('mqc_lock');
    if (!rawToken) return null;

    const decoded = JSON.parse(fromBase64Url(rawToken)) as CompactLockPayload;
    const spreadsheetId = decoded.s ? extractSpreadsheetId(decoded.s) ?? decoded.s.trim() : '';
    const webhookUrl =
      decoded.w && /^https:\/\/script\.google\.com\//i.test(decoded.w.trim())
        ? decoded.w.trim()
        : '';

    if (!spreadsheetId && !webhookUrl) return null;

    const mode: SheetsConnectionMode =
      decoded.m === 'google_api' && spreadsheetId
        ? 'google_api'
        : webhookUrl
          ? 'apps_script'
          : 'google_api';

    // Strip mqc_lock parameter from address bar so the URL stays clean
    params.delete('mqc_lock');
    const cleanSearch = params.toString();
    const cleanUrl = `${window.location.pathname}${cleanSearch ? `?${cleanSearch}` : ''}${window.location.hash}`;
    window.history.replaceState({}, document.title, cleanUrl);

    return {
      mode,
      spreadsheetId,
      spreadsheetTitle: '',
      dataSheetName: decoded.d?.trim() || DEFAULT_DATA_SHEET_NAME,
      userSheetName: decoded.u?.trim() || DEFAULT_USER_SHEET_NAME,
      webhookUrl,
      autoSync: true,
      locked: true,
    };
  } catch {
    return null;
  }
}

export function buildVercelEnvSnippet(cfg: SheetsSyncConfig): string {
  const cleanId = extractSpreadsheetId(cfg.spreadsheetId) ?? cfg.spreadsheetId.trim();
  const cleanWebhook = cfg.webhookUrl.trim();
  const lines: string[] = [];
  if (cleanId) lines.push(`VITE_MQC_SPREADSHEET_ID=${cleanId}`);
  if (cleanWebhook) lines.push(`VITE_MQC_APPS_SCRIPT_URL=${cleanWebhook}`);
  lines.push(`VITE_MQC_DATA_SHEET_NAME=${cfg.dataSheetName?.trim() || DEFAULT_DATA_SHEET_NAME}`);
  lines.push(`VITE_MQC_USER_SHEET_NAME=${cfg.userSheetName?.trim() || DEFAULT_USER_SHEET_NAME}`);
  lines.push(`VITE_MQC_SHEETS_MODE=${cleanWebhook ? cfg.mode : 'google_api'}`);
  lines.push('VITE_MQC_LOCK_SHEETS_CONFIG=true');
  return lines.join('\n');
}
