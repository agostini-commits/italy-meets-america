/**
 * The card editor (AGO 16/12/2026): /edit/?k=<token>.
 * Client: the card on the left changes while the form on the right is filled; every change is saved in the
 * sheet; "Approva" (only when nothing is missing) → confirmation → the card is locked and goes to the
 * journalist and the graphic designer. Journalist / designer (their own link): the same page, read only,
 * with "Approva" and "Chiedi modifiche". Backend: apps-script/Editor.gs (src/editor/api.ts).
 */
import '@fontsource-variable/inter';
import '@fontsource/playfair-display/400.css';
import '@fontsource/playfair-display/700.css';
import '@fontsource/playfair-display/700-italic.css';
import '../styles/tokens.css';
import '../styles/card.css';
import '../styles/editor.css';

import { html, raw, type Raw } from '../lib/html';
import { PACKAGE_INFO, PACKAGES } from '../schema';
import { companyCard } from '../views/company';
import { SOCIAL_ICONS, SOCIAL_LABEL } from '../lib/icons';
import { SOCIALS } from '../schema';
import type { Edition } from '../types';
import { mockApi, remoteApi, type Api, type Loaded, type Review, type Role, type State } from './api';
import { forget, savedToken } from './google';
import { FIELD, SECTIONS, SLOT_LABEL, type Field, type Slot } from './fields';
import { check, fieldLabel, previewCompany, previewImages, type Check } from './preview';

const params = new URLSearchParams(location.search);
const mock = params.get('mock');
// ?card=<id>&ed=<edition>: a card opened from the reserved page with the Google sign-in (AGO 18/12)
const card = params.get('card');
const gToken = card ? savedToken() : null;
const api: Api = mock ? mockApi((['journalist', 'designer', 'admin', 'viewer'].includes(mock) ? mock : 'client') as Role, params.has('empty') || mock === 'new')
  : card ? remoteApi({ g: () => savedToken() ?? gToken ?? '', card, edition: params.get('ed') ?? '' }) : remoteApi(params.get('k') ?? '');
const toSignIn = () => location.replace(`/revisione/?next=${encodeURIComponent(location.pathname + location.search)}`);
/** generic link (AGO 16/12): /edit/?invito=<code> → an empty card; the first save creates the row and the token */
const invite = mock === 'new' ? 'mock' : params.get('invito');
let isNew = false;
let created: { link: string; email: string } | null = null;
const STORE = 'ima-editor-k';
const remember = (k: string) => { try { localStorage.setItem(STORE, k); } catch { /* private mode */ } };
const remembered = () => { try { return localStorage.getItem(STORE); } catch { return null; } };
const root = document.getElementById('editor')!;

let data: Loaded;
let values: Record<string, string> = {};
let state: State;
const images: Partial<Record<Slot, { url: string; svg?: boolean; width?: number; height?: number }>> = {};
let result: Check = { problems: [], notices: [], team: [] };

const ROLE_LABEL: Record<Role, string> = { client: 'Cliente', journalist: 'Giornalista', designer: 'Grafica', admin: 'Superadmin', viewer: 'Sola lettura' };
const WHO: Record<Role, string> = { client: 'Cliente', journalist: 'Giornalista · Ravenna', designer: 'Grafica · Dalla Paola', admin: 'Superadmin · Agostini', viewer: 'Collega' };
let team: Review = { notes: [], log: [] };
const STATUS_LABEL: Record<string, string> = {
  draft: 'Bozza', to_client: 'Da compilare', in_review: 'In revisione Forbes Italia', new: 'Nuova scheda', approved: 'Approvata', published: 'Pubblicata',
};

// --- start ----------------------------------------------------------------------------------------

async function start() {
  if (invite && !params.get('k')) return startNew();
  if (card && !mock && !gToken) return toSignIn();
  if (!mock && !params.get('k') && !card) return fatal('Link non valido', 'Usate il link personale ricevuto via email da Forbes Italia.');
  const res = await api.load();
  if (!res.ok) {
    if (res.error === 'google') { forget(); return toSignIn(); }
    if (res.error === 'forbidden') return fatal('Accesso non consentito', 'Questo account Google non è tra i revisori di Italy meets America.');
    if (card && res.error === 'link') return fatal('Scheda non trovata', 'La scheda non c’è più nel foglio o ha cambiato id. Tornate alla pagina dei revisori.');
    if (res.error === 'link') return fatal('Link non valido', 'Il link non è corretto o è stato sostituito. Scrivete a Forbes Italia per riceverne uno nuovo.');
    if (res.error === 'setup') return fatal('Editor non ancora attivo', 'Il collegamento con il foglio dati non è configurato (EDITOR_API_URL).');
    return fatal('Connessione non riuscita', 'Controllate la connessione e ricaricate la pagina.');
  }
  data = res;
  values = { ...res.fields };
  state = res.state;
  if (res.review) team = res.review;
  if (res.role === 'client' && params.get('k')) remember(params.get('k')!);
  show();
  for (const slot of slots()) if (values[slot]) void loadImage(slot);
}

async function startNew(fresh = false) {
  const before = remembered();
  if (before && !fresh && !mock) {
    root.innerHTML = html`<div class="ed-fatal"><p class="ed-kicker">Forbes Italia · Italy meets America</p>
      <h1>Bentornati</h1><p>Su questo browser avete già iniziato una scheda.</p>
      <p class="ed-choice"><a class="ed-btn ed-btn-primary" href="?k=${before}">Riprendi la scheda</a> <button type="button" class="ed-btn" data-fresh>Inizia una nuova scheda</button></p></div>`.value;
    root.querySelector('[data-fresh]')!.addEventListener('click', () => void startNew(true));
    return;
  }
  const res = await api.start(invite!);
  if (!res.ok) {
    if (res.error === 'invite') return fatal('Link non più valido', 'Il link non è corretto o è stato disattivato. Scrivete a Forbes Italia per riceverne uno nuovo.');
    if (res.error === 'setup') return fatal('Editor non ancora attivo', 'Il collegamento con il foglio dati non è configurato (EDITOR_API_URL).');
    return fatal('Connessione non riuscita', 'Controllate la connessione e ricaricate la pagina.');
  }
  isNew = true;
  data = { ok: true, role: 'client', id: '', edition: res.edition, package: '', fields: {}, lists: res.lists,
    state: { status: 'new', locked: false, client_approved_on: '', journalist_approved_on: '', designer_approved_on: '' } };
  values = { country: 'Italy' };
  state = data.state;
  show();
}

function show() {
  document.title = `${values.name || 'La vostra scheda'} – Italy meets America · Editor`;
  root.innerHTML = layout().value;
  bind();
  refresh();
  drawReview();
}

