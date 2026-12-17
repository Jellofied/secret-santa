/**
 * Secret Santa — container-bound Google Apps Script backend.
 *
 * Public web API (JSON only, via ContentService):
 *   GET  ?action=status            -> phase + public config
 *   POST { action: "status" }      -> phase + public config
 *   POST { action: "register", name, hobbies }   (optional legacy email accepted)
 *   POST { action: "reveal", name }              (legacy email lookup still accepted)
 *
 * Organiser actions live only in the spreadsheet menu installed by onOpen().
 * They are never routed through doGet()/doPost().
 */

var PARTICIPANTS_SHEET_ = 'Participants';
var CONFIG_SHEET_ = 'Config';

var PARTICIPANT_HEADERS_ = [
  'Timestamp',
  'Name',
  'Email',
  'Hobbies & Gift Preferences',
  'Assigned To',
  'Assigned Email',
  'Updated At',
  'Revealed At'
];

var PARTICIPANT_WIDTHS_ = [150, 170, 230, 320, 170, 230, 150, 150];
var CONFIG_WIDTHS_ = [180, 560];
var INSTRUCTION_KEYS_ = ['INSTRUCTION_1', 'INSTRUCTION_2', 'INSTRUCTION_3'];

var CONFIG_DEFAULTS_ = {
  PHASE: 'signup',
  REVEAL_LABEL: 'You are buying for',
  INSTRUCTION_1: "₹500 max — don't go over",
  INSTRUCTION_2: 'Keep your Santa secret',
  INSTRUCTION_3: 'Wrap it for exchange day',
  WAITING_COPY: "Your details are saved. Check back soon to see who you're buying for.",
  CLOSED_COPY: 'Matches are being wrapped — check back shortly.'
};

var EMAIL_RE_ = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
var LEGACY_REVEAL_LABEL_ = "You're buying for";

// ---------------------------------------------------------------------------
// Public web entry points
// ---------------------------------------------------------------------------

function doGet(e) {
  return respond_(function () {
    var params = (e && e.parameter) || {};
    return routeRequest_('GET', params, '', sheetApi_(SpreadsheetApp.getActiveSpreadsheet()));
  });
}

function doPost(e) {
  return respond_(function () {
    var params = (e && e.parameter) || {};
    var rawBody = e && e.postData ? e.postData.contents : '';
    return routeRequest_('POST', params, rawBody, sheetApi_(SpreadsheetApp.getActiveSpreadsheet()));
  });
}

function respond_(work) {
  try {
    return json_(work());
  } catch (err) {
    console.error('Secret Santa request failed: ' + (err && err.stack ? err.stack : String(err)));
    return json_({ ok: false, code: 'ERROR', message: 'Something went wrong. Please try again.' });
  }
}

function json_(payload) {
  return ContentService
    .createTextOutput(JSON.stringify(payload))
    .setMimeType(ContentService.MimeType.JSON);
}

function sheetApi_(ss) {
  return createSheetApi_(ss, LockService);
}

/**
 * Pure-ish router: parses the request shape and dispatches only the three
 * public actions. Tests pass fake handlers here.
 */
function routeRequest_(method, params, rawBody, handlers) {
  var verb = typeof method === 'string' ? method.toUpperCase() : '';
  if (verb === 'GET') {
    var action = params && typeof params.action === 'string' ? params.action : '';
    if (action === 'status') return handlers.status();
    return { ok: false, code: 'INVALID', message: 'Unknown action.' };
  }

  if (verb !== 'POST') {
    return { ok: false, code: 'INVALID', message: 'Unknown action.' };
  }

  var data;
  try {
    data = JSON.parse(rawBody);
  } catch (err) {
    return { ok: false, code: 'INVALID', message: 'Invalid JSON body.' };
  }
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    return { ok: false, code: 'INVALID', message: 'Invalid request.' };
  }

  var postAction = typeof data.action === 'string' ? data.action : '';
  if (postAction === 'status') return handlers.status();
  if (postAction === 'register') return handlers.register(data);
  if (postAction === 'reveal') return handlers.reveal(data);
  return { ok: false, code: 'INVALID', message: 'Unknown action.' };
}

