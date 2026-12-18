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
    '_journalist_approved_on', '_designer_approved_on', '_internal_notes', '_updated_at', '_commerciale', '_commerciale_email',
    // AGO 18/12: notes shared by the journalist and the designer, and the log of the changes each one made (JSON)
    '_review_notes', '_review_log',
    // AGO 18/12: reminders to the client until it approves, weekly recap (imaEdDailyReminders / imaEdWeeklyRecap)
    '_created_at', '_invited_at', '_client_saved_at', '_reminders_sent', '_last_reminder_at'],
  ROLES: { journalist: 'the journalist', designer: 'the graphic designer', admin: 'the superadmin', viewer: 'a colleague (read only)' },
  // AGO 18/12: reserved page for the reviewers (/revisione/), Google sign-in. Superadmin: every card, every status.
  ADMINS: ['agostini@bfcmedia.com'],
  // AGO 18/12: every other @bfcmedia.com account signs in read only (internal use): cards and status, never
  // the notes and the changes of the reviewers, never a change.
  VIEWER_DOMAIN: 'bfcmedia.com',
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
  if (req.action === 'config') return { ok: true, google_client_id: imaEdSetting_(imaEdSs_(), 'google_client_id') };
  var t, found;
  if (req.g) {
    // Reserved page (AGO 18/12): Google sign-in of the journalist, the designer or the superadmin.
    var who = imaEdGoogle_(String(req.g));
    if (!who.ok) return who;
    t = imaEdTable_();
    if (req.action === 'dash') return imaEdDash_(t, who);
    found = imaEdFindCard_(t, String(req.card || ''), String(req.edition || ''));
    if (!found) return { ok: false, error: 'link' };
    found.role = who.role;
    found.email = who.email;
  } else {
    var k = String(req.k || '');
    if (!/^[A-Za-z0-9]{24,}$/.test(k)) return { ok: false, error: 'link' };
    t = imaEdTable_();
    found = imaEdFind_(t, k);
    if (!found) return { ok: false, error: 'link' };
  }

  switch (req.action) {
    case 'load': return imaEdLoad_(t, found);
    case 'save': return imaEdSave_(t, found, req.fields || {}, !!req.manual);
    case 'upload': return imaEdUpload_(t, found, req);
    case 'image': return imaEdImage_(t, found, String(req.slot || ''));
    case 'place': return imaEdPlace_(t, found, String(req.link || ''));
    case 'approve': return imaEdApprove_(t, found, req.fields || {});
    case 'review': return imaEdReview_(t, found, String(req.decision || ''), String(req.note || ''));
    case 'note': return imaEdAddNote_(t, found, String(req.text || ''));
    case 'message': return imaEdMessage_(t, found, String(req.text || ''), !!req.reopen);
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
    // The superadmin can edit every card at any time.
    locked: found.role === 'client' ? IMA_ED.EDITABLE.indexOf(status) < 0 : found.role === 'admin' ? false
      : found.role === 'viewer' ? true : status !== 'in_review',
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
    review: imaEdReviewData_(t, found),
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
  var changed = [];
  Object.keys(clean).forEach(function (f) {
    var c = t.col(f);
    if (c < 0) return;
    var before = imaEdStr_(found.values[c]);
    if (before === clean[f]) return;
    try { t.sh.getRange(found.row, c + 1).setValue(clean[f]); found.values[c] = clean[f]; changed.push({ f: f, from: before, to: clean[f] }); }
    catch (err) { refused.push(f); } // e.g. a value outside a drop-down list
  });
  found.changed = changed;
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
    if (found.role === 'client' && found.changed && found.changed.length) imaEdSet_(t, found.row, '_client_saved_at', imaEdNow_());
    if (found.role !== 'client') {
      imaEdLog_(t, found, found.changed);
      imaEdReviewerEdited_(t, found, manual);
    }
    return { ok: true, saved_at: imaEdNow_(), refused: refused, state: imaEdFresh_(t, found), review: imaEdReviewData_(t, found) };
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
    if (found.role !== 'client') {
      imaEdLog_(t, found, [{ f: slot, from: old, to: name }]);
      imaEdReviewerEdited_(t, found, true);
    }
    // the previous file goes to the bin only if the editor made it (same company, same slot)
    if (old && old !== name && old.indexOf(id + '-' + slot.replace('_', '') + '-') === 0) {
      var prev = imaFindFile_(folder, old);
      if (prev) prev.setTrashed(true);
    }
  } finally { lock.releaseLock(); }
  return { ok: true, file: name, file_id: file.getId(), review: imaEdReviewData_(t, found) };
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
  // AGO 18/12: no e-mail to the team (journalist, designer, superadmin): they see the cards to review on the
  // reserved page (/revisione/, "Da fare") and get the Friday recap. Lists → team_emails = TRUE switches them on.
  if (!imaEdTeamEmails_(t.ss)) return { ok: true, state: imaEdFresh_(t, found) };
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
          'Quando approvate entrambi, il cliente e il suo commerciale ricevono un\'email di conferma e la scheda andrà online con la prossima pubblicazione.<br><br>' +
          'Tutte le schede, con le note condivise e le modifiche di ciascuno: <a href="https://italy-meets-america.netlify.app/revisione/">pagina riservata ai revisori</a> (accesso con Google).',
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
      _updated_at: imaEdNow_(), _created_at: imaEdNow_(), _invited_at: imaEdNow_(), _client_saved_at: imaEdNow_(),
      _internal_notes: imaEdNow_() + ' card started from the generic link' };
    var clean = imaEdClean_(f);
    Object.keys(clean).forEach(function (k) { row[k] = clean[k]; });
    row._client_contact_email = email;
    row._commerciale_email = imaEdSalesEmail_(ss, row._commerciale);
    t.sh.appendRow(t.head.map(function (h) { return h in row ? row[h] : ''; }));
    cache.put('ima-generic-count', String(count + 1), 3600);
  } finally { lock.releaseLock(); }

  imaEdSendLink_(ss, email, String(f._client_contact_name || ''), name, link, false, imaEdSalesEmail_(ss, String(f._commerciale || '')));
  var notify = imaEdTeamEmails_(ss) ? imaEdSetting_(ss, 'editor_notify_email') : '';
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
/** "18 gennaio 2027": Lists → corrections_deadline (AGO 18/12: corrections of material errors only, until then). */
function imaEdCorrectionsDate_(ss) {
  var d = imaEdDate_(imaEdSetting_(ss, 'corrections_deadline') || '18/01/2027');
  if (!d) return '18 gennaio 2027';
  return d.getDate() + ' ' + ['gennaio', 'febbraio', 'marzo', 'aprile', 'maggio', 'giugno', 'luglio', 'agosto', 'settembre', 'ottobre',
    'novembre', 'dicembre'][d.getMonth()] + ' ' + d.getFullYear();
}

