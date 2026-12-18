# Editor delle schede: configurazione (una volta sola)

Ogni azienda riceve un link personale a `https://italy-meets-america.netlify.app/edit/?k=…`:
a sinistra la scheda come sarà pubblicata (due A4), a destra i campi. La scheda cambia mentre il cliente scrive,
i campi vuoti o troppo lunghi sono in rosso, il lavoro si salva da solo nella riga dell'azienda del foglio.
Sostituisce il Google Form (decisione AGO 16/12/2026).

```
draft / to_client ── il cliente preme «Approva» (conferma) ──▶ in_review  (il cliente non può più modificare)
       ▲                                                          │ email a giornalista e grafica, ognuno col suo link
       └──────── uno dei due chiede modifiche (con una nota) ◀────┤ (il cliente riceve la nota e il link)
                                                                  ▼ approvano entrambi
                                                               approved ──▶ email al cliente e al commerciale; online con il prossimo "Publish to site"
```

Il cuore è `apps-script/Editor.gs`, una Web App dello script del foglio: il sito la chiama con il token del link.
Senza token non si legge nulla; il cliente scrive solo le colonne della scheda (`IMA_ED.CLIENT_FIELDS`) e solo
finché la scheda è in `draft` o `to_client`. Le foto caricate vanno nella cartella foto di Drive
(`<id>-photo-<data>.jpg`), senza condivisione pubblica.

## 1 · Lo script del foglio

1. Foglio dati → **Estensioni → Apps Script**.
2. Aggiungete il file **Editor.gs** (copiate `apps-script/Editor.gs`) e sostituite **Publish.gs** e
   **appsscript.json** con le versioni del repository (nuove voci di menu, permesso di inviare email, impostazioni Web App).
   Per vedere appsscript.json: Impostazioni progetto → "Mostra il file manifest appsscript.json".
3. Salvate e ricaricate il foglio: il menu **Italy meets America** ora ha
   *New company (editor link)*, *Send the editor link to the client (selected row)*, *Create the missing editor links*.

## 2 · Chi rivede le schede

Scheda **Lists**, colonne E (nome) e F (valore), aggiungete due righe:

| E | F |
|---|---|
| `journalist_email` | email del giornalista che rivede le schede |
| `designer_email` | email della grafica |

Una scheda può avere revisori diversi: colonne `_journalist_email` / `_designer_email` della riga
(lo script le aggiunge in fondo a Companies al primo uso, insieme a `_edit_token`, `_editor_link`, ecc.).

## 3 · Pubblicare la Web App

1. Apps Script → **Esegui il deployment → Nuovo deployment** → tipo **App web**.
2. *Esegui come*: **Me** (agostini@bfcmedia.com) · *Chi ha accesso*: **Chiunque**.
3. Autorizzate i permessi richiesti (foglio, Drive, email, servizi esterni).
4. Copiate l'**URL dell'app web** (finisce con `/exec`).

Quando cambiate Editor.gs: **Gestisci deployment → modifica → Versione: nuova versione**, così l'URL resta lo stesso.

## 4 · Collegare il sito

GitHub → repository → **Settings → Secrets and variables → Actions → Variables → New repository variable**:
nome `EDITOR_API_URL`, valore l'URL `/exec`. Poi **Publish to site** (o un merge su `main`): da quel momento
la pagina `/edit/` parla con il foglio.

## Link generico per le nuove aziende (AGO 16/12)

`https://italy-meets-america.netlify.app/edit/?invito=<codice>` (menu *Generic link for new companies*; il codice è in
Lists `editor_invite_code`). Sostituisce il link al form: chi lo apre vede una scheda vuota, con il **referente** in
alto. Al primo salvataggio con nome dell'azienda + email del referente lo script crea la riga (`to_client`, pacchetto
vuoto, nota "card started from the generic link"), genera il suo codice personale, manda il link a quell'email e la
pagina passa al link personale (che il browser ricorda: riaprendo il link generico propone «Riprendi la scheda»).
Un'email già presente nell'edizione non crea una seconda riga: il link esistente arriva a quella email (mai a schermo).
Massimo 40 nuove schede l'ora. `editor_notify_email` (facoltativo) riceve un avviso per ogni nuova scheda: ricordarsi
di impostare il pacchetto. Per disattivare il link: cambiate o svuotate `editor_invite_code`.
Prova: `/edit/?mock=new`.

## Commerciale in copia (AGO 16/12)

Scheda **Lists**, colonne **H** `commerciale` (nome e cognome) e **I** `commerciale_email`: i commerciali Forbes Italia
(dal CRM). Nel modulo il cliente sceglie il suo commerciale (sezione Referente, obbligatorio); lo script scrive l'email in
`_commerciale_email` della riga e la mette **in copia** di tutte le email al cliente (link personale, link generico,
richiesta di modifiche). Le revisioni vanno sempre a ravenna@bfcmedia.com (giornalista) e dallapaola@bfcmedia.com (grafica). Dal 18/12 entrambi possono modificare la scheda in revisione (Salva le modifiche); ogni modifica azzera le approvazioni già date. Il cliente la vede sempre, in sola lettura.

## Pagina riservata ai revisori (AGO 18/12)