/**
 * Sheet-backed handlers. lockService is injectable so tests can supply a fake.
 */
function createSheetApi_(ss, lockService) {
  function locked(fn) {
    return withLock_(lockService, fn);
  }

  return {
    status: function () {
      var info = locked(function () {
        ensureSetupInSpreadsheet_(ss, false);
        return readConfig_(ss);
      });
      return { ok: true, phase: info.phase, config: info.config };
    },

    register: function (payload) {
      var validation = validateRegistration(payload);
      if (!validation.ok) {
        return {
          ok: false,
          code: 'INVALID',
          message: 'Please check the highlighted fields.',
          fields: validation.fields
        };
      }
      var input = validation.value;

      return locked(function () {
        ensureSetupInSpreadsheet_(ss, false);
        var info = readConfig_(ss);
        if (info.phase !== 'signup') {
          var message = info.phase === 'closed'
            ? info.config.closedCopy
            : 'Sign-ups are closed — matches have already been drawn.';
          return { ok: false, code: 'CLOSED', phase: info.phase, message: message };
        }

        var sheet = ss.getSheetByName(PARTICIPANTS_SHEET_);
        var rows = sheet.getDataRange().getValues();
        var rowIndex = -1;
        if (input.email) rowIndex = findRowByEmail_(rows, input.email);
        if (rowIndex === -1) {
          var nameMatches = findRowIndexesByName_(rows, input.name);
          if (nameMatches.length) rowIndex = nameMatches[0];
        }
        var now = new Date();

        if (rowIndex === -1) {
          sheet.appendRow([now, input.name, input.email, input.hobbies, '', '', '', '']);
          return { ok: true, firstName: firstNameOf_(input.name), updated: false };
        }

        var rowNumber = rowIndex + 1;
        // Update only Name, Hobbies & Gift Preferences, and Updated At (B, D, G).
        var row = sheet.getRange(rowNumber, 2, 1, 6).getValues()[0];
        row[0] = input.name;
        row[2] = input.hobbies;
        row[5] = now;
        sheet.getRange(rowNumber, 2, 1, 6).setValues([row]);
        return { ok: true, firstName: firstNameOf_(input.name), updated: true };
      });
    },

    reveal: function (payload) {
      var data = payload && typeof payload === 'object' && !Array.isArray(payload) ? payload : {};
      var lookupByName = Object.prototype.hasOwnProperty.call(data, 'name');
      var lookupName = '';
      var lookupEmail = '';
      if (lookupByName) {
        var nameResult = validateName(data.name);
        if (!nameResult.ok) {
          return {
            ok: false,
            code: 'INVALID',
            message: nameResult.error,
            fields: { name: nameResult.error }
          };
        }
        lookupName = nameResult.value;
      } else {
        var emailResult = validateEmail(data.email);
        if (!emailResult.ok) {
          return {
            ok: false,
            code: 'INVALID',
            message: emailResult.error,
            fields: { email: emailResult.error }
          };
        }
        lookupEmail = emailResult.value;
      }

      return locked(function () {
        ensureSetupInSpreadsheet_(ss, false);
        var info = readConfig_(ss);
        if (info.phase !== 'reveal') {
          var message = info.phase === 'closed'
            ? info.config.closedCopy
            : "Matches haven't been drawn yet — check back soon.";
          return { ok: false, code: 'NOT_REVEALED', phase: info.phase, message: message };
        }

        var sheet = ss.getSheetByName(PARTICIPANTS_SHEET_);
        var rows = sheet.getDataRange().getValues();
        var rowIndex;
        if (lookupByName) {
          var matches = findRowIndexesByName_(rows, lookupName);
          if (matches.length > 1) {
            return {
              ok: false,
              code: 'INVALID',
              message: 'More than one player has that name. Ask the organiser to check the list.'
            };
          }
          rowIndex = matches.length ? matches[0] : -1;
        } else {
          rowIndex = findRowByEmail_(rows, lookupEmail);
        }
        if (rowIndex === -1) {
          return {
            ok: false,
            code: 'NOT_FOUND',
            message: lookupByName
              ? "We couldn't find that name. Use the name you signed up with."
              : "We couldn't find that email. Use the email you signed up with."
          };
        }

        var row = rows[rowIndex] || [];
        var recipientName = cleanCell_(row[4]);
        if (!recipientName) {
          return {
            ok: false,
            code: 'PENDING',
            message: 'Your match is almost ready — check back in a moment.'
          };
        }

        var assignedEmail = cleanCell_(row[5]);
        var recipientRow = null;
        if (assignedEmail) {
          var recipientIndex = findRowByEmail_(rows, assignedEmail);
          if (recipientIndex !== -1) recipientRow = rows[recipientIndex];
        }
        if (!recipientRow) {
          var recipientMatches = findRowIndexesByName_(rows, recipientName);
          if (recipientMatches.length) recipientRow = rows[recipientMatches[0]];
        }
        var recipientInterests = recipientRow ? cleanCell_(recipientRow[3]) : '';

        sheet.getRange(rowIndex + 1, 8).setValue(new Date());
        return {
          ok: true,
          recipientName: recipientName,
          recipientInterests: recipientInterests,
          revealLabel: info.config.revealLabel,
          instructions: info.config.instructions.slice()
        };
      });
    }
  };
}