function fatal(title: string, text: string) {
  root.innerHTML = html`<div class="ed-fatal"><p class="ed-kicker">Forbes Italia · Italy meets America</p><h1>${title}</h1><p>${text}</p></div>`.value;
}

const slots = (): Slot[] => {
  const pkg = (PACKAGES as readonly string[]).includes(data.package) ? (data.package as keyof typeof PACKAGE_INFO) : 'corporate';
  return PACKAGE_INFO[pkg].portfolio ? ['photo', 'logo', 'gallery_1', 'gallery_2'] : ['photo', 'logo'];
};
/** client: until it approves; journalist and designer: while the card is in review (AGO 18/12) */
const editable = () => !state.locked;
const reviewer = () => data.role !== 'client' && data.role !== 'viewer';
/** AGO 18/12: every @bfcmedia.com colleague can look at the cards (no notes, no changes, nothing to save) */
const viewer = () => data.role === 'viewer';

// --- layout ---------------------------------------------------------------------------------------

function layout(): Raw {
  const pkgLabel = (PACKAGE_INFO as Record<string, { label: string }>)[data.package]?.label;
  return html`
    <header class="ed-bar">
      <div class="ed-brand"><span class="ed-kicker">Forbes Italia</span><b>Italy meets America</b> <span class="ed-muted">${data.edition} · Editor scheda</span></div>
      <div class="ed-tabs" role="tablist" aria-label="Vista">
        <button role="tab" aria-selected="true" data-tab="form">Modulo</button>
        <button role="tab" aria-selected="false" data-tab="preview">Anteprima</button>
      </div>
      <div class="ed-meta">
        ${pkgLabel ? html`<span class="ed-pill">${pkgLabel}</span>` : ''}
        <span class="ed-pill ed-status" data-status></span>
        <span class="ed-save" data-save aria-live="polite"></span>
      </div>
    </header>
    <div class="ed" data-view="form">
      <section class="ed-preview" aria-label="Anteprima della scheda">
        <div class="ed-stage-wrap"><div class="ed-stage" data-stage></div></div>
        <p class="ed-preview-note">Anteprima: la scheda come sarà pubblicata sul sito e stampata (due pagine A4).</p>
      </section>
      <section class="ed-form" aria-label="Modulo">
        <div data-banner></div>
        ${viewer() ? html`${card ? html`<p class="ed-back"><a href="/revisione/">← Tutte le schede</a></p>` : ''}` : data.role !== 'client' ? reviewPanel() : ''}
        <div class="ed-summary" data-summary></div>
        <form data-form novalidate>
          ${(isNew ? [...SECTIONS].sort((a, b) => Number(b.id === 'contact') - Number(a.id === 'contact')) : SECTIONS).map((s) => html`
            <fieldset class="ed-section" id="sec-${s.id}">
              <legend>${s.title}</legend>
              ${isNew && s.id === 'contact'
                ? html`<p class="ed-section-intro"><b>Iniziamo da qui.</b> Con l’email del referente e il nome dell’azienda (sezione successiva) la scheda viene salvata e vi mandiamo via email il vostro link personale per tornare a completarla.</p>`
                : s.intro ? html`<p class="ed-section-intro">${s.intro}</p>` : ''}
              ${s.id === 'contacts' ? mapsField() : ''}
              ${s.id === 'images' ? slots().map(uploadField) : ''}
              ${s.fields.map(field)}
            </fieldset>`)}
        </form>
        ${data.role === 'client' ? html`
          <div class="ed-approve">
            <div class="ed-approve-row">
              <button type="button" class="ed-btn ed-btn-save" data-save-now>Salva</button>
              <button type="button" class="ed-btn ed-btn-primary" data-approve>Approva la scheda</button>
            </div>
            <p class="ed-saved-note" data-saved-note role="status"></p>
            <p class="ed-approve-note" data-approve-note></p>
          </div>` : viewer() ? '' : html`
          <div class="ed-approve ed-approve-review">
            <button type="button" class="ed-btn ed-btn-save" data-save-now>Salva le modifiche</button>
            <p class="ed-saved-note" data-saved-note role="status"></p>
          </div>`}
      </section>
    </div>
    <dialog class="ed-dialog" data-dialog>
      <form method="dialog">
        <h2>Approvare la scheda?</h2>
        <p>Dopo l’approvazione la scheda passa alla redazione e alla grafica di Forbes Italia per l’ultima revisione e <b>non potrete più modificarla</b>.</p>
        <div class="ed-dialog-actions">
          <button value="cancel" class="ed-btn">Annulla</button>
          <button value="ok" class="ed-btn ed-btn-primary">Sì, approvo</button>
        </div>
      </form>
    </dialog>`;
}

function field(f: Field): Raw {
  const id = `f-${f.key}`;
  const v = values[f.key] ?? '';
  const common = raw(`id="${id}" name="${f.key}" data-field="${f.key}" aria-describedby="${id}-help ${id}-msg"${f.required ? ' aria-required="true"' : ''}`);
  let input: Raw;
  if (f.type === 'textarea') input = html`<textarea ${common} rows="${f.rows ?? 3}" spellcheck="true" lang="${f.english ? 'en' : 'it'}">${v}</textarea>`;
  else if (f.type === 'select') {
    const opts = data.lists[f.list!] ?? [];
    input = html`<select ${common}><option value="">— scegliete —</option>${opts.map((o) => html`<option ${raw(o === v ? 'selected' : '')}>${o}</option>`)}${v && !opts.includes(v) ? html`<option selected>${v}</option>` : ''}</select>`;
  } else {
    const type = f.type === 'email' ? 'email' : f.type === 'url' ? 'url' : 'text';
    const extra = f.type === 'year' ? raw('inputmode="numeric" maxlength="4"') : f.type === 'url' ? raw('placeholder="https://"') : raw('');
    input = html`<input type="${type}" ${common} value="${v}" ${extra} spellcheck="${f.english ? 'true' : 'false'}" lang="${f.english ? 'en' : 'it'}" />`;
  }
  return html`
    <div class="ed-field" data-wrap="${f.key}">
      <div class="ed-label-row">
        <label for="${id}">${f.label}${f.required ? html`<span class="ed-req" aria-hidden="true"> *</span>` : ''}</label>
        ${f.english ? html`<span class="ed-en">EN</span>` : ''}
        ${f.key === 'intro' ? html`<button type="button" class="ed-mini" data-bold>Grassetto</button>` : ''}
      </div>
      ${f.help ? html`<p class="ed-help" id="${id}-help">${f.help}</p>` : html`<span id="${id}-help" hidden></span>`}
      ${input}
      <div class="ed-foot"><span class="ed-msg" id="${id}-msg" data-msg="${f.key}"></span>${f.max ? html`<span class="ed-count" data-count="${f.key}"></span>` : ''}</div>
    </div>`;
}

