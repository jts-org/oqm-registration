const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '..', 'Reports_and_diaries.gs'), 'utf8');
const backend = fs.readFileSync(path.join(__dirname, '..', 'Code.gs'), 'utf8');

function setup(data = {}, options = {}) {
  const calls = { reads: {}, writes: 0, clears: 0, borders: [], borderLists: [], released: 0, logs: [] };
  const report = [
    ['static 1'], ['static 2'], ['static 3'], ['static 4'],
    ['Nimi', 'Valmennus/ohjausryhmä', 'Koulutuskokemus', 'Ohjaustyötä tuntia/vuosi'],
    ['stale', 'stale', 'stale', 'stale', 'keep'],
    ['stale 2', '', '', 99, 'keep too'],
  ];
  const sheets = {};
  for (const name of ['coach_registrations', 'sessions_schedule', 'customer_events', 'customer_event_schedules']) {
    sheets[name] = {
      getDataRange() {
        return { getValues() { calls.reads[name] = (calls.reads[name] || 0) + 1; return [['header'], ...(data[name] || [])]; } };
      },
    };
  }
  sheets.report_coaches_list = {
    getLastRow() {
      return report.reduce((last, row, i) => row.some(value => value !== '') ? i + 1 : last, 0);
    },
    getMaxRows() { return options.maxRows || 100; },
    getMaxColumns() { return 5; },
    getRangeList(ranges) {
      return {
        setBorder(...borders) {
          calls.borderLists.push({ ranges: Array.from(ranges), borders });
          if (options.failBorder) throw new Error('simulated border failure');
        },
      };
    },
    getRange(row, column, height, width) {
      assert.ok(row >= 6 && column === 1 && height > 0 && width === 4);
      return {
        clearContent() {
          calls.clears++;
          for (let r = row - 1; r < row - 1 + height; r++) {
            report[r] ||= [];
            for (let c = 0; c < width; c++) report[r][c] = '';
          }
        },
        setValues(values) {
          calls.writes++;
          if (options.failWrite) throw new Error('simulated write failure');
          assert.equal(values.length, height);
          for (let r = 0; r < height; r++) {
            report[row - 1 + r] ||= [];
            for (let c = 0; c < width; c++) report[row - 1 + r][c] = values[r][c];
          }
        },
        setBorder(...borders) {
          calls.borders.push({ row, column, height, width, borders });
        },
      };
    },
  };
  if (options.missingSheet) delete sheets[options.missingSheet];

  class Clock extends Date {
    constructor(...args) { super(...(args.length ? args : [options.now || '2026-12-31T22:30:00Z'])); }
  }
  const sandbox = {
    Date: Clock,
    SpreadsheetApp: { BorderStyle: { SOLID: 'SOLID' } },
    PropertiesService: { getScriptProperties: () => ({ getProperty: () => 'test' }) },
    Utilities: {
      formatDate(date, timezone, format) {
        assert.equal(timezone, 'Europe/Helsinki');
        const parts = new Intl.DateTimeFormat('en-CA', { timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(date);
        const value = type => parts.find(part => part.type === type).value;
        if (format === 'yyyy') return value('year');
        assert.equal(format, 'yyyy-MM-dd');
        return `${value('year')}-${value('month')}-${value('day')}`;
      },
    },
    LockService: {
      getScriptLock: () => ({
        tryLock: milliseconds => { assert.equal(milliseconds, 5000); return !options.lockFailure; },
        releaseLock: () => { calls.released++; },
      }),
    },
    Logger: { log: message => calls.logs.push(message) },
  };
  vm.createContext(sandbox);
  vm.runInContext(backend, sandbox);
  sandbox.getSheetByName = name => sheets[name] || null;
  vm.runInContext(source, sandbox);
  return { sandbox, report, calls };
}

test('joins annual activity, deduplicates aliases and preserves protected cells', () => {
  const { sandbox, report, calls } = setup({
    coach_registrations: [
      ['1', ' Ada ', ' Coach ', 'basic', '2026-01-01'],
      ['2', 'ada', 'coach', 'basic', '2026-12-31'],
      ['3', 'Bea', 'Coach', 'missing', '2026-03-01'],
      ['4', 'Old', 'Coach', 'basic', '2025-03-01'],
      ['5', '', '', 'basic', '2026-03-01'],
    ],
    sessions_schedule: [
      ['1', 'basic', 'Spring', '2026-01-01', '2026-06-30'],
      ['2', 'basic', 'Autumn', '2026-07-01', '2026-12-31'],
      ['3', 'basic', ' Autumn ', '2026-07-01', '2026-12-31'],
      ['4', 'basic', 'Historic', '2025-01-01', '2025-12-31'],
    ],
    customer_events: [
      ['e1', '', ' Event ', 'ADA COACH'],
      ['e2', '', 'Event', 'Ada Coach'],
      ['e3', '', 'Old event', 'Ada Coach'],
    ],
    customer_event_schedules: [
      ['s1', 'e1', '', '', '2026-01-03'],
      ['s2', 'e2', '', '', '2026-11-03'],
      ['s3', 'e3', '', '', '2025-01-03'],
    ],
  });
  const result = sandbox.buildCoachAnnualActivityReport(2026);
  assert.deepEqual(JSON.parse(JSON.stringify(result)), {
    ok: true, data: { coaches: 2, groups: 3, generated: 4, written: 4 },
  });
  assert.deepEqual(report.slice(0, 5), [
    ['static 1'], ['static 2'], ['static 3'], ['static 4'],
    ['Nimi', 'Valmennus/ohjausryhmä', 'Koulutuskokemus', 'Ohjaustyötä tuntia/vuosi'],
  ]);
  assert.deepEqual(report.slice(5, 9), [
    ['Ada Coach', 'Autumn', '', 6, 'keep'],
    ['', 'Event', '', '', 'keep too'],
    ['', 'Spring', '', ''],
    ['Bea Coach', '', '', 1.5],
  ]);
  assert.deepEqual(calls.reads, {
    coach_registrations: 1, sessions_schedule: 1, customer_events: 1, customer_event_schedules: 1,
  });
  assert.equal(calls.writes, 1);
  assert.equal(calls.clears, 1);
  assert.equal(calls.released, 1);
  assert.deepEqual(calls.logs, ['Coach annual report: coaches=2, groups=3, rows generated=4, rows written=4']);
  assert.deepEqual(calls.borders, [
    { row: 6, column: 1, height: 4, width: 4, borders: [null, false, false, false, false, false] },
  ]);
  assert.deepEqual(calls.borderLists, [
    { ranges: ['A6:D8', 'A9:D9'], borders: [null, true, true, true, true, false, '#000000', 'SOLID'] },
  ]);
  sandbox.buildCoachAnnualActivityReport(2026);
  assert.deepEqual(report.slice(5, 9), [
    ['Ada Coach', 'Autumn', '', 6, 'keep'],
    ['', 'Event', '', '', 'keep too'],
    ['', 'Spring', '', ''],
    ['Bea Coach', '', '', 1.5],
  ]);
  sandbox.buildCoachAnnualActivityReport(2025);
  assert.deepEqual(report.slice(5, 9), [
    ['Old Coach', 'Historic', '', 1.5, 'keep'],
    ['', '', '', '', 'keep too'],
    ['', '', '', ''],
    ['', '', '', ''],
  ]);
  assert.deepEqual(calls.borders.at(-1), {
    row: 6, column: 1, height: 4, width: 4, borders: [null, false, false, false, false, false],
  });
  assert.deepEqual(calls.borderLists.at(-1), {
    ranges: ['A6:D6'], borders: [null, true, true, true, true, false, '#000000', 'SOLID'],
  });
});

test('accepts Sheets Date objects and serial dates at the reporting-year boundary', () => {
  const { sandbox, report } = setup({
    coach_registrations: [
      ['1', 'A', 'Coach', 'basic', new Date('2025-12-31T22:30:00Z')],
      ['2', 'A', 'Coach', 'basic', 46023],
      ['3', 'A', 'Coach', 'basic', '2025-12-31T22:30:00Z'],
    ],
    sessions_schedule: [['1', 'basic', 'Group', '2026-01-01', '2026-12-31']],
  });
  sandbox.buildCoachAnnualActivityReport(2026);
  assert.deepEqual(report[5], ['A Coach', 'Group', '', 4.5, 'keep']);
});

test('uses the Helsinki current year when omitted and clears stale rows on empty rerun', () => {
  const { sandbox, report, calls } = setup({
    coach_registrations: [['1', 'New', 'Coach', 'none', '2027-01-01']],
  });
  sandbox.buildCoachAnnualActivityReport();
  assert.deepEqual(report[5], ['New Coach', '', '', 1.5, 'keep']);
  assert.deepEqual(report[6], ['', '', '', '', 'keep too']);
  sandbox.buildCoachAnnualActivityReport(2025);
  assert.deepEqual(report[5], ['', '', '', '', 'keep']);
  assert.deepEqual(calls.borders, [
    { row: 6, column: 1, height: 2, width: 4, borders: [null, false, false, false, false, false] },
    { row: 6, column: 1, height: 2, width: 4, borders: [null, false, false, false, false, false] },
  ]);
  assert.deepEqual(calls.borderLists, [
    { ranges: ['A6:D6'], borders: [null, true, true, true, true, false, '#000000', 'SOLID'] },
  ]);
  assert.equal(calls.writes, 1);
  assert.equal(calls.released, 2);
});

test('invalid input or missing sheets fails before the report is cleared', () => {
  for (const data of [
    { coach_registrations: [['1', 'Bad', 'Date', 'basic', '2026-02-30']] },
    { coach_registrations: [['1', 'Bad', 'Date', 'basic', '']] },
    { coach_registrations: [['1', 'Bad', 'Date', 'basic', '2026-01-01garbage']] },
    { coach_registrations: [['1', 'Bad', 'Date', 'basic', '2026-02-30T12:00:00Z']] },
  ]) {
    const { sandbox, report, calls } = setup(data);
    assert.throws(() => sandbox.buildCoachAnnualActivityReport(2026), /date/i);
    assert.equal(report[5][0], 'stale');
    assert.equal(calls.clears, 0);
    assert.equal(calls.released, 1);
  }
  const missing = setup({}, { missingSheet: 'sessions_schedule' });
  assert.throws(() => missing.sandbox.buildCoachAnnualActivityReport(2026), /sessions_schedule/);
  assert.equal(missing.calls.clears, 0);
  assert.equal(missing.calls.released, 1);
  const invalidYear = setup();
  assert.throws(() => invalidYear.sandbox.buildCoachAnnualActivityReport('2026'), /year/i);
  assert.equal(invalidYear.calls.clears, 0);
  const badSchedule = setup({
    coach_registrations: [['1', 'A', 'Coach', 'basic', '2026-01-01']],
    sessions_schedule: [['1', 'basic', 'Group', '2026-12-31', '2026-01-01']],
  });
  assert.throws(() => badSchedule.sandbox.buildCoachAnnualActivityReport(2026), /date range/i);
  assert.equal(badSchedule.calls.clears, 0);
  const badEvent = setup({
    coach_registrations: [['1', 'A', 'Coach', 'basic', '2026-01-01']],
    customer_events: [['e1', '', 'Event', 'A Coach']],
    customer_event_schedules: [['s1', 'e1', '', '', '']],
  });
  assert.throws(() => badEvent.sandbox.buildCoachAnnualActivityReport(2026), /customer_event_schedules, row 2, column E/);
  assert.equal(badEvent.calls.clears, 0);
  const capacity = setup({ coach_registrations: [['1', 'A', 'Coach', 'basic', '2026-01-01']] }, { maxRows: 5 });
  assert.throws(() => capacity.sandbox.buildCoachAnnualActivityReport(2026), /capacity/i);
  assert.equal(capacity.report[5][0], 'stale');
  assert.equal(capacity.calls.released, 1);
});

test('lock contention and failed writes are visible and never retain the lock', () => {
  const blocked = setup({}, { lockFailure: true });
  assert.deepEqual(JSON.parse(JSON.stringify(blocked.sandbox.buildCoachAnnualActivityReport(2026))), {
    ok: false, error: 'concurrent_request',
  });
  assert.equal(blocked.calls.clears, 0);
  assert.equal(blocked.calls.released, 0);
  const failed = setup({ coach_registrations: [['1', 'A', 'Coach', 'none', '2026-01-01']] }, { failWrite: true });
  assert.throws(() => failed.sandbox.buildCoachAnnualActivityReport(2026), /simulated write failure/);
  assert.equal(failed.report[5][0], '');
  assert.equal(failed.calls.released, 1);
  const borderFailed = setup({ coach_registrations: [['1', 'A', 'Coach', 'none', '2026-01-01']] }, { failBorder: true });
  assert.throws(() => borderFailed.sandbox.buildCoachAnnualActivityReport(2026), /simulated border failure/);
  assert.equal(borderFailed.calls.released, 1);
});
