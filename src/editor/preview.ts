/**
 * From the values of the form to (1) the card to draw and (2) what is missing.
 * Pure: no DOM (tests in tests/editor.test.ts). The checks are the ones of the import
 * (scripts/lib/validate.ts), so "complete" here means "publishable" on the site.
 */
import { parseIntro, validateRow, type Issue } from '../../scripts/lib/validate';
import { PACKAGE_INFO, PACKAGES, PHOTO_MIN } from '../schema';
import type { Company, ImageInfo, Package, Social } from '../types';
import { FIELD, FIELDS, TEAM_FIELDS, type Slot } from './fields';

export interface Problem {
  field: string;
  message: string;
}

export interface Check {
  /** blocking for the "Approve" button, by field */
  problems: Problem[];
  /** not blocking (low-res photo, portfolio photos) */
  notices: Problem[];
  /** set by BFC in the sheet (package…): shown, not blocking for the client */
  team: Problem[];
}

/** English messages of validate.ts → Italian, for the client. */
export function italian(i: Issue): string {
  const m = i.message;
  if (m === 'missing') return 'Campo obbligatorio';
  let r = m.match(/^(\d+)\/(\d+) characters \((\d+) too many\)/);
  if (r) return `${r[3]} caratteri di troppo (massimo ${r[2]})`;
  if (/must start with https:\/\//.test(m)) return 'Il link deve iniziare con https://';
  if (/is not a valid email/.test(m)) return 'Email non valida';
  if (/not a valid founding year/.test(m)) return 'Anno non valido (4 cifre)';
  if (/is not in the list/.test(m)) return 'Scegliete un valore dall’elenco';
  if (/markers are not closed/.test(m)) return 'Il grassetto non è chiuso (manca un **)';
  if (/only one bold passage/.test(m)) return 'Una sola frase in grassetto';
  if (/URL without the event name/.test(m)) return 'Manca il nome dell’evento';
  r = m.match(/^written .* corrected to "(.*)"/);
  if (r) return `Sarà scritto «${r[1]}»`;
  return m;
}

const EMAIL = /^[^@\s]+@[^@\s]+\.[a-z]{2,}$/i;

export function check(values: Record<string, string>, ctx: { edition: number; package: string; lists: { sectors: string[]; regions: string[]; sales?: string[] }; dims: Partial<Record<Slot, { width: number; height: number }>> }): Check {
  const row = { ...values, id: 'preview', edition: String(ctx.edition), status: 'draft', package: ctx.package };
  const res = validateRow(row, 1, ctx.lists);
  const problems: Problem[] = [];
  const notices: Problem[] = [];
  const team: Problem[] = [];
  for (const e of res.errors) {
    const field = e.field === 'images' ? 'photo' : e.field;
    if (TEAM_FIELDS.includes(field)) team.push({ field, message: field === 'package' ? 'Il pacchetto non è ancora stato impostato da BFC' : e.message });
    else problems.push({ field, message: italian(e) });
  }
  for (const w of res.warnings) if (!TEAM_FIELDS.includes(w.field)) notices.push({ field: w.field, message: italian(w) });
  // referente: not in the import (internal columns), required for the editor
  if (!values._client_contact_name?.trim()) problems.push({ field: '_client_contact_name', message: 'Campo obbligatorio' });
  if (!values._commerciale?.trim()) problems.push({ field: '_commerciale', message: 'Scegliete il vostro commerciale' });
  const mail = values._client_contact_email?.trim() ?? '';
  if (!mail) problems.push({ field: '_client_contact_email', message: 'Campo obbligatorio' });
  else if (!EMAIL.test(mail)) problems.push({ field: '_client_contact_email', message: 'Email non valida' });
  // the photo for print
  const p = ctx.dims.photo;
  if (p && p.width && (p.width < PHOTO_MIN.width || p.height < PHOTO_MIN.height))
    notices.push({ field: 'photo', message: `Foto di ${p.width} × ${p.height} px: va bene per il web, per la stampa servono almeno ${PHOTO_MIN.width} × ${PHOTO_MIN.height}` });
  if (p && p.width > p.height) notices.push({ field: 'photo', message: 'La foto è orizzontale: la pagina è verticale, verrà tagliata ai lati' });
  // order of the form
  const order = (f: string) => {
    const i = FIELDS.findIndex((x) => x.key === f);
    return i < 0 ? (f === 'photo' ? 900 : f === 'logo' ? 901 : 950) : i;
  };
  problems.sort((a, b) => order(a.field) - order(b.field));
  return { problems: dedupe(problems), notices: dedupe(notices), team };
}

function dedupe(list: Problem[]): Problem[] {
  const seen = new Set<string>();
  return list.filter((p) => (seen.has(p.field + p.message) ? false : (seen.add(p.field + p.message), true)));
}

/** Placeholders in the card for what is still empty: the client sees where every text goes. */
const PLACEHOLDER: Record<string, string> = {
  name: 'Company name', city: 'City', region: 'Region', sector: 'Sector', headline: 'Title on the photo',
  intro: 'The presentation of the company: history, territory, craftsmanship…', mission: 'Mission', vision: 'Vision',
  quote: 'A quote from the founder or the CEO', quote_author: 'Name Surname', who_should_connect: 'The ideal American buyer or partner',
  what_to_discover: 'What to discover', signature_1: 'Signature product', what_they_bring: 'The offer for the American market',
  company_legal_name: 'Company legal name', address_street: 'Street', address_city: 'Postcode City (Province)', email_1: 'email@company.com',
  website: 'company.com',
};

/** The card as it would be published now (empty fields → placeholder). */
export function previewCompany(values: Record<string, string>, ctx: { id: string; edition: number; package: string }): Company {
  const v = (k: string) => (values[k] ?? '').trim();
  const t = (k: string) => v(k) || PLACEHOLDER[k] || '';
  const pkg = (PACKAGES as readonly string[]).includes(ctx.package) ? (ctx.package as Package) : 'corporate';
  const intro = parseIntro(t('intro'));
  const social: Partial<Record<Social, string>> = {};
  for (const s of ['facebook', 'instagram', 'linkedin', 'youtube', 'whatsapp'] as Social[]) if (/^https:\/\//.test(v(`social_${s}`))) social[s] = v(`social_${s}`);
  const website = v('website') || 'https://company.com';
  const sector = t('sector');
  return {
    id: ctx.id || 'preview',
    edition: ctx.edition,
    status: 'draft',
    package: pkg,
    sort_order: null,
    sector,
    sector_slug: sector.toLowerCase().replace(/[^a-z0-9]+/g, '-'),
    name: t('name'),
    city: t('city'),
    region: t('region'),
    headline: t('headline'),
    intro: intro.plain,
    intro_parts: intro.parts,
    mission: t('mission'),
    vision: t('vision'),
    quote: t('quote').replace(/^["“”]+|["“”]+$/g, ''),
    quote_author: t('quote_author'),
    quote_role: v('quote_role') || null,
    who_should_connect: t('who_should_connect'),
    what_to_discover: t('what_to_discover'),
    since: (v('since') || '—') as unknown as number,
    signature: [t('signature_1'), v('signature_2'), v('signature_3')].filter(Boolean),
    us_events: [1, 2, 3, 4].map((i) => ({ name: v(`us_event_${i}_name`), url: v(`us_event_${i}_url`) || null })).filter((e) => e.name),
    what_they_bring: t('what_they_bring'),
    company_legal_name: t('company_legal_name'),
    address: { street: t('address_street'), city: t('address_city'), country: v('country') || 'Italy' },
    emails: [t('email_1'), v('email_2')].filter(Boolean),
    website,
    website_label: website.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, ''),
    social,
    logo: v('logo') ? 'logo' : '',
    photo: { file: 'photo', alt: v('photo_alt') || 'Photo', credit: v('photo_credit') || null },
    gallery: PACKAGE_INFO[pkg].portfolio ? (['gallery_1', 'gallery_2'] as const).filter((g) => v(g)).map((g) => ({ file: g, alt: `${t('name')}, portfolio` })) : [],
    pages: PACKAGE_INFO[pkg].pages,
  };
}

/** Image entries for companyCard (keyed by slot): a preview URL is enough. */
export function previewImages(urls: Partial<Record<Slot, { url: string; svg?: boolean; width?: number; height?: number }>>): Record<string, ImageInfo> {
  const out: Record<string, ImageInfo> = {};
  for (const [slot, u] of Object.entries(urls)) {
    if (!u?.url) continue;
    out[slot] = u.svg
      ? { width: 0, height: 0, color: 'transparent', web: {}, print: null, og: null, svg: u.url }
      : { width: u.width || 1600, height: u.height || 2263, color: '#143d31', web: { '1600': u.url }, print: null, og: null };
  }
  return out;
}

export const fieldLabel = (key: string) =>
  FIELD[key]?.label ?? ({ photo: 'Foto', logo: 'Logo', gallery_1: 'Portfolio 1', gallery_2: 'Portfolio 2' } as Record<string, string>)[key] ?? key;