function mapsField(): Raw {
  return html`
    <div class="ed-field ed-maps" data-maps>
      <label for="f-maps">Sede su Google Maps (link)</label>
      <p class="ed-help">Cercate l’azienda su Google Maps → Condividi → Copia link, poi incollatelo qui.</p>
      <div class="ed-inline"><input type="url" id="f-maps" placeholder="https://maps.app.goo.gl/…" /><button type="button" class="ed-btn" data-maps-go>Compila</button></div>
      <div class="ed-foot"><span class="ed-msg" data-maps-msg></span></div>
    </div>`;
}

function uploadField(slot: Slot): Raw {
  return html`
    <div class="ed-field ed-upload" data-wrap="${slot}" data-drop="${slot}">
      <div class="ed-label-row"><span class="ed-label">${SLOT_LABEL[slot]}${slot === 'photo' || slot === 'logo' ? html`<span class="ed-req" aria-hidden="true"> *</span>` : ''}</span></div>
      <div class="ed-upload-box">
        <div class="ed-thumb ${slot === 'logo' ? 'is-logo' : ''}" data-thumb="${slot}"></div>
        <div class="ed-upload-info">
          <p class="ed-file" data-file="${slot}"></p>
          <label class="ed-btn ed-file-btn">
            <input type="file" accept="${slot === 'logo' ? 'image/svg+xml,image/png,image/jpeg,image/webp' : 'image/jpeg,image/png,image/webp'}" data-upload="${slot}" />
            <span data-upload-label="${slot}">Carica</span>
          </label>
          <p class="ed-help">${slot === 'logo' ? 'SVG o PNG trasparente.' : slot === 'photo' ? 'JPG o PNG, verticale, almeno 2600 × 3600 px. Trascinatela qui o premete Carica.' : 'Una foto per pagina, verticale.'}</p>
        </div>
      </div>
      <div class="ed-foot"><span class="ed-msg" data-msg="${slot}"></span></div>
    </div>`;
}

function reviewPanel(): Raw {
  const admin = data.role === 'admin';
  return html`
    ${card ? html`<p class="ed-back"><a href="/revisione/">← Tutte le schede</a></p>` : ''}
    <div class="ed-review" data-review>
      <h2>Revisione · ${ROLE_LABEL[data.role]}</h2>
      ${admin
        ? html`<p>Come superadmin potete <b>modificare la scheda in qualsiasi momento</b>, anche prima dell’approvazione del cliente. Ogni modifica azzera le approvazioni di giornalista e grafica già date.</p>`
        : html`<p>Dopo l’approvazione del cliente potete <b>correggere testi e immagini</b> direttamente nel modulo e premere <b>Salva le modifiche</b>: il cliente vede la scheda aggiornata ma non può più modificarla. Ogni modifica azzera le approvazioni già date, che vanno ridate.</p>
          <p>Quando giornalista e grafica approvano entrambi, il cliente e il suo commerciale ricevono un’email di conferma.</p>`}
      <ul class="ed-approvals" data-approvals></ul>
      ${admin ? '' : html`
        <div class="ed-review-actions">
          <button type="button" class="ed-btn ed-btn-primary" data-review-go="approve">Approva la scheda</button>
        </div>
        <p class="ed-msg" data-review-msg></p>`}
    </div>
    <div class="ed-team-box ed-client-box">
      <h3>Scrivi al cliente <span class="ed-muted">il commerciale è in copia · il cliente risponde a voi</span></h3>
      <textarea id="f-client-msg" rows="4" data-client-msg placeholder="Es. La foto è troppo scura: caricatene una più luminosa. Accorciate la presentazione di due righe."></textarea>
      <div class="ed-radio">
        <label><input type="radio" name="reopen" value="1" checked /> <span><b>Riapri la scheda al cliente</b>: fa le modifiche e la riapprova (le approvazioni già date si azzerano)</span></label>
        <label><input type="radio" name="reopen" value="0" /> <span><b>Solo messaggio</b>: la scheda resta in revisione, le correzioni le fate voi</span></label>
      </div>
      <div class="ed-review-actions"><button type="button" class="ed-btn" data-client-msg-go>Invia al cliente</button></div>
      <p class="ed-msg" data-client-msg-out></p>
    </div>
    <div class="ed-team-box">
      <h3>Note condivise <span class="ed-muted">giornalista e grafica · il cliente non le vede</span></h3>
      <ol class="ed-notes" data-notes></ol>
      <label for="f-team-note" class="ed-label">Nuova nota</label>
      <textarea id="f-team-note" rows="2" data-team-note placeholder="Es. Ho accorciato la presentazione: controlla che stia nella pagina."></textarea>
      <div class="ed-review-actions"><button type="button" class="ed-btn" data-team-note-go>Aggiungi nota</button></div>
      <p class="ed-msg" data-team-note-msg></p>
    </div>
    <div class="ed-team-box">
      <h3>Modifiche fatte <span class="ed-muted">campo per campo, prima → dopo</span></h3>
      <div class="ed-log" data-log></div>
    </div>`;
}

/** The two boxes of the reviewers: shared notes and the changes of each one (AGO 18/12). */
function drawReview() {
  const notesEl = $('[data-notes]');
  if (!notesEl) return;
  notesEl.innerHTML = (team.notes.length
    ? html`${[...team.notes].reverse().map((n) => html`<li class="is-${n.role}"><span class="ed-who">${WHO[n.role] ?? n.role} · ${n.at}</span>${n.text}</li>`)}`
    : html`<li class="ed-empty">Nessuna nota.</li>`).value;
  const roles: Role[] = ['journalist', 'designer', ...(team.log.some((e) => e.role === 'admin') ? ['admin' as Role] : [])];
  const short = (v: string) => (v ? (v.length > 90 ? `${v.slice(0, 90)}…` : v) : '(vuoto)');
  $('[data-log]')!.innerHTML = html`${roles.map((r) => {
    const entries = team.log.filter((e) => e.role === r).reverse();
    return html`<section class="ed-log-col is-${r}"><h4>${WHO[r]}</h4>
      ${entries.length ? entries.map((e) => html`<div class="ed-log-entry"><span class="ed-who">${e.at}</span>
        <ul>${e.items.map((it) => html`<li><b>${fieldLabel(it.f)}</b>: <del>${short(it.from)}</del> → <ins>${short(it.to)}</ins></li>`)}</ul></div>`)
        : html`<p class="ed-empty">Nessuna modifica.</p>`}
    </section>`;
  })}`.value;
}