https://italy-meets-america.netlify.app/revisione/ — accesso con Google, solo account **@bfcmedia.com**:

| Account | Cosa può fare |
|---|---|
| ravenna@bfcmedia.com (giornalista), dallapaola@bfcmedia.com (grafica) | vede tutte le schede; modifica e approva quelle approvate dal cliente (in revisione); note condivise e registro modifiche |
| agostini@bfcmedia.com (superadmin; altri in Lists → `admin_email`) | modifica ogni scheda in qualsiasi stato; vede note e registro (non approva al posto dei revisori) |
| ogni altro @bfcmedia.com | sola lettura: elenco, stato e scheda; **niente** note, registro modifiche, salvataggi |

In ogni scheda giornalista e grafica hanno due box: **Note condivise** (colonna `_review_notes`) e **Modifiche fatte**, campo per campo prima → dopo, divise per persona (colonna `_review_log`; le modifiche della stessa persona entro 30 minuti finiscono in una sola voce). Il cliente non li vede mai.

**Attivazione (una volta).** Serve un "ID client OAuth" Google:
1. https://console.cloud.google.com → un progetto (anche nuovo, es. "Italy meets America") → **API e servizi → Schermata consenso OAuth**: tipo **Interno** (solo bfcmedia.com), nome app "Italy meets America – revisione", email di supporto.
2. **API e servizi → Credenziali → Crea credenziali → ID client OAuth** → tipo **Applicazione web** → *Origini JavaScript autorizzate*: `https://italy-meets-america.netlify.app` (e `https://proof--italy-meets-america.netlify.app`). Nessun URI di reindirizzamento.
3. Copiare l'ID client (`….apps.googleusercontent.com`) nel foglio, tab **Lists**: colonna E `google_client_id`, colonna F l'ID.

Il token Google dura un'ora: se scade mentre si modifica, l'editor apre una scheda per rientrare e poi salva da solo.

## Promemoria ai clienti e recap settimanale (AGO 18/12)

- **Promemoria al cliente** (commerciale in cc), ogni giorno lavorativo alle 10:00, finché il cliente non approva la scheda (stato `draft` / `to_client`): la scheda non è approvata e quindi non passa a redazione e grafica; scadenza Lists → `deadline` (14/01/2027). Frequenza: ogni 7 giorni oltre i 14 giorni dalla scadenza, ogni 4 tra 14 e 8, ogni 2 tra 7 e 4, ogni giorno negli ultimi 3 e il giorno della scadenza; dopo, nulla. Mai sabato, domenica e festivi (24–26 e 31/12, 1 e 6/1), mai nei 3 giorni dopo l'invio del link. Le schede mai inviate dallo script contano da Lists → `reminders_start`. Il testo diventa più urgente avvicinandosi alla scadenza ed elenca i campi mancanti. Ogni invio è in `_internal_notes`, `_reminders_sent`, `_last_reminder_at`.
- **Recap settimanale** il venerdì alle 16:00 a Lists → `recap_emails` (Agostini, Ravenna, Dalla Paola): schede create, nuove, salvate dal cliente, approvate dal cliente nella settimana, per stato, e l'elenco di quelle non ancora approvate per commerciale.
- **Al team non arriva altro**: niente email ai revisori quando il cliente approva, niente avviso "nuova scheda" (Lists → `team_emails` = TRUE per riattivarle). Le schede da rivedere sono nella pagina /revisione/ ("Da fare").
- **Attivazione (una volta)**: in Apps Script scegliere la funzione `imaRemindersSetup` → Esegui (crea i due trigger). `imaRemindersPreview` → Esegui: nel log chi riceverebbe il promemoria oggi, senza inviare nulla. `imaEdWeeklyRecap` → Esegui: manda subito il recap.

## Uso

- **Nuova azienda**: menu *New company (editor link)* → nome e email del referente → riga in `draft` con il link.
  Impostate il **pacchetto** nella riga, poi selezionate la riga e usate *Send the editor link to the client*:
  parte l'email col link e la scheda passa in `to_client`.
- **Aziende già nel foglio**: *Create the missing editor links* scrive un link in `_editor_link` per ogni riga
  che non lo ha (i link esistenti non cambiano). Per inviarlo: *Send the editor link…* sulla riga.
- **Revisione**: giornalista e grafica ricevono un'email col loro link (stessa pagina, in sola lettura, con
  *Approva* / *Chiedi modifiche al cliente*). Approvata da entrambi → `approved` → pubblicazione automatica.
- **Riaprire una scheda a mano**: rimettete `status` = `to_client` nella riga.
- **Storico**: ogni passaggio è scritto in cima a `_internal_notes`, con data e ora.
- **Salva**: accanto ad «Approva» il cliente ha il pulsante **Salva** (AGO 16/12): salva tutti i campi e conferma che può tornare un altro giorno con lo stesso link. Il salvataggio automatico resta.
- **Prova senza foglio**: `https://italy-meets-america.netlify.app/edit/?mock=1` (cliente, dati Bellavista),
  `?mock=1&empty=1` (scheda vuota), `?mock=journalist` (revisione). Niente viene salvato.

Il vecchio Google Form resta nel file `Form.gs` (le funzioni Google Maps servono all'editor), ma non è più nel menu.
