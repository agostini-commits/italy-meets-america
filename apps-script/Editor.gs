/**
 * Italy meets America – the card editor (AGO 16/12/2026). Replaces the Google Form.
 *
 * Every company gets a personal secret link to https://italy-meets-america.netlify.app/edit/?k=<token>:
 * the card on the left, the form on the right, the card changes while the client types. Every change is
 * saved in its row of "Companies". Flow (decision AGO 16/12):
 *
 *   draft / to_client ── client presses "Approve" ──▶ in_review   (the client can no longer edit)
 *        ▲                                              │  e-mail to the journalist and to the graphic designer,
 *        │                                              │  each with a personal review link (same page, ?k=<token>)
 *        └──── one of them asks for changes ◀───────────┤
 *                                                       ▼  both approve
 *                                                    approved ──▶ e-mail to the client and its sales person (AGO 17/12:
 *                                                                 no automatic publication, next "Publish to site")
 *
 * This file is a Web App of the sheet script (setup: docs/EDITOR-SETUP.md):
 *   Deploy → New deployment → Web app · Execute as: Me · Who has access: Anyone.
 *   The /exec address goes in the GitHub repository variable EDITOR_API_URL.
 * The page calls doPost with {action, k, …}. Nothing is public without a token; the client can write only
 * the columns of IMA_ED.CLIENT_FIELDS and only while the card is in draft or to_client.
 *
 * Settings in "Lists" (column E = name, F = value):
 *   journalist_email  default journalist for the review (a row can have its own in _journalist_email)
 *   designer_email    default graphic designer (a row can have its own in _designer_email)
 *   editor_url        optional, default https://italy-meets-america.netlify.app/edit/
 *   editor_invite_code  code of the GENERIC link for new companies (/edit/?invito=<code>), menu "Generic link";
 *                       change it (or empty it) to switch the old generic link off
 *   editor_notify_email optional: who is told when a new company starts from the generic link
 *   columns H "commerciale" / I "commerciale_email": the Forbes Italia sales people (from the CRM). The client picks
 *                       the name in the editor (_commerciale); the script writes the e-mail in _commerciale_email and
 *                       puts it in copy of every e-mail to the client (AGO 16/12)
 *
 * Generic link (AGO 16/12): /edit/?invito=<code> opens an empty card. When the company has written its name and
 * the e-mail of its contact person, the first save creates its row (to_client) with its own token: the page moves
 * to /edit/?k=<token> and the personal link goes to that e-mail. An e-mail already in the sheet gets its existing
 * link by e-mail (never on screen). At most 40 new cards an hour.
 */
var IMA_ED = {
  SHEET_ID: '15YCZ1CYHhVl9hOGppfjQOQt8_ToyUsPOeoBenA6RxKg',
  TAB: 'Companies',
  EDITOR_URL: 'https://italy-meets-america.netlify.app/edit/',
  EDITABLE: ['draft', 'to_client'],
  // Columns the client writes from the editor (images only through "upload").
  CLIENT_FIELDS: [
    'name', 'sector', 'city', 'region', 'headline', 'intro', 'mission', 'vision', 'quote', 'quote_author', 'quote_role',
    'who_should_connect', 'what_to_discover', 'since', 'signature_1', 'signature_2', 'signature_3',
    'us_event_1_name', 'us_event_1_url', 'us_event_2_name', 'us_event_2_url',
    'us_event_3_name', 'us_event_3_url', 'us_event_4_name', 'us_event_4_url',
    'what_they_bring', 'company_legal_name', 'address_street', 'address_city', 'country', 'email_1', 'email_2',
    'website', 'social_facebook', 'social_instagram', 'social_linkedin', 'social_youtube', 'social_whatsapp',
    'photo_alt', 'photo_credit', '_client_contact_name', '_client_contact_email', '_commerciale',
  ],
  IMAGE_SLOTS: ['photo', 'logo', 'gallery_1', 'gallery_2'],
  // Internal columns the editor needs: added at the end of "Companies" when missing (never imported: "_").
  COLUMNS: ['_client_contact_name', '_client_contact_email', '_client_approved_on', '_edit_token', '_editor_link',
    '_journalist_email', '_designer_email', '_review_token_journalist', '_review_token_designer',
    '_journalist_approved_on', '_designer_approved_on', '_internal_notes', '_updated_at', '_commerciale', '_commerciale_email'],
  ROLES: { journalist: 'the journalist', designer: 'the graphic designer' },
  // AGO 16/12: always these two (also in Lists journalist_email / designer_email)
  REVIEWERS: { journalist: 'ravenna@bfcmedia.com', designer: 'dallapaola@bfcmedia.com' },
  // Same limits as src/schema.ts (LIMITS)
  MAX: { headline: 32, intro: 730, mission: 60, vision: 60, quote: 90, who_should_connect: 120, what_to_discover: 120,
    signature: 40, us_event_name: 60, what_they_bring: 250, photo_alt: 125 },
  MAX_UPLOAD_MB: 30,
};

// --- web app ----------------------------------------------------------------------------------------

function doGet() {
  return imaJson_({ ok: true, service: 'Italy meets America editor' });
}