// ---------------------------------------------------------------------------
// Sheet setup and helpers
// ---------------------------------------------------------------------------

function withLock_(lockService, fn) {
  var lock = lockService.getScriptLock();
  lock.waitLock(30000);
  try {
    return fn();
  } finally {
    lock.releaseLock();
  }
}

function ensureSetup_() {
  return withLock_(LockService, function () {
    return ensureSetupInSpreadsheet_(SpreadsheetApp.getActiveSpreadsheet(), false);
  });
}

/**
 * Creates missing tabs/headers/defaults and never wipes existing data.
 * forceFormat is used by the Setup / repair menu item.
 */
function ensureSetupInSpreadsheet_(ss, forceFormat) {
  var participants = ss.getSheetByName(PARTICIPANTS_SHEET_);
  var participantsNew = false;
  if (!participants) {
    participants = ss.insertSheet(PARTICIPANTS_SHEET_);
    participantsNew = true;
  }
  var headersChanged = ensureHeaders_(participants, PARTICIPANT_HEADERS_);
  if (participantsNew || headersChanged || forceFormat) {
    formatParticipants_(participants);
  }

  var config = ss.getSheetByName(CONFIG_SHEET_);
  var configNew = false;
  if (!config) {
    config = ss.insertSheet(CONFIG_SHEET_);
    configNew = true;
  }
  ensureConfigDefaults_(config);
  migrateLegacyConfig_(config);
  if (configNew || forceFormat) {
    formatConfig_(config);
  }
  tidySheets_(ss, participants, config);
  return ss;
}

/**
 * Removes an empty default "Sheet1" and keeps Participants as the first tab so
 * submitted names are visible as soon as the spreadsheet opens. Cosmetic only:
 * failures here never block API requests.
 */
function tidySheets_(ss, participants, config) {
  if (!ss || !participants) return;
  try {
    if (typeof ss.getSheets !== 'function') return;
    var sheets = ss.getSheets();
    if (!sheets || !sheets.length) return;

    if (typeof ss.deleteSheet === 'function') {
      for (var i = sheets.length - 1; i >= 0; i--) {
        var sheet = sheets[i];
        if (!sheet || sheet === participants || sheet === config) continue;
        var name = typeof sheet.getName === 'function' ? cleanCell_(sheet.getName()) : '';
        if (name !== 'Sheet1') continue;
        var blank = false;
        try {
          var lastRow = sheet.getLastRow();
          var lastCol = sheet.getLastColumn();
          blank = lastRow === 0 || (lastRow === 1 && lastCol === 1 && !cleanCell_(sheet.getRange(1, 1).getValue()));
        } catch (e) {
          blank = false;
        }
        if (blank) ss.deleteSheet(sheet);
      }
    }

    if (sheets[0] !== participants && typeof participants.activate === 'function' && typeof ss.moveActiveSheet === 'function') {
      participants.activate();
      ss.moveActiveSheet(1);
    }
  } catch (e) { /* sheet ordering is cosmetic */ }
}

