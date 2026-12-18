/**
 * Calls to the editor backend: the Web App of the sheet script (apps-script/Editor.gs).
 * Address at build time: VITE_EDITOR_API (GitHub variable EDITOR_API_URL). Body as text/plain, so the
 * browser makes a "simple" request (no CORS preflight, which Apps Script does not answer).
 * ?mock=1 → an in-browser backend with the Bellavista sample (local tests and screenshots).
 */
import type { Slot } from './fields';

export type Role = 'client' | 'journalist' | 'designer' | 'admin' | 'viewer';

export interface State {
  status: string;
  locked: boolean;
  client_approved_on: string;
  journalist_approved_on: string;
  designer_approved_on: string;
}

/** AGO 18/12: notes shared by the journalist and the designer, and the changes each one made (never sent to the client). */
export interface ReviewNote { at: string; role: Role; text: string }
export interface ReviewChange { at: string; role: Role; items: { f: string; from: string; to: string }[] }
export interface Review { notes: ReviewNote[]; log: ReviewChange[] }

export interface Loaded {
  ok: true;
  role: Role;
  id: string;
  edition: number;
  package: string;
  fields: Record<string, string>;
  state: State;
  lists: { sectors: string[]; regions: string[]; sales?: string[] };
  review?: Review;
}

export interface Fail {
  ok: false;
  error: string;
  message?: string;
  problems?: string[];
  state?: State;
}

export interface Started {
  ok: true;
  edition: number;
  lists: { sectors: string[]; regions: string[]; sales?: string[] };
}

export interface Api {
  /** generic link: check the invite code, get the lists */
  start(invite: string): Promise<Started | Fail>;
  /** generic link: the first save creates the row; from then on the api uses the new token */
  create(invite: string, fields: Record<string, string>): Promise<{ ok: true; k: string; id: string; link: string } | Fail>;
  load(): Promise<Loaded | Fail>;
  save(fields: Record<string, string>, manual?: boolean): Promise<{ ok: true; saved_at: string; state?: State; review?: Review } | Fail>;
  upload(slot: Slot, file: File): Promise<{ ok: true; file: string; review?: Review } | Fail>;
  image(slot: Slot): Promise<{ ok: true; file: string; url: string; width?: number; height?: number; missing?: boolean } | Fail>;
  place(link: string): Promise<{ ok: true; fields: Record<string, string>; note?: string } | Fail>;
  approve(fields: Record<string, string>): Promise<{ ok: true; state: State } | Fail>;
  review(decision: 'approve' | 'changes', note: string): Promise<{ ok: true; state: State; approved: boolean } | Fail>;
  /** journalist and designer: a note in their shared box */
  note(text: string): Promise<{ ok: true; review: Review } | Fail>;
  /** box "Scrivi al cliente": an e-mail to the client (sales person in copy); reopen: the card goes back to the client */
  message(text: string, reopen: boolean): Promise<{ ok: true; state: State; review: Review } | Fail>;
}

const ENDPOINT = (import.meta.env.VITE_EDITOR_API as string | undefined) ?? '';

/** One card of the reserved page (/revisione/). */
export interface DashCard {
  id: string; edition: string; name: string; status: string; package: string; sector: string; updated_at: string;
  contact: string; commerciale: string; client_approved_on: string; journalist_approved_on: string; designer_approved_on: string;
  notes: number; last_note: ReviewNote | null; last_change: { at: string; role: Role; count: number } | null;
}

/** A call to the backend without a card: the reserved page (config, list of the cards). */
export async function backend<T>(body: Record<string, unknown>): Promise<T | Fail> {
  if (!ENDPOINT) return { ok: false, error: 'setup' };
  try {
    const res = await fetch(ENDPOINT, { method: 'POST', body: JSON.stringify(body) });
    if (!res.ok) return { ok: false, error: 'network' };
    return (await res.json()) as T | Fail;
  } catch {
    return { ok: false, error: 'network' };
  }
}

/**
 * token: the personal link (?k=) — or, from the reserved page (AGO 18/12), a card opened with a Google sign-in:
 * { g: ID token, card: id, edition }.
 */