function doPost(e) {
  var req;
  try { req = JSON.parse((e && e.postData && e.postData.contents) || '{}'); }
  catch (err) { return imaJson_({ ok: false, error: 'bad_request' }); }
  try {
    return imaJson_(imaEditorHandle_(req));
  } catch (err) {
    Logger.log('editor ' + (req && req.action) + ': ' + (err && err.stack || err));
    return imaJson_({ ok: false, error: 'server', message: String(err && err.message || err) });
  }
}

function imaJson_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

function imaEditorHandle_(req) {
  if (req.action === 'start' || req.action === 'create') return imaEdGeneric_(req);
  var k = String(req.k || '');
  if (!/^[A-Za-z0-9]{24,}$/.test(k)) return { ok: false, error: 'link' };
  var t = imaEdTable_();
  var found = imaEdFind_(t, k);
  if (!found) return { ok: false, error: 'link' };

  switch (req.action) {
    case 'load': return imaEdLoad_(t, found);
    case 'save': return imaEdSave_(t, found, req.fields || {}, !!req.manual);
    case 'upload': return imaEdUpload_(t, found, req);
    case 'image': return imaEdImage_(t, found, String(req.slot || ''));
    case 'place': return imaEdPlace_(t, found, String(req.link || ''));
    case 'approve': return imaEdApprove_(t, found, req.fields || {});
    case 'review': return imaEdReview_(t, found, String(req.decision || ''), String(req.note || ''));
    default: return { ok: false, error: 'bad_request' };
  }
}

// --- the table --------------------------------------------------------------------------------------

function imaEdSs_() {
  try { var a = SpreadsheetApp.getActiveSpreadsheet(); if (a) return a; } catch (e) { /* web app */ }
  return SpreadsheetApp.openById(IMA_ED.SHEET_ID);
}

/** The "Companies" tab with the editor columns (added when missing) and a column lookup. */
function imaEdTable_() {
  var ss = imaEdSs_();
  var sh = ss.getSheetByName(IMA_ED.TAB);
  var head = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0].map(String);
  var missing = IMA_ED.COLUMNS.filter(function (c) { return head.indexOf(c) < 0; });
  if (missing.length) {
    var need = head.length + missing.length - sh.getMaxColumns();
    if (need > 0) sh.insertColumnsAfter(sh.getMaxColumns(), need);
    sh.getRange(1, head.length + 1, 1, missing.length).setValues([missing]);
    head = head.concat(missing);
  }
  return { ss: ss, sh: sh, head: head, col: function (n) { return head.indexOf(n); } };
}

/** Row of a token: the client (edit token) or a reviewer (review tokens). */
function imaEdFind_(t, k) {
  var data = t.sh.getDataRange().getValues();
  var cols = { client: t.col('_edit_token'), journalist: t.col('_review_token_journalist'), designer: t.col('_review_token_designer') };
  for (var r = 1; r < data.length; r++) {
    for (var role in cols) {
      if (cols[role] >= 0 && String(data[r][cols[role]]) === k) return { row: r + 1, role: role, values: data[r] };
    }
  }
  return null;
}

function imaEdGet_(t, found, name) {
  var c = t.col(name);
  return c < 0 ? '' : found.values[c];
}

function imaEdStr_(v) {
  if (v instanceof Date) return Utilities.formatDate(v, 'Europe/Rome', 'dd/MM/yyyy HH:mm');
  return String(v === null || v === undefined ? '' : v);
}

function imaEdSet_(t, row, name, value) {
  var c = t.col(name);
  if (c >= 0) t.sh.getRange(row, c + 1).setValue(value);
}

function imaEdNow_() {
  return Utilities.formatDate(new Date(), 'Europe/Rome', 'dd/MM/yyyy HH:mm');
}

function imaEdToken_() {
  return (Utilities.getUuid() + Utilities.getUuid()).replace(/-/g, '');
}

function imaEdLists_(ss) {
  var rows = ss.getSheetByName('Lists').getDataRange().getDisplayValues().slice(1);
  return {
    sectors: rows.map(function (r) { return r[0]; }).filter(String),
    regions: rows.map(function (r) { return r[1]; }).filter(String),
    sales: rows.map(function (r) { return r[7] || ''; }).filter(String),
  };
}

/** E-mail of a sales person (Lists H → I), '' when the name is not in the list. */
function imaEdSalesEmail_(ss, name) {
  if (!name) return '';
  var rows = ss.getSheetByName('Lists').getDataRange().getDisplayValues();
  for (var i = 1; i < rows.length; i++) if (String(rows[i][7]).trim() === String(name).trim()) return String(rows[i][8] || '').trim();
  return '';
}

/** Copy of every e-mail to the client: the sales person of the row. */
function imaEdCc_(t, found) {
  return imaEdStr_(imaEdGet_(t, found, '_commerciale_email')) || imaEdSalesEmail_(t.ss, imaEdStr_(imaEdGet_(t, found, '_commerciale')));
}