async function messageClient() {
  const ta = $<HTMLTextAreaElement>('[data-client-msg]')!;
  const out = $('[data-client-msg-out]')!;
  const text = ta.value.trim();
  if (!text) { out.textContent = 'Scrivete cosa deve correggere il cliente.'; return; }
  const reopen = $<HTMLInputElement>('input[name="reopen"]:checked')?.value === '1';
  if (reopen && state.status !== 'in_review' && data.role !== 'admin') { out.textContent = 'La scheda non è in revisione: si può mandare solo il messaggio.'; return; }
  if (!window.confirm(reopen ? 'Inviare il messaggio e riaprire la scheda al cliente?' : 'Inviare il messaggio al cliente?')) return;
  const btn = $<HTMLButtonElement>('[data-client-msg-go]')!;
  btn.disabled = true;
  out.textContent = 'Invio…';
  if (dirty.size && !(await flush())) { out.textContent = 'Le modifiche non sono state salvate: riprovate.'; btn.disabled = false; return; }
  const res = await api.message(text, reopen);
  btn.disabled = false;
  if (res.ok) {
    state = res.state;
    team = res.review;
    ta.value = '';
    out.textContent = reopen ? 'Inviato: la scheda è tornata al cliente.' : 'Messaggio inviato al cliente.';
    drawReview();
    refresh();
  } else {
    out.textContent = res.error === 'no_client' ? 'Nella scheda manca l’email del referente del cliente.'
      : res.error === 'not_in_review' ? 'La scheda non è più in revisione: si può mandare solo il messaggio.' : 'Invio non riuscito: riprovate.';
    if (res.state) { state = res.state; refresh(); }
  }
}

async function addTeamNote() {
  const ta = $<HTMLTextAreaElement>('[data-team-note]')!;
  const msg = $('[data-team-note-msg]')!;
  const text = ta.value.trim();
  if (!text) { msg.textContent = 'Scrivete la nota.'; return; }
  const btn = $<HTMLButtonElement>('[data-team-note-go]')!;
  btn.disabled = true;
  msg.textContent = 'Invio…';
  const res = await api.note(text);
  btn.disabled = false;
  if (res.ok) {
    reloginOpen = false;
    team = res.review;
    ta.value = '';
    msg.textContent = '';
    drawReview();
  } else msg.textContent = 'Nota non salvata: riprovate.';
}

// --- behaviour ------------------------------------------------------------------------------------

const $ = <T extends Element = HTMLElement>(sel: string) => root.querySelector<T>(sel);
const $$ = <T extends Element = HTMLElement>(sel: string) => [...root.querySelectorAll<T>(sel)];

function bind() {
  const form = $('[data-form]')!;
  form.addEventListener('input', (e) => {
    const el = e.target as HTMLInputElement;
    const key = el.dataset.field;
    if (!key) return;
    values[key] = el.value;
    schedule(key);
    refresh();
  });
  form.addEventListener('change', (e) => {
    const el = e.target as HTMLInputElement;
    if (el.dataset.field && /url/.test(el.type) && el.value && !/^https?:\/\//i.test(el.value)) {
      el.value = 'https://' + el.value.replace(/^\/+/, '');
      values[el.dataset.field] = el.value;
      schedule(el.dataset.field);
      refresh();
    }
    const up = el.dataset.upload as Slot | undefined;
    if (up && el.files?.[0]) void upload(up, el.files[0]);
  });
  form.addEventListener('submit', (e) => e.preventDefault());

  $('[data-bold]')?.addEventListener('click', () => {
    const ta = $<HTMLTextAreaElement>('#f-intro')!;
    const { selectionStart: a, selectionEnd: b } = ta;
    if (a === b) return note('Selezionate nella presentazione la frase da mettere in grassetto, poi premete «Grassetto».');
    const plain = (s: string) => s.replaceAll('**', '');
    const before = plain(ta.value.slice(0, a));
    const sel = plain(ta.value.slice(a, b)).trim();
    const after = plain(ta.value.slice(b));
    ta.value = `${before}**${sel}**${after}`;
    values.intro = ta.value;
    schedule('intro');
    refresh();
  });

  $('[data-maps-go]')?.addEventListener('click', () => void maps());

  for (const z of $$('[data-drop]')) {
    z.addEventListener('dragover', (e) => { if (editable()) { e.preventDefault(); z.classList.add('is-drag'); } });
    z.addEventListener('dragleave', () => z.classList.remove('is-drag'));
    z.addEventListener('drop', (e) => {
      e.preventDefault();
      z.classList.remove('is-drag');
      const f = (e as DragEvent).dataTransfer?.files?.[0];
      if (f && editable()) void upload(z.dataset.drop as Slot, f);
    });
  }

  $('[data-summary]')!.addEventListener('click', (e) => {
    const a = (e.target as Element).closest<HTMLAnchorElement>('a[data-go]');
    if (!a) return;
    e.preventDefault();
    goTo(a.dataset.go!);
  });

  for (const t of $$('[data-tab]')) t.addEventListener('click', () => setTab(t.dataset.tab!));

  // click on the card → the field of the form (the innermost marked part wins: a signature before the box)
  $('[data-stage]')!.addEventListener('click', (e) => {
    const el = (e.target as Element).closest('[data-go]');
    if (!el) return;
    e.preventDefault();
    goTo(el.getAttribute('data-go')!, true);
  });

  $('[data-approve]')?.addEventListener('click', () => void approve());
  $('[data-team-note-go]')?.addEventListener('click', () => void addTeamNote());
  $('[data-client-msg-go]')?.addEventListener('click', () => void messageClient());
  $('[data-save-now]')?.addEventListener('click', () => void saveNow());
  for (const b of $$('[data-review-go]')) b.addEventListener('click', () => void review(b.dataset.reviewGo as 'approve' | 'changes'));

  new ResizeObserver(fit).observe($('.ed-stage-wrap')!);
  window.addEventListener('beforeunload', (e) => { if (dirty.size || saving) e.preventDefault(); });
}

function setTab(tab: string) {
  $('.ed')!.dataset.view = tab;
  for (const t of $$('[data-tab]')) t.setAttribute('aria-selected', String(t.dataset.tab === tab));
  fit();
}

function goTo(key: string, flash = false) {
  setTab('form');
  const el = root.querySelector<HTMLElement>(`[data-field="${key}"]`) ?? root.querySelector<HTMLElement>(`[data-wrap="${key}"]`);
  el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  if (el && 'focus' in el && !(el as HTMLInputElement).disabled) setTimeout(() => el.focus({ preventScroll: true }), 350);
  const wrap = root.querySelector<HTMLElement>(`[data-wrap="${key}"]`);
  if (flash && wrap) {
    wrap.classList.remove('is-flash');
    void wrap.offsetWidth; // restart the animation
    wrap.classList.add('is-flash');
  }
}