/**
 * Box "Scrivi al cliente" (AGO 18/12): the journalist, the designer (or the superadmin) writes to the client, sales person in
 * copy, replies to the one who wrote. reopen: the card goes back to the client for the changes (as "changes" before);
 * otherwise only the message, the card stays in review. The message goes in the shared notes too.
 */
function imaEdMessage_(t, found, text, reopen) {
  if (['journalist', 'designer', 'admin'].indexOf(found.role) < 0) return { ok: false, error: 'locked' };
  text = String(text || '').replace(/\r\n/g, '\n').trim().slice(0, 3000);
  if (!text) return { ok: false, error: 'bad_request' };
  var to = imaEdStr_(imaEdGet_(t, found, '_client_contact_email'));
  if (!to) return { ok: false, error: 'no_client' };
  if (reopen) {
    var res = imaEdReview_(t, found, 'changes', text, true);
    if (!res.ok) return res;
  }
  var who = { journalist: 'la redazione', designer: 'la grafica', admin: 'la redazione' }[found.role];
  var from = found.email || IMA_ED.REVIEWERS[found.role] || '';
  var name = imaEdStr_(imaEdGet_(t, found, 'name'));
  var html = imaEdMail_('Gentile ' + imaEdEsc_(imaEdStr_(imaEdGet_(t, found, '_client_contact_name')) || 'cliente') + ',',
    (reopen ? who.charAt(0).toUpperCase() + who.slice(1) + ' di Forbes Italia ha riaperto la scheda di <b>' + imaEdEsc_(name) + '</b> e vi chiede queste modifiche:'
      : who.charAt(0).toUpperCase() + who.slice(1) + ' di Forbes Italia vi scrive sulla scheda di <b>' + imaEdEsc_(name) + '</b>:') +
    '<br><br><div style="border-left:3px solid #8a6414;padding:4px 0 4px 12px;white-space:pre-wrap">' + imaEdEsc_(text) + '</div><br>' +
    (reopen ? 'Potete correggerla dallo stesso link e approvarla di nuovo: tornerà a noi per il controllo finale.'
      : 'Per rispondere basta rispondere a questa email.'),
    imaEdLink_(t.ss, imaEdStr_(imaEdGet_(t, found, '_edit_token'))), reopen ? 'Apri e correggi la scheda' : 'Vedi la scheda');
  try {
    var mail = { to: to, cc: imaEdCc_(t, found), subject: 'Italy meets America – ' + name + ': ' + (reopen ? 'modifiche richieste alla scheda' : 'un messaggio sulla vostra scheda'), htmlBody: html };
    if (from) mail.replyTo = from;
    MailApp.sendEmail(mail);
  } catch (err) { return { ok: false, error: 'mail', message: err.message }; }
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    found.values = t.sh.getRange(found.row, 1, 1, t.head.length).getValues()[0];
    var notes = imaEdJson_(t, found, '_review_notes');
    notes.push({ at: imaEdNow_(), role: found.role, text: (reopen ? '✉ Al cliente, scheda riaperta: ' : '✉ Al cliente: ') + text });
    imaEdPutJson_(t, found, '_review_notes', notes);
    imaEdNote_(t, found, imaEdNow_() + ' message to the client from ' + IMA_ED.ROLES[found.role] + (reopen ? ' (card reopened)' : ''));
  } finally { lock.releaseLock(); }
  return { ok: true, state: imaEdFresh_(t, found), review: imaEdReviewData_(t, found) };
}