export function remoteApi(token: string | { g: () => string; card: string; edition: string }): Api {
  let k = typeof token === 'string' ? token : '';
  // the Google token is read at every call: after a new sign-in (it lasts one hour) the next call uses it
  const auth = () => (typeof token === 'string' ? {} : { g: token.g(), card: token.card, edition: token.edition });
  const call = async <T>(body: Record<string, unknown>): Promise<T | Fail> => {
    if (!ENDPOINT) return { ok: false, error: 'setup' };
    try {
      const res = await fetch(ENDPOINT, { method: 'POST', body: JSON.stringify({ ...body, ...(k ? { k } : auth()) }) });
      if (!res.ok) return { ok: false, error: 'network' };
      return (await res.json()) as T | Fail;
    } catch {
      return { ok: false, error: 'network' };
    }
  };
  return {
    start: (invite) => call({ action: 'start', invite }),
    create: async (invite, fields) => {
      const res = await call<{ ok: true; k: string; id: string; link: string }>({ action: 'create', invite, fields });
      if (res.ok) k = res.k;
      return res;
    },
    load: () => call({ action: 'load' }),
    save: (fields, manual) => call({ action: 'save', fields, manual: !!manual }),
    upload: async (slot, file) => call({ action: 'upload', slot, mime: file.type, name: file.name, data: await toBase64(file) }),
    image: (slot) => call({ action: 'image', slot }),
    place: (link) => call({ action: 'place', link }),
    approve: (fields) => call({ action: 'approve', fields }),
    review: (decision, note) => call({ action: 'review', decision, note }),
    note: (text) => call({ action: 'note', text }),
    message: (text, reopen) => call({ action: 'message', text, reopen }),
  };
}

function toBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).split(',')[1] ?? '');
    r.onerror = () => reject(r.error);
    r.readAsDataURL(file);
  });
}