function note(text: string) {
  const el = $('[data-approve-note]');
  if (el) el.textContent = text;
}

// --- saving ---------------------------------------------------------------------------------------

const dirty = new Set<string>();
let timer = 0;
let saving = false;
let reloginOpen = false;

function schedule(key: string) {
  if (!editable()) return;
  dirty.add(key);
  const note = $('[data-saved-note]');
  if (note) note.textContent = ''; // new changes: the "saved" message no longer holds
  setSave('Modifiche da salvare…', 'pending');
  clearTimeout(timer);
  timer = window.setTimeout(() => void flush(), 1200);
}

async function flush(): Promise<boolean> {
  clearTimeout(timer);
  if (!dirty.size) return true;
  if (saving) { timer = window.setTimeout(() => void flush(), 500); return false; }
  if (isNew) return createCard();
  saving = true;
  const keys = [...dirty];
  dirty.clear();
  const fields = Object.fromEntries(keys.map((k) => [k, values[k] ?? '']));
  setSave('Salvataggio…', 'pending');
  const res = await api.save(fields, manualSave);
  saving = false;
  if (res.ok) {
    if (res.state) state = res.state; // a reviewer's change clears the review approvals
    if (res.review) { team = res.review; drawReview(); }
    reloginOpen = false;
    setSave(`Salvato alle ${res.saved_at.slice(-5)}`, 'ok');
    if (reviewer()) refresh();
    return true;
  }
  keys.forEach((k) => dirty.add(k));
  if (res.error === 'locked') {
    if (res.state) state = res.state;
    dirty.clear();
    refresh();
    setSave(state.status === 'in_review' ? 'Scheda approvata: in revisione' : 'Scheda non modificabile', 'ok');
  } else if (res.error === 'google') {
    // the Google sign-in lasts one hour: a new one in another tab, then the changes are saved by themselves
    setSave('Accesso Google scaduto: accedete di nuovo nella scheda che si è aperta. Le modifiche restano qui e si salvano dopo.', 'error');
    if (!reloginOpen) { reloginOpen = true; window.open('/revisione/?rinnova=1', '_blank'); }
    timer = window.setTimeout(() => void flush(), 5000);
  } else {
    setSave('Non salvato: controllate la connessione. Riprovo…', 'error');
    timer = window.setTimeout(() => void flush(), 5000);
  }
  return false;
}

/**
 * "Salva" (AGO 16/12): the work is saved anyway while typing, but the client wants to see it saved before
 * leaving and coming back another day. Sends every field of the form, then says so in words.
 */
let manualSave = false;

async function saveNow() {
  if (!editable()) return;
  const btn = $<HTMLButtonElement>('[data-save-now]')!;
  const out = $('[data-saved-note]')!;
  btn.disabled = true;
  btn.textContent = 'Salvataggio…';
  out.textContent = '';
  while (saving) await new Promise((r) => setTimeout(r, 200)); // an autosave is running: wait for it
  for (const f of SECTIONS.flatMap((x) => x.fields)) dirty.add(f.key);
  manualSave = true;
  const ok = await flush();
  manualSave = false;
  btn.disabled = false;
  btn.textContent = reviewer() ? 'Salva le modifiche' : 'Salva';
  if (reviewer()) {
    out.dataset.kind = ok ? 'ok' : 'error';
    out.textContent = ok ? `Modifiche salvate alle ${new Date().toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' })}: il cliente vede la scheda aggiornata. Ricordate di premere «Approva» in alto.`
      : 'Salvataggio non riuscito: controllate la connessione e premete di nuovo «Salva le modifiche».';
    return;
  }
  const missing = new Set(result.problems.map((p) => p.field)).size;
  out.dataset.kind = ok ? 'ok' : 'error';
  out.textContent = ok
    ? `Bozza salvata alle ${new Date().toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' })}. ` +
      (missing ? `Mancano ancora ${missing} ${missing === 1 ? 'campo' : 'campi'}: potete chiudere e tornare quando volete con lo stesso link, ritroverete tutto.`
        : 'È tutto completo: quando siete pronti premete «Approva la scheda».')
    : 'Salvataggio non riuscito: controllate la connessione e premete di nuovo «Salva».';
}

const EMAIL_OK = /^[^@\s]+@[^@\s]+\.[a-z]{2,}$/i;

/** Generic link: the first save with name + contact e-mail creates the row; the page becomes ?k=<token>. */
async function createCard(): Promise<boolean> {
  if (!values.name?.trim() || !EMAIL_OK.test(values._client_contact_email?.trim() ?? '')) {
    setSave('Per salvare servono il nome dell’azienda e l’email del referente', 'pending');
    return false;
  }
  saving = true;
  setSave('Creazione della scheda…', 'pending');
  const res = await api.create(invite!, values);
  saving = false;
  if (!res.ok) {
    if (res.error === 'exists') {
      setSave('Scheda già esistente', 'error');
      $('[data-banner]')!.innerHTML = html`<div class="ed-banner is-error"><b>Per questa email esiste già una scheda.</b> Vi abbiamo appena inviato a ${values._client_contact_email} il link per riprenderla: usate quello (qui non è stato salvato nulla).</div>`.value;
      window.scrollTo({ top: 0, behavior: 'smooth' });
      dirty.clear();
      return false;
    }
    setSave(res.error === 'busy' ? 'Troppe richieste in questo momento: riprovate tra qualche minuto' : 'Non salvato: controllate la connessione', 'error');
    return false;
  }
  isNew = false;
  dirty.clear();
  data.id = res.id;
  state = { ...state, status: 'to_client' };
  created = { link: res.link, email: values._client_contact_email };
  if (!mock) { remember(res.k); history.replaceState(null, '', `?k=${res.k}`); }
  setSave(`Salvato alle ${new Date().toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' })}`, 'ok');
  refresh();
  return true;
}

function setSave(text: string, kind: 'ok' | 'pending' | 'error') {
  const el = $('[data-save]')!;
  el.textContent = text;
  el.dataset.kind = kind;
}

// --- images ---------------------------------------------------------------------------------------

const MAX_MB = 30;

