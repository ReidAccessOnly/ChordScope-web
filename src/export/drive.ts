/**
 * Google Drive upload, entirely client-side.
 *
 * Auth uses Google Identity Services' *token model*: a popup asks the user to
 * grant access and hands back a short-lived access token directly to this
 * page. No backend, no client secret, no refresh token. We ask only for the
 * `drive.file` scope, which lets ChordScope see and edit *files it created*
 * and nothing else in the user's Drive.
 *
 * The token lives in memory only; closing the tab forgets it.
 */

const SCOPE = 'https://www.googleapis.com/auth/drive.file';
const GIS_SRC = 'https://accounts.google.com/gsi/client';
const FOLDER_KEY = 'chordscope:drive-folder';
const FOLDER_NAME = 'ChordScope';

// Minimal typings for the bits of GIS we use.
interface TokenResponse {
  access_token?: string;
  expires_in?: number;
  error?: string;
  error_description?: string;
}
interface TokenClient {
  callback: (r: TokenResponse) => void;
  error_callback?: (e: { type: string; message?: string }) => void;
  requestAccessToken(opts?: { prompt?: string }): void;
}
declare global {
  interface Window {
    google?: {
      accounts: {
        oauth2: {
          initTokenClient(cfg: {
            client_id: string;
            scope: string;
            callback: (r: TokenResponse) => void;
            error_callback?: (e: { type: string; message?: string }) => void;
          }): TokenClient;
          revoke(token: string, done?: () => void): void;
        };
      };
    };
  }
}

export class DriveError extends Error {
  constructor(
    message: string,
    readonly kind: 'config' | 'auth' | 'cancelled' | 'network' | 'upload',
  ) {
    super(message);
  }
}

export const clientId: string = import.meta.env.VITE_GOOGLE_CLIENT_ID ?? '';
export const driveConfigured = clientId.trim().length > 0;

let token: { value: string; expiresAt: number } | null = null;
let gisPromise: Promise<void> | null = null;
let tokenClient: TokenClient | null = null;

/** Load the Google Identity Services script. Call early (e.g. when the export dialog opens) so the popup isn't blocked later. */
export function preloadGoogle(): Promise<void> {
  if (!driveConfigured) return Promise.resolve();
  gisPromise ??= new Promise<void>((resolve, reject) => {
    if (window.google?.accounts?.oauth2) return resolve();
    const s = document.createElement('script');
    s.src = GIS_SRC;
    s.async = true;
    s.onload = () => resolve();
    s.onerror = () => {
      gisPromise = null;
      reject(new DriveError("Couldn't reach Google sign-in. Check your connection and try again.", 'network'));
    };
    document.head.appendChild(s);
  });
  return gisPromise;
}

async function getToken(): Promise<string> {
  if (!driveConfigured) {
    throw new DriveError('Google Drive isn’t set up for this copy of ChordScope (no VITE_GOOGLE_CLIENT_ID).', 'config');
  }
  if (token && Date.now() < token.expiresAt - 60_000) return token.value;
  await preloadGoogle();

  return new Promise<string>((resolve, reject) => {
    const onResponse = (r: TokenResponse) => {
      if (r.error || !r.access_token) {
        reject(new DriveError(r.error === 'access_denied' ? 'Drive access wasn’t granted.' : `Google sign-in failed (${r.error ?? 'no token'}).`, 'auth'));
        return;
      }
      token = { value: r.access_token, expiresAt: Date.now() + (r.expires_in ?? 3600) * 1000 };
      resolve(r.access_token);
    };
    const onError = (e: { type: string }) => {
      reject(
        new DriveError(
          e.type === 'popup_closed' ? 'The Google sign-in window was closed.' : 'The Google sign-in window was blocked. Allow pop-ups for this site and try again.',
          'cancelled',
        ),
      );
    };
    tokenClient ??= window.google!.accounts.oauth2.initTokenClient({
      client_id: clientId,
      scope: SCOPE,
      callback: onResponse,
      error_callback: onError,
    });
    // Rebind so this call's promise is the one resolved.
    tokenClient.callback = onResponse;
    tokenClient.error_callback = onError;
    tokenClient.requestAccessToken({ prompt: token ? '' : 'consent' });
  });
}

async function api(path: string, init: RequestInit, accessToken: string): Promise<Response> {
  try {
    return await fetch(path, { ...init, headers: { ...(init.headers ?? {}), Authorization: `Bearer ${accessToken}` } });
  } catch {
    throw new DriveError('Couldn’t reach Google Drive. Check your connection and try again.', 'network');
  }
}

function rememberedFolder(): string | null {
  try {
    return localStorage.getItem(FOLDER_KEY);
  } catch {
    return null;
  }
}
function rememberFolder(id: string | null) {
  try {
    if (id) localStorage.setItem(FOLDER_KEY, id);
    else localStorage.removeItem(FOLDER_KEY);
  } catch {
    /* ignore */
  }
}

/**
 * The "ChordScope" folder in the user's Drive, created on first use. With
 * drive.file we can only see folders we made, so we remember its id; if it
 * has since been deleted or trashed, we make a new one.
 */
async function ensureFolder(accessToken: string): Promise<string> {
  const known = rememberedFolder();
  if (known) {
    const r = await api(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(known)}?fields=id,trashed`, {}, accessToken);
    if (r.ok) {
      const f = (await r.json()) as { trashed?: boolean };
      if (!f.trashed) return known;
    }
    rememberFolder(null);
  }
  const r = await api(
    'https://www.googleapis.com/drive/v3/files?fields=id',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: FOLDER_NAME, mimeType: 'application/vnd.google-apps.folder' }),
    },
    accessToken,
  );
  if (!r.ok) throw new DriveError(`Couldn’t create the ChordScope folder in Drive (${r.status}).`, 'upload');
  const { id } = (await r.json()) as { id: string };
  rememberFolder(id);
  return id;
}

export interface UploadResult {
  id: string;
  name: string;
  webViewLink?: string;
}

/**
 * Upload a PDF to Drive (multipart: JSON metadata + the file bytes in one
 * request). Signs in first if needed; retries once with a fresh token if the
 * old one was rejected.
 */
export async function uploadPdf(pdf: Blob, fileName: string, intoFolder: boolean): Promise<UploadResult> {
  for (let attempt = 0; attempt < 2; attempt++) {
    const accessToken = await getToken();
    const metadata: Record<string, unknown> = { name: fileName, mimeType: 'application/pdf' };
    if (intoFolder) metadata.parents = [await ensureFolder(accessToken)];

    const form = new FormData();
    form.append('metadata', new Blob([JSON.stringify(metadata)], { type: 'application/json' }));
    form.append('file', pdf, fileName);

    const r = await api(
      'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,webViewLink',
      { method: 'POST', body: form },
      accessToken,
    );
    if (r.status === 401 && attempt === 0) {
      token = null; // expired or revoked: sign in again
      continue;
    }
    if (!r.ok) {
      const detail = await r.json().catch(() => null);
      const msg = detail?.error?.message as string | undefined;
      throw new DriveError(`Drive didn’t accept the upload${msg ? `: ${msg}` : ` (${r.status})`}.`, 'upload');
    }
    return (await r.json()) as UploadResult;
  }
  throw new DriveError('Google sign-in expired. Try again.', 'auth');
}