function ensureHeaders_(sheet, headers) {
  var range = sheet.getRange(1, 1, 1, headers.length);
  var current = range.getValues()[0];
  var same = true;
  for (var i = 0; i < headers.length; i++) {
    if (cleanCell_(current[i]) !== headers[i]) {
      same = false;
      break;
    }
  }
  if (!same) range.setValues([headers]);
  return !same;
}

function ensureConfigDefaults_(sheet) {
  var values = sheet.getDataRange().getValues();
  var existing = {};
  for (var i = 0; i < values.length; i++) {
    var key = cleanCell_(values[i][0]).toUpperCase();
    if (key) existing[key] = true;
  }

  var missing = [];
  var keys = Object.keys(CONFIG_DEFAULTS_);
  for (var j = 0; j < keys.length; j++) {
    var wanted = keys[j];
    if (!existing[wanted]) missing.push([wanted, CONFIG_DEFAULTS_[wanted]]);
  }
  if (missing.length) {
    sheet.getRange(sheet.getLastRow() + 1, 1, missing.length, 2).setValues(missing);
  }
}

function formatParticipants_(sheet) {
  sheet.setFrozenRows(1);
  sheet.getRange(1, 1, 1, PARTICIPANT_HEADERS_.length).setFontWeight('bold');
  for (var i = 0; i < PARTICIPANT_WIDTHS_.length; i++) {
    sheet.setColumnWidth(i + 1, PARTICIPANT_WIDTHS_[i]);
  }
}

function formatConfig_(sheet) {
  for (var i = 0; i < CONFIG_WIDTHS_.length; i++) {
    sheet.setColumnWidth(i + 1, CONFIG_WIDTHS_[i]);
  }
}

function migrateLegacyConfig_(sheet) {
  if (!sheet) return;
  var values = sheet.getDataRange().getValues();
  for (var i = 0; i < values.length; i++) {
    if (cleanCell_(values[i][0]).toUpperCase() !== 'REVEAL_LABEL') continue;
    if (cleanCell_(values[i][1]) === LEGACY_REVEAL_LABEL_) {
      sheet.getRange(i + 1, 2).setValue(CONFIG_DEFAULTS_.REVEAL_LABEL);
    }
  }
}

function readConfig_(ss) {
  var sheet = ss.getSheetByName(CONFIG_SHEET_);
  return parseConfig_(sheet ? sheet.getDataRange().getValues() : []);
}

function setConfigValue_(sheet, key, value) {
  var wanted = cleanCell_(key).toUpperCase();
  var values = sheet.getDataRange().getValues();
  for (var i = 0; i < values.length; i++) {
    if (cleanCell_(values[i][0]).toUpperCase() === wanted) {
      sheet.getRange(i + 1, 2).setValue(value);
      return;
    }
  }
  sheet.getRange(sheet.getLastRow() + 1, 1, 1, 2).setValues([[key, value]]);
}

function cleanCell_(value) {
  return value == null ? '' : String(value).trim();
}

// ---------------------------------------------------------------------------
// Pure logic
// ---------------------------------------------------------------------------

function normalizePhase_(value) {
  var phase = cleanCell_(value).toLowerCase();
  if (phase === 'signup' || phase === 'closed' || phase === 'reveal') return phase;
  return CONFIG_DEFAULTS_.PHASE;
}

/**
 * Turns Config A:B rows into { phase, config }. Missing or blank values fall
 * back to defaults; edited values are preserved.
 */