function imaEdSetting_(ss, key) {
  var rows = ss.getSheetByName('Lists').getDataRange().getDisplayValues();
  for (var i = 0; i < rows.length; i++) if (rows[i][4] === key) return String(rows[i][5]).trim();
  return '';
}

function imaEdLink_(ss, token) {
  return (imaEdSetting_(ss, 'editor_url') || IMA_ED.EDITOR_URL) + '?k=' + token;
}

// --- actions ----------------------------------------------------------------------------------------

function imaEdState_(t, found) {
  var status = imaEdStr_(imaEdGet_(t, found, 'status'));
  return {
    status: status,
    // AGO 18/12: after the client's approval the journalist and the designer can edit the card (in_review);
    // the client keeps seeing it, read only.
    locked: found.role === 'client' ? IMA_ED.EDITABLE.indexOf(status) < 0 : status !== 'in_review',
    client_approved_on: imaEdStr_(imaEdGet_(t, found, '_client_approved_on')),
    journalist_approved_on: imaEdStr_(imaEdGet_(t, found, '_journalist_approved_on')),
    designer_approved_on: imaEdStr_(imaEdGet_(t, found, '_designer_approved_on')),
  };
}

function imaEdLoad_(t, found) {
  var fields = {};
  IMA_ED.CLIENT_FIELDS.concat(IMA_ED.IMAGE_SLOTS).forEach(function (f) { fields[f] = imaEdStr_(imaEdGet_(t, found, f)); });
  return {
    ok: true,
    role: found.role,
    id: imaEdStr_(imaEdGet_(t, found, 'id')),
    edition: Number(imaEdGet_(t, found, 'edition')) || 2026,
    package: imaEdStr_(imaEdGet_(t, found, 'package')),
    fields: fields,
    state: imaEdState_(t, found),
    lists: imaEdLists_(t.ss),
  };
}

/** Pure: only the client columns, as safe cell values (no formulas from outside). */
function imaEdClean_(fields) {
  var out = {};
  IMA_ED.CLIENT_FIELDS.forEach(function (f) {
    if (!(f in fields)) return;
    var v = String(fields[f] === null || fields[f] === undefined ? '' : fields[f]).replace(/\r\n/g, '\n');
    if (f !== 'intro' && f !== 'what_they_bring') v = v.replace(/\s*\n\s*/g, ' ');
    v = v.slice(0, 2000);
    out[f] = /^[=+\-@]/.test(v.trim()) ? "'" + v : v;
  });
  return out;
}

function imaEdWrite_(t, found, fields) {
  var clean = imaEdClean_(fields);
  var refused = [];
  Object.keys(clean).forEach(function (f) {
    var c = t.col(f);
    if (c < 0) return;
    if (String(found.values[c]) === clean[f]) return;
    try { t.sh.getRange(found.row, c + 1).setValue(clean[f]); found.values[c] = clean[f]; }
    catch (err) { refused.push(f); } // e.g. a value outside a drop-down list
  });
  if ('_commerciale' in clean) imaEdSet_(t, found.row, '_commerciale_email', imaEdSalesEmail_(t.ss, clean._commerciale));
  // The id follows the name until the card is approved the first time.
  if (!imaEdStr_(imaEdGet_(t, found, 'id')) && clean.name) imaEdSet_(t, found.row, 'id', imaSlug_(clean.name));
  imaEdSet_(t, found.row, '_updated_at', imaEdNow_());
  return refused;
}

function imaEdSave_(t, found, fields, manual) {
  var state = imaEdState_(t, found);
  if (state.locked) return { ok: false, error: 'locked', state: state };
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    var refused = imaEdWrite_(t, found, fields);
    if (found.role !== 'client') imaEdReviewerEdited_(t, found, manual);
    return { ok: true, saved_at: imaEdNow_(), refused: refused, state: imaEdFresh_(t, found) };
  } finally { lock.releaseLock(); }
}

/**
 * A change by the journalist or the designer clears both review approvals: the card the other one approved is
 * not the same card any more (AGO 18/12). "Salva" writes a line in the notes.
 */
function imaEdReviewerEdited_(t, found, manual) {
  var cleared = [];
  ['journalist', 'designer'].forEach(function (r) {
    if (imaEdStr_(imaEdGet_(t, found, '_' + r + '_approved_on'))) {
      imaEdSet_(t, found.row, '_' + r + '_approved_on', '');
      found.values[t.col('_' + r + '_approved_on')] = '';
      cleared.push(r);
    }
  });
  if (manual || cleared.length) {
    imaEdNote_(t, found, imaEdNow_() + ' edited by ' + IMA_ED.ROLES[found.role] +
      (cleared.length ? ' (approval of ' + cleared.join(' and ') + ' cleared)' : ''));
  }
}