function imaEdReview_(t, found, decision, note, silent) {
  // the superadmin can reopen a card for the client (box "Scrivi al cliente"), never approve for the reviewers
  if (found.role !== 'journalist' && found.role !== 'designer' && !(found.role === 'admin' && decision === 'changes')) return { ok: false, error: 'locked' };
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

  if (decision === 'changes' && !silent) {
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
          subject: 'Italy meets America – ' + name + ': la scheda definitiva',
          htmlBody: imaEdMail_('Gentile ' + imaEdEsc_(imaEdStr_(imaEdGet_(t, found, '_client_contact_name')) || 'cliente') + ',',
            'la scheda di <b>' + imaEdEsc_(name) + '</b> per lo yearbook <i>Italy meets America</i> di Forbes Italia è stata ' +
            'approvata dalla nostra redazione e dalla grafica: dal link qui sotto trovate la <b>scheda definitiva</b>, così come sarà pubblicata.<br><br>' +
            'Avete tempo <b>fino al ' + imaEdCorrectionsDate_(t.ss) + '</b> per segnalarci eventuali <b>correzioni di errori materiali</b> ' +
            '(refusi, dati, nomi, indirizzi o contatti sbagliati) rispondendo a questa email. Non sono più possibili modifiche ai contenuti, ai testi o alle immagini.<br><br>' +
            'Vi avviseremo quando lo yearbook sarà online.',
            imaEdLink_(t.ss, imaEdStr_(imaEdGet_(t, found, '_edit_token'))), 'Vedi la scheda definitiva'),
        });
        imaEdNote_(t, found, now + ' approval e-mail sent to ' + [client, cc].filter(String).join(', '));
      } catch (err) { imaEdNote_(t, found, now + ' approval e-mail NOT sent: ' + err.message); }
    }
  }
  return { ok: true, approved: approved, state: imaEdFresh_(t, found) };
}

// --- shared notes and change log of the reviewers (AGO 18/12) -------------------------------------
// Only the journalist and the designer see them (never the client). Both in JSON in the row:
//   _review_notes  [{at, role, text}]                         newest last
//   _review_log    [{at, role, items: [{f, from, to}]}]       a reviewer's changes within 30 minutes = one entry

function imaEdJson_(t, found, col) {
  try { var v = JSON.parse(imaEdStr_(imaEdGet_(t, found, col)) || '[]'); return Array.isArray(v) ? v : []; }
  catch (e) { return []; }
}

/** Writes a JSON list in its column, dropping the oldest entries above ~45,000 characters (cell limit 50,000). */
function imaEdPutJson_(t, found, col, list) {
  var s = JSON.stringify(list);
  while (s.length > 45000 && list.length > 1) { list.shift(); s = JSON.stringify(list); }
  imaEdSet_(t, found.row, col, s);
  var c = t.col(col);
  if (c >= 0) found.values[c] = s;
}

function imaEdReviewData_(t, found) {
  if (found.role === 'client' || found.role === 'viewer') return undefined;
  return { notes: imaEdJson_(t, found, '_review_notes'), log: imaEdJson_(t, found, '_review_log') };
}

function imaEdCut_(v) {
  v = String(v || '');
  return v.length > 300 ? v.slice(0, 300) + '…' : v;
}

/** Pure: adds the changes of a reviewer to the log (same reviewer within 30 minutes → the same entry). */
function imaEdMergeLog_(log, role, items, now, nowMs) {
  if (!items || !items.length) return log;
  var last = log[log.length - 1];
  var entry;
  if (last && last.role === role && nowMs - (last.ms || 0) < 30 * 60 * 1000) {
    entry = last;
  } else {
    entry = { at: now, role: role, items: [] };
    log.push(entry);
  }
  entry.ms = nowMs;
  entry.at = now;
  items.forEach(function (it) {
    var prev = null;
    for (var i = 0; i < entry.items.length; i++) if (entry.items[i].f === it.f) prev = entry.items[i];
    if (prev) prev.to = imaEdCut_(it.to);
    else entry.items.push({ f: it.f, from: imaEdCut_(it.from), to: imaEdCut_(it.to) });
  });
  entry.items = entry.items.filter(function (it) { return it.from !== it.to; }); // changed and changed back
  if (!entry.items.length) log.splice(log.indexOf(entry), 1);
  return log;
}

function imaEdLog_(t, found, items) {
  if (found.role === 'client' || found.role === 'viewer' || !items || !items.length) return;
  var log = imaEdMergeLog_(imaEdJson_(t, found, '_review_log'), found.role, items, imaEdNow_(), Date.now());
  imaEdPutJson_(t, found, '_review_log', log);
}

