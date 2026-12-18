/**
 * Reserved page for the reviewers (AGO 18/12/2026): /revisione/.
 * Sign-in with Google: only the journalist (ravenna@), the graphic designer (dallapaola@) and the superadmin
 * (agostini@) get in (the sheet script checks the account: apps-script/Editor.gs, imaEdGoogle_).
 * Every card of the sheet with its status, the approvals, the shared notes and the last change; "Apri" opens the
 * card in the editor (/edit/?card=<id>&ed=<edition>). The journalist and the designer edit only the cards approved
 * by the client (in review); the superadmin every card.
 * ?mock=1: sample data without Google (tests). ?next=/edit/…: back there after the sign-in. ?rinnova=1: only a new
 * sign-in (the editor opens it when the hour of the Google token is over).
 */
import '@fontsource-variable/inter';
import '@fontsource/playfair-display/700.css';
import '../styles/tokens.css';
import '../styles/editor.css';

import { html, type Raw } from '../lib/html';
import { backend, type DashCard, type Fail, type Role } from './api';
import { forget, savedToken, signIn, signOut } from './google';

const root = document.getElementById('dash')!;
const params = new URLSearchParams(location.search);
const mock = params.has('mock');

const STATUS: Record<string, string> = {
  draft: 'Bozza', to_client: 'Dal cliente', in_review: 'In revisione', approved: 'Approvata', published: 'Pubblicata',
};
const ROLE: Record<Role, string> = { client: 'Cliente', journalist: 'Giornalista', designer: 'Grafica', admin: 'Superadmin', viewer: 'Sola lettura' };
const WHO: Record<Role, string> = { client: 'Cliente', journalist: 'Ravenna', designer: 'Dalla Paola', admin: 'Agostini', viewer: 'Collega' };

interface Dash { ok: true; email: string; role: Role; cards: DashCard[] }
let dash: Dash;
let filter = params.get('stato') ?? '';
let query = '';

function head(title: string, text: Raw | string, extra: Raw | string = '') {
  root.innerHTML = html`<div class="ed-fatal ds-login"><p class="ed-kicker">Forbes Italia · Italy meets America</p>
    <h1>${title}</h1><p>${text}</p>${extra}</div>`.value;
}

async function start() {
  if (mock) return show(sample());
  let token = params.has('rinnova') ? null : savedToken();
  if (!token) {
    head('Schede Italy meets America', 'Pagina interna di BFC AI Media: accedete con il vostro account Google @bfcmedia.com. Giornalista e grafica possono modificare e approvare le schede, gli altri colleghi le vedono in sola lettura.',
      html`<div class="ds-gbtn" data-gbtn></div><p class="ed-msg" data-login-msg></p>`);
    try {
      token = await signIn(root.querySelector<HTMLElement>('[data-gbtn]')!);
    } catch (e) {
      const m = String((e as Error).message);
      root.querySelector('[data-login-msg]')!.textContent = m === 'setup'
        ? 'Accesso Google non ancora configurato (Lists → google_client_id).'
        : 'Accesso Google non disponibile: controllate la connessione e ricaricate la pagina.';
      return;
    }
  }
  if (params.has('rinnova')) {
    return head('Accesso rinnovato', 'Potete chiudere questa scheda del browser e tornare alla scheda che stavate modificando: le modifiche si salvano da sole.');
  }
  const next = params.get('next');
  if (next && /^\/edit\/\?card=/.test(next)) return location.replace(next);
  root.innerHTML = '<p class="ed-loading">Caricamento delle schede…</p>';
  const res = await backend<Dash>({ action: 'dash', g: token });
  if (!res.ok) return failed(res);
  show(res);
}

function failed(res: Fail) {
  if (res.error === 'google') { forget(); return void start(); }
  if (res.error === 'forbidden') {
    return head('Accesso non consentito', html`L’account <b>${(res as Fail & { email?: string }).email ?? ''}</b> non è un account @bfcmedia.com.`,
      html`<p><button type="button" class="ed-btn" data-out>Usa un altro account</button></p>`), bindOut();
  }
  if (res.error === 'setup') return head('Non ancora attivo', 'Il collegamento con il foglio dati o l’accesso Google non sono configurati.');
  head('Connessione non riuscita', 'Controllate la connessione e ricaricate la pagina.');
}