/** Upload of photo, logo or portfolio photo: a new file in the photo folder, the old one to the bin. */
function imaEdUpload_(t, found, req) {
  if (imaEdState_(t, found).locked) return { ok: false, error: 'locked' };
  var slot = String(req.slot || '');
  if (IMA_ED.IMAGE_SLOTS.indexOf(slot) < 0) return { ok: false, error: 'bad_request' };
  var mime = String(req.mime || '');
  var ext = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/svg+xml': 'svg', 'image/webp': 'webp' }[mime];
  if (!ext) return { ok: false, error: 'format' };
  if (slot !== 'logo' && ext === 'svg') return { ok: false, error: 'format' };
  var bytes = Utilities.base64Decode(String(req.data || ''));
  if (!bytes.length || bytes.length > IMA_ED.MAX_UPLOAD_MB * 1024 * 1024) return { ok: false, error: 'size' };

  var id = imaEdStr_(imaEdGet_(t, found, 'id')) || imaSlug_(imaEdStr_(imaEdGet_(t, found, 'name')) || 'company');
  var stamp = Utilities.formatDate(new Date(), 'Europe/Rome', 'yyyyMMdd-HHmmss');
  var name = id + '-' + slot.replace('_', '') + '-' + stamp + '.' + ext;
  var folder = imaPhotoFolder_(t.ss);
  var file = folder.createFile(Utilities.newBlob(bytes, mime, name));

  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    var old = imaEdStr_(imaEdGet_(t, found, slot));
    imaEdSet_(t, found.row, slot, name);
    imaEdSet_(t, found.row, '_updated_at', imaEdNow_());
    if (found.role !== 'client') imaEdReviewerEdited_(t, found, true);
    // the previous file goes to the bin only if the editor made it (same company, same slot)
    if (old && old !== name && old.indexOf(id + '-' + slot.replace('_', '') + '-') === 0) {
      var prev = imaFindFile_(folder, old);
      if (prev) prev.setTrashed(true);
    }
  } finally { lock.releaseLock(); }
  return { ok: true, file: name, file_id: file.getId() };
}

/**
 * Preview of a photo already in the photo folder, as a data URL (no public sharing needed):
 * Drive thumbnail at 1600 px for photos, the file itself for SVG logos.
 */
function imaEdImage_(t, found, slot) {
  if (IMA_ED.IMAGE_SLOTS.indexOf(slot) < 0) return { ok: false, error: 'bad_request' };
  var name = imaEdStr_(imaEdGet_(t, found, slot));
  if (!name) return { ok: true, file: '', url: '' };
  var file = imaFindFile_(imaPhotoFolder_(t.ss), name);
  if (!file) return { ok: true, file: name, url: '', missing: true };
  var mime = file.getMimeType();
  if (mime === 'image/svg+xml' || file.getSize() < 400 * 1024) {
    return { ok: true, file: name, url: 'data:' + mime + ';base64,' + Utilities.base64Encode(file.getBlob().getBytes()) };
  }
  var token = ScriptApp.getOAuthToken();
  var meta = UrlFetchApp.fetch('https://www.googleapis.com/drive/v3/files/' + file.getId() + '?fields=thumbnailLink,imageMediaMetadata(width,height)',
    { headers: { Authorization: 'Bearer ' + token }, muteHttpExceptions: true });
  var info = meta.getResponseCode() === 200 ? JSON.parse(meta.getContentText()) : {};
  var dims = info.imageMediaMetadata || {};
  if (info.thumbnailLink) {
    var thumb = UrlFetchApp.fetch(info.thumbnailLink.replace(/=s\d+$/, '=s1600'), { headers: { Authorization: 'Bearer ' + token }, muteHttpExceptions: true });
    if (thumb.getResponseCode() === 200) {
      var b = thumb.getBlob();
      return { ok: true, file: name, width: dims.width || 0, height: dims.height || 0,
        url: 'data:' + (b.getContentType() || 'image/jpeg') + ';base64,' + Utilities.base64Encode(b.getBytes()) };
    }
  }
  return { ok: true, file: name, url: '', width: dims.width || 0, height: dims.height || 0 };
}

/** Google Maps link of the headquarters → city, region, street, postcode and city, country (Form.gs). */
function imaEdPlace_(t, found, link) {
  if (imaEdState_(t, found).locked) return { ok: false, error: 'locked' };
  if (!/^https:\/\/(www\.)?(google\.[a-z.]+\/maps|maps\.google\.[a-z.]+|maps\.app\.goo\.gl|goo\.gl\/maps)/.test(link)) return { ok: false, error: 'maps' };
  var place = imaPlaceFromMaps_(link, imaEdLists_(t.ss).regions);
  if (!place.fields || !place.fields.city) return { ok: false, error: 'maps', message: place.note };
  return { ok: true, fields: place.fields, note: place.note };
}