/** A note in the box shared by the journalist and the designer. */
function imaEdAddNote_(t, found, text) {
  if (found.role === 'client' || found.role === 'viewer') return { ok: false, error: 'locked' };
  text = String(text || '').replace(/\r\n/g, '\n').trim().slice(0, 1500);
  if (!text) return { ok: false, error: 'bad_request' };
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    found.values = t.sh.getRange(found.row, 1, 1, t.head.length).getValues()[0];
    var notes = imaEdJson_(t, found, '_review_notes');
    notes.push({ at: imaEdNow_(), role: found.role, text: text });
    imaEdPutJson_(t, found, '_review_notes', notes);
  } finally { lock.releaseLock(); }
  return { ok: true, review: imaEdReviewData_(t, found) };
}

// --- reserved page for the reviewers: Google sign-in (AGO 18/12) ---------------------------------------
// The page /revisione/ signs in with Google (Google Identity Services, client id in Lists → google_client_id)
// and sends the ID token as "g". The journalist, the designer (IMA_ED.REVIEWERS or Lists journalist_email /
// designer_email) and the superadmins (IMA_ED.ADMINS, Lists admin_email) edit; every other @bfcmedia.com account
// only looks (role "viewer": no notes, no change log, no change).

function imaEdGoogle_(idToken) {
  if (!/^[\w-]+\.[\w-]+\.[\w-]+$/.test(idToken)) return { ok: false, error: 'google' };
  var clientId = imaEdSetting_(imaEdSs_(), 'google_client_id');
  if (!clientId) return { ok: false, error: 'setup' };
  var cache = CacheService.getScriptCache();
  var key = 'g' + Utilities.base64EncodeWebSafe(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, idToken));
  var email = cache.get(key);
  if (!email) {
    var res = UrlFetchApp.fetch('https://oauth2.googleapis.com/tokeninfo?id_token=' + encodeURIComponent(idToken), { muteHttpExceptions: true });
    if (res.getResponseCode() !== 200) return { ok: false, error: 'google' };
    var info = JSON.parse(res.getContentText());
    if (info.aud !== clientId || String(info.email_verified) !== 'true' || Number(info.exp) * 1000 < Date.now()) return { ok: false, error: 'google' };
    email = String(info.email).toLowerCase();
    cache.put(key, email, Math.max(60, Math.min(3000, Number(info.exp) - Math.floor(Date.now() / 1000))));
  }
  var role = imaEdRoleOf_(email);
  if (!role) return { ok: false, error: 'forbidden', email: email };
  return { ok: true, email: email, role: role };
}

/** Pure-ish: the role of a Google account on the reserved page, '' when it has no access. */
function imaEdRoleOf_(email) {
  var ss = imaEdSs_();
  email = String(email).toLowerCase();
  var list = function (v) { return String(v || '').toLowerCase().split(/[\s,;]+/).filter(String); };
  if (IMA_ED.ADMINS.concat(list(imaEdSetting_(ss, 'admin_email'))).indexOf(email) >= 0) return 'admin';
  if ([IMA_ED.REVIEWERS.journalist].concat(list(imaEdSetting_(ss, 'journalist_email'))).map(String).map(function (s) { return s.toLowerCase(); }).indexOf(email) >= 0) return 'journalist';
  if ([IMA_ED.REVIEWERS.designer].concat(list(imaEdSetting_(ss, 'designer_email'))).map(String).map(function (s) { return s.toLowerCase(); }).indexOf(email) >= 0) return 'designer';
  if (IMA_ED.VIEWER_DOMAIN && email.slice(-(IMA_ED.VIEWER_DOMAIN.length + 1)) === '@' + IMA_ED.VIEWER_DOMAIN) return 'viewer';
  return '';
}

/** Row of a card by id (+ edition when given). */
function imaEdFindCard_(t, id, edition) {
  if (!id) return null;
  var data = t.sh.getDataRange().getValues();
  var cId = t.col('id'), cEd = t.col('edition');
  for (var r = 1; r < data.length; r++) {
    if (String(data[r][cId]) === id && (!edition || String(data[r][cEd]) === edition)) return { row: r + 1, role: '', values: data[r] };
  }
  return null;
}