function parseConfig_(rows) {
  var values = {};
  if (Array.isArray(rows)) {
    for (var i = 0; i < rows.length; i++) {
      var row = rows[i];
      if (!row || row.length === 0) continue;
      var key = cleanCell_(row[0]).toUpperCase();
      if (!key) continue;
      var value = cleanCell_(row.length > 1 ? row[1] : '');
      if (value) values[key] = value;
    }
  }

  var instructions = [];
  for (var j = 0; j < INSTRUCTION_KEYS_.length; j++) {
    var instructionKey = INSTRUCTION_KEYS_[j];
    instructions.push(values[instructionKey] || CONFIG_DEFAULTS_[instructionKey]);
  }

  var revealLabel = values.REVEAL_LABEL;
  if (!revealLabel || revealLabel === LEGACY_REVEAL_LABEL_) {
    revealLabel = CONFIG_DEFAULTS_.REVEAL_LABEL;
  }

  return {
    phase: normalizePhase_(values.PHASE),
    config: {
      revealLabel: revealLabel,
      instructions: instructions,
      waitingCopy: values.WAITING_COPY || CONFIG_DEFAULTS_.WAITING_COPY,
      closedCopy: values.CLOSED_COPY || CONFIG_DEFAULTS_.CLOSED_COPY
    }
  };
}

function validateEmail(value) {
  var email = typeof value === 'string' ? value.trim().toLowerCase() : '';
  if (!email) return { ok: false, error: 'Please add your email address.' };
  if (email.length > 120) return { ok: false, error: 'That email is a little too long.' };
  if (!EMAIL_RE_.test(email)) return { ok: false, error: 'Enter an email like name@example.com.' };
  return { ok: true, value: email };
}

function validateName(value) {
  var name = typeof value === 'string' ? value.trim().replace(/\s+/g, ' ') : '';
  if (!name) return { ok: false, error: 'Please enter your name.' };
  if (name.length > 60) return { ok: false, error: 'Please keep your name under 60 characters.' };
  return { ok: true, value: name };
}

/**
 * Returns either { ok: true, value: { name, email, hobbies } } with normalised
 * values (email is optional legacy data), or { ok: false, fields } for bad
 * name/hobbies fields.
 */
function validateRegistration(input) {
  var data = input && typeof input === 'object' && !Array.isArray(input) ? input : {};
  var fields = {};

  var name = typeof data.name === 'string' ? data.name.trim() : '';
  if (!name) fields.name = 'Please tell us your name.';
  else if (name.length > 60) fields.name = 'Please keep your name under 60 characters.';

  var email = '';
  if (typeof data.email === 'string' && data.email.trim()) {
    var emailResult = validateEmail(data.email);
    if (emailResult.ok) email = emailResult.value;
  }

  var hobbies = typeof data.hobbies === 'string' ? data.hobbies.replace(/\s+/g, ' ').trim() : '';
  if (!hobbies) fields.hobbies = 'Share a hobby or two so Santa has a clue.';
  else if (hobbies.length > 200) fields.hobbies = 'Please keep it under 200 characters.';

  if (Object.keys(fields).length) return { ok: false, fields: fields };
  return {
    ok: true,
    value: { name: name, email: email, hobbies: hobbies }
  };
}

function firstNameOf_(name) {
  var parts = cleanCell_(name).split(/\s+/);
  return parts[0] || '';
}

/**
 * Returns a 0-based permutation where result[giver] is the recipient, with no
 * giver assigned to themselves. n = 2 swaps; n >= 3 uses Fisher-Yates with
 * rejection until there are no fixed points.
 */
function makeDerangement(n, random) {
  if (typeof n !== 'number' || !Number.isInteger(n) || n < 2) {
    throw new Error('A derangement needs at least 2 participants.');
  }
  if (n === 2) return [1, 0];

  var rng = typeof random === 'function' ? random : Math.random;
  var result;
  do {
    result = [];
    for (var i = 0; i < n; i++) result.push(i);
    for (var j = n - 1; j > 0; j--) {
      var k = Math.floor(rng() * (j + 1));
      var tmp = result[j];
      result[j] = result[k];
      result[k] = tmp;
    }
  } while (hasFixedPoint_(result));
  return result;
}

function hasFixedPoint_(list) {
  for (var i = 0; i < list.length; i++) {
    if (list[i] === i) return true;
  }
  return false;
}

/**
 * Returns the 0-based values-array index of the first row whose Email cell
 * matches (trimmed, case-insensitive), or -1. Row 0 is the header.
 */