/** Pure: what is still missing or too long (same rules as scripts/lib/validate.ts, client fields only). */
function imaEdProblems_(v) {
  var p = [];
  var s = function (k) { return String(v[k] === undefined || v[k] === null ? '' : v[k]).trim(); };
  var req = ['name', 'sector', 'city', 'region', 'headline', 'intro', 'mission', 'vision', 'quote', 'quote_author',
    'who_should_connect', 'what_to_discover', 'since', 'signature_1', 'what_they_bring', 'company_legal_name',
    'address_street', 'address_city', 'country', 'email_1', 'website', 'photo', 'photo_alt', 'logo'];
  req.forEach(function (k) { if (!s(k)) p.push(k + ': missing'); });
  var M = IMA_ED.MAX;
  ['headline', 'mission', 'vision', 'quote', 'who_should_connect', 'what_to_discover', 'what_they_bring', 'photo_alt'].forEach(function (k) {
    if (s(k).length > M[k]) p.push(k + ': too long');
  });
  if (s('intro').replace(/\*\*/g, '').length > M.intro) p.push('intro: too long');
  [1, 2, 3].forEach(function (i) { if (s('signature_' + i).length > M.signature) p.push('signature_' + i + ': too long'); });
  if (s('since') && !/^\d{4}$/.test(s('since'))) p.push('since: not a year');
  if (s('website') && !/^https:\/\//.test(s('website'))) p.push('website: https');
  if (s('email_1') && !/^[^@\s]+@[^@\s]+\.[a-z]{2,}$/i.test(s('email_1'))) p.push('email_1: not valid');
  return p;
}

function imaEdApprove_(t, found, fields) {
  if (found.role !== 'client') return { ok: false, error: 'locked' };
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    if (imaEdState_(t, found).locked) return { ok: false, error: 'locked', state: imaEdState_(t, found) };
    imaEdWrite_(t, found, fields);
    var values = {};
    t.head.forEach(function (h, i) { values[h] = imaEdStr_(found.values[i]); });
    var problems = imaEdProblems_(values);
    if (problems.length) return { ok: false, error: 'incomplete', problems: problems };

    // 17/12: the approval columns can have a strict "valid date" rule in the sheet: a Date, never a text.
    // The status changes LAST, so a write that fails never leaves a card locked without its review links.
    var now = imaEdNow_();
    imaEdSet_(t, found.row, '_client_approved_on', new Date());
    imaEdSet_(t, found.row, '_journalist_approved_on', '');
    imaEdSet_(t, found.row, '_designer_approved_on', '');
    var tokens = { journalist: imaEdToken_(), designer: imaEdToken_() };
    imaEdSet_(t, found.row, '_review_token_journalist', tokens.journalist);
    imaEdSet_(t, found.row, '_review_token_designer', tokens.designer);
    imaEdNote_(t, found, now + ' approved by the client (' + values._client_contact_name + ')');
    imaEdSet_(t, found.row, 'status', 'in_review');
    SpreadsheetApp.flush();
  } finally { lock.releaseLock(); }

  // E-mails outside the lock; a failed e-mail does not undo the approval (it goes in the notes).
  ['journalist', 'designer'].forEach(function (role) {
    var to = imaEdStr_(imaEdGet_(t, found, '_' + role + '_email')) || imaEdSetting_(t.ss, role + '_email') || IMA_ED.REVIEWERS[role];
    if (!to) { imaEdNote_(t, found, 'No ' + role + ' e-mail (Lists → ' + role + '_email): review link not sent'); return; }
    try {
      MailApp.sendEmail({
        to: to,
        subject: 'Italy meets America – ' + values.name + ': scheda approvata dal cliente, tocca a te',
        htmlBody: imaEdMail_('Ciao,',
          '<b>' + imaEdEsc_(values.name) + '</b> ha approvato la sua scheda dello yearbook Italy meets America.<br>' +
          'Ti chiediamo la revisione come ' + (role === 'journalist' ? '<b>giornalista</b>' : '<b>grafica</b>') +
          '. Potete correggere testi e immagini direttamente nella scheda e salvare (ogni modifica azzera le approvazioni già date, che vanno ridate). ' +
          'Quando approvate entrambi, il cliente e il suo commerciale ricevono un\'email di conferma e la scheda andrà online con la prossima pubblicazione.',
          imaEdLink_(t.ss, tokens[role]), 'Apri la scheda da rivedere'),
      });
    } catch (err) { imaEdNote_(t, found, 'Review e-mail to ' + to + ' not sent: ' + err.message); }
  });
  return { ok: true, state: imaEdFresh_(t, found) };
}

// --- generic link: a new company creates its own card ---------------------------------------------