/** The list of every card for the reserved page. */
function imaEdDash_(t, who) {
  var data = t.sh.getDataRange().getValues();
  var g = function (row, n) { var c = t.col(n); return c < 0 ? '' : imaEdStr_(row[c]); };
  var cards = [];
  for (var r = 1; r < data.length; r++) {
    var row = data[r];
    if (!g(row, 'name') && !g(row, 'id')) continue;
    var notes = [], log = [];
    try { notes = JSON.parse(g(row, '_review_notes') || '[]'); } catch (e) { /* broken cell */ }
    try { log = JSON.parse(g(row, '_review_log') || '[]'); } catch (e) { /* broken cell */ }
    var last = log.length ? log[log.length - 1] : null;
    cards.push({
      id: g(row, 'id'), edition: g(row, 'edition'), name: g(row, 'name'), status: g(row, 'status'), package: g(row, 'package'),
      sector: g(row, 'sector'), updated_at: g(row, '_updated_at'), contact: g(row, '_client_contact_name'),
      commerciale: g(row, '_commerciale'), client_approved_on: g(row, '_client_approved_on'),
      journalist_approved_on: g(row, '_journalist_approved_on'), designer_approved_on: g(row, '_designer_approved_on'),
      // the notes and the changes of the reviewers: never to the read-only colleagues
      notes: who.role === 'viewer' ? 0 : notes.length,
      last_note: who.role !== 'viewer' && notes.length ? notes[notes.length - 1] : null,
      last_change: who.role !== 'viewer' && last ? { at: last.at, role: last.role, count: (last.items || []).length } : null,
    });
  }
  return { ok: true, email: who.email, role: who.role, cards: cards };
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
  row._created_at = imaEdNow_();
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
  t.sh.getRange(r, t.col('_invited_at') + 1).setValue(imaEdNow_());
  t.ss.toast('Link sent to ' + to + (cc ? ' (cc ' + cc + ')' : ''), 'Italy meets America', 6);
}


// =====================================================================================================
// Reminders to the clients and weekly recap (AGO 18/12/2026)
// =====================================================================================================
//
// Every working day at 10:00 (imaEdDailyReminders): every card of the current edition still with the client
// (draft / to_client) gets a reminder, to the contact person with the sales person in copy: the card is not
// approved yet, so it does not go to the editorial office and the graphic designers for the check; deadline
// Lists → deadline (14/01/2027). The reminders get closer as the deadline comes nearer, until the client approves:
//     more than 14 days left   every 7 days
//     8–14 days                every 4 days
//     4–7 days                 every 2 days
//     last 3 days + deadline   every day          after the deadline: nothing
// No reminder on Saturday, Sunday and holidays (24–26 and 31 Dec, 1 and 6 Jan), none in the first 3 days after the
// link was sent. A card never sent counts from Lists → reminders_start.
// Every Friday at 16:00 (imaEdWeeklyRecap): the recap to Lists → recap_emails (the team: nothing else goes to them).
// Switch on once: Apps Script → choose the function imaRemindersSetup → Run (it creates the two triggers).

var IMA_REM = {
  DEADLINE: '14/01/2027',
  START: '22/12/2026',
  RECAP_TO: 'agostini@bfcmedia.com, ravenna@bfcmedia.com, dallapaola@bfcmedia.com',
  HOLIDAYS: ['12-24', '12-25', '12-26', '12-31', '01-01', '01-06', '04-25', '05-01', '06-02', '08-15', '11-01', '12-08'],
  // the Italian names of the fields the client sees in the editor (src/editor/fields.ts)
  LABELS: { name: 'Nome commerciale', sector: 'Settore', city: 'City', region: 'Regione', headline: 'Title on the photo',
    intro: 'Presentation', mission: 'Mission', vision: 'Vision', quote: 'Quote', quote_author: 'Quote – author',
    who_should_connect: 'Who should connect', what_to_discover: 'What to discover', since: 'Anno di fondazione',
    signature_1: 'Signature 1', signature_2: 'Signature 2', signature_3: 'Signature 3', what_they_bring: 'What they bring to America',
    company_legal_name: 'Ragione sociale', address_street: 'Indirizzo', address_city: 'CAP, città e provincia', country: 'Country',
    email_1: 'Email pubblica', website: 'Sito web', photo: 'Foto', photo_alt: 'Photo description', logo: 'Logo' },
};

function imaEdTeamEmails_(ss) {
  return /^(true|si|sì|yes|1)$/i.test(imaEdSetting_(ss, 'team_emails'));
}

/** Pure: a date from a cell (Date or "dd/MM/yyyy[ HH:mm]"), null when empty or not a date. */
function imaEdDate_(v) {
  if (v instanceof Date) return isNaN(v.getTime()) ? null : v;
  var m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:\s+(\d{1,2}):(\d{2}))?/.exec(String(v || '').trim());
  if (!m) return null;
  return new Date(Number(m[3]), Number(m[2]) - 1, Number(m[1]), Number(m[4] || 0), Number(m[5] || 0));
}

/** Pure: whole days from a to b (calendar days, local midnight). */
function imaEdDays_(a, b) {
  var x = new Date(a.getFullYear(), a.getMonth(), a.getDate());
  var y = new Date(b.getFullYear(), b.getMonth(), b.getDate());
  return Math.round((y - x) / 86400000);
}

function imaEdWorkday_(d) {
  var md = ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2);
  return d.getDay() !== 0 && d.getDay() !== 6 && IMA_REM.HOLIDAYS.indexOf(md) < 0;
}