function bindOut() {
  root.querySelector('[data-out]')?.addEventListener('click', () => void signOut().then(() => location.reload()));
}

// --- the list -------------------------------------------------------------------------------------

const mine = (c: DashCard) => (dash.role === 'journalist' ? c.journalist_approved_on : dash.role === 'designer' ? c.designer_approved_on : 'x');
/** "Da fare": in review and not yet approved by me (superadmin: in review, any approval missing). */
const todo = (c: DashCard) => dash.role !== 'viewer' && c.status === 'in_review' && (dash.role === 'admin' ? !(c.journalist_approved_on && c.designer_approved_on) : !mine(c));
const canEdit = (c: DashCard) => dash.role === 'admin' || (dash.role !== 'viewer' && c.status === 'in_review');

function show(d: Dash) {
  dash = d;
  if (!filter) filter = d.role === 'viewer' ? 'all' : 'todo';
  document.title = 'Revisione schede – Italy meets America';
  const count = (f: (c: DashCard) => boolean) => d.cards.filter(f).length;
  const tabs: [string, string, number][] = [
    ...(d.role === 'viewer' ? [] : [['todo', 'Da fare', count(todo)] as [string, string, number]]),
    ['in_review', 'In revisione', count((c) => c.status === 'in_review')],
    ['to_client', 'Dal cliente', count((c) => c.status === 'to_client' || c.status === 'draft')],
    ['approved', 'Approvate', count((c) => c.status === 'approved')],
    ['published', 'Pubblicate', count((c) => c.status === 'published')],
    ['all', 'Tutte', d.cards.length],
  ];
  root.innerHTML = html`
    <header class="ed-bar">
      <div class="ed-brand"><span class="ed-kicker">Forbes Italia</span><b>Italy meets America</b> <span class="ed-muted">Revisione schede</span></div>
      <div class="ed-meta">
        <span class="ed-pill">${ROLE[d.role]}</span>
        <span class="ed-muted ds-email">${d.email}</span>
        <button type="button" class="ed-btn ds-out" data-out>Esci</button>
      </div>
    </header>
    <main class="ds">
      <div class="ds-intro">
        <p>${d.role === 'admin'
          ? html`Come <b>superadmin</b> potete aprire e modificare ogni scheda, in qualsiasi stato.`
          : d.role === 'viewer'
          ? html`Vista interna BFC AI Media in <b>sola lettura</b>: tutte le schede dello yearbook con il loro stato. Le modifiche e le approvazioni le fanno il cliente, la giornalista e la grafica.`
          : html`Potete aprire tutte le schede; le <b>modificate e approvate</b> dopo che il cliente le ha approvate (<b>In revisione</b>). Ogni scheda ha le note condivise tra giornalista e grafica e l’elenco delle modifiche di ciascuno.`}</p>
        <p class="ds-links"><a href="https://proof--italy-meets-america.netlify.app" target="_blank" rel="noopener">Sito di prova (bozze)</a> · <a href="https://italy-meets-america.netlify.app" target="_blank" rel="noopener">Sito pubblico</a></p>
      </div>
      <div class="ds-tools">
        <div class="ds-tabs" role="tablist">${tabs.map(([k, label, n]) => html`<button role="tab" data-filter="${k}" aria-selected="${String(filter === k)}">${label} <span>${n}</span></button>`)}</div>
        <input type="search" class="ds-search" placeholder="Cerca azienda, settore, commerciale…" aria-label="Cerca" data-search value="${query}" />
      </div>
      <div class="ds-list" data-list></div>
    </main>`.value;
  for (const b of root.querySelectorAll<HTMLElement>('[data-filter]')) b.addEventListener('click', () => { filter = b.dataset.filter!; show(dash); });
  root.querySelector<HTMLInputElement>('[data-search]')!.addEventListener('input', (e) => { query = (e.target as HTMLInputElement).value; list(); });
  bindOut();
  list();
}