async function upload(slot: Slot, file: File) {
  const msg = $(`[data-msg="${slot}"]`)!;
  if (isNew && !(await flush())) { msg.textContent = 'Prima inserite il nome dell’azienda e l’email del referente: la scheda viene salvata e poi potete caricare le immagini.'; return; }
  const ok = slot === 'logo' ? /^image\/(svg\+xml|png|jpeg|webp)$/ : /^image\/(png|jpeg|webp)$/;
  if (!ok.test(file.type)) { msg.textContent = slot === 'logo' ? 'Formato non accettato: SVG, PNG o JPG.' : 'Formato non accettato: JPG, PNG o WebP.'; return; }
  if (file.size > MAX_MB * 1024 * 1024) { msg.textContent = `File troppo grande (massimo ${MAX_MB} MB).`; return; }
  const url = URL.createObjectURL(file);
  const dims = file.type === 'image/svg+xml' ? { width: 0, height: 0 } : await size(url);
  images[slot] = { url, svg: file.type === 'image/svg+xml', ...dims };
  values[slot] = values[slot] || file.name; // shown as present while it uploads
  const label = $(`[data-upload-label="${slot}"]`)!;
  label.textContent = 'Caricamento…';
  $(`[data-wrap="${slot}"]`)!.classList.add('is-busy');
  refresh();
  const res = await api.upload(slot, file);
  $(`[data-wrap="${slot}"]`)!.classList.remove('is-busy');
  label.textContent = 'Sostituisci';
  if (res.ok) {
    values[slot] = res.file;
    lost.delete(slot);
    if (res.review) { team = res.review; drawReview(); }
    setSave('Immagine salvata', 'ok');
  } else {
    msg.textContent = res.error === 'locked' ? 'Scheda bloccata.' : res.error === 'size' ? 'File troppo grande.' : 'Caricamento non riuscito: riprovate.';
    if (!res.ok && res.error !== 'locked') values[slot] = '';
  }
  refresh();
}

function size(url: string): Promise<{ width: number; height: number }> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve({ width: img.naturalWidth, height: img.naturalHeight });
    img.onerror = () => resolve({ width: 0, height: 0 });
    img.src = url;
  });
}

/** Files named in the sheet but not in the Drive photo folder: they block the approval, like an empty field. */
const lost = new Set<Slot>();

async function loadImage(slot: Slot) {
  const res = await api.image(slot);
  if (res.ok && res.missing && !images[slot]) {
    lost.add(slot);
    refresh();
    return;
  }
  if (!res.ok || !res.url) {
    if (res.ok && !res.url) $(`[data-file="${slot}"]`)!.textContent = `${values[slot]} (anteprima non disponibile)`;
    return;
  }
  if (images[slot]) return; // a new upload arrived meanwhile
  const svg = res.url.startsWith('data:image/svg');
  const dims = res.width ? { width: res.width, height: res.height ?? 0 } : svg ? { width: 0, height: 0 } : await size(res.url);
  images[slot] = { url: res.url, svg, ...dims };
  refresh();
}

// --- Google Maps ----------------------------------------------------------------------------------

async function maps() {
  const input = $<HTMLInputElement>('#f-maps')!;
  const msg = $('[data-maps-msg]')!;
  if (!input.value.trim()) { msg.textContent = 'Incollate prima il link di Google Maps.'; return; }
  if (isNew && !(await flush())) { msg.textContent = 'Prima inserite il nome dell’azienda e l’email del referente.'; return; }
  msg.textContent = 'Leggo l’indirizzo da Google Maps…';
  const res = await api.place(input.value.trim());
  if (!res.ok) { msg.textContent = 'Link non riconosciuto: compilate i campi a mano.'; return; }
  for (const [k, v] of Object.entries(res.fields)) {
    if (!FIELD[k] || !v) continue;
    values[k] = v;
    const el = root.querySelector<HTMLInputElement>(`[data-field="${k}"]`);
    if (el) el.value = v;
    schedule(k);
  }
  msg.textContent = res.note ? `Fatto. ${res.note}` : 'Fatto: controllate i campi qui sotto.';
  refresh();
}

// --- approve / review -----------------------------------------------------------------------------

async function approve() {
  if (!editable()) return;
  if (result.problems.length) {
    note(`Mancano ancora ${result.problems.length} ${result.problems.length === 1 ? 'campo' : 'campi'}: li trovate evidenziati in rosso.`);
    goTo(result.problems[0].field);
    return;
  }
  const dlg = $<HTMLDialogElement>('[data-dialog]')!;
  dlg.returnValue = '';
  dlg.showModal();
  const answer = await new Promise<string>((r) => dlg.addEventListener('close', () => r(dlg.returnValue), { once: true }));
  if (answer !== 'ok') return;
  const btn = $<HTMLButtonElement>('[data-approve]')!;
  btn.disabled = true;
  btn.textContent = 'Invio…';
  await flush();
  const res = await api.approve(values);
  if (res.ok) {
    state = res.state;
    setSave('Scheda approvata', 'ok');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  } else if (res.error === 'incomplete') {
    note('Il foglio dati segnala campi ancora incompleti: ' + (res.problems ?? []).map((p) => fieldLabel(p.split(':')[0])).join(', '));
  } else {
    // the answer may be lost while the sheet did approve: ask the sheet how the card is now
    const again = await api.load();
    if (again.ok && again.state.locked) { state = again.state; setSave('Scheda approvata', 'ok'); window.scrollTo({ top: 0, behavior: 'smooth' }); }
    else note('Approvazione non riuscita: riprovate tra qualche secondo. Se il problema continua scrivete a Forbes Italia.');
  }
  btn.textContent = 'Approva la scheda';
  refresh();
}

async function review(decision: 'approve' | 'changes') {
  const msg = $('[data-review-msg]')!;
  const noteText = '';
  for (const b of $$<HTMLButtonElement>('[data-review-go]')) b.disabled = true;
  msg.textContent = 'Invio…';
  if (dirty.size && !(await flush())) { msg.textContent = 'Le modifiche non sono state salvate: riprovate.'; refresh(); return; }
  const res = await api.review(decision, noteText);
  if (res.ok) {
    state = res.state;
    msg.textContent = decision === 'changes' ? 'Scheda riaperta: il cliente ha ricevuto le vostre note via email.'
      : res.approved ? 'Approvata da entrambi: il cliente e il commerciale hanno ricevuto l’email di conferma. La scheda andrà online con la prossima pubblicazione.'
      : 'Approvazione registrata. Manca l’altra revisione.';
  } else {
    msg.textContent = res.error === 'not_in_review' ? 'La scheda non è più in revisione (già approvata o riaperta).' : 'Operazione non riuscita: riprovate.';
    if (res.state) state = res.state;
  }
  refresh();
}

// --- refresh: card, messages, summary -------------------------------------------------------------

let frame = 0;
let lastCard = '';
function refresh() {
  cancelAnimationFrame(frame);
  frame = requestAnimationFrame(draw);
}