/** In-browser backend for tests: ?mock=1 (client), ?mock=journalist / designer (review), &empty=1 (new card). */
export function mockApi(role: Role, empty: boolean): Api {
  const sample: Record<string, string> = {
    name: 'Bellavista', sector: 'Food & Beverage', city: 'Erbusco', region: 'Lombardy', headline: 'The Art of Time',
    intro: 'Founded in 1977 in Erbusco, nestled in the rolling hills of Franciacorta, Bellavista was born from Vittorio Moretti’s passion for a singular hillside overlooking Lake Iseo. **Every bottle embodies the uncompromised craftsmanship of Made in Italy**: more than one hundred hillside parcels harvested entirely by hand.',
    mission: 'Artisanal Excellence & Terroir', vision: 'The Global Benchmark for Metodo Classico',
    quote: 'Wine is the art of listening to the land and letting time do its work.', quote_author: 'Vittorio Moretti', quote_role: 'Founder',
    who_should_connect: 'Sommeliers, fine wine buyers & hospitality directors.', what_to_discover: 'Metodo Classico Franciacorta cuvées.',
    since: '1977', signature_1: 'Alma Grande Cuvée', signature_2: 'Millesimati & Teatro alla Scala', signature_3: '',
    us_event_1_name: 'Vinitaly USA', us_event_1_url: 'https://www.vinitalyusa.com',
    what_they_bring: 'The pinnacle of Italian Metodo Classico sparkling wines.', company_legal_name: 'Società agricola Bellavista S.R.L',
    address_street: 'Via Bellavista, 5', address_city: '25030 Erbusco (BS)', country: 'Italy', email_1: 'info@bellavista.it',
    website: 'https://bellavista.it', social_instagram: 'https://instagram.com/bellavista', photo_alt: '', photo: 'bellavista-photo.jpg', logo: '',
    _client_contact_name: 'Mario Rossi', _client_contact_email: 'mario.rossi@bellavista.it',
  };
  const fields: Record<string, string> = empty ? { country: 'Italy' } : { ...sample };
  const state: State = { status: role === 'client' ? 'to_client' : 'in_review', locked: role === 'viewer', client_approved_on: role === 'client' ? '' : '16/12/2026 12:40', journalist_approved_on: '', designer_approved_on: '' };
  const wait = <T>(v: T) => new Promise<T>((r) => setTimeout(() => r(v), 250));
  const now = () => new Date().toLocaleString('it-IT', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }).replace(',', '');
  const review: Review = {
    notes: [{ at: '17/12/2026 18:05', role: 'journalist', text: 'Ho accorciato la presentazione di due righe: controlla che stia nella pagina.' }],
    log: [{ at: '17/12/2026 18:02', role: 'journalist', items: [{ f: 'headline', from: 'The art of time', to: 'The Art of Time' }, { f: 'mission', from: 'Artisanal excellence', to: 'Artisanal Excellence & Terroir' }] }],
  };
  const logChange = (items: { f: string; from: string; to: string }[]) => {
    if (role === 'client' || !items.length) return;
    const last = review.log[review.log.length - 1];
    const entry = last && last.role === role ? last : { at: now(), role, items: [] as ReviewChange['items'] };
    if (entry !== last) review.log.push(entry);
    entry.at = now();
    for (const it of items) {
      const prev = entry.items.find((x) => x.f === it.f);
      if (prev) prev.to = it.to; else entry.items.push(it);
    }
    entry.items = entry.items.filter((x) => x.from !== x.to);
  };
  const copy = () => (role === 'client' || role === 'viewer' ? undefined : (JSON.parse(JSON.stringify(review)) as Review));
  return {
    start: () => wait({ ok: true, edition: 2026, lists: { sectors: ['Food & Beverage', 'Wine & Spirits', 'Fashion & Luxury', 'Hospitality & Travel'], regions: ['Campania', 'Lazio', 'Lombardy', 'Piedmont'], sales: ['Mario Bianchi', 'Laura Verdi'] } }),
    create: (_i, f) => { Object.assign(fields, f); return wait({ ok: true, k: 'mock' + 'x'.repeat(30), id: 'new-company', link: `${location.origin}/edit/?mock=1` }); },
    load: () => wait({ ok: true, role, id: 'bellavista', edition: 2026, package: 'corporate', fields: { ...fields }, state: { ...state },
      lists: { sectors: ['Food & Beverage', 'Wine & Spirits', 'Fashion & Luxury', 'Hospitality & Travel', 'Nautical & Yachting', 'Technology & Innovation'],
        regions: ['Campania', 'Lazio', 'Lombardy', 'Piedmont', 'Sardinia', 'Tuscany', 'Veneto'], sales: ['Mario Bianchi', 'Laura Verdi'] }, review: copy() }),
    save: (f) => {
      logChange(Object.keys(f).filter((k) => (fields[k] ?? '') !== f[k]).map((k) => ({ f: k, from: fields[k] ?? '', to: f[k] })));
      Object.assign(fields, f);
      return wait({ ok: true, saved_at: new Date().toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' }), review: copy() });
    },
    upload: (slot, file) => {
      const to = `bellavista-${slot}-${file.name}`;
      logChange([{ f: slot, from: fields[slot] ?? '', to }]);
      fields[slot] = to;
      return wait({ ok: true, file: to, review: copy() });
    },
    image: (slot) => wait({ ok: true, file: fields[slot] ?? '', url: fields[slot] === 'bellavista-photo.jpg' ? '/img/2026/bellavista/bellavista-photo-907.webp' : '' }),
    place: () => wait({ ok: true, fields: { city: 'Erbusco', region: 'Lombardy', address_street: 'Via Bellavista, 5', address_city: '25030 Erbusco (BS)', country: 'Italy' } }),
    approve: (f) => { Object.assign(fields, f); Object.assign(state, { status: 'in_review', locked: true, client_approved_on: new Date().toLocaleString('it-IT') }); return wait({ ok: true, state: { ...state } }); },
    review: (d) => {
      if (d === 'approve') state[role === 'journalist' ? 'journalist_approved_on' : 'designer_approved_on'] = new Date().toLocaleString('it-IT');
      else Object.assign(state, { status: 'to_client', client_approved_on: '' });
      return wait({ ok: true, state: { ...state }, approved: !!(state.journalist_approved_on && state.designer_approved_on) });
    },
    note: (text) => {
      if (role === 'client') return wait({ ok: false, error: 'locked' } as Fail);
      review.notes.push({ at: now(), role, text });
      return wait({ ok: true, review: copy()! });
    },
    message: (text, reopen) => {
      if (role === 'client' || role === 'viewer') return wait({ ok: false, error: 'locked' } as Fail);
      if (reopen) Object.assign(state, { status: 'to_client', locked: role !== 'admin', client_approved_on: '', journalist_approved_on: '', designer_approved_on: '' });
      review.notes.push({ at: now(), role, text: (reopen ? '✉ Al cliente, scheda riaperta: ' : '✉ Al cliente: ') + text });
      return wait({ ok: true, state: { ...state }, review: copy()! });
    },
  };
}
