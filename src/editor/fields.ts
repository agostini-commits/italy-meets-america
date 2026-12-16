/**
 * The fields of the editor, in the order of the form. Interface in Italian (the clients are Italian
 * companies), card texts in English (US audience). Limits from src/schema.ts, the same as the import.
 */
import { LIMITS } from '../schema';

export type FieldType = 'text' | 'textarea' | 'select' | 'url' | 'email' | 'year';

export interface Field {
  key: string;
  label: string;
  help?: string;
  type: FieldType;
  max?: number;
  required?: boolean;
  /** options come from the sheet lists */
  list?: 'sectors' | 'regions' | 'sales';
  /** shown in the card (english) or only for the team */
  english?: boolean;
  rows?: number;
}

export interface Section {
  id: string;
  title: string;
  intro?: string;
  fields: Field[];
}

const L = LIMITS;

export const SECTIONS: Section[] = [
  {
    id: 'identity',
    title: "L'azienda",
    fields: [
      { key: 'name', label: 'Nome commerciale', help: 'Come deve comparire nel titolo della scheda. Es. Bellavista', type: 'text', max: 60, required: true },
      { key: 'sector', label: 'Settore', type: 'select', list: 'sectors', required: true },
      { key: 'since', label: 'Anno di fondazione', help: '4 cifre. Es. 1977', type: 'year', required: true },
    ],
  },
  {
    id: 'story',
    title: 'Il racconto',
    intro: 'I testi della scheda vanno in inglese: il pubblico è americano.',
    fields: [
      { key: 'headline', label: 'Title on the photo', help: 'Es. The Art of Time', type: 'text', max: L.headline, required: true, english: true },
      {
        key: 'intro', label: 'Presentation', type: 'textarea', rows: 9, max: L.intro, required: true, english: true,
        help: 'Storia, territorio, savoir-faire. Una sola frase in grassetto: selezionatela e premete «Grassetto».',
      },
      { key: 'mission', label: 'Mission', help: 'Es. Artisanal Excellence & Terroir', type: 'text', max: L.mission, required: true, english: true },
      { key: 'vision', label: 'Vision', help: 'Es. The Global Benchmark for Metodo Classico', type: 'text', max: L.vision, required: true, english: true },
      { key: 'quote', label: 'Quote', help: 'Senza virgolette. Es. Wine is the art of listening to the land…', type: 'textarea', rows: 2, max: L.quote, required: true, english: true },
      { key: 'quote_author', label: 'Quote – author', help: 'Nome e cognome', type: 'text', max: 60, required: true },
      { key: 'quote_role', label: 'Quote – role', help: 'Es. Founder', type: 'text', max: 60, english: true },
      { key: 'who_should_connect', label: 'Who should connect', help: "Il buyer o partner americano ideale. Es. Sommeliers, fine wine buyers & hospitality directors.", type: 'textarea', rows: 2, max: L.who_should_connect, required: true, english: true },
      { key: 'what_to_discover', label: 'What to discover', help: 'Es. Metodo Classico Franciacorta cuvées.', type: 'textarea', rows: 2, max: L.what_to_discover, required: true, english: true },
      { key: 'signature_1', label: 'Signature 1', help: 'Prodotto o linea simbolo. Es. Alma Grande Cuvée', type: 'text', max: L.signature, required: true, english: true },
      { key: 'signature_2', label: 'Signature 2', type: 'text', max: L.signature, english: true },
      { key: 'signature_3', label: 'Signature 3', type: 'text', max: L.signature, english: true },
      { key: 'what_they_bring', label: 'What they bring to America', help: "L'offerta per il mercato americano.", type: 'textarea', rows: 4, max: L.what_they_bring, required: true, english: true },
    ],
  },
  {
    id: 'us',
    title: 'Find us in the US',
    intro: 'Fino a 4 fiere, eventi o negozi negli Stati Uniti, con il link se c’è. Facoltativo.',
    fields: [1, 2, 3, 4].flatMap((i) => [
      { key: `us_event_${i}_name`, label: `Evento ${i}`, type: 'text', max: L.us_event_name, english: true } as Field,
      { key: `us_event_${i}_url`, label: `Link evento ${i}`, help: 'https://…', type: 'url' } as Field,
    ]),
  },
  {
    id: 'contacts',
    title: 'Contatti e sede',
    intro: 'Incollate il link Google Maps della sede: indirizzo, città e regione si compilano da soli.',
    fields: [
      { key: 'company_legal_name', label: 'Ragione sociale', help: 'Es. Società agricola Bellavista S.R.L', type: 'text', max: 120, required: true },
      { key: 'address_street', label: 'Indirizzo', help: 'Es. Via Bellavista, 5', type: 'text', max: 120, required: true },
      { key: 'address_city', label: 'CAP, città e provincia', help: 'Es. 25030 Erbusco (BS)', type: 'text', max: 80, required: true },
      { key: 'city', label: 'City (in English)', help: 'Compare sotto il nome. Es. Erbusco, Milan, Rome', type: 'text', max: 40, required: true },
      { key: 'region', label: 'Regione', type: 'select', list: 'regions', required: true },
      { key: 'country', label: 'Country', help: 'Es. Italy', type: 'text', max: 40, required: true },
      { key: 'email_1', label: 'Email pubblica per i buyer', help: 'Compare nella scheda. Es. info@azienda.it', type: 'email', required: true },
      { key: 'email_2', label: 'Seconda email pubblica', type: 'email' },
      { key: 'website', label: 'Sito web', help: 'https://…', type: 'url', required: true },
      { key: 'social_instagram', label: 'Instagram', type: 'url' },
      { key: 'social_facebook', label: 'Facebook', type: 'url' },
      { key: 'social_linkedin', label: 'LinkedIn', type: 'url' },
      { key: 'social_youtube', label: 'YouTube', type: 'url' },
      { key: 'social_whatsapp', label: 'WhatsApp', help: 'https://wa.me/39…', type: 'url' },
    ],
  },
  {
    id: 'images',
    title: 'Foto e logo',
    intro: 'Foto VERTICALE di almeno 2600 × 3600 pixel, senza scritte. Logo in SVG o PNG trasparente. File originali, non screenshot.',
    fields: [
      { key: 'photo_alt', label: 'Photo description', help: 'Cosa si vede nella foto, per chi non vede (in inglese). Es. Three bottles on a stone ledge', type: 'text', max: L.photo_alt, required: true, english: true },
      { key: 'photo_credit', label: 'Credito fotografico', help: 'Se richiesto. Es. © Mario Rossi', type: 'text', max: 80 },
    ],
  },
  {
    id: 'contact',
    title: 'Referente (non pubblicato)',
    fields: [
      { key: '_client_contact_name', label: 'Nome e cognome', type: 'text', max: 80, required: true },
      { key: '_client_contact_email', label: 'Email', help: 'Riceve le comunicazioni sulla scheda.', type: 'email', required: true },
      { key: '_commerciale', label: 'Il vostro commerciale Forbes Italia', help: 'La persona di Forbes Italia con cui avete parlato: riceve in copia le comunicazioni sulla scheda.', type: 'select', list: 'sales', required: true },
    ],
  },
];

export const FIELDS: Field[] = SECTIONS.flatMap((s) => s.fields);
export const FIELD = Object.fromEntries(FIELDS.map((f) => [f.key, f])) as Record<string, Field>;

export type Slot = 'photo' | 'logo' | 'gallery_1' | 'gallery_2';
export const SLOT_LABEL: Record<Slot, string> = {
  photo: 'Foto della scheda (pagina intera)',
  logo: 'Logo',
  gallery_1: 'Portfolio – foto 1',
  gallery_2: 'Portfolio – foto 2',
};

/** Fields set by BFC in the sheet: an error there is not the client's to fix. */
export const TEAM_FIELDS = ['id', 'edition', 'status', 'package', 'sort_order'];