function draw() {
  const dims = Object.fromEntries(Object.entries(images).map(([k, v]) => [k, { width: v!.width ?? 0, height: v!.height ?? 0 }]));
  result = check(values, { edition: data.edition, package: data.package, lists: data.lists, dims });
  for (const slot of lost) result.problems.push({ field: slot, message: 'File non trovato nella cartella: caricatelo di nuovo' });
  const byField = new Map<string, string[]>();
  for (const p of result.problems) byField.set(p.field, [...(byField.get(p.field) ?? []), p.message]);
  const notices = new Map<string, string[]>();
  for (const p of result.notices) notices.set(p.field, [...(notices.get(p.field) ?? []), p.message]);

  // fields
  for (const w of $$('[data-wrap]')) {
    const key = w.dataset.wrap!;
    const errs = byField.get(key) ?? [];
    const warns = notices.get(key) ?? [];
    w.classList.toggle('is-error', errs.length > 0);
    w.classList.toggle('is-warn', !errs.length && warns.length > 0);
    const msg = w.querySelector<HTMLElement>(`[data-msg="${key}"]`);
    if (msg && !w.classList.contains('is-busy')) msg.textContent = [...errs, ...warns].join(' · ');
    const input = w.querySelector<HTMLElement>(`[data-field="${key}"]`);
    input?.setAttribute('aria-invalid', String(errs.length > 0));
  }
  for (const c of $$('[data-count]')) {
    const f = FIELD[c.dataset.count!];
    const n = (values[f.key] ?? '').replaceAll('**', '').length;
    c.textContent = `${n}/${f.max}`;
    c.classList.toggle('is-over', n > (f.max ?? Infinity));
  }
  for (const slot of slots()) {
    const img = images[slot];
    const thumb = $(`[data-thumb="${slot}"]`)!;
    thumb.innerHTML = img?.url ? html`<img src="${img.url}" alt="" />`.value : '';
    $(`[data-file="${slot}"]`)!.textContent = values[slot]
      ? `${values[slot]}${img?.width ? ` · ${img.width} × ${img.height} px` : ''}`
      : 'Nessun file';
    if (!$(`[data-wrap="${slot}"]`)!.classList.contains('is-busy')) $(`[data-upload-label="${slot}"]`)!.textContent = values[slot] ? 'Sostituisci' : 'Carica';
  }

  // locked / read only
  const can = editable();
  for (const el of $$<HTMLInputElement>('[data-form] input, [data-form] select, [data-form] textarea, [data-form] button, [data-maps] button')) el.disabled = !can;
  root.classList.toggle('is-locked', !can);
  const st = $('[data-status]')!;
  st.textContent = STATUS_LABEL[state.status] ?? state.status;
  st.dataset.status = state.status;
  const bannerHtml = banner().value;
  const bannerEl = $('[data-banner]')!;
  if (bannerEl.dataset.html !== bannerHtml && !bannerEl.querySelector('.is-error')) {
    bannerEl.innerHTML = bannerHtml;
    bannerEl.dataset.html = bannerHtml;
    bannerEl.querySelector('[data-copy]')?.addEventListener('click', (e) => {
      const input = bannerEl.querySelector<HTMLInputElement>('.ed-link-row input')!;
      void navigator.clipboard?.writeText(input.value).then(() => { (e.target as HTMLElement).textContent = 'Copiato'; }, () => input.select());
    });
  }

  // summary + approve
  const total = countRequired();
  const missing = new Set(result.problems.map((p) => p.field)).size;
  const done = Math.max(0, total - missing);
  $('[data-summary]')!.innerHTML = (can
    ? html`
      <div class="ed-progress"><div><b>${done}</b> di ${total} campi completi</div><div class="ed-progress-bar"><span style="${raw(`width:${Math.round((done / total) * 100)}%`)}"></span></div></div>
      ${missing
        ? html`<details class="ed-missing" ${raw(missing <= 8 ? 'open' : '')}><summary>${missing === 1 ? 'Manca 1 campo' : `Mancano ${missing} campi`}</summary>
            <ul>${result.problems.map((p) => html`<li><a href="#" data-go="${p.field}">${fieldLabel(p.field)}</a>: ${p.message}</li>`)}</ul></details>`
        : html`<p class="ed-complete">${reviewer() ? 'Tutto completo.' : 'Tutto completo: controllate l’anteprima e premete «Approva la scheda».'}</p>`}
      ${result.team.length ? html`<p class="ed-team">${result.team.map((p) => p.message).join(' · ')}</p>` : ''}`
    : html``).value;
  const btn = $<HTMLButtonElement>('[data-approve]');
  if (btn) {
    btn.hidden = !can;
    btn.classList.toggle('is-ready', can && !missing);
    btn.setAttribute('aria-disabled', String(!!missing));
  }
  const approvals = $('[data-approvals]');
  if (approvals) {
    approvals.innerHTML = html`
      <li>Cliente: ${state.client_approved_on ? `approvata il ${state.client_approved_on}` : 'non ancora approvata'}</li>
      <li>Giornalista: ${state.journalist_approved_on ? `approvata il ${state.journalist_approved_on}` : 'in attesa'}</li>
      <li>Grafica: ${state.designer_approved_on ? `approvata il ${state.designer_approved_on}` : 'in attesa'}</li>`.value;
    const mine = data.role === 'journalist' ? state.journalist_approved_on : state.designer_approved_on;
    for (const b of $$<HTMLButtonElement>('[data-review-go]')) b.disabled = state.status !== 'in_review' || (b.dataset.reviewGo === 'approve' && !!mine);
  }

  // the card
  const company = previewCompany(values, { id: data.id, edition: data.edition, package: data.package });
  const edition = { edition: data.edition } as Edition;
  const cardHtml = companyCard(company, { edition, companies: [company], images: previewImages(images) }, true).value;
  if (cardHtml !== lastCard) {
    lastCard = cardHtml;
    const stage = $('[data-stage]')!;
    // the photos already on screen are kept (same src): no flicker and no new decoding at every key
    const old = new Map([...stage.querySelectorAll('img')].map((i) => [i.getAttribute('src'), i]));
    stage.innerHTML = cardHtml;
    for (const img of stage.querySelectorAll('img')) {
      const keep = old.get(img.getAttribute('src'));
      if (keep) { img.replaceWith(keep); old.delete(img.getAttribute('src')); }
    }
    for (const a of stage.querySelectorAll('a')) { a.setAttribute('tabindex', '-1'); a.addEventListener('click', (e) => e.preventDefault()); }
    showMissingSocials(stage);
    markFields(stage);
  }
  fit();
}