/** Pure: days between two reminders, by the days left to the deadline (-1: no more reminders). */
function imaEdEvery_(left) {
  if (left < 0) return -1;
  if (left > 14) return 7;
  if (left > 7) return 4;
  if (left > 3) return 2;
  return 1;
}

/**
 * Pure: does this card get a reminder today? card: {status, email, token, invited, created, last}; dates or null.
 * Returns {send, left, reason}.
 */
function imaEdReminderDue_(card, today, deadline, start) {
  var left = imaEdDays_(today, deadline);
  if (IMA_ED.EDITABLE.indexOf(card.status) < 0) return { send: false, left: left, reason: 'not with the client' };
  if (!card.email || !card.token) return { send: false, left: left, reason: 'no contact e-mail or link' };
  var every = imaEdEvery_(left);
  if (every < 0) return { send: false, left: left, reason: 'deadline passed' };
  if (!imaEdWorkday_(today)) return { send: false, left: left, reason: 'not a working day' };
  var base = card.invited || card.created || start;
  if (imaEdDays_(base, today) < 3) return { send: false, left: left, reason: 'link sent less than 3 days ago' };
  if (card.last && imaEdDays_(card.last, today) < every) return { send: false, left: left, reason: 'last reminder ' + imaEdDays_(card.last, today) + ' days ago (every ' + every + ')' };
  return { send: true, left: left, reason: 'due (every ' + every + ' days)' };
}

/** Pure: subject and text of a reminder, more urgent as the deadline comes nearer. */
function imaEdReminderText_(name, left, deadlineText, missing) {
  var subject, open;
  if (left === 0) {
    subject = 'Italy meets America – ' + name + ': oggi è l\'ultimo giorno per approvare la scheda';
    open = '<b>oggi, ' + deadlineText + ', è l\'ultimo giorno</b> per approvare la scheda di <b>' + imaEdEsc_(name) + '</b> nello yearbook <i>Italy meets America</i> di Forbes Italia.';
  } else if (left <= 3) {
    subject = 'Italy meets America – ' + name + ': ' + (left === 1 ? 'manca 1 giorno' : 'mancano ' + left + ' giorni') + ' alla consegna della scheda';
    open = '<b>' + (left === 1 ? 'manca un solo giorno' : 'mancano solo ' + left + ' giorni') + '</b> alla consegna: la scheda di <b>' + imaEdEsc_(name) + '</b> nello yearbook <i>Italy meets America</i> di Forbes Italia va approvata <b>entro il ' + deadlineText + '</b>.';
  } else if (left <= 7) {
    subject = 'Italy meets America – ' + name + ': la scheda va approvata entro il ' + deadlineText;
    open = 'mancano <b>' + left + ' giorni</b> alla consegna della scheda di <b>' + imaEdEsc_(name) + '</b> nello yearbook <i>Italy meets America</i> di Forbes Italia: va approvata <b>entro il ' + deadlineText + '</b>.';
  } else {
    subject = 'Italy meets America – ' + name + ': promemoria, la scheda non è ancora approvata';
    open = 'vi ricordiamo che la scheda di <b>' + imaEdEsc_(name) + '</b> nello yearbook <i>Italy meets America</i> di Forbes Italia non è ancora stata approvata. La consegna è prevista <b>entro il ' + deadlineText + '</b>.';
  }
  var body = open + '<br><br>' +
    'Finché non premete <b>Approva la scheda</b>, la scheda resta a voi e <b>non viene inoltrata alla nostra redazione e alla grafica per il controllo</b> finale.' +
    (missing.length
      ? '<br><br>Mancano ancora ' + (missing.length === 1 ? 'questo campo' : missing.length + ' campi') + ': <b>' + missing.slice(0, 8).map(imaEdEsc_).join(', ') +
        (missing.length > 8 ? '</b> e altri ' + (missing.length - 8) + '.' : '</b>.')
      : '<br><br>La scheda risulta completa: controllate l\'anteprima e premete <b>Approva la scheda</b>.') +
    '<br><br>Dal link qui sotto ritrovate tutto quello che avete già inserito.';
  return { subject: subject, body: body };
}

function imaEdMissing_(values) {
  var seen = {};
  return imaEdProblems_(values).map(function (p) { return p.split(':')[0]; })
    .filter(function (k) { if (seen[k]) return false; seen[k] = true; return true; })
    .map(function (k) { return IMA_REM.LABELS[k] || k; });
}

function imaEdRemSettings_(ss) {
  return {
    deadline: imaEdDate_(imaEdSetting_(ss, 'deadline') || IMA_REM.DEADLINE),
    start: imaEdDate_(imaEdSetting_(ss, 'reminders_start') || IMA_REM.START),
    edition: String(imaEdSetting_(ss, 'current_edition') || 2026),
  };
}

