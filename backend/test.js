'use strict';

// Run from the repo root with: node backend/test.js
const assert = require('node:assert/strict');
const code = require('./Code.gs');

const DEFAULT_CONFIG = {
  revealLabel: 'You are buying for',
  instructions: [
    "₹500 max — don't go over",
    'Keep your Santa secret',
    'Wrap it for exchange day'
  ],
  waitingCopy: "Your details are saved. Check back soon to see who you're buying for.",
  closedCopy: 'Matches are being wrapped — check back shortly.'
};

const LONG_EMAIL_120 = 'a'.repeat(64) + '@' + 'b'.repeat(52) + '.co';
const LONG_EMAIL_121 = 'a'.repeat(64) + '@' + 'b'.repeat(53) + '.co';
assert.equal(LONG_EMAIL_120.length, 120);
assert.equal(LONG_EMAIL_121.length, 121);

// ---------------------------------------------------------------------------
// Minimal in-memory fakes for SpreadsheetApp and LockService
// ---------------------------------------------------------------------------

class FakeRange {
  constructor(sheet, row, col, numRows, numCols) {
    this.sheet = sheet;
    this.row = row;
    this.col = col;
    this.numRows = numRows;
    this.numCols = numCols;
  }

  getValues() {
    const out = [];
    for (let r = 0; r < this.numRows; r++) {
      const row = [];
      for (let c = 0; c < this.numCols; c++) {
        row.push(this.sheet.getCell(this.row + r, this.col + c));
      }
      out.push(row);
    }
    return out;
  }

  setValues(values) {
    assert.equal(values.length, this.numRows, 'setValues row count must match range');
    for (let r = 0; r < this.numRows; r++) {
      assert.equal(values[r].length, this.numCols, 'setValues column count must match range');
      for (let c = 0; c < this.numCols; c++) {
        this.sheet.setCell(this.row + r, this.col + c, values[r][c]);
      }
    }
    return this;
  }

  getValue() {
    assert.equal(this.numRows, 1);
    assert.equal(this.numCols, 1);
    return this.sheet.getCell(this.row, this.col);
  }

  setValue(value) {
    assert.equal(this.numRows, 1);
    assert.equal(this.numCols, 1);
    return this.setValues([[value]]);
  }

  setFontWeight(weight) {
    this.sheet.fontWeights.push({
      row: this.row,
      col: this.col,
      numRows: this.numRows,
      numCols: this.numCols,
      weight: weight
    });
    return this;
  }
}

class FakeSheet {
  constructor(name) {
    this.name = name;
    this.cells = [];
    this.frozenRows = 0;
    this.columnWidths = {};
    this.fontWeights = [];
  }

  setRows(rows) {
    this.cells = rows.map((row) => row.slice());
    return this;
  }

  getName() {
    return this.name;
  }

  getCell(row, col) {
    const values = this.cells[row - 1];
    if (!values) return '';
    const value = values[col - 1];
    return value === undefined || value === null ? '' : value;
  }

  setCell(row, col, value) {
    while (this.cells.length < row) this.cells.push([]);
    const values = this.cells[row - 1];
    while (values.length < col) values.push('');
    values[col - 1] = value;
  }

  getLastRow() {
    for (let r = this.cells.length; r >= 1; r--) {
      const values = this.cells[r - 1] || [];
      if (values.some((value) => value !== '' && value !== null && value !== undefined)) return r;
    }
    return 0;
  }

  getLastColumn() {
    let last = 0;
    for (const values of this.cells) {
      for (let c = values.length; c >= 1; c--) {
        if (values[c - 1] !== '' && values[c - 1] !== null && values[c - 1] !== undefined) {
          if (c > last) last = c;
          break;
        }
      }
    }
    return last;
  }

  getRange(row, col, numRows, numCols) {
    if (typeof row === 'string') throw new Error('A1 notation is not supported by the fake');
    return new FakeRange(this, row, col, numRows === undefined ? 1 : numRows, numCols === undefined ? 1 : numCols);
  }

  getDataRange() {
    return new FakeRange(this, 1, 1, Math.max(1, this.getLastRow()), Math.max(1, this.getLastColumn()));
  }

  appendRow(values) {
    const row = this.getLastRow() + 1;
    for (let c = 0; c < values.length; c++) this.setCell(row, c + 1, values[c]);
    return this;
  }

  setFrozenRows(count) {
    this.frozenRows = count;
    return this;
  }

  setColumnWidth(col, width) {
    this.columnWidths[col] = width;
    return this;
  }
}

class FakeSpreadsheet {
  constructor() {
    this.sheets = [];
  }

  getSheetByName(name) {
    return this.sheets.find((sheet) => sheet.name === name) || null;
  }

  insertSheet(name) {
    if (this.getSheetByName(name)) throw new Error('Sheet already exists: ' + name);
    const sheet = new FakeSheet(name);
    sheet.activate = () => { this.activeSheet = sheet; };
    this.sheets.push(sheet);
    this.activeSheet = sheet;
    return sheet;
  }

  getSheets() {
    return this.sheets.slice();
  }

  deleteSheet(sheet) {
    const index = this.sheets.indexOf(sheet);
    if (index === -1) throw new Error('Sheet not found: ' + sheet.name);
    this.sheets.splice(index, 1);
    if (this.activeSheet === sheet) this.activeSheet = this.sheets[0] || null;
  }

  moveActiveSheet(position) {
    const from = this.sheets.indexOf(this.activeSheet);
    if (from === -1) return;
    this.sheets.splice(from, 1);
    const to = Math.max(0, Math.min(this.sheets.length, position - 1));
    this.sheets.splice(to, 0, this.activeSheet);
  }
}

function makeFakeLockService() {
  const log = { waitLocks: 0, releases: 0, held: false, timeouts: [] };
  return {
    log,
    getScriptLock() {
      return {
        waitLock(timeoutMs) {
          if (log.held) throw new Error('Nested lock acquisition');
          log.waitLocks++;
          log.timeouts.push(timeoutMs);
          log.held = true;
        },
        releaseLock() {
          log.releases++;
          log.held = false;
        }
      };
    }
  };
}

function freshBackend() {
  const ss = new FakeSpreadsheet();
  const lock = makeFakeLockService();
  const api = code.createSheetApi(ss, lock);
  return { ss, lock, api };
}

function getConfigValue(ss, key) {
  const rows = ss.getSheetByName('Config').getDataRange().getValues();
  for (const row of rows) {
    if (String(row[0]).trim().toUpperCase() === key) return row[1];
  }
  throw new Error('Config key not found: ' + key);
}