/**
 * Preview only (AGO 16/12): the social links not filled in appear as dashed grey circles, so the client
 * sees that they are missing. On the published card there are only the filled ones.
 */
function showMissingSocials(stage: HTMLElement) {
  const contacts = stage.querySelector('.card-contacts');
  if (!contacts) return;
  let list = contacts.querySelector('.card-social');
  if (!list) {
    list = document.createElement('ul');
    list.className = 'card-social';
    contacts.append(list);
  }
  const missing = SOCIALS.filter((k) => !/^https:\/\//.test((values[`social_${k}`] ?? '').trim()));
  list.insertAdjacentHTML('beforeend', missing.map((k) => html`<li class="ed-social-missing" data-social="${k}" title="${SOCIAL_LABEL[k]}: non inserito">
    <span><svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">${raw(SOCIAL_ICONS[k])}</svg></span></li>`.value).join(''));
  if (missing.length) {
    const tag = document.createElement('li');
    tag.className = 'ed-social-note';
    tag.textContent = missing.length === SOCIALS.length ? 'Social non inseriti' : `${missing.length} social non inseriti`;
    list.prepend(tag);
  }
}

/**
 * Click on a part of the card → the form scrolls to its field (AGO 16/12). Every part of the preview gets
 * data-go="<field>"; one listener on the stage (bind) does the rest.
 */
function markFields(stage: HTMLElement) {
  const mark = (sel: string, field: string | ((el: Element, i: number) => string)) =>
    stage.querySelectorAll(sel).forEach((el, i) => el.setAttribute('data-go', typeof field === 'string' ? field : field(el, i)));
  mark('.card-photo', 'photo');
  mark('.card-sector', 'sector');
  mark('.card-headline', 'headline');
  mark('.card-logo', 'logo');
  mark('.card-name', 'name');
  mark('.card-place', 'city');
  mark('.card-intro', 'intro');
  mark('.card-mv > div', (_, i) => (i === 0 ? 'mission' : 'vision'));
  mark('.card-quote blockquote', 'quote');
  mark('.card-quote figcaption', 'quote_author');
  mark('.card-connect > div', (_, i) => (i === 0 ? 'who_should_connect' : 'what_to_discover'));
  mark('.card-since', 'since');
  mark('.card-signature', 'signature_1');
  mark('.card-signature li', (_, i) => `signature_${i + 1}`);
  mark('.card-events li', (_, i) => `us_event_${i + 1}_name`);
  mark('.card-section', (el) =>
    el.querySelector('.card-events') ? 'us_event_1_name' : el.classList.contains('card-contacts') ? 'company_legal_name' : el.querySelector('.card-gallery') ? 'gallery_1' : 'what_they_bring');
  mark('.card-contacts address', 'company_legal_name');
  mark('.card-links a[href^="mailto:"]', (_, i) => `email_${i + 1}`);
  mark('.card-links .card-web', 'website');
  mark('.card-social a[data-label]', (el) => `social_${el.getAttribute('data-label')}`);
  mark('.ed-social-missing', (el) => `social_${el.getAttribute('data-social')}`);
  mark('.ed-social-note', 'social_instagram');
  mark('.card-gallery img, .card-gallery .img-missing', (_, i) => `gallery_${i + 1}`);
  for (const el of stage.querySelectorAll('[data-go]')) {
    const key = el.getAttribute('data-go')!;
    if (!FIELD[key] && !(slots() as string[]).includes(key)) el.removeAttribute('data-go');
    else el.setAttribute('title', `Modifica: ${fieldLabel(key)}`);
  }
}

function countRequired() {
  return SECTIONS.flatMap((s) => s.fields).filter((f) => f.required).length + 2; // + photo, logo
}

function banner(): Raw {
  if (data.role === 'client' && state.locked) {
    return html`<div class="ed-banner is-done"><b>Scheda approvata${state.client_approved_on ? ` il ${state.client_approved_on}` : ''}.</b>
      ${state.status === 'in_review' ? 'È in revisione da parte della redazione e della grafica di Forbes Italia: non è più modificabile. Vi scriveremo se serviranno correzioni.'
        : 'Questa è la scheda definitiva, approvata da Forbes Italia: così sarà pubblicata nello yearbook. Fino al 18 gennaio potete segnalarci correzioni di errori materiali (refusi, dati o contatti sbagliati) rispondendo all’email di conferma.'}</div>`;
  }
  if (data.role === 'client' && created) {
    return html`<div class="ed-banner is-done"><b>Scheda creata e salvata.</b> Il vostro link personale è stato inviato a <b>${created.email}</b>: conservatelo per tornare a completarla quando volete.
      <span class="ed-link-row"><input readonly value="${created.link}" aria-label="Link personale" /><button type="button" class="ed-btn" data-copy>Copia</button></span></div>`;
  }
  if (data.role === 'client') return html`<div class="ed-banner">Compilate i campi: l’anteprima della scheda si aggiorna mentre scrivete. Potete premere <b>Salva</b> in qualsiasi momento e tornare un altro giorno con lo stesso link: ritroverete tutto (il lavoro si salva comunque anche da solo). Quando è tutto completo, premete <b>Approva la scheda</b>.</div>`;
  if (data.role === 'admin') return html``;
  if (viewer()) return html`<div class="ed-banner is-done">Stato attuale: <b>${STATUS_LABEL[state.status] ?? state.status}</b>. Vista interna in <b>sola lettura</b>: le modifiche le fanno il cliente, la giornalista e la grafica.</div>`;
  if (state.status === 'draft' || state.status === 'to_client') return html`<div class="ed-banner is-done">Stato attuale: <b>${STATUS_LABEL[state.status] ?? state.status}</b>. Il cliente non l’ha ancora approvata: potrete modificarla e approvarla dopo la sua approvazione.</div>`;
  if (state.status !== 'in_review') return html`<div class="ed-banner is-done">Stato attuale: <b>${STATUS_LABEL[state.status] ?? state.status}</b>. Non c’è nulla da rivedere.</div>`;
  return html``;
}

/** The card is drawn at 1300 px (desktop spread) and scaled to the column, so it looks like the site. */
function fit() {
  const wrap = $('.ed-stage-wrap');
  const stage = $('[data-stage]');
  if (!wrap || !stage) return;
  const desktop = window.matchMedia('(min-width: 900px)').matches;
  if (!desktop) { stage.style.transform = ''; wrap.style.height = ''; return; }
  const s = Math.min(1, wrap.clientWidth / 1300);
  stage.style.transform = `scale(${s})`;
  wrap.style.height = `${stage.offsetHeight * s}px`;
}

void start();