function findRowByEmail_(rows, email) {
  var target = cleanCell_(email).toLowerCase();
  if (!Array.isArray(rows) || !target) return -1;
  for (var i = 1; i < rows.length; i++) {
    var row = rows[i];
    if (!row) continue;
    var candidate = cleanCell_(row[2]).toLowerCase();
    if (candidate && candidate === target) return i;
  }
  return -1;
}

function normalizeName_(value) {
  return cleanCell_(value).replace(/\s+/g, ' ').toLowerCase();
}

/**
 * Returns every 0-based values-array index whose Name cell matches
 * (trimmed, whitespace-collapsed, case-insensitive). Row 0 is the header.
 */
function findRowIndexesByName_(rows, name) {
  var target = normalizeName_(name);
  var matches = [];
  if (!Array.isArray(rows) || !target) return matches;
  for (var i = 1; i < rows.length; i++) {
    var row = rows[i];
    if (!row) continue;
    if (normalizeName_(row[1]) === target) matches.push(i);
  }
  return matches;
}

// ---------------------------------------------------------------------------
// Organiser actions (menu only — intentionally absent from routeRequest_)
// ---------------------------------------------------------------------------

function onOpen() {
  SpreadsheetApp.getUi()
    .createMenu('Secret Santa')
    .addItem('Close sign-ups & draw matches', 'closeSignupsAndDraw')
    .addItem('Close sign-ups only', 'closeSignupsOnly')
    .addItem('Reopen sign-ups (reset draw)', 'reopenSignups')
    .addItem('Show reveal page', 'showRevealPage')
    .addSeparator()
    .addItem('Setup / repair sheet', 'setup')
    .addToUi();
}

function setup() {
  withLock_(LockService, function () {
    ensureSetupInSpreadsheet_(SpreadsheetApp.getActiveSpreadsheet(), true);
  });
  var ui = SpreadsheetApp.getUi();
  ui.alert('Secret Santa', 'Sheet setup checked: Participants, Config, headers and defaults are in place.', ui.ButtonSet.OK);
}

function closeSignupsAndDraw() {
  var ui = SpreadsheetApp.getUi();
  var answer = ui.alert(
    'Close sign-ups & draw matches?',
    'Sign-ups will close and every participant gets a random recipient. Running this again replaces the current matches and clears revealed timestamps.',
    ui.ButtonSet.YES_NO
  );
  if (answer !== ui.Button.YES) return;

  var result = withLock_(LockService, function () {
    return performDraw_(SpreadsheetApp.getActiveSpreadsheet());
  });
  ui.alert('Secret Santa', result.message, ui.ButtonSet.OK);
}

function closeSignupsOnly() {
  withLock_(LockService, function () {
    var ss = SpreadsheetApp.getActiveSpreadsheet();
    ensureSetupInSpreadsheet_(ss, false);
    setConfigValue_(ss.getSheetByName(CONFIG_SHEET_), 'PHASE', 'closed');
  });
  var ui = SpreadsheetApp.getUi();
  ui.alert('Secret Santa', 'Sign-ups are closed. Use "Show reveal page" when you are ready to reveal existing matches.', ui.ButtonSet.OK);
}

function reopenSignups() {
  var ui = SpreadsheetApp.getUi();
  var answer = ui.alert(
    'Reopen sign-ups (reset draw)?',
    'This clears all assignments and revealed timestamps, and sets the phase back to sign-up. Participant details are kept.',
    ui.ButtonSet.YES_NO
  );
  if (answer !== ui.Button.YES) return;

  withLock_(LockService, function () {
    resetDraw_(SpreadsheetApp.getActiveSpreadsheet());
  });
  ui.alert('Secret Santa', 'Sign-ups are open again. Assignments and revealed timestamps have been cleared.', ui.ButtonSet.OK);
}

function showRevealPage() {
  var ui = SpreadsheetApp.getUi();
  var result = withLock_(LockService, function () {
    return publishReveal_(SpreadsheetApp.getActiveSpreadsheet());
  });
  ui.alert('Secret Santa', result.message, ui.ButtonSet.OK);
}

/**
 * Draws and writes matches, then switches phase to reveal. Caller holds the lock.
 */