/** Every working day (trigger): the reminders to the clients. dryRun: only the list, no e-mail, nothing written. */
function imaEdDailyReminders(dryRun) {
  dryRun = dryRun === true;
  var t = imaEdTable_();
  var cfg = imaEdRemSettings_(t.ss);
  var today = new Date();
  var deadlineText = Utilities.formatDate(cfg.deadline, 'Europe/Rome', 'd') + ' ' +
    ['gennaio', 'febbraio', 'marzo', 'aprile', 'maggio', 'giugno', 'luglio', 'agosto', 'settembre', 'ottobre', 'novembre', 'dicembre'][cfg.deadline.getMonth()] +
    ' ' + cfg.deadline.getFullYear();
  var data = t.sh.getDataRange().getValues();
  var out = [];
  for (var r = 1; r < data.length; r++) {
    var row = data[r];
    var g = function (n) { var c = t.col(n); return c < 0 ? '' : row[c]; };
    if (String(g('edition')) !== cfg.edition || (!g('name') && !g('id'))) continue;
    var card = {
      status: imaEdStr_(g('status')), email: imaEdStr_(g('_client_contact_email')).trim(), token: imaEdStr_(g('_edit_token')),
      invited: imaEdDate_(g('_invited_at')), created: imaEdDate_(g('_created_at')), last: imaEdDate_(g('_last_reminder_at')),
    };
    var due = imaEdReminderDue_(card, today, cfg.deadline, cfg.start);
    var name = imaEdStr_(g('name')) || imaEdStr_(g('id'));
    out.push(name + ': ' + (due.send ? 'REMINDER' : 'no') + ' – ' + due.reason);
    if (!due.send || dryRun) continue;
    var values = {};
    t.head.forEach(function (h, i) { values[h] = imaEdStr_(row[i]); });
    var txt = imaEdReminderText_(name, due.left, deadlineText, imaEdMissing_(values));
    var cc = imaEdStr_(g('_commerciale_email')) || imaEdSalesEmail_(t.ss, imaEdStr_(g('_commerciale')));
    var found = { row: r + 1, values: row };
    try {
      MailApp.sendEmail({
        to: card.email, cc: cc, subject: txt.subject,
        htmlBody: imaEdMail_('Gentile ' + imaEdEsc_(imaEdStr_(g('_client_contact_name')) || 'cliente') + ',', txt.body,
          imaEdLink_(t.ss, card.token), 'Completa e approva la scheda'),
      });
      imaEdSet_(t, r + 1, '_last_reminder_at', imaEdNow_());
      imaEdSet_(t, r + 1, '_reminders_sent', (Number(g('_reminders_sent')) || 0) + 1);
      imaEdNote_(t, found, imaEdNow_() + ' reminder ' + ((Number(g('_reminders_sent')) || 0) + 1) + ' sent to ' + card.email + (cc ? ' (cc ' + cc + ')' : '') + ', ' + due.left + ' days to the deadline');
    } catch (err) {
      imaEdNote_(t, found, imaEdNow_() + ' reminder NOT sent: ' + err.message);
    }
  }
  Logger.log(out.join('\n'));
  return out;
}

/** Apps Script editor: which clients would get a reminder today (nothing is sent). */
function imaRemindersPreview() {
  imaEdDailyReminders(true);
}

/** Pure: the numbers of the recap. rows: [{status, created, saved, clientApproved, approvedAll, published}]. */
function imaEdRecapNumbers_(rows, since) {
  var n = { total: rows.length, created: 0, saved: 0, clientApprovedWeek: 0, withClient: 0, inReview: 0, approved: 0, published: 0, reminders: 0 };
  rows.forEach(function (c) {
    if (c.created && c.created >= since) n.created++;
    if (c.saved && c.saved >= since) n.saved++;
    if (c.clientApproved && c.clientApproved >= since) n.clientApprovedWeek++;
    if (c.lastReminder && c.lastReminder >= since) n.reminders++;
    if (IMA_ED.EDITABLE.indexOf(c.status) >= 0) n.withClient++;
    else if (c.status === 'in_review') n.inReview++;
    else if (c.status === 'approved') n.approved++;
    else if (c.status === 'published') n.published++;
  });
  return n;
}