function imaEdGeneric_(req) {
  var ss = imaEdSs_();
  var code = imaEdSetting_(ss, 'editor_invite_code');
  if (!code || String(req.invite || '') !== code) return { ok: false, error: 'invite' };
  var edition = Number(imaEdSetting_(ss, 'current_edition')) || 2026;
  if (req.action === 'start') return { ok: true, edition: edition, lists: imaEdLists_(ss) };

  var f = req.fields || {};
  var name = String(f.name || '').trim();
  var email = String(f._client_contact_email || '').trim().toLowerCase();
  if (!name || !/^[^@\s]+@[^@\s]+\.[a-z]{2,}$/i.test(email)) return { ok: false, error: 'incomplete' };

  var cache = CacheService.getScriptCache();
  var count = Number(cache.get('ima-generic-count') || 0);
  if (count >= 40) return { ok: false, error: 'busy' };

  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  var t, tok, link, id;
  try {
    t = imaEdTable_();
    var data = t.sh.getDataRange().getValues();
    for (var r = 1; r < data.length; r++) {
      if (String(data[r][t.col('_client_contact_email')]).trim().toLowerCase() === email && String(data[r][t.col('edition')]) === String(edition)) {
        // already there: the link goes to that e-mail, never on screen (anyone could type someone else's e-mail)
        var old = String(data[r][t.col('_edit_token')]);
        if (!old) { old = imaEdToken_(); t.sh.getRange(r + 1, t.col('_edit_token') + 1).setValue(old); t.sh.getRange(r + 1, t.col('_editor_link') + 1).setValue(imaEdLink_(ss, old)); }
        imaEdSendLink_(ss, email, String(data[r][t.col('_client_contact_name')]), String(data[r][t.col('name')]), imaEdLink_(ss, old), true, String(data[r][t.col('_commerciale_email')]));
        return { ok: false, error: 'exists' };
      }
    }
    var taken = {};
    data.forEach(function (row) { if (String(row[t.col('edition')]) === String(edition)) taken[String(row[t.col('id')])] = true; });
    var base = imaSlug_(name) || 'company';
    id = base; var n = 2;
    while (taken[id]) id = base + '-' + n++;
    tok = imaEdToken_();
    link = imaEdLink_(ss, tok);
    var row = { id: id, edition: edition, status: 'to_client', country: 'Italy', _edit_token: tok, _editor_link: link,
      _updated_at: imaEdNow_(), _internal_notes: imaEdNow_() + ' card started from the generic link' };
    var clean = imaEdClean_(f);
    Object.keys(clean).forEach(function (k) { row[k] = clean[k]; });
    row._client_contact_email = email;
    row._commerciale_email = imaEdSalesEmail_(ss, row._commerciale);
    t.sh.appendRow(t.head.map(function (h) { return h in row ? row[h] : ''; }));
    cache.put('ima-generic-count', String(count + 1), 3600);
  } finally { lock.releaseLock(); }

  imaEdSendLink_(ss, email, String(f._client_contact_name || ''), name, link, false, imaEdSalesEmail_(ss, String(f._commerciale || '')));
  var notify = imaEdSetting_(ss, 'editor_notify_email');
  if (notify) {
    try {
      MailApp.sendEmail({ to: notify, subject: 'Italy meets America – nuova scheda: ' + name,
        htmlBody: imaEdMail_('Ciao,', '<b>' + imaEdEsc_(name) + '</b> (' + imaEdEsc_(email) + ') ha iniziato una scheda dal link generico. ' +
          'Ricordati di impostare il <b>pacchetto</b> nella riga del foglio.', link, 'Vedi la scheda') });
    } catch (err) { /* the card is created anyway */ }
  }
  return { ok: true, k: tok, id: id, link: link };
}

function imaEdSendLink_(ss, to, person, company, link, again, cc) {
  try {
    MailApp.sendEmail({
      to: to,
      cc: cc || '',
      subject: 'Italy meets America – il link della vostra scheda' + (company ? ' (' + company + ')' : ''),
      htmlBody: imaEdMail_('Gentile ' + imaEdEsc_(person || 'cliente') + ',',
        (again ? 'per questa email esiste già una scheda dello yearbook <i>Italy meets America</i> di Forbes Italia' + (company ? ' (<b>' + imaEdEsc_(company) + '</b>)' : '') + '. Ecco il link per riprenderla.'
          : 'avete iniziato la scheda di <b>' + imaEdEsc_(company) + '</b> per lo yearbook <i>Italy meets America</i> di Forbes Italia. ' +
            'Questo è il vostro link personale: conservatelo, vi serve per tornare a completarla quando volete.') +
        '<br><br>Quando tutto è completo premete <b>Approva</b>: la scheda passa alla nostra redazione e non sarà più modificabile.',
        link, 'Apri la scheda'),
    });
  } catch (err) { Logger.log('link e-mail to ' + to + ' not sent: ' + err); }
}

/** Menu: the generic link for new companies (the code is created the first time). */
function imaEditorGenericLink() {
  var ss = imaEdSs_();
  var code = imaEdSetting_(ss, 'editor_invite_code');
  if (!code) {
    code = 'ima' + imaEdToken_().slice(0, 10);
    ss.getSheetByName('Lists').appendRow(['', '', '', '', 'editor_invite_code', code]);
  }
  var link = (imaEdSetting_(ss, 'editor_url') || IMA_ED.EDITOR_URL) + '?invito=' + code;
  imaFormSay_('Generic link for new companies:\n\n' + link + '\n\nEvery company that opens it starts a new card (row in "to_client") ' +
    'and gets its own personal link by e-mail. To switch this link off, change or empty editor_invite_code in the Lists tab.');
}

