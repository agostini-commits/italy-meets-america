import { describe, expect, it } from 'vitest';
import { check, italian, previewCompany } from '../src/editor/preview';

const lists = { sectors: ['Food & Beverage', 'Wine & Spirits'], regions: ['Lombardy', 'Sardinia'] };
const full: Record<string, string> = {
  name: 'Bellavista', sector: 'Food & Beverage', city: 'Erbusco', region: 'Lombardy', headline: 'The Art of Time',
  intro: 'Founded in 1977. **Every bottle embodies Made in Italy**: by hand.', mission: 'Artisanal Excellence', vision: 'The Benchmark',
  quote: 'Wine is the art of listening.', quote_author: 'Vittorio Moretti', quote_role: 'Founder', who_should_connect: 'Sommeliers',
  what_to_discover: 'Cuvées', since: '1977', signature_1: 'Alma', what_they_bring: 'The pinnacle', company_legal_name: 'Bellavista S.R.L',
  address_street: 'Via Bellavista, 5', address_city: '25030 Erbusco (BS)', country: 'Italy', email_1: 'info@bellavista.it',
  website: 'https://bellavista.it', logo: 'b-logo.svg', photo: 'b-photo.jpg', photo_alt: 'Three bottles',
  _client_contact_name: 'Mario Rossi', _client_contact_email: 'mario@bellavista.it', _commerciale: 'Laura Verdi',
};
const ctx = { edition: 2026, package: 'corporate', lists, dims: {} };

describe('editor checks', () => {
  it('a complete card has nothing missing', () => {
    expect(check(full, ctx).problems).toEqual([]);
  });
  it('empty fields and limits are reported in Italian, in form order', () => {
    const r = check({ ...full, name: '', mission: 'x'.repeat(65), website: 'bellavista.it', _client_contact_email: '' }, ctx);
    expect(r.problems.map((p) => p.field)).toEqual(['name', 'mission', 'website', '_client_contact_email']);
    expect(r.problems[1].message).toBe('5 caratteri di troppo (massimo 60)');
    expect(r.problems[2].message).toBe('Il link deve iniziare con https://');
  });
  it('photo and logo are required, the package is BFC’s job (not blocking)', () => {
    const r = check({ ...full, photo: '', logo: '' }, { ...ctx, package: '' });
    expect(r.problems.map((p) => p.field)).toEqual(['photo', 'logo']);
    expect(r.team.map((p) => p.field)).toEqual(['package']);
  });
  it('a small photo is a notice, not a block', () => {
    const r = check(full, { ...ctx, dims: { photo: { width: 907, height: 1226 } } });
    expect(r.problems).toEqual([]);
    expect(r.notices[0].field).toBe('photo');
  });
  it('translates the import messages', () => {
    expect(italian({ field: 'x', message: 'missing' })).toBe('Campo obbligatorio');
  });
});

describe('preview card', () => {
  it('fills empty fields with placeholders and keeps the bold passage', () => {
    const c = previewCompany({ intro: 'A **bold** b' }, { id: 'x', edition: 2026, package: '' });
    expect(c.name).toBe('Company name');
    expect(c.package).toBe('corporate');
    expect(c.intro_parts).toEqual([{ text: 'A ', bold: false }, { text: 'bold', bold: true }, { text: ' b', bold: false }]);
  });
  it('portfolio only for the Extended Profile', () => {
    expect(previewCompany({ gallery_1: 'g.jpg' }, { id: 'x', edition: 2026, package: 'corporate' }).gallery).toEqual([]);
    expect(previewCompany({ gallery_1: 'g.jpg' }, { id: 'x', edition: 2026, package: 'extended' }).gallery).toHaveLength(1);
  });
});