function setConfigValue(ss, key, value) {
  const sheet = ss.getSheetByName('Config');
  const rows = sheet.getDataRange().getValues();
  for (let i = 0; i < rows.length; i++) {
    if (String(rows[i][0]).trim().toUpperCase() === key) {
      sheet.getRange(i + 1, 2).setValue(value);
      return;
    }
  }
  sheet.appendRow([key, value]);
}

function withGlobals(overrides, fn) {
  const saved = Object.keys(overrides).map((name) => [
    name,
    Object.getOwnPropertyDescriptor(globalThis, name)
  ]);
  for (const name of Object.keys(overrides)) globalThis[name] = overrides[name];
  try {
    return fn();
  } finally {
    for (const [name, descriptor] of saved) {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor);
      else delete globalThis[name];
    }
  }
}

function makeFakeContentService() {
  const MimeType = { JSON: 'application/json' };
  return {
    MimeType,
    createTextOutput(text) {
      return {
        text,
        mimeType: null,
        setMimeType(mimeType) {
          this.mimeType = mimeType;
          return this;
        }
      };
    }
  };
}

function seededRandom(seed) {
  let state = seed >>> 0;
  return function () {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

function fakeHandlers() {
  const calls = [];
  return {
    calls,
    status() {
      calls.push({ action: 'status' });
      return { ok: true, phase: 'signup', config: {} };
    },
    register(data) {
      calls.push({ action: 'register', data });
      return { ok: true, firstName: 'Asha', updated: false };
    },
    reveal(data) {
      calls.push({ action: 'reveal', data });
      return { ok: true, recipientName: 'Ravi', revealLabel: 'You are buying for', instructions: ['x'], recipientInterests: 'Cricket' };
    }
  };
}

// ---------------------------------------------------------------------------
// Tiny test runner
// ---------------------------------------------------------------------------

let testCount = 0;

function test(name, fn) {
  fn();
  testCount++;
  console.log('ok ' + String(testCount).padStart(2, '0') + ' - ' + name);
}

// ---------------------------------------------------------------------------
// 1. Derangement
// ---------------------------------------------------------------------------

test('makeDerangement swaps two participants', () => {
  assert.deepEqual(code.makeDerangement(2), [1, 0]);
});

test('makeDerangement rejects fewer than two participants and non-integers', () => {
  for (const n of [1, 0, -1, -5, 1.5, 2.5, NaN, Infinity, '3', null, undefined]) {
    assert.throws(() => code.makeDerangement(n), /at least 2 participants/);
  }
});

test('makeDerangement returns a valid derangement for sizes 2..40 over 30 trials each', () => {
  for (let n = 2; n <= 40; n++) {
    for (let trial = 0; trial < 30; trial++) {
      const result = code.makeDerangement(n);
      assert.equal(result.length, n);
      assert.equal(new Set(result).size, n, 'must be a permutation');
      for (let i = 0; i < n; i++) {
        assert.ok(Number.isInteger(result[i]) && result[i] >= 0 && result[i] < n);
        assert.notEqual(result[i], i, 'no fixed points (n=' + n + ')');
      }
    }
  }
});

test('makeDerangement also works with a supplied seeded RNG', () => {
  const random = seededRandom(123456);
  for (let n = 3; n <= 20; n++) {
    const result = code.makeDerangement(n, random);
    assert.equal(new Set(result).size, n);
    for (let i = 0; i < n; i++) assert.notEqual(result[i], i);
  }
});

test('makeDerangement rejects a shuffle with fixed points and reshuffles', () => {
  // For n=4, three values of 0.99 leave the identity permutation; the next
  // three values of 0 produce [1, 2, 3, 0].
  const values = [0.99, 0.99, 0.99, 0, 0, 0];
  let index = 0;
  const rng = () => values[index++];
  assert.deepEqual(code.makeDerangement(4, rng), [1, 2, 3, 0]);
  assert.equal(index, 6);
});

// ---------------------------------------------------------------------------
// 2. Validation
// ---------------------------------------------------------------------------

test('validateEmail trims, lowercases and accepts sensible addresses', () => {
  assert.deepEqual(code.validateEmail('  Asha.Rao+Santa@Example.COM  '), {
    ok: true,
    value: 'asha.rao+santa@example.com'
  });
  assert.deepEqual(code.validateEmail('a@b.co'), { ok: true, value: 'a@b.co' });
  assert.deepEqual(code.validateEmail(LONG_EMAIL_120), { ok: true, value: LONG_EMAIL_120 });
});

test('validateEmail rejects missing, malformed and overlong addresses', () => {
  for (const missing of ['', '   ', null, undefined, 42, {}, []]) {
    assert.deepEqual(code.validateEmail(missing), {
      ok: false,
      error: 'Please add your email address.'
    });
  }
  for (const malformed of ['plainaddress', 'a@b', 'a@b.c', 'a b@c.com', 'a@@b.com', '@example.com', 'a@.com']) {
    assert.deepEqual(code.validateEmail(malformed), {
      ok: false,
      error: 'Enter an email like name@example.com.'
    });
  }
  assert.deepEqual(code.validateEmail(LONG_EMAIL_121), {
    ok: false,
    error: 'That email is a little too long.'
  });
});

test('validateRegistration normalises name, email and hobbies', () => {
  const result = code.validateRegistration({
    name: '  Asha   Rao  ',
    email: ' ASHA@Example.COM ',
    hobbies: '  books,\n  tea\tand   hiking  '
  });
  assert.deepEqual(result, {
    ok: true,
    value: {
      name: 'Asha   Rao',
      email: 'asha@example.com',
      hobbies: 'books, tea and hiking'
    }
  });
  assert.equal(code.firstNameOf(result.value.name), 'Asha');
  assert.deepEqual(code.validateRegistration({ name: 'A', email: 'a@b.co', hobbies: 'x' }), {
    ok: true,
    value: { name: 'A', email: 'a@b.co', hobbies: 'x' }
  });
  assert.deepEqual(code.validateRegistration({ name: 'A', hobbies: 'x' }), {
    ok: true,
    value: { name: 'A', email: '', hobbies: 'x' }
  });
});

test('validateRegistration enforces 60/200 limits and treats email as optional legacy data', () => {
  assert.equal(code.validateRegistration({
    name: 'N'.repeat(60),
    email: LONG_EMAIL_120,
    hobbies: 'h'.repeat(200)
  }).ok, true);

  assert.deepEqual(code.validateRegistration({
    name: 'N'.repeat(61),
    email: 'a@b.co',
    hobbies: 'x'
  }).fields, { name: 'Please keep your name under 60 characters.' });

  // Email is no longer an input; malformed/overlong legacy values are ignored.
  assert.deepEqual(code.validateRegistration({
    name: 'Asha',
    email: LONG_EMAIL_121,
    hobbies: 'x'
  }), { ok: true, value: { name: 'Asha', email: '', hobbies: 'x' } });

  assert.deepEqual(code.validateRegistration({
    name: 'Asha',
    email: 'a@b.co',
    hobbies: 'h'.repeat(201)
  }).fields, { hobbies: 'Please keep it under 200 characters.' });

  assert.deepEqual(code.validateRegistration({
    name: '   ',
    email: 'not-an-email',
    hobbies: ' \n\t '
  }), {
    ok: false,
    fields: {
      name: 'Please tell us your name.',
      hobbies: 'Share a hobby or two so Santa has a clue.'
    }
  });

  // Only invalid fields are reported.
  assert.deepEqual(code.validateRegistration({ name: 'Asha', email: 'bad', hobbies: 'Books' }), {
    ok: true,
    value: { name: 'Asha', email: '', hobbies: 'Books' }
  });

  for (const payload of [null, undefined, [], 'x', 42]) {
    const result = code.validateRegistration(payload);
    assert.equal(result.ok, false);
    assert.deepEqual(Object.keys(result.fields).sort(), ['hobbies', 'name']);
  }

  assert.deepEqual(code.validateRegistration({ name: 123, email: 456, hobbies: [] }).fields, {
    name: 'Please tell us your name.',
    hobbies: 'Share a hobby or two so Santa has a clue.'
  });
});

test('validateRegistration collapses whitespace before the hobbies length check', () => {
  assert.deepEqual(code.validateRegistration({
    name: 'Asha',
    email: 'a@b.co',
    hobbies: 'a' + ' '.repeat(500) + 'b'
  }), {
    ok: true,
    value: { name: 'Asha', email: 'a@b.co', hobbies: 'a b' }
  });
});

test('findRowByEmail matches trimmed, case-insensitive values after the header', () => {
  const rows = [
    ['Timestamp', 'Name', 'Email'],
    ['', 'Asha', ' Asha@Example.com '],
    ['', 'Ravi', 'ravi@example.com']
  ];
  assert.equal(code.findRowByEmail(rows, '  asha@example.COM '), 1);
  assert.equal(code.findRowByEmail(rows, 'ravi@example.com'), 2);
  assert.equal(code.findRowByEmail(rows, 'missing@example.com'), -1);
  assert.equal(code.findRowByEmail(rows, ''), -1);
  assert.equal(code.findRowByEmail(null, 'a@b.co'), -1);
  assert.equal(code.findRowByEmail([['x', 'y', 'header@example.com']], 'header@example.com'), -1);
});

// ---------------------------------------------------------------------------
// 3. Config parsing
// ---------------------------------------------------------------------------

test('parseConfig returns defaults for missing or blank values and tolerates edits', () => {
  assert.deepEqual(code.parseConfig([]), { phase: 'signup', config: DEFAULT_CONFIG });
  assert.deepEqual(code.parseConfig(null), { phase: 'signup', config: DEFAULT_CONFIG });

  assert.equal(code.parseConfig([['phase', '  CLOSED  ']]).phase, 'closed');
  assert.equal(code.parseConfig([['PHASE', 'ReVeAl']]).phase, 'reveal');
  assert.equal(code.parseConfig([['PHASE', 'not-a-phase']]).phase, 'signup');
  assert.equal(code.parseConfig([['PHASE', '']]).phase, 'signup');

  const edited = code.parseConfig([
    ['REVEAL_LABEL', 'Secret Santa for'],
    ['INSTRUCTION_1', '₹300 limit'],
    ['INSTRUCTION_2', '  '],
    ['INSTRUCTION_3', 'Bring it wrapped'],
    ['WAITING_COPY', 'Hang tight'],
    ['CLOSED_COPY', 'Closed for now'],
    ['UNRELATED_KEY', 'ignored']
  ]);
  assert.equal(code.parseConfig([['REVEAL_LABEL', "You're buying for"]]).config.revealLabel, 'You are buying for');
  assert.deepEqual(edited, {
    phase: 'signup',
    config: {
      revealLabel: 'Secret Santa for',
      instructions: ['₹300 limit', 'Keep your Santa secret', 'Bring it wrapped'],
      waitingCopy: 'Hang tight',
      closedCopy: 'Closed for now'
    }
  });
});

// ---------------------------------------------------------------------------
// 4. Routing with fake handlers
// ---------------------------------------------------------------------------

test('router dispatches GET status and rejects every other GET action', () => {
  const handlers = fakeHandlers();
  assert.deepEqual(code.routeRequest('GET', { action: 'status' }, '', handlers), {
    ok: true,
    phase: 'signup',
    config: {}
  });
  assert.deepEqual(code.routeRequest('get', { action: 'status' }, '', handlers), {
    ok: true,
    phase: 'signup',
    config: {}
  });
  assert.equal(handlers.calls.length, 2);

  for (const params of [
    {},
    { action: 'register' },
    { action: 'reveal' },
    { action: 'STATUS' },
    { action: 'closeSignupsAndDraw' },
    { action: 'setup' },
    { action: '' },
    null,
    undefined
  ]) {
    const before = handlers.calls.length;
    assert.deepEqual(code.routeRequest('GET', params, '', handlers), {
      ok: false,
      code: 'INVALID',
      message: 'Unknown action.'
    });
    assert.equal(handlers.calls.length, before);
  }
});

test('router dispatches POST status, register and reveal with parsed JSON', () => {
  const handlers = fakeHandlers();
  assert.deepEqual(code.routeRequest('POST', {}, '{"action":"status"}', handlers), {
    ok: true,
    phase: 'signup',
    config: {}
  });

  const registerPayload = { action: 'register', name: 'Asha', email: 'asha@example.com', hobbies: 'Books' };
  assert.deepEqual(code.routeRequest('POST', {}, JSON.stringify(registerPayload), handlers), {
    ok: true,
    firstName: 'Asha',
    updated: false
  });
  assert.deepEqual(handlers.calls[1], { action: 'register', data: registerPayload });

  const revealPayload = { action: 'reveal', email: 'asha@example.com' };
  assert.deepEqual(code.routeRequest('POST', { action: 'ignored' }, JSON.stringify(revealPayload), handlers), {
    ok: true,
    recipientName: 'Ravi',
    revealLabel: 'You are buying for',
    instructions: ['x'],
    recipientInterests: 'Cricket'
  });
  assert.deepEqual(handlers.calls[2], { action: 'reveal', data: revealPayload });
  assert.equal(handlers.calls.length, 3);
});

test('router rejects malformed JSON, non-object bodies and unknown POST actions', () => {
  const handlers = fakeHandlers();

  for (const raw of ['', '{', 'not json', 'undefined', undefined]) {
    assert.deepEqual(code.routeRequest('POST', {}, raw, handlers), {
      ok: false,
      code: 'INVALID',
      message: 'Invalid JSON body.'
    });
  }

  for (const raw of ['null', '[]', '"status"', '42', 'true']) {
    assert.deepEqual(code.routeRequest('POST', {}, raw, handlers), {
      ok: false,
      code: 'INVALID',
      message: 'Invalid request.'
    });
  }

  for (const raw of [
    '{}',
    '{"action":1}',
    '{"action":["status"]}',
    '{"action":null}',
    '{"action":"STATUS"}',
    '{"action":"closeSignupsAndDraw"}',
    '{"action":"closeSignupsOnly"}',
    '{"action":"reopenSignups"}',
    '{"action":"showRevealPage"}',
    '{"action":"setup"}',
    '{"action":"performDraw_"}',
    '{"action":"draw"}'
  ]) {
    assert.deepEqual(code.routeRequest('POST', {}, raw, handlers), {
      ok: false,
      code: 'INVALID',
      message: 'Unknown action.'
    });
  }

  assert.deepEqual(code.routeRequest('PUT', {}, '{"action":"status"}', handlers), {
    ok: false,
    code: 'INVALID',
    message: 'Unknown action.'
  });
  assert.equal(handlers.calls.length, 0);
});

// ---------------------------------------------------------------------------
// 5. Sheet-backed API with fake Sheets + fake lock
// ---------------------------------------------------------------------------

test('status initialises tabs, headers, defaults and formatting on a blank spreadsheet', () => {
  const { ss, lock, api } = freshBackend();
  const result = api.status();
  assert.deepEqual(result, { ok: true, phase: 'signup', config: DEFAULT_CONFIG });

  assert.deepEqual(ss.sheets.map((sheet) => sheet.name), ['Participants', 'Config']);
  const participants = ss.getSheetByName('Participants');
  const config = ss.getSheetByName('Config');

  assert.deepEqual(participants.getDataRange().getValues(), [code.participantHeaders]);
  assert.equal(participants.frozenRows, 1);
  assert.ok(participants.fontWeights.some((entry) => (
    entry.row === 1 && entry.col === 1 && entry.numRows === 1 && entry.numCols === 8 && entry.weight === 'bold'
  )));
  for (const col of [1, 2, 3, 4, 5, 6, 7, 8]) {
    assert.ok(participants.columnWidths[col] > 0, 'column ' + col + ' should have a width');
  }

  assert.deepEqual(config.getDataRange().getValues(), [
    ['PHASE', 'signup'],
    ['REVEAL_LABEL', 'You are buying for'],
    ['INSTRUCTION_1', "₹500 max — don't go over"],
    ['INSTRUCTION_2', 'Keep your Santa secret'],
    ['INSTRUCTION_3', 'Wrap it for exchange day'],
    ['WAITING_COPY', "Your details are saved. Check back soon to see who you're buying for."],
    ['CLOSED_COPY', 'Matches are being wrapped — check back shortly.']
  ]);
  assert.ok(config.columnWidths[1] > 0);
  assert.ok(config.columnWidths[2] > 0);

  assert.equal(lock.log.waitLocks, 1);
  assert.equal(lock.log.releases, 1);
  assert.equal(lock.log.held, false);

  // Calling status again must be idempotent: no duplicate tabs or defaults.
  assert.deepEqual(api.status(), result);
  assert.equal(ss.sheets.length, 2);
  assert.equal(config.getLastRow(), 7);
  assert.equal(lock.log.waitLocks, 2);
  assert.equal(lock.log.releases, 2);
  assert.equal(lock.log.held, false);
});

test('status removes an empty default Sheet1 and keeps Participants first', () => {
  const ss = new FakeSpreadsheet();
  ss.insertSheet('Sheet1');
  const lock = makeFakeLockService();
  const api = code.createSheetApi(ss, lock);

  assert.deepEqual(api.status(), { ok: true, phase: 'signup', config: DEFAULT_CONFIG });
  assert.deepEqual(ss.sheets.map((sheet) => sheet.name), ['Participants', 'Config']);
  assert.equal(ss.activeSheet.name, 'Participants');
});

test('status reads edited config, fills missing defaults and preserves existing data', () => {
  const ss = new FakeSpreadsheet();
  const participants = ss.insertSheet('Participants');
  const originalTimestamp = new Date('2026-01-01T00:00:00Z');
  participants.setRows([
    code.participantHeaders.slice(),
    [originalTimestamp, 'Existing', 'existing@example.com', 'Chess', 'Someone', 'someone@example.com', '', '']
  ]);
  const config = ss.insertSheet('Config');
  config.setRows([
    ['phase', '  REVEAL  '],
    ['REVEAL_LABEL', 'Secret Santa for'],
    ['INSTRUCTION_1', '₹300 limit'],
    ['INSTRUCTION_2', '   '],
    ['WAITING_COPY', 'Hang tight'],
    ['CLOSED_COPY', 'Closed for now'],
    ['SOMETHING_ELSE', 'kept']
  ]);

  const api = code.createSheetApi(ss, makeFakeLockService());
  assert.deepEqual(api.status(), {
    ok: true,
    phase: 'reveal',
    config: {
      revealLabel: 'Secret Santa for',
      instructions: ['₹300 limit', 'Keep your Santa secret', 'Wrap it for exchange day'],
      waitingCopy: 'Hang tight',
      closedCopy: 'Closed for now'
    }
  });

  const configRows = config.getDataRange().getValues();
  assert.equal(configRows.length, 8);
  assert.deepEqual(configRows[0], ['phase', '  REVEAL  ']); // edited value untouched
  assert.deepEqual(configRows[3], ['INSTRUCTION_2', '   ']); // blank edit untouched; default used on read
  assert.deepEqual(configRows[6], ['SOMETHING_ELSE', 'kept']); // unknown row kept
  assert.deepEqual(configRows[7], ['INSTRUCTION_3', 'Wrap it for exchange day']); // missing row appended

  const participantRows = participants.getDataRange().getValues();
  assert.equal(participantRows.length, 2);
  assert.deepEqual(participantRows[1], [
    originalTimestamp, 'Existing', 'existing@example.com', 'Chess',
    'Someone', 'someone@example.com', '', ''
  ]);
});

test('register appends new participants and updates duplicates without touching assignments', () => {
  const { ss, lock, api } = freshBackend();
  const first = api.register({
    name: '  Asha   Rao ',
    email: ' ASHA@Example.com ',
    hobbies: ' Books,\n tea  and hiking '
  });
  assert.deepEqual(first, { ok: true, firstName: 'Asha', updated: false });

  const sheet = ss.getSheetByName('Participants');
  let rows = sheet.getDataRange().getValues();
  assert.equal(rows.length, 2);
  assert.ok(rows[1][0] instanceof Date);
  assert.equal(rows[1][1], 'Asha   Rao');
  assert.equal(rows[1][2], 'asha@example.com');
  assert.equal(rows[1][3], 'Books, tea and hiking');
  assert.deepEqual(rows[1].slice(4), ['', '', '', '']);
  const createdAt = rows[1][0];

  // Existing assignment/reveal data must survive a duplicate sign-up.
  sheet.getRange(2, 5, 1, 2).setValues([['Ravi', 'ravi@example.com']]);
  const oldReveal = new Date('2026-12-01T10:00:00Z');
  sheet.getRange(2, 8).setValue(oldReveal);

  const second = api.register({
    name: 'Asha R.',
    email: '  ASHA@example.COM  ',
    hobbies: 'Tea\nand   cake'
  });
  assert.deepEqual(second, { ok: true, firstName: 'Asha', updated: true });

  rows = sheet.getDataRange().getValues();
  assert.equal(rows.length, 2);
  assert.equal(rows[1][0], createdAt); // Timestamp untouched
  assert.equal(rows[1][1], 'Asha R.');
  assert.equal(rows[1][2], 'asha@example.com');
  assert.equal(rows[1][3], 'Tea and cake');
  assert.deepEqual(rows[1].slice(4, 6), ['Ravi', 'ravi@example.com']);
  assert.ok(rows[1][6] instanceof Date); // Updated At
  assert.equal(rows[1][7], oldReveal); // Revealed At untouched

  const third = api.register({ name: 'Ravi Kumar', email: 'ravi@example.com', hobbies: 'Cricket' });
  assert.deepEqual(third, { ok: true, firstName: 'Ravi', updated: false });
  rows = sheet.getDataRange().getValues();
  assert.equal(rows.length, 3);
  assert.equal(rows[2][2], 'ravi@example.com');
  assert.equal(rows[2][6], ''); // Updated At blank on insert

  assert.equal(lock.log.waitLocks, 3);
  assert.equal(lock.log.releases, 3);
  assert.equal(lock.log.held, false);
});

test('register matches a pre-existing mixed-case stored email and preserves its casing', () => {
  const { ss, lock, api } = freshBackend();
  api.status();
  const sheet = ss.getSheetByName('Participants');
  const created = new Date('2026-11-01T08:00:00Z');
  const oldReveal = new Date('2026-12-01T08:00:00Z');
  sheet.appendRow([
    created, 'Old Name', 'Mixed.Case@Example.COM', 'Old hobbies',
    'Recipient', 'recipient@example.com', '', oldReveal
  ]);

  const result = api.register({ name: 'New Name', email: ' mixed.case@example.com ', hobbies: 'New hobbies' });
  assert.deepEqual(result, { ok: true, firstName: 'New', updated: true });

  const rows = sheet.getDataRange().getValues();
  assert.equal(rows.length, 2);
  assert.equal(rows[1][0], created);
  assert.equal(rows[1][1], 'New Name');
  assert.equal(rows[1][2], 'Mixed.Case@Example.COM');
  assert.equal(rows[1][3], 'New hobbies');
  assert.equal(rows[1][4], 'Recipient');
  assert.equal(rows[1][5], 'recipient@example.com');
  assert.ok(rows[1][6] instanceof Date);
  assert.equal(rows[1][7], oldReveal);
});

test('register works without email and updates duplicate by name', () => {
  const { ss, lock, api } = freshBackend();
  const first = api.register({ name: '  Joey  ', hobbies: 'Books and tea' });
  assert.deepEqual(first, { ok: true, firstName: 'Joey', updated: false });

  const sheet = ss.getSheetByName('Participants');
  let rows = sheet.getDataRange().getValues();
  assert.equal(rows.length, 2);
  assert.equal(rows[1][1], 'Joey');
  assert.equal(rows[1][2], '');
  assert.equal(rows[1][3], 'Books and tea');
  const createdAt = rows[1][0];

  sheet.getRange(2, 5, 1, 2).setValues([['Ravi', 'ravi@example.com']]);
  const second = api.register({ name: '  joey ', hobbies: 'Music and films' });
  assert.deepEqual(second, { ok: true, firstName: 'joey', updated: true });

  rows = sheet.getDataRange().getValues();
  assert.equal(rows.length, 2, 'same name updates the existing row');
  assert.equal(rows[1][0], createdAt);
  assert.equal(rows[1][1], 'joey');
  assert.equal(rows[1][2], '');
  assert.equal(rows[1][3], 'Music and films');
  assert.deepEqual(rows[1].slice(4, 6), ['Ravi', 'ravi@example.com']);
  assert.ok(rows[1][6] instanceof Date);
  assert.equal(lock.log.held, false);
});

test('register returns field errors without touching sheets or taking the lock', () => {
  const { ss, lock, api } = freshBackend();
  assert.deepEqual(api.register({ name: '', hobbies: '   ' }), {
    ok: false,
    code: 'INVALID',
    message: 'Please check the highlighted fields.',
    fields: {
      name: 'Please tell us your name.',
      hobbies: 'Share a hobby or two so Santa has a clue.'
    }
  });
  assert.equal(ss.sheets.length, 0);
  assert.equal(lock.log.waitLocks, 0);

  const oneBadField = api.register({ name: 'Asha', hobbies: '' });
  assert.equal(oneBadField.ok, false);
  assert.equal(oneBadField.code, 'INVALID');
  assert.deepEqual(oneBadField.fields, { hobbies: 'Share a hobby or two so Santa has a clue.' });
  assert.equal(ss.sheets.length, 0);
  assert.equal(lock.log.waitLocks, 0);
});

test('register is rejected with CLOSED when phase is closed or reveal', () => {
  const { ss, lock, api } = freshBackend();
  api.status();
  const sheet = ss.getSheetByName('Participants');
  const payload = { name: 'Asha', email: 'asha@example.com', hobbies: 'Books' };

  setConfigValue(ss, 'PHASE', 'closed');
  let result = api.register(payload);
  assert.deepEqual(result, {
    ok: false,
    code: 'CLOSED',
    phase: 'closed',
    message: 'Matches are being wrapped — check back shortly.'
  });
  assert.equal(sheet.getLastRow(), 1);

  setConfigValue(ss, 'PHASE', 'reveal');
  result = api.register(payload);
  assert.deepEqual(result, {
    ok: false,
    code: 'CLOSED',
    phase: 'reveal',
    message: 'Sign-ups are closed — matches have already been drawn.'
  });
  assert.equal(sheet.getLastRow(), 1);
});

test('reveal enforces phase, validates email, handles not found/pending, and reveals only the match', () => {
  const { ss, lock, api } = freshBackend();
  api.status();
  api.register({ name: 'Asha Rao', email: 'asha@example.com', hobbies: 'Books' });
  api.register({ name: 'Ravi Kumar', email: 'ravi@example.com', hobbies: 'Cricket' });
  const sheet = ss.getSheetByName('Participants');

  let result = api.reveal({ email: ' ASHA@Example.com ' });
  assert.deepEqual(result, {
    ok: false,
    code: 'NOT_REVEALED',
    phase: 'signup',
    message: "Matches haven't been drawn yet — check back soon."
  });

  for (const payload of [undefined, null, {}, { email: '  ' }, { email: 'nope' }, { email: 42 }]) {
    const invalid = api.reveal(payload);
    assert.equal(invalid.ok, false);
    assert.equal(invalid.code, 'INVALID');
    assert.equal(typeof invalid.message, 'string');
    assert.equal(typeof invalid.fields.email, 'string');
  }
  assert.equal(sheet.getRange(2, 8).getValue(), '');

  setConfigValue(ss, 'PHASE', 'closed');
  result = api.reveal({ email: 'asha@example.com' });
  assert.deepEqual(result, {
    ok: false,
    code: 'NOT_REVEALED',
    phase: 'closed',
    message: 'Matches are being wrapped — check back shortly.'
  });

  setConfigValue(ss, 'PHASE', 'reveal');
  result = api.reveal({ email: 'asha@example.com' });
  assert.deepEqual(result, {
    ok: false,
    code: 'PENDING',
    message: 'Your match is almost ready — check back in a moment.'
  });
  assert.equal(sheet.getRange(2, 8).getValue(), '');

  result = api.reveal({ email: 'nobody@example.com' });
  assert.deepEqual(result, {
    ok: false,
    code: 'NOT_FOUND',
    message: "We couldn't find that email. Use the email you signed up with."
  });

  // Custom Config values flow into the reveal response; unassigned rows stay PENDING.
  setConfigValue(ss, 'REVEAL_LABEL', 'Ho ho ho, you are buying for');
  setConfigValue(ss, 'INSTRUCTION_1', '₹300 max');
  sheet.getRange(2, 5, 1, 2).setValues([['Ravi Kumar', 'ravi@example.com']]);

  const beforeReveal = Date.now();
  result = api.reveal({ email: '  ASHA@EXAMPLE.COM  ' });
  const afterReveal = Date.now();

  assert.deepEqual(result, {
    ok: true,
    recipientName: 'Ravi Kumar',
    recipientInterests: 'Cricket',
    revealLabel: 'Ho ho ho, you are buying for',
    instructions: ['₹300 max', 'Keep your Santa secret', 'Wrap it for exchange day']
  });
  assert.deepEqual(Object.keys(result).sort(), ['instructions', 'ok', 'recipientInterests', 'recipientName', 'revealLabel']);

  const serialized = JSON.stringify(result);
  assert.equal(serialized.includes('ravi@example.com'), false, 'must not expose recipient email');
  assert.equal(serialized.includes('asha@example.com'), false, 'must not expose roster');
  assert.equal(result.recipientInterests, 'Cricket', 'recipient interests are shown to the giver');

  const revealedAt = sheet.getRange(2, 8).getValue();
  assert.ok(revealedAt instanceof Date);
  assert.ok(revealedAt.getTime() >= beforeReveal && revealedAt.getTime() <= afterReveal);

  result = api.reveal({ email: 'ravi@example.com' });
  assert.deepEqual(result, {
    ok: false,
    code: 'PENDING',
    message: 'Your match is almost ready — check back in a moment.'
  });
  assert.equal(sheet.getRange(3, 8).getValue(), '');
});

test('reveal by name finds the assignment, returns recipient interests and handles duplicates', () => {
  const { ss, api } = freshBackend();
  api.status();
  api.register({ name: 'Asha Rao', email: 'asha@example.com', hobbies: 'Books' });
  api.register({ name: 'Ravi Kumar', email: 'ravi@example.com', hobbies: 'Cricket' });

  let result = api.reveal({ name: '  ' });
  assert.deepEqual(result, {
    ok: false,
    code: 'INVALID',
    message: 'Please enter your name.',
    fields: { name: 'Please enter your name.' }
  });
  assert.equal(api.reveal({ name: 'N'.repeat(61) }).fields.name, 'Please keep your name under 60 characters.');

  assert.equal(code.performDraw(ss).ok, true);
  const sheet = ss.getSheetByName('Participants');

  result = api.reveal({ name: '  asha   rao  ' });
  assert.deepEqual(result, {
    ok: true,
    recipientName: 'Ravi Kumar',
    recipientInterests: 'Cricket',
    revealLabel: 'You are buying for',
    instructions: ["₹500 max — don't go over", 'Keep your Santa secret', 'Wrap it for exchange day']
  });
  assert.ok(sheet.getRange(2, 8).getValue() instanceof Date);

  result = api.reveal({ name: 'Nobody Here' });
  assert.deepEqual(result, {
    ok: false,
    code: 'NOT_FOUND',
    message: "We couldn't find that name. Use the name you signed up with."
  });

  // Duplicate display names cannot be disambiguated safely by name alone.
  sheet.appendRow([new Date(), 'Asha Rao', 'asha2@example.com', 'Tea', '', '', '', '']);
  result = api.reveal({ name: 'Asha Rao' });
  assert.deepEqual(result, {
    ok: false,
    code: 'INVALID',
    message: 'More than one player has that name. Ask the organiser to check the list.'
  });
});

test('status migrates the old default reveal label to "You are buying for"', () => {
  const { ss, api } = freshBackend();
  api.status();
  setConfigValue(ss, 'REVEAL_LABEL', "You're buying for");
  assert.equal(api.status().config.revealLabel, 'You are buying for');
  assert.equal(getConfigValue(ss, 'REVEAL_LABEL'), 'You are buying for');
});

test('draw assigns every complete participant one other participant and clears reveal timestamps', () => {
  const { ss, lock, api } = freshBackend();
  api.status();
  const people = [
    { name: 'Asha Rao', email: 'asha@example.com', hobbies: 'Books' },
    { name: 'Ravi Kumar', email: 'ravi@example.com', hobbies: 'Cricket' },
    { name: 'Meera Nair', email: 'meera@example.com', hobbies: 'Music' },
    { name: 'Dev Shah', email: 'dev@example.com', hobbies: 'Chess' },
    { name: 'Kiran Das', email: 'kiran@example.com', hobbies: 'Cooking' },
    { name: 'Neha Verma', email: 'neha@example.com', hobbies: 'Hiking' }
  ];
  for (const person of people) assert.equal(api.register(person).ok, true);

  const sheet = ss.getSheetByName('Participants');
  const updatedAt = new Date('2026-11-15T12:00:00Z');
  sheet.getRange(2, 5, 1, 2).setValues([['Stale Name', 'stale@example.com']]);
  sheet.getRange(2, 7).setValue(updatedAt);
  sheet.getRange(2, 8).setValue(new Date('2026-12-01T00:00:00Z'));

  // A participant with no email is still valid; a row without a name is skipped.
  sheet.appendRow([new Date(), 'No Email', '', 'Hobbies', 'Old', 'old@example.com', '', 'old']);
  sheet.appendRow([new Date(), '', 'ghost@example.com', 'Hobbies', 'Old', 'old@example.com', '', 'old']);

  const result = code.performDraw(ss);
  assert.equal(result.ok, true);
  assert.match(result.message, /7 participants/);
  assert.equal(getConfigValue(ss, 'PHASE'), 'reveal');

  const rows = sheet.getDataRange().getValues();
  assert.equal(rows.length, 9);
  const valid = rows.slice(1, 8);
  for (const row of valid) {
    assert.ok(row[4], 'Assigned To must be filled');
    assert.notEqual(row[4], row[1], 'no self-assignment');
    assert.equal(row[7], '', 'Revealed At must be cleared');
  }
  assert.deepEqual(
    valid.map((row) => row[4]).sort(),
    valid.map((row) => row[1]).sort(),
    'each participant is assigned exactly once'
  );
  assert.equal(rows[1][6], updatedAt, 'Updated At is preserved');
  assert.equal(rows[7][1], 'No Email');
  assert.ok(rows[7][4], 'name-only participant receives an assignment');
  assert.deepEqual(rows[8].slice(4, 6), ['', '']);
  assert.equal(rows[8][7], '');
  assert.equal(rows[8][2], 'ghost@example.com');

  // Repeat test with a different seed population to exercise more draw randomness.
  for (let trial = 0; trial < 10; trial++) {
    assert.equal(code.performDraw(ss).ok, true);
    const trialRows = sheet.getDataRange().getValues().slice(1, 8);
    assert.equal(new Set(trialRows.map((row) => row[4])).size, 7);
    trialRows.forEach((row) => assert.notEqual(row[4], row[1]));
  }
  assert.equal(lock.log.held, false);
});

test('draw with two participants swaps them and unlocks reveal lookups', () => {
  const { ss, lock, api } = freshBackend();
  api.status();
  api.register({ name: 'Asha Rao', email: 'asha@example.com', hobbies: 'Books' });
  api.register({ name: 'Ravi Kumar', email: 'ravi@example.com', hobbies: 'Cricket' });

  assert.equal(code.performDraw(ss).ok, true);
  assert.equal(getConfigValue(ss, 'PHASE'), 'reveal');

  const sheet = ss.getSheetByName('Participants');
  let rows = sheet.getDataRange().getValues();
  assert.equal(rows[1][4], 'Ravi Kumar');
  assert.equal(rows[1][5], 'ravi@example.com');
  assert.equal(rows[2][4], 'Asha Rao');
  assert.equal(rows[2][5], 'asha@example.com');
  assert.equal(rows[1][7], '');
  assert.equal(rows[2][7], '');

  const asha = api.reveal({ email: 'asha@example.com' });
  const ravi = api.reveal({ email: 'ravi@example.com' });
  assert.equal(asha.ok, true);
  assert.equal(asha.recipientName, 'Ravi Kumar');
  assert.equal(ravi.ok, true);
  assert.equal(ravi.recipientName, 'Asha Rao');

  rows = sheet.getDataRange().getValues();
  assert.ok(rows[1][7] instanceof Date);
  assert.ok(rows[2][7] instanceof Date);
});

test('draw needs two named participants and allows name-only entries', () => {
  const { ss, lock, api } = freshBackend();
  api.status();

  let result = code.performDraw(ss);
  assert.equal(result.ok, false);
  assert.match(result.message, /at least 2 participants/);
  assert.equal(getConfigValue(ss, 'PHASE'), 'signup');

  api.register({ name: 'Asha Rao', email: 'asha@example.com', hobbies: 'Books' });
  result = code.performDraw(ss);
  assert.equal(result.ok, false);
  assert.equal(getConfigValue(ss, 'PHASE'), 'signup');
  const sheet = ss.getSheetByName('Participants');
  assert.equal(sheet.getRange(2, 5).getValue(), '');

  sheet.appendRow([new Date(), 'No Email', '', 'Books', '', '', '', '']);
  result = code.performDraw(ss);
  assert.equal(result.ok, true);
  assert.equal(getConfigValue(ss, 'PHASE'), 'reveal');
  assert.equal(sheet.getRange(2, 5).getValue(), 'No Email');
  assert.equal(sheet.getRange(3, 5).getValue(), 'Asha Rao');
  assert.equal(sheet.getRange(2, 6).getValue(), '');
  assert.equal(lock.log.held, false);
});

test('reset draw clears assignments/timestamps; publish reveal only works when assignments exist', () => {
  const { ss, lock, api } = freshBackend();
  api.status();
  api.register({ name: 'Asha Rao', email: 'asha@example.com', hobbies: 'Books' });
  api.register({ name: 'Ravi Kumar', email: 'ravi@example.com', hobbies: 'Cricket' });
  api.register({ name: 'Meera Nair', email: 'meera@example.com', hobbies: 'Music' });

  // No assignments yet: publishing reveal must refuse and leave phase unchanged.
  let result = code.publishReveal(ss);
  assert.equal(result.ok, false);
  assert.equal(getConfigValue(ss, 'PHASE'), 'signup');

  assert.equal(code.performDraw(ss).ok, true);
  const sheet = ss.getSheetByName('Participants');
  sheet.getRange(2, 8).setValue(new Date());
  sheet.getRange(3, 8).setValue(new Date());

  code.resetDraw(ss);
  assert.equal(getConfigValue(ss, 'PHASE'), 'signup');
  let rows = sheet.getDataRange().getValues();
  assert.equal(rows.length, 4);
  for (const row of rows.slice(1)) {
    assert.equal(row[4], '');
    assert.equal(row[5], '');
    assert.equal(row[7], '');
  }
  assert.deepEqual(rows.slice(1).map((row) => row[1]), ['Asha Rao', 'Ravi Kumar', 'Meera Nair']);
  assert.deepEqual(rows.slice(1).map((row) => row[2]), ['asha@example.com', 'ravi@example.com', 'meera@example.com']);
  assert.deepEqual(rows.slice(1).map((row) => row[3]), ['Books', 'Cricket', 'Music']);

  // One manual assignment is enough to publish the reveal page.
  sheet.getRange(2, 5, 1, 2).setValues([['Ravi Kumar', 'ravi@example.com']]);
  result = code.publishReveal(ss);
  assert.equal(result.ok, true);
  assert.equal(getConfigValue(ss, 'PHASE'), 'reveal');

  // After a draw, closing sign-ups and publishing again keeps assignments intact.
  assert.equal(code.performDraw(ss).ok, true);
  const drawnRows = sheet.getDataRange().getValues();
  setConfigValue(ss, 'PHASE', 'closed');
  result = code.publishReveal(ss);
  assert.equal(result.ok, true);
  assert.equal(getConfigValue(ss, 'PHASE'), 'reveal');
  assert.deepEqual(sheet.getDataRange().getValues(), drawnRows);
});

test('lock is released when a sheet operation throws', () => {
  const lock = makeFakeLockService();
  const brokenSpreadsheet = {
    getSheetByName() {
      throw new Error('sheets unavailable');
    }
  };
  const api = code.createSheetApi(brokenSpreadsheet, lock);
  assert.throws(() => api.status(), /sheets unavailable/);
  assert.equal(lock.log.waitLocks, 1);
  assert.equal(lock.log.releases, 1);
  assert.equal(lock.log.held, false);
});

// ---------------------------------------------------------------------------
// 6. Manifest and doGet/doPost JSON behaviour
// ---------------------------------------------------------------------------

test('manifest keeps V8, owner-run anonymous web app and the two required scopes', () => {
  const manifest = require('./appsscript.json');
  assert.equal(manifest.runtimeVersion, 'V8');
  assert.deepEqual(manifest.webapp, {
    executeAs: 'USER_DEPLOYING',
    access: 'ANYONE_ANONYMOUS'
  });
  assert.deepEqual(manifest.oauthScopes, [
    'https://www.googleapis.com/auth/spreadsheets.currentonly',
    'https://www.googleapis.com/auth/script.container.ui'
  ]);
});

test('doGet/doPost always emit JSON via ContentService and never leak server errors', () => {
  const { ss, lock } = freshBackend();
  const contentService = makeFakeContentService();

  withGlobals({
    SpreadsheetApp: { getActiveSpreadsheet: () => ss },
    LockService: lock,
    ContentService: contentService
  }, () => {
    let output = code.doGet({ parameter: { action: 'status' } });
    assert.equal(output.mimeType, 'application/json');
    assert.deepEqual(JSON.parse(output.text), { ok: true, phase: 'signup', config: DEFAULT_CONFIG });

    output = code.doPost({
      postData: {
        contents: JSON.stringify({
          action: 'register',
          name: 'Asha Rao',
          email: 'asha@example.com',
          hobbies: 'Books'
        })
      }
    });
    assert.equal(output.mimeType, 'application/json');
    assert.deepEqual(JSON.parse(output.text), { ok: true, firstName: 'Asha', updated: false });

    output = code.doPost({ postData: { contents: JSON.stringify({ action: 'closeSignupsAndDraw' }) } });
    assert.equal(output.mimeType, 'application/json');
    assert.deepEqual(JSON.parse(output.text), {
      ok: false,
      code: 'INVALID',
      message: 'Unknown action.'
    });
    assert.equal(getConfigValue(ss, 'PHASE'), 'signup', 'organiser draw must not run via POST');

    output = code.doPost({ postData: { contents: '{oops' } });
    assert.equal(output.mimeType, 'application/json');
    assert.deepEqual(JSON.parse(output.text), {
      ok: false,
      code: 'INVALID',
      message: 'Invalid JSON body.'
    });

    output = code.doPost({ postData: { contents: JSON.stringify({ action: 'reveal', email: 'asha@example.com' }) } });
    assert.equal(output.mimeType, 'application/json');
    assert.deepEqual(JSON.parse(output.text), {
      ok: false,
      code: 'NOT_REVEALED',
      phase: 'signup',
      message: "Matches haven't been drawn yet — check back soon."
    });

    output = code.doGet();
    assert.equal(output.mimeType, 'application/json');
    assert.deepEqual(JSON.parse(output.text), {
      ok: false,
      code: 'INVALID',
      message: 'Unknown action.'
    });
  });

  const loggedErrors = [];
  withGlobals({
    SpreadsheetApp: {
      getActiveSpreadsheet() {
        throw new Error('boom: private stack detail');
      }
    },
    LockService: lock,
    ContentService: contentService,
    console: { error: (...args) => loggedErrors.push(args.join(' ')) }
  }, () => {
    const output = code.doPost({ postData: { contents: '{"action":"status"}' } });
    assert.equal(output.mimeType, 'application/json');
    assert.deepEqual(JSON.parse(output.text), {
      ok: false,
      code: 'ERROR',
      message: 'Something went wrong. Please try again.'
    });
    assert.equal(output.text.includes('boom'), false);
    assert.equal(output.text.includes('at '), false);
  });

  assert.equal(loggedErrors.length, 1);
  assert.ok(loggedErrors[0].includes('boom: private stack detail'));
});

// ---------------------------------------------------------------------------

console.log('\n' + testCount + ' tests passed.');