/** Journalist or designer: approve, or ask the client for changes (the card opens again). */
function imaEdReview_(t, found, decision, note) {
  if (found.role === 'client') return { ok: false, error: 'locked' };
  if (decision !== 'approve' && decision !== 'changes') return { ok: false, error: 'bad_request' };
  var status = imaEdStr_(imaEdGet_(t, found, 'status'));
  if (status !== 'in_review') return { ok: false, error: 'not_in_review', state: imaEdState_(t, found) };
  var now = imaEdNow_();
  var who = IMA_ED.ROLES[found.role];
  var name = imaEdStr_(imaEdGet_(t, found, 'name'));
  var publish = false; // both approved (no automatic publication since 17/12)

  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    if (decision === 'approve') {
      imaEdSet_(t, found.row, '_' + found.role + '_approved_on', new Date());
      imaEdNote_(t, found, now + ' approved by ' + who);
      var other = found.role === 'journalist' ? 'designer' : 'journalist';
      if (imaEdStr_(imaEdGet_(t, found, '_' + other + '_approved_on'))) {
        imaEdSet_(t, found.row, 'status', 'approved');
        publish = true;
      }
    } else {
      imaEdSet_(t, found.row, 'status', 'to_client');
      ['_client_approved_on', '_journalist_approved_on', '_designer_approved_on', '_review_token_journalist', '_review_token_designer']
        .forEach(function (c) { imaEdSet_(t, found.row, c, ''); });
      imaEdNote_(t, found, now + ' changes asked by ' + who + ': ' + note);
    }
    SpreadsheetApp.flush();
  } finally { lock.releaseLock(); }

  if (decision === 'changes') {
    var to = imaEdStr_(imaEdGet_(t, found, '_client_contact_email'));
    if (to) {
      try {
        MailApp.sendEmail({
          to: to,
          cc: imaEdCc_(t, found),
          subject: 'Italy meets America – ' + name + ': qualche modifica alla scheda',
          htmlBody: imaEdMail_('Gentile ' + imaEdEsc_(imaEdStr_(imaEdGet_(t, found, '_client_contact_name')) || 'cliente') + ',',
            'la redazione di Forbes Italia ha riaperto la vostra scheda per alcune modifiche:<br><br><i>' + imaEdEsc_(note || '—') + '</i><br><br>' +
            'Potete correggerla dallo stesso link e approvarla di nuovo.',
            imaEdLink_(t.ss, imaEdStr_(imaEdGet_(t, found, '_edit_token'))), 'Apri la scheda'),
        });
      } catch (err) { imaEdNote_(t, found, 'Changes e-mail to the client not sent: ' + err.message); }
    }
  }
  // AGO 17/12: no automatic publication. When both have approved, the client and its sales person get an
  // e-mail; the card goes online with the next "Publish to site".
  var approved = publish;
  if (approved) {
    var client = imaEdStr_(imaEdGet_(t, found, '_client_contact_email'));
    var cc = imaEdCc_(t, found);
    if (client || cc) {
      try {
        MailApp.sendEmail({
          to: client || cc,
          cc: client ? cc : '',
          subject: 'Italy meets America – ' + name + ': la scheda è approvata',
          htmlBody: imaEdMail_('Gentile ' + imaEdEsc_(imaEdStr_(imaEdGet_(t, found, '_client_contact_name')) || 'cliente') + ',',
            'la scheda di <b>' + imaEdEsc_(name) + '</b> per lo yearbook <i>Italy meets America</i> di Forbes Italia è stata ' +
            'approvata dalla nostra redazione e dalla grafica. È pronta per la pubblicazione: vi avviseremo quando sarà online.<br><br>' +
            'Dal link qui sotto potete rivederla in qualsiasi momento (non è più modificabile).',
            imaEdLink_(t.ss, imaEdStr_(imaEdGet_(t, found, '_edit_token'))), 'Vedi la scheda'),
        });
        imaEdNote_(t, found, now + ' approval e-mail sent to ' + [client, cc].filter(String).join(', '));
      } catch (err) { imaEdNote_(t, found, now + ' approval e-mail NOT sent: ' + err.message); }
    }
  }
  return { ok: true, approved: approved, state: imaEdFresh_(t, found) };
}

/** State of the row as it is now in the sheet (after the writes of this request). */
function imaEdFresh_(t, found) {
  found.values = t.sh.getRange(found.row, 1, 1, t.head.length).getValues()[0];
  return imaEdState_(t, found);
}

function imaEdNote_(t, found, line) {
  var c = t.col('_internal_notes');
  if (c < 0) return;
  var cell = t.sh.getRange(found.row, c + 1);
  var prev = String(cell.getValue() || '');
  cell.setValue((line + (prev ? '\n' + prev : '')).slice(0, 4000));
}