function performDraw_(ss) {
  ensureSetupInSpreadsheet_(ss, false);
  var participantsSheet = ss.getSheetByName(PARTICIPANTS_SHEET_);
  var people = readParticipantRows_(participantsSheet);
  if (people.length < 2) {
    return {
      ok: false,
      message: 'You need at least 2 participants (each with a name) to draw matches.'
    };
  }

  var order = makeDerangement(people.length);
  var lastRow = participantsSheet.getLastRow();
  var range = participantsSheet.getRange(2, 5, lastRow - 1, 4); // E:H
  var assignments = range.getValues();

  // Clear previous assigned names/emails and every Revealed At timestamp.
  for (var i = 0; i < assignments.length; i++) {
    assignments[i][0] = '';
    assignments[i][1] = '';
    assignments[i][3] = '';
  }
  for (var j = 0; j < people.length; j++) {
    var rowOffset = people[j].row - 2;
    var recipient = people[order[j]];
    assignments[rowOffset][0] = recipient.name;
    assignments[rowOffset][1] = recipient.email;
  }
  range.setValues(assignments);
  setConfigValue_(ss.getSheetByName(CONFIG_SHEET_), 'PHASE', 'reveal');

  return {
    ok: true,
    message: 'Matches are drawn for ' + people.length + ' participants. Sign-ups are closed and the reveal phase is live.'
  };
}

function resetDraw_(ss) {
  ensureSetupInSpreadsheet_(ss, false);
  clearAssignments_(ss.getSheetByName(PARTICIPANTS_SHEET_));
  setConfigValue_(ss.getSheetByName(CONFIG_SHEET_), 'PHASE', 'signup');
}

function publishReveal_(ss) {
  ensureSetupInSpreadsheet_(ss, false);
  var sheet = ss.getSheetByName(PARTICIPANTS_SHEET_);
  var lastRow = sheet.getLastRow();
  var hasAssignments = false;
  if (lastRow > 1) {
    var assigned = sheet.getRange(2, 5, lastRow - 1, 1).getValues();
    for (var i = 0; i < assigned.length; i++) {
      if (cleanCell_(assigned[i][0])) {
        hasAssignments = true;
        break;
      }
    }
  }
  if (!hasAssignments) {
    return {
      ok: false,
      message: 'No assignments found yet. Run "Close sign-ups & draw matches" first.'
    };
  }
  setConfigValue_(ss.getSheetByName(CONFIG_SHEET_), 'PHASE', 'reveal');
  return { ok: true, message: 'The reveal phase is live.' };
}

function readParticipantRows_(sheet) {
  var values = sheet.getDataRange().getValues();
  var people = [];
  for (var i = 1; i < values.length; i++) {
    var name = cleanCell_(values[i][1]);
    var email = cleanCell_(values[i][2]);
    if (name) people.push({ row: i + 1, name: name, email: email });
  }
  return people;
}

function clearAssignments_(sheet) {
  var lastRow = sheet.getLastRow();
  if (lastRow < 2) return;
  var range = sheet.getRange(2, 5, lastRow - 1, 4); // E:H
  var values = range.getValues();
  for (var i = 0; i < values.length; i++) {
    values[i][0] = '';
    values[i][1] = '';
    values[i][3] = '';
  }
  range.setValues(values);
}

// ---------------------------------------------------------------------------
// Node test exports (Apps Script ignores this guarded block)
// ---------------------------------------------------------------------------
if (typeof module !== "undefined" && module.exports) {
  module.exports = {
    doGet: doGet,
    doPost: doPost,
    makeDerangement: makeDerangement,
    validateRegistration: validateRegistration,
    validateEmail: validateEmail,
    validateName: validateName,
    parseConfig: parseConfig_,
    firstNameOf: firstNameOf_,
    findRowByEmail: findRowByEmail_,
    findRowIndexesByName: findRowIndexesByName_,
    routeRequest: routeRequest_,
    createSheetApi: createSheetApi_,
    performDraw: performDraw_,
    publishReveal: publishReveal_,
    resetDraw: resetDraw_,
    configDefaults: CONFIG_DEFAULTS_,
    participantHeaders: PARTICIPANT_HEADERS_
  };
}