function list() {
  const q = query.trim().toLowerCase();
  const cards = dash.cards
    .filter((c) => filter === 'all' || (filter === 'todo' ? todo(c) : filter === 'to_client' ? c.status === 'to_client' || c.status === 'draft' : c.status === filter))
    .filter((c) => !q || [c.name, c.sector, c.commerciale, c.contact, c.id].join(' ').toLowerCase().includes(q))
    .sort((a, b) => Number(todo(b)) - Number(todo(a)) || a.name.localeCompare(b.name, 'it'));
  const tick = (label: string, on: string) => html`<span class="ds-ok ${on ? 'is-on' : ''}" title="${on ? `${label}: approvata il ${on}` : `${label}: non ancora`}">${on ? '✓' : '·'} ${label}</span>`;
  root.querySelector('[data-list]')!.innerHTML = (cards.length ? html`${cards.map((c) => html`
    <article class="ds-card ${todo(c) ? 'is-todo' : ''}">
      <div class="ds-name">
        <b>${c.name || c.id}</b>
        <span class="ed-muted">${[c.sector, c.package, c.edition].filter(Boolean).join(' · ')}</span>
        <span class="ed-muted">${c.commerciale ? `Commerciale: ${c.commerciale}` : ''}${c.updated_at ? ` · agg. ${c.updated_at}` : ''}</span>
      </div>
      <div class="ds-state">
        <span class="ed-pill ed-status" data-status="${c.status}">${STATUS[c.status] ?? c.status}</span>
        <div class="ds-oks">${tick('Cliente', c.client_approved_on)}${tick('Giornalista', c.journalist_approved_on)}${tick('Grafica', c.designer_approved_on)}</div>
      </div>
      <div class="ds-notes">
        ${c.last_note ? html`<p><span class="ed-who">${WHO[c.last_note.role] ?? c.last_note.role} · ${c.last_note.at}</span>${c.last_note.text.length > 140 ? `${c.last_note.text.slice(0, 140)}…` : c.last_note.text}</p>` : ''}
        ${c.notes > 1 ? html`<span class="ed-muted">${c.notes} note</span>` : ''}
        ${c.last_change ? html`<span class="ed-muted">Ultima modifica: ${WHO[c.last_change.role] ?? c.last_change.role}, ${c.last_change.at} (${c.last_change.count} ${c.last_change.count === 1 ? 'campo' : 'campi'})</span>` : ''}
      </div>
      <div class="ds-go">
        ${c.id ? html`<a class="ed-btn ${canEdit(c) ? 'ed-btn-primary' : ''}" href="/edit/?card=${encodeURIComponent(c.id)}&ed=${encodeURIComponent(c.edition)}" target="_blank" rel="noopener">${canEdit(c) ? 'Apri e modifica' : 'Apri'}</a>`
          : html`<span class="ed-muted">Senza id</span>`}
      </div>
    </article>`)}` : html`<p class="ds-empty">${filter === 'todo' ? 'Niente da fare: nessuna scheda aspetta la vostra revisione.' : 'Nessuna scheda.'}</p>`).value;
}

function sample(): Dash {
  const base = { package: 'corporate', sector: 'Food & Beverage', edition: '2026', contact: 'Mario Rossi', commerciale: 'Laura Verdi', notes: 0, last_note: null, last_change: null,
    client_approved_on: '', journalist_approved_on: '', designer_approved_on: '', updated_at: '17/12/2026 18:02' };
  return { ok: true, email: 'agostini@bfcmedia.com', role: (params.get('mock') as Role) || 'admin', cards: [
    { ...base, id: 'bellavista', name: 'Bellavista', status: 'in_review', client_approved_on: '16/12/2026 12:40', journalist_approved_on: '17/12/2026 18:10', notes: 2,
      last_note: { at: '17/12/2026 18:05', role: 'journalist', text: 'Ho accorciato la presentazione di due righe: controlla che stia nella pagina.' },
      last_change: { at: '17/12/2026 18:02', role: 'journalist', count: 2 } },
    { ...base, id: 'domori', name: 'Domori', status: 'in_review', client_approved_on: '17/12/2026 09:12' },
    { ...base, id: 'e-marinella', name: 'E. Marinella', sector: 'Fashion & Luxury', status: 'to_client', commerciale: 'Mario Bianchi' },
    { ...base, id: 'tipografo', name: 'Tipografo', sector: 'Fashion & Luxury', status: 'approved', client_approved_on: '15/12/2026 10:00', journalist_approved_on: '15/12/2026 16:00', designer_approved_on: '16/12/2026 09:30' },
  ] };
}

void start();