function imaEdEsc_(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function imaEdMail_(hello, body, link, button) {
  return '<div style="font:15px/1.5 Arial,sans-serif;color:#141414;max-width:560px">' +
    '<p style="font:600 11px Arial;letter-spacing:.12em;text-transform:uppercase;color:#8a6414">Forbes Italia · Italy meets America</p>' +
    '<p>' + hello + '</p><p>' + body + '</p>' +
    '<p style="margin:28px 0"><a href="' + link + '" style="background:#0c2b22;color:#fff;padding:12px 22px;border-radius:999px;text-decoration:none;font-weight:600">' + button + '</a></p>' +
    '<p style="font-size:13px;color:#555">Il link è personale: non inoltratelo.<br>' + link + '</p></div>';
}

// --- menu: links for the companies ------------------------------------------------------------------

/** Menu: an editor link for every company that has none (existing links do not change). */
function imaEditorLinks() {
  var t = imaEdTable_();
  var data = t.sh.getDataRange().getValues();
  var cTok = t.col('_edit_token'), cLink = t.col('_editor_link'), cName = t.col('name'), cId = t.col('id');
  var made = 0;
  for (var r = 1; r < data.length; r++) {
    if (!data[r][cName] && !data[r][cId]) continue;
    var tok = String(data[r][cTok]);
    if (!tok) {
      tok = imaEdToken_();
      t.sh.getRange(r + 1, cTok + 1).setValue(tok);
      made++;
    }
    t.sh.getRange(r + 1, cLink + 1).setValue(imaEdLink_(t.ss, tok));
  }
  imaFormSay_(made + ' new editor links (column _editor_link). Each link is personal: send it only to that company.');
}

/** Menu: a new company → new row in draft with its editor link. */
function imaEditorNewCompany() {
  var ui = SpreadsheetApp.getUi();
  var a = ui.prompt('New company', 'Commercial name (as it must appear on the card):', ui.ButtonSet.OK_CANCEL);
  if (a.getSelectedButton() !== ui.Button.OK || !a.getResponseText().trim()) return;
  var b = ui.prompt('New company', 'E-mail of the contact person at the company (receives the link):', ui.ButtonSet.OK_CANCEL);
  if (b.getSelectedButton() !== ui.Button.OK) return;
  var t = imaEdTable_();
  var name = a.getResponseText().trim();
  var edition = Number(imaEdSetting_(t.ss, 'current_edition')) || 2026;
  var data = t.sh.getDataRange().getValues();
  var taken = {};
  data.forEach(function (r) { if (String(r[t.col('edition')]) === String(edition)) taken[String(r[t.col('id')])] = true; });
  var base = imaSlug_(name) || 'company', id = base, n = 2;
  while (taken[id]) id = base + '-' + n++;
  var tok = imaEdToken_();
  var row = {};
  row.id = id; row.edition = edition; row.status = 'draft'; row.name = name; row.country = 'Italy';
  row._client_contact_email = b.getResponseText().trim(); row._edit_token = tok; row._editor_link = imaEdLink_(t.ss, tok);
  row._updated_at = imaEdNow_();
  var line = t.head.map(function (h) { return h in row ? row[h] : ''; });
  t.sh.appendRow(line);
  imaFormSay_('Row added for ' + name + ' (draft).\n\nEditor link:\n' + row._editor_link +
    '\n\nSet the package in the row, then use "Send the editor link to the client" on that row.');
}

/** Menu: e-mail the editor link to the contact of the selected row; the card goes to "to_client". */
function imaEditorSendLink() {
  var t = imaEdTable_();
  var ui = SpreadsheetApp.getUi();
  var sel = t.ss.getActiveRange();
  if (!sel || sel.getSheet().getName() !== IMA_ED.TAB || sel.getRow() < 2) {
    ui.alert('Send the editor link', 'Select a row of the "Companies" tab first.', ui.ButtonSet.OK);
    return;
  }
  var r = sel.getRow();
  var values = t.sh.getRange(r, 1, 1, t.head.length).getValues()[0];
  var v = function (n) { return imaEdStr_(values[t.col(n)]); };
  var to = v('_client_contact_email');
  if (!to) { ui.alert('Send the editor link', 'Row ' + r + ' has no _client_contact_email.', ui.ButtonSet.OK); return; }
  var tok = v('_edit_token');
  if (!tok) { tok = imaEdToken_(); t.sh.getRange(r, t.col('_edit_token') + 1).setValue(tok); }
  var link = imaEdLink_(t.ss, tok);
  t.sh.getRange(r, t.col('_editor_link') + 1).setValue(link);
  if (ui.alert('Send the editor link', 'Send the link of "' + v('name') + '" to ' + to + '?', ui.ButtonSet.YES_NO) !== ui.Button.YES) return;
  var cc = v('_commerciale_email') || imaEdSalesEmail_(t.ss, v('_commerciale'));
  MailApp.sendEmail({
    to: to,
    cc: cc,
    subject: 'Italy meets America 2026 – la vostra scheda per lo yearbook Forbes Italia',
    htmlBody: imaEdMail_('Gentile ' + imaEdEsc_(v('_client_contact_name') || 'cliente') + ',',
      'ecco il link per compilare la scheda di <b>' + imaEdEsc_(v('name')) + '</b> nello yearbook <i>Italy meets America</i> di Forbes Italia.<br>' +
      'A sinistra vedete la scheda come sarà pubblicata, a destra i campi da compilare (i testi in inglese). ' +
      'Il lavoro si salva da solo: potete tornarci quando volete dallo stesso link.<br><br>' +
      'Quando tutto è completo premete <b>Approva</b>: da quel momento la scheda passa alla nostra redazione e non sarà più modificabile.',
      link, 'Compila la scheda'),
  });
  if (IMA_ED.EDITABLE.indexOf(v('status')) >= 0) t.sh.getRange(r, t.col('status') + 1).setValue('to_client');
  t.ss.toast('Link sent to ' + to + (cc ? ' (cc ' + cc + ')' : ''), 'Italy meets America', 6);
}