/** Every Friday (trigger): the recap of the week to the team (Lists → recap_emails). */
function imaEdWeeklyRecap() {
  var t = imaEdTable_();
  var cfg = imaEdRemSettings_(t.ss);
  var to = imaEdSetting_(t.ss, 'recap_emails') || IMA_REM.RECAP_TO;
  var now = new Date();
  var since = new Date(now.getTime() - 7 * 86400000);
  var data = t.sh.getDataRange().getValues();
  var rows = [];
  for (var r = 1; r < data.length; r++) {
    var row = data[r];
    var g = function (n) { var c = t.col(n); return c < 0 ? '' : row[c]; };
    if (String(g('edition')) !== cfg.edition || (!g('name') && !g('id'))) continue;
    var values = {};
    t.head.forEach(function (h, i) { values[h] = imaEdStr_(row[i]); });
    rows.push({
      name: imaEdStr_(g('name')) || imaEdStr_(g('id')), status: imaEdStr_(g('status')),
      created: imaEdDate_(g('_created_at')), saved: imaEdDate_(g('_client_saved_at')),
      clientApproved: imaEdDate_(g('_client_approved_on')), lastReminder: imaEdDate_(g('_last_reminder_at')),
      reminders: Number(g('_reminders_sent')) || 0, commerciale: imaEdStr_(g('_commerciale')),
      email: imaEdStr_(g('_client_contact_email')), missing: imaEdMissing_(values).length,
    });
  }
  var n = imaEdRecapNumbers_(rows, since);
  var left = imaEdDays_(now, cfg.deadline);
  var cell = 'padding:6px 10px;border-bottom:1px solid #e5e0d4;text-align:left;font-size:13px';
  var num = function (label, v, note) {
    return '<tr><td style="' + cell + '">' + label + '</td><td style="' + cell + ';font-weight:700;font-size:16px">' + v + '</td><td style="' + cell + ';color:#666">' + (note || '') + '</td></tr>';
  };
  var waiting = rows.filter(function (c) { return IMA_ED.EDITABLE.indexOf(c.status) >= 0; })
    .sort(function (a, b) { return (a.commerciale || 'zzz').localeCompare(b.commerciale || 'zzz') || a.name.localeCompare(b.name); });
  var fmt = function (d) { return d ? Utilities.formatDate(d, 'Europe/Rome', 'dd/MM') : '—'; };
  var html = '<div style="font:14px/1.5 Arial,sans-serif;color:#141414;max-width:680px">' +
    '<p style="font:600 11px Arial;letter-spacing:.12em;text-transform:uppercase;color:#8a6414">Forbes Italia · Italy meets America · recap settimanale</p>' +
    '<p>Situazione al ' + Utilities.formatDate(now, 'Europe/Rome', 'dd/MM/yyyy') + ' · <b>' + (left >= 0 ? left + ' giorni alla consegna' : 'consegna scaduta') + '</b> (' + Utilities.formatDate(cfg.deadline, 'Europe/Rome', 'dd/MM/yyyy') + ')</p>' +
    '<table style="border-collapse:collapse;width:100%">' +
    num('Schede create (totale)', n.total) +
    num('Nuove questa settimana', n.created) +
    num('Salvate dal cliente questa settimana', n.saved, 'schede su cui il cliente ha lavorato') +
    num('Approvate dal cliente questa settimana', n.clientApprovedWeek) +
    num('Ancora dal cliente (non approvate)', n.withClient, n.reminders + ' ricevono il promemoria questa settimana') +
    num('In revisione (giornalista e grafica)', n.inReview) +
    num('Approvate da tutti', n.approved) +
    num('Pubblicate', n.published) +
    '</table>' +
    (waiting.length ? '<p style="margin-top:22px"><b>Schede non ancora approvate dal cliente</b> (per commerciale)</p>' +
      '<table style="border-collapse:collapse;width:100%"><tr>' +
      ['Azienda', 'Commerciale', 'Campi mancanti', 'Ultimo salvataggio', 'Promemoria'].map(function (h) { return '<th style="' + cell + ';color:#8a6414;font-size:11px;text-transform:uppercase">' + h + '</th>'; }).join('') + '</tr>' +
      waiting.map(function (c) {
        return '<tr><td style="' + cell + '">' + imaEdEsc_(c.name) + (c.email ? '' : ' <span style="color:#b3261e">(senza referente)</span>') + '</td><td style="' + cell + '">' + imaEdEsc_(c.commerciale || '—') + '</td><td style="' + cell + '">' + c.missing +
          '</td><td style="' + cell + '">' + fmt(c.saved) + '</td><td style="' + cell + '">' + c.reminders + '</td></tr>';
      }).join('') + '</table>' : '') +
    '<p style="margin-top:22px"><a href="https://italy-meets-america.netlify.app/revisione/" style="color:#0c2b22;font-weight:600">Apri la pagina delle schede</a></p></div>';
  MailApp.sendEmail({ to: to, subject: 'Italy meets America – recap settimanale: ' + n.total + ' schede, ' + n.withClient + ' da approvare dal cliente', htmlBody: html });
  return n;
}

/** Run once from the Apps Script editor: the daily reminder (10:00) and the Friday recap (16:00). */
function imaRemindersSetup() {
  ScriptApp.getProjectTriggers().forEach(function (tr) {
    if (['imaEdDailyReminders', 'imaEdWeeklyRecap'].indexOf(tr.getHandlerFunction()) >= 0) ScriptApp.deleteTrigger(tr);
  });
  ScriptApp.newTrigger('imaEdDailyReminders').timeBased().everyDays(1).atHour(10).inTimezone('Europe/Rome').create();
  ScriptApp.newTrigger('imaEdWeeklyRecap').timeBased().onWeekDay(ScriptApp.WeekDay.FRIDAY).atHour(16).inTimezone('Europe/Rome').create();
  Logger.log('Triggers created. Today: \n' + imaEdDailyReminders(true).join('\n'));
}
