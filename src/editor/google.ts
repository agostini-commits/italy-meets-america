/**
 * Google sign-in of the reserved page for the reviewers (AGO 18/12): Google Identity Services gives an ID token
 * (valid one hour) that every call sends as "g"; the sheet script checks it and who it is (apps-script/Editor.gs,
 * imaEdGoogle_). The token is kept in this browser until it expires, so a card opened in a new tab works too.
 */
import { backend } from './api';

const KEY = 'ima-review-g';

export function savedToken(): string | null {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? 'null') as { t: string; exp: number } | null;
    return v && v.exp - 60_000 > Date.now() ? v.t : null;
  } catch {
    return null;
  }
}

export function forget() {
  try { localStorage.removeItem(KEY); } catch { /* private mode */ }
}

function keep(t: string) {
  try {
    const exp = (JSON.parse(atob(t.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))) as { exp: number }).exp * 1000;
    localStorage.setItem(KEY, JSON.stringify({ t, exp }));
  } catch { /* private mode: the token lives only in this page */ }
}

interface Gsi {
  accounts: { id: {
    initialize(o: { client_id: string; callback: (r: { credential: string }) => void; auto_select?: boolean; hd?: string }): void;
    renderButton(el: HTMLElement, o: Record<string, unknown>): void;
    prompt(): void;
    disableAutoSelect(): void;
  } };
}

function loadGsi(): Promise<Gsi> {
  const w = window as unknown as { google?: Gsi };
  if (w.google?.accounts) return Promise.resolve(w.google);
  return new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = 'https://accounts.google.com/gsi/client';
    s.async = true;
    s.onload = () => (w.google ? resolve(w.google) : reject(new Error('gsi')));
    s.onerror = () => reject(new Error('gsi'));
    document.head.append(s);
  });
}

/** Draws the "Sign in with Google" button in el; resolves with the ID token. */
export async function signIn(el: HTMLElement): Promise<string> {
  const cfg = await backend<{ ok: true; google_client_id: string }>({ action: 'config' });
  if (!cfg.ok) throw new Error(cfg.error);
  if (!cfg.google_client_id) throw new Error('setup');
  const gsi = await loadGsi();
  return new Promise((resolve) => {
    gsi.accounts.id.initialize({
      client_id: cfg.google_client_id,
      auto_select: true,
      hd: 'bfcmedia.com',
      callback: (r) => { keep(r.credential); resolve(r.credential); },
    });
    gsi.accounts.id.renderButton(el, { theme: 'filled_black', size: 'large', shape: 'pill', text: 'signin_with', locale: 'it' });
    gsi.accounts.id.prompt();
  });
}

export async function signOut() {
  forget();
  try { (await loadGsi()).accounts.id.disableAutoSelect(); } catch { /* offline */ }
}
