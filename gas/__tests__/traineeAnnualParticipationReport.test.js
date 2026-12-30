const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '..', 'Reports_and_diaries.gs'), 'utf8');
const backend = fs.readFileSync(path.join(__dirname, '..', 'Code.gs'), 'utf8');

function setup(data = {}, options = {}) {
  const calls = { reads: {}, writes: 0, clears: 0, released: 0, logs: [] };
  const report = [
    ['static 1'], ['static 2'], ['static 3'], ['static 4'],
    ['static 5'], ['static 6'], ['static 7'], ['static 8'],
    ['stale', 'stale', 'stale', 'stale', 'stale', 'stale', 'stale', 'stale'],
    ['old', '', '', '', '', '', '', 'old coach'],
  ];
  const underageReport = [
    ['underage static 1'], ['underage static 2'], ['underage static 3'], ['underage static 4'],
    ['underage static 5'], ['underage static 6'], ['underage static 7'], ['underage static 8'],
    ['underage stale', '', '', '', '', '', '', '', 'preserve'],
    ['underage old', '', '', '', '', '', '', '', 'preserve too'],
  ];
  const names = [
    'trainee_registrations', 'sessions_schedule', 'coach_registrations',
    'camps', 'camp_schedules', 'customer_events', 'customer_event_schedules',
  ];
  const sheets = {};
  for (const name of names) {
    sheets[name] = {
      getDataRange() {
        return {
          getValues() {
            calls.reads[name] = (calls.reads[name] || 0) + 1;
            return [['header'], ...(data[name] || [])];
          },
        };
      },
    };
  }
  function reportSheet(report) {
    return {
      getLastRow() {
        return report.reduce((last, row, index) => row.some(value => value !== '') ? index + 1 : last, 0);
      },
      getMaxRows() { return options.maxRows || 100; },
      getMaxColumns() { return options.maxColumns || 8; },
      getRange(row, column, height, width) {
        assert.ok(row >= 9 && column === 1);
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
            assert.equal(width, 8);
            for (let r = 0; r < height; r++) {
              report[row - 1 + r] ||= [];
              for (let c = 0; c < width; c++) report[row - 1 + r][c] = values[r][c];
            }
          },
        };
      },
    };
  }
  sheets.report_pq_adults = reportSheet(report);
  sheets.report_pg_underage = reportSheet(underageReport);
  if (options.missingSheet) delete sheets[options.missingSheet];

  class Clock extends Date {
    constructor(...args) { super(...(args.length ? args : [options.now || '2026-12-31T22:30:00Z'])); }
  }
  const sandbox = {
    Date: Clock,
    SpreadsheetApp: {},
    PropertiesService: { getScriptProperties: () => ({ getProperty: () => 'test' }) },
    Utilities: {
      formatDate(date, timezone, format) {
        assert.equal(timezone, 'Europe/Helsinki');
        const parts = new Intl.DateTimeFormat('en-CA', {
          timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit',
        }).formatToParts(date);
        const value = type => parts.find(part => part.type === type).value;
        if (format === 'yyyy') return value('year');
        if (format === 'd.M.yyyy') return `${Number(value('day'))}.${Number(value('month'))}.${value('year')}`;
        if (format === 'yyyy-MM-dd') return `${value('year')}-${value('month')}-${value('day')}`;
        if (format === 'HH:mm') {
          const timeParts = new Intl.DateTimeFormat('en-GB', {
            timeZone: timezone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
          }).formatToParts(date);
          const timeValue = type => timeParts.find(part => part.type === type).value;
          return `${timeValue('hour')}:${timeValue('minute')}`;
        }
        throw new Error(`unexpected format ${format}`);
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
  return { sandbox, report, underageReport, calls };
}

test('generates underage groups across activity types without changing the adult sheet', () => {
  const { sandbox, report, underageReport } = setup({
    trainee_registrations: [
      ['1', ' Ada ', ' Young ', 'underage', 12, 'basic', '', '2026-01-05', '', '', true],
      ['2', 'ada', 'young', 'underage', 12, 'basic', '', '2026-01-12', '', '', true],
      ['3', 'Bea', 'Young', 'underage', 11, 'free/sparring', '', '2026-01-17', '', '', true],
      ['4', 'Cam', 'Young', 'underage', 13, 'camp', 'cs1', '2026-06-01', '', '', true],
      ['5', 'Eve', 'Young', 'underage', 14, 'event', 'es1', '2026-04-10', '', '', true],
      ['6', 'Adult', 'Person', 'adult', '', 'basic', '', '2026-01-05', '', '', true],
      ['7', 'No', 'Show', 'underage', 10, 'basic', '', '2026-01-05', '', '', false],
      ['8', 'Prior', 'Year', 'underage', 10, 'basic', '', '2025-01-06', '', '', true],
    ],
    sessions_schedule: [
      ['s1', 'basic', 'peruskurssi', '2026-01-01', '2026-12-31', 0, '18:00', '19:00'],
      ['s2', 'free/sparring', 'vapaa/sparri', '2026-01-01', '2026-12-31', 6, '18:00', '19:00'],
    ],
    coach_registrations: [
      ['c1', 'Ada', 'Coach', 'basic', '2026-01-05', true],
      ['c2', 'Bea', 'Coach', 'basic', '2026-01-12', true],
    ],
    camps: [['c1', 'Camp', 'Camp alias', 'Camp instructor', '2026-06-01', '2026-06-03']],
    camp_schedules: [['cs1', 'c1', 'Camp session', '2026-06-01']],
    customer_events: [['e1', 'Event', 'Event alias', 'Event instructor', '2026-04-10', '2026-04-10', true]],
    customer_event_schedules: [['es1', 'e1', 'Event session', '', '2026-04-10', '', '', true]],
  }, { now: '2026-06-01T12:00:00Z' });
  const staticRows = underageReport.slice(0, 8).map(row => [...row]);
  const adultBefore = report.map(row => [...row]);
  const result = sandbox.buildUnderageTraineeAnnualParticipationReport();
  assert.deepEqual(JSON.parse(JSON.stringify(result)), {
    ok: true, data: { groups: 4, participations: 5, rowsWritten: 5 },
  });
  assert.deepEqual(underageReport.slice(0, 8), staticRows);
  assert.deepEqual(underageReport.slice(8, 13), [
    ['Camp alias', 'potkunyrkkeily', 1, '', 'Hiukanreitti 72, Oulu', '1.6.2026 - 3.6.2026', 1, 'Camp instructor', 'preserve'],
    ['Event alias', 'kuntopotkunyrkkeily', 1, '', 'Hiukanreitti 72, Oulu', '10.4.2026', 1, 'Event instructor', 'preserve too'],
    ['peruskurssi', 'potkunyrkkeily', 1, '', 'Hiukanreitti 72, Oulu', '1.1.2026 - 31.12.2026', 2, 'Ada Coach'],
    ['', '', '', '', '', '', '', 'Bea Coach'],
    ['vapaa/sparri', 'potkunyrkkeily', 1, '', 'Hiukanreitti 72, Oulu', '1.1.2026 - 31.12.2026', 1, ''],
  ]);
  assert.deepEqual(report, adultBefore);

  sandbox.buildUnderageTraineeAnnualParticipationReport(2024);
  assert.deepEqual(underageReport.slice(8, 13).map(row => row.slice(0, 8)), Array.from({ length: 5 }, () => Array(8).fill('')));
  assert.equal(underageReport[8][8], 'preserve');
  assert.deepEqual(report, adultBefore);
});

test('underage report preserves its prior data on unresolved registration and lock failure', () => {
  const failed = setup({
    trainee_registrations: [['1', 'A', 'Young', 'underage', 12, 'basic', '', '2026-01-05', '', '', true]],
  });
  assert.throws(() => failed.sandbox.buildUnderageTraineeAnnualParticipationReport(2026), /Cannot resolve/);
  assert.equal(failed.underageReport[8][0], 'underage stale');
  assert.equal(failed.report[8][0], 'stale');
  assert.equal(failed.calls.clears, 0);
  assert.equal(failed.calls.released, 1);
  const blocked = setup({}, { lockFailure: true });
  assert.deepEqual(JSON.parse(JSON.stringify(blocked.sandbox.buildUnderageTraineeAnnualParticipationReport(2026))), {
    ok: false, error: 'concurrent_request',
  });
  assert.equal(blocked.underageReport[8][0], 'underage stale');
  assert.equal(blocked.calls.clears, 0);
});

test('underage report uses Helsinki year and does not require the adult report sheet', () => {
  const { sandbox, underageReport } = setup({
    trainee_registrations: [
      ['1', 'A', 'Young', 'underage', 12, 'basic', '', '2027-01-04', '', '', true],
      ['2', 'B', 'Young', 'underage', 12, 'basic', '', '2026-01-05', '', '', true],
      ['3', 'C', 'Adult', 'adult', '', 'basic', '', '2027-01-04', '', '', true],
    ],
    sessions_schedule: [
      ['s1', 'basic', 'peruskurssi', '2026-01-01', '2027-12-31', 0, '18:00', '19:00'],
    ],
  }, { now: '2026-12-31T22:30:00Z', missingSheet: 'report_pq_adults' });
  sandbox.buildUnderageTraineeAnnualParticipationReport();
  assert.deepEqual(underageReport[8], [
    'peruskurssi', 'potkunyrkkeily', 1, '', 'Hiukanreitti 72, Oulu',
    '1.1.2027 - 31.12.2027', 1, '', 'preserve',
  ]);
});

test('adult report does not require the underage report sheet', () => {
  const { sandbox, report } = setup({
    trainee_registrations: [
      ['1', 'A', 'Adult', 'adult', '', 'basic', '', '2026-01-05', '', '', true],
    ],
    sessions_schedule: [
      ['s1', 'basic', 'peruskurssi', '2026-01-01', '2026-12-31', 0, '18:00', '19:00'],
    ],
  }, { missingSheet: 'report_pg_underage' });
  sandbox.buildTraineeAnnualParticipationReport(2026);
  assert.deepEqual(report[8], [
    'peruskurssi', 'potkunyrkkeily', 1, '', 'Hiukanreitti 72, Oulu',
    '1.1.2026 - 31.12.2026', 1, '',
  ]);
});

test('groups regular, camp and event participations with realized gates and coach continuation rows', () => {
  const { sandbox, report, calls } = setup({
    trainee_registrations: [
      ['1', ' Ada ', ' Smith ', 'adult', '', 'basic', '', '2026-01-05', '18:00', '19:00', true],
      ['2', 'ada', 'smith', 'adult', '', 'advanced', '', '2026-01-12', '18:00', '19:00', true],
      ['3', 'Bob', 'Jones', 'adult', '', 'basic', '', '2026-02-02', '18:00', '19:00', true],
      ['4', 'Carol', 'Camp', 'adult', '', 'camp', 'cs1', '2026-03-01', '10:00', '12:00', true],
      ['5', 'Carol', 'Camp', 'adult', '', 'camp', 'cs1', '2026-03-02', '10:00', '12:00', true],
      ['6', 'Eve', 'Event', 'adult', '', 'event', 'es1', '2026-04-10', '10:00', '12:00', true],
      ['6b', 'False', 'Event', 'adult', '', 'event', 'es2', '2026-05-10', '10:00', '12:00', true],
      ['7', 'No', 'Realized', 'adult', '', 'basic', '', '2026-01-05', '18:00', '19:00', false],
      ['8', 'Young', 'Person', 'underage', '', 'basic', '', '2026-01-05', '18:00', '19:00', true],
      ['9', 'Old', 'Person', 'adult', '', 'basic', '', '2025-12-31', '18:00', '19:00', true],
    ],
    sessions_schedule: [
      ['s1', 'basic', 'Peruskurssi A', '2026-01-01', '2026-06-30', '0', '18:00', '19:00', '', '', true],
      ['s2', 'advanced', 'Peruskurssi A', '2026-01-01', '2026-06-30', '0', '18:00', '19:00', '', '', true],
      ['s3', 'free/sparring', 'Vapaa/Sparri', '2026-01-01', '2026-12-31', '1', '18:00', '19:00', '', '', true],
    ],
    coach_registrations: [
      ['1', ' Ada ', ' Coach ', 'basic', '2026-01-05', true],
      ['2', 'ada', 'coach', 'advanced', '2026-01-12', true],
      ['3', 'Bea', 'Coach', 'basic', '2026-02-02', true],
      ['4', 'Old', 'Coach', 'basic', '2025-12-31', true],
      ['5', 'Unrealized', 'Coach', 'basic', '2026-01-05', false],
    ],
    camps: [['c1', 'Summer Camp', 'Kesaleiri', 'Matti Instructor', '2026-06-01', '2026-06-03']],
    camp_schedules: [['cs1', 'c1', 'Camp session', '2026-06-01']],
    customer_events: [
      ['e1', 'Open Event', 'Tapahtuma', 'Liisa Instructor', '2026-04-10', '2026-04-12', true],
      ['e2', 'Closed Event', 'Suljettu', 'No Instructor', '2026-05-10', '2026-05-12', false],
    ],
    customer_event_schedules: [
      ['es1', 'e1', 'Event session', '', '2026-04-10', '10:00', '12:00', true],
      ['es2', 'e2', 'Unrealized event', '', '2026-05-10', '10:00', '12:00', true],
    ],
  });

  const result = sandbox.buildTraineeAnnualParticipationReport(2026);
  assert.deepEqual(JSON.parse(JSON.stringify(result)), {
    ok: true, data: { groups: 3, participations: 6, rowsWritten: 4 },
  });
  assert.deepEqual(report.slice(8, 12), [
    ['Kesaleiri', 'potkunyrkkeily', 1, '', 'Hiukanreitti 72, Oulu', '1.6.2026 - 3.6.2026', 2, 'Matti Instructor'],
    ['Peruskurssi A', 'potkunyrkkeily', 2, '', 'Hiukanreitti 72, Oulu', '1.1.2026 - 31.12.2026', 3, 'Ada Coach'],
    ['', '', '', '', '', '', '', 'Bea Coach'],
    ['Tapahtuma', 'kuntopotkunyrkkeily', 1, '', 'Hiukanreitti 72, Oulu', '10.4.2026 - 12.4.2026', 1, 'Liisa Instructor'],
  ]);
  assert.equal(calls.clears, 1);
  assert.equal(calls.writes, 1);
  assert.equal(calls.released, 1);
});

test('combines free/sparring registrations on regular and other weekdays', () => {
  const { sandbox, report } = setup({
    trainee_registrations: [
      ['1', 'A', 'Trainee', 'adult', '', 'free/sparring', '', '2026-01-17', '', '', true],
      ['2', 'a', 'trainee', 'adult', '', 'free/sparring', '', '2026-01-18', '18:00', '19:00', true],
      ['3', 'B', 'Trainee', 'adult', '', 'FREE/SPARRING', '', '2026-01-20', '17:00', '18:00', true],
    ],
    sessions_schedule: [
      ['s1', 'free/sparring', 'vapaa/sparri', '2026-01-03', '2026-12-21', 6, '18:00', '19:00', '', '', true],
    ],
  });
  sandbox.buildTraineeAnnualParticipationReport(2026);
  assert.deepEqual(report[8], [
    'vapaa/sparri', 'potkunyrkkeily', 2, '', 'Hiukanreitti 72, Oulu',
    '1.1.2026 - 31.12.2026', 3, '',
  ]);
});

test('matches numeric Monday weekdays for other regular sessions', () => {
  const { sandbox, report } = setup({
    trainee_registrations: [
      ['1', 'A', 'Trainee', 'adult', '', 'fitness', '', '2026-01-05', '', '', true],
    ],
    sessions_schedule: [
      ['s1', 'fitness', 'kuntopotkis', '2026-01-01', '2026-12-31', 0, '18:00', '19:00', '', '', true],
    ],
  });
  sandbox.buildTraineeAnnualParticipationReport(2026);
  assert.deepEqual(report[8], [
    'kuntopotkis', 'kuntopotkunyrkkeily', 1, '', 'Hiukanreitti 72, Oulu',
    '1.1.2026 - 31.12.2026', 1, '',
  ]);
});

test('requires a date range for free/sparring and a weekday match for other sessions', () => {
  const cases = [
    { type: 'free/sparring', date: '2026-01-17', start: '2026-02-01', weekday: 6 },
    { type: 'fitness', date: '2026-01-17', start: '2026-01-01', weekday: 6 },
  ];
  for (const entry of cases) {
    const { sandbox, report, calls } = setup({
      trainee_registrations: [
        ['1', 'A', 'Trainee', 'adult', '', entry.type, '', entry.date, '', '', true],
      ],
      sessions_schedule: [
        ['s1', entry.type, 'Group', entry.start, '2026-12-31', entry.weekday, '18:00', '19:00'],
      ],
    });
    assert.throws(() => sandbox.buildTraineeAnnualParticipationReport(2026), /Cannot resolve regular trainee registration/);
    assert.equal(report[8][0], 'stale');
    assert.equal(calls.clears, 0);
  }
});

test('rejects ambiguous free/sparring aliases without clearing the report', () => {
  const { sandbox, report, calls } = setup({
    trainee_registrations: [
      ['1', 'A', 'Trainee', 'adult', '', 'free/sparring', '', '2026-01-17', '', '', true],
    ],
    sessions_schedule: [
      ['s1', 'free/sparring', 'First', '2026-01-01', '2026-12-31', 6, '18:00', '19:00'],
      ['s2', 'free/sparring', 'Second', '2026-01-01', '2026-12-31', 1, '18:00', '19:00'],
    ],
  });
  assert.throws(() => sandbox.buildTraineeAnnualParticipationReport(2026), /Ambiguous regular group/);
  assert.equal(report[8][0], 'stale');
  assert.equal(calls.clears, 0);
});

test('rejects missing, ambiguous and invalid joins before clearing the report', () => {
  const ambiguous = setup({
    trainee_registrations: [
      ['1', 'A', 'Person', 'adult', '', 'camp', 'same', '2026-01-05', '18:00', '19:00', true],
    ],
    camp_schedules: [['same', 'c1', 'Camp', '2026-01-05']],
    camps: [['c1', 'Camp', 'Camp alias', 'Instructor', '2026-01-05', '2026-01-05']],
    customer_event_schedules: [['same', 'e1', 'Event', '', '2026-01-05', '', '', true]],
  });
  assert.throws(() => ambiguous.sandbox.buildTraineeAnnualParticipationReport(2026), /ambiguous.*same/i);
  assert.equal(ambiguous.report[8][0], 'stale');
  assert.equal(ambiguous.calls.clears, 0);

  const missingId = setup({
    trainee_registrations: [
      ['1', 'A', 'Person', 'adult', '', 'camp', '', '2026-01-05', '18:00', '19:00', true],
    ],
  });
  assert.throws(() => missingId.sandbox.buildTraineeAnnualParticipationReport(2026), /missing.*schedule ID/i);
  assert.equal(missingId.calls.clears, 0);
});

test('uses Helsinki current year and clears stale A-H rows when no report rows exist', () => {
  const { sandbox, report, calls } = setup({
    trainee_registrations: [
      ['1', 'A', 'Person', 'adult', '', 'basic', '', '2027-01-01', '18:00', '19:00', true],
    ],
  }, { now: '2026-06-01T12:00:00Z' });
  const result = sandbox.buildTraineeAnnualParticipationReport();
  assert.equal(result.ok, true);
  assert.deepEqual(report[8], ['', '', '', '', '', '', '', '']);
  assert.deepEqual(report[9], ['', '', '', '', '', '', '', '']);
  assert.equal(calls.clears, 1);
  assert.equal(calls.writes, 0);
  assert.equal(calls.released, 1);
  assert.deepEqual(calls.logs, ['Trainee annual participation report: groups=0, participations=0, rowsWritten=0']);
});

test('validates capacity and lock contention without clearing or writing', () => {
  const capacity = setup({}, { maxRows: 8, maxColumns: 8 });
  assert.throws(() => capacity.sandbox.buildTraineeAnnualParticipationReport(2026), /capacity/i);
  assert.equal(capacity.calls.clears, 0);

  const blocked = setup({}, { lockFailure: true });
  assert.deepEqual(JSON.parse(JSON.stringify(blocked.sandbox.buildTraineeAnnualParticipationReport(2026))), {
    ok: false, error: 'concurrent_request',
  });
  assert.equal(blocked.calls.released, 0);
  assert.equal(blocked.calls.clears, 0);
});
