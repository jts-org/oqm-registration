  const CONFIGS = [
    ["training_diary_advanced_adults", "adult", "advanced"],
    ["training_diary_advanced_underage", "underage", "advanced"],
    ["training_diary_basic_adults", "adult", "basic"],
    ["training_diary_basic_underage", "underage", "basic"],
    ["training_diary_free_sparring_adults", "adult", "free/sparring"],
    ["training_diary_free_sparring_underage", "underage", "free/sparring"],
    ["training_diary_fitness_adults", "adult", "fitness"],
    ["training_diary_fitness_underage", "underage", "fitness"],
    ["training_diary_camp_adults", "adult", "camp"],
    ["training_diary_camp_underage", "underage", "camp"]
  ];

const SheetsCache = {
  regData: null,

  loadRegistrationData() {
    if (this.regData) return this.regData;

    const reg = getSheetByName('trainee_registrations');
    const values = reg.getRange(2, 2, reg.getLastRow() - 1, 10).getValues();

    this.regData = values;
    return values;
  }
};

function clearAllTrainingDiaries() {
  CONFIGS.forEach(cfg => {
    try {
      const diary = getSheetByName(cfg[0]);
      diary.getRange("A10:ND200").clearContent();
    } catch (e) {
      Logger.log("ERROR clearing " + cfg[0] + ": " + e);
    }
  });  
}

function fillAllTrainingDiaries() {
  CONFIGS.forEach(cfg => {
    try {
      fillTrainingDiary(cfg[0], cfg[1], cfg[2]);
    } catch (e) {
      Logger.log("ERROR in " + cfg[0] + ": " + e);
    }
  });
}

function fillTrainingDiary(sheetName, ageGroup, sessionType) {
  const diary = getSheetByName(sheetName);

  // --- NOPEA CACHE-LUKU ---
  const regValues = SheetsCache.loadRegistrationData();
  // B = first, C = last, D = age_group, F = session_type, G = camp_id, H = date, K = realized

  const isCamp = sessionType === 'camp';

  // --- 2. SUODATUS ---
  const rows = regValues.filter(r => {
    const [first, last, age, , sessType, campId, date, , , realized] = r;

    if (!realized) return false;
    if (age !== ageGroup) return false;

    if (!isCamp) {
      return sessType === sessionType;
    }

    // CAMP: session_type must contain "-camp"
    return typeof sessType === 'string' && sessType.toLowerCase().includes('camp');
  });

  if (rows.length === 0) {
    Logger.log(`DEBUG: Ei rivejä sheetille ${sheetName} (age=${ageGroup}, session=${sessionType})`);    
    diary.getRange("A10:ND200").clearContent();
    return;
  }

  // --- 3. MUODOSTA HARRASTAJALISTA ---
  const names = [...new Set(rows.map(r => r[0] + " " + r[1]))].sort();
  Logger.log(`DEBUG: ${sheetName} — harrastajia: ${names.length}`);

  // --- 4. MUODOSTA TREENIKERRAT ---
  // Camp: jokainen sessio on oma treenikerta, vaikka päivämäärä sama
  let sessions = [];

  rows.forEach(r => {
    const sessType = r[4];
    const date = r[6];

    if (!date) return;

    if (isCamp) {
      sessions.push({
        date,
        key: date + " | " + sessType // erottaa saman päivän eri sessiot
      });
    } else {
      sessions.push({
        date,
        key: date.toISOString().slice(0, 10)
      });
    }
  });

  // Uniikit sessiot
  const uniqueSessions = [
    ...new Map(sessions.map(s => [s.key, s])).values()
  ].sort((a, b) => a.date - b.date);

  Logger.log(`DEBUG: ${sheetName} — treenikertoja: ${uniqueSessions.length}`);

  const sessionDates = uniqueSessions.map(s => s.date);

  // --- 5. TÄYTÄ PÄIVÄT JA KUUKAUDET (RIVIT 6 JA 7) ---
  const dayRow = [null, null, null];
  const monthRow = [null, null, null];

  sessionDates.forEach(d => {
    dayRow.push(d.getDate());
    monthRow.push(d.getMonth() + 1);
  });

  diary.getRange(6, 4, 1, dayRow.length - 3).setValues([dayRow.slice(3)]);
  diary.getRange(7, 4, 1, monthRow.length - 3).setValues([monthRow.slice(3)]);

  // --- 6. TÄYTÄ HARRASTAJIEN NIMET (A10:A) ---
  const nameStartRow = 10;
  const nameRange = diary.getRange(nameStartRow, 1, names.length, 1);
  nameRange.setValues(names.map(n => [n]));

  // --- 7. RAKENNA X-MERKINNÄT ---
  const matrix = names.map(() => Array(uniqueSessions.length).fill(""));

  rows.forEach(r => {
    const fullName = r[0] + " " + r[1];
    const date = r[6];
    const sessType = r[4];

    const nameIndex = names.indexOf(fullName);
    if (nameIndex === -1) return;

    const key = isCamp
      ? date + " | " + sessType
      : date.toISOString().slice(0, 10);

    const sessionIndex = uniqueSessions.findIndex(s => s.key === key);
    if (sessionIndex !== -1) {
      matrix[nameIndex][sessionIndex] = "X";
    }
  });

  // --- 8. KIRJOITA X-MERKINNÄT (D10:...) ---
  diary.getRange(nameStartRow, 4, matrix.length, matrix[0].length).setValues(matrix);

  // --- 9. C-SARAKKEEN LASKENTA (osallistumismäärä per harrastaja) ---
  const counts = matrix.map(row => {
    const c = row.filter(x => x === "X").length;
    return c > 0 ? c : "";
  });

  diary.getRange(nameStartRow, 3, counts.length, 1).setValues(counts.map(c => [c]));

  // --- 10. B4 ja B5 ---
  diary.getRange("B4").setValue(names.length);
  diary.getRange("B5").setValue(uniqueSessions.length);

  // --- 11. D8:ND8 (rastien kokonaismäärä per sarake) ---
  const colTotals = [];
  for (let col = 0; col < uniqueSessions.length; col++) {
    let total = 0;
    for (let row = 0; row < matrix.length; row++) {
      if (matrix[row][col] === "X") total++;
    }
    colTotals.push(total > 0 ? total : "");
  }

  diary.getRange(8, 4, 1, colTotals.length).setValues([colTotals]);
}

function debugTrainee(fullName) {
  const data = SheetsCache.loadRegistrationData();
  const matches = data.filter(r => (r[0] + " " + r[1]) === fullName);

  if (matches.length === 0) {
    Logger.log("Ei löytynyt trainee_registrations -välilehdeltä: " + fullName);
    return;
  }

  matches.forEach((r, i) => {
    Logger.log(
      `Match ${i+1}:
       first: ${r[0]}
       last: ${r[1]}
       age_group: ${r[2]}
       session_type: ${r[4]}
       camp_id: ${r[5]}
       date: ${r[6]}
       realized: ${r[9]}`
    );
  });
}

function debugSession(dateString, sessionType) {
  const data = SheetsCache.loadRegistrationData();
  const targetDate = new Date(dateString);

  const matches = data.filter(r => {
    const d = r[6];
    if (!d) return false;
    return d.getFullYear() === targetDate.getFullYear() &&
           d.getMonth() === targetDate.getMonth() &&
           d.getDate() === targetDate.getDate() &&
           r[4] === sessionType;
  });

  if (matches.length === 0) {
    Logger.log(`Ei treenikertoja päivälle ${dateString} session_type: ${sessionType}`);
    return;
  }

  Logger.log(`Löytyi ${matches.length} treenimerkintää:`);
  matches.forEach(r => {
    Logger.log(
      `${r[0]} ${r[1]} | age: ${r[2]} | camp_id: ${r[5]} | realized: ${r[9]}`
    );
  });
}

function buildCoachMonthlyReport() {
  const src = getSheetByName("coach_registrations");
  const dstName = "report_coach_monthly_sessions";
  let dst = getSheetByName(dstName);

  // Otsikot
  const header = ["coach_name"];
  for (let m = 1; m <= 12; m++) header.push(m);
  dst.getRange(1, 1, 1, 13).setValues([header]);

  // Lue data
  const lastRow = src.getLastRow();
  if (lastRow < 2) return;

  // Sarakkeet:
  // B = first_name
  // C = last_name
  // E = date
  // F = realized
  const values = src.getRange(2, 2, lastRow - 1, 5).getValues();

  // Map: coach -> [12 kuukauden array]
  const coachMap = {};

  values.forEach(row => {
    const [first, last, , date, realized] = row;

    if (!realized || !(date instanceof Date)) return;

    const coach = `${first} ${last}`;
    const month = date.getMonth(); // 0–11

    if (!coachMap[coach]) {
      coachMap[coach] = Array(12).fill(0);
    }

    coachMap[coach][month]++;
  });

  // Muodosta tulosrivit
  const output = [];
  Object.keys(coachMap).sort().forEach(coach => {
    const row = [coach, ...coachMap[coach]];
    output.push(row);
  });

  // Kirjoita data
  if (output.length > 0) {
    dst.getRange(2, 1, output.length, 13).setValues(output);
  }

  // --- Solujen väritys ---
  const dataRange = dst.getRange(2, 2, output.length, 12);
  const values2 = dataRange.getValues();
  const bg = [];

  for (let r = 0; r < values2.length; r++) {
    const rowBg = [];
    for (let c = 0; c < 12; c++) {
      if (values2[r][c] === 0) {
        values2[r][c] = ""; // näytä tyhjänä
        rowBg.push("#F4B084"); // oranssi
      } else {
        rowBg.push("#FFFFFF"); // valkoinen
      }
    }
    bg.push(rowBg);
  }

  dataRange.setValues(values2);
  dataRange.setBackgrounds(bg);
}

function coachAnnualReportDate_(value, sheet, row, column) {
  const tz = 'Europe/Helsinki';
  let date;
  if (typeof value === 'number' && Number.isFinite(value)) {
    const serialDate = new Date(Date.UTC(1899, 11, 30) + Math.floor(value) * 86400000);
    date = Number.isFinite(serialDate.getTime())
      ? `${serialDate.getUTCFullYear()}-${String(serialDate.getUTCMonth() + 1).padStart(2, '0')}-${String(serialDate.getUTCDate()).padStart(2, '0')}`
      : '';
  } else {
    const raw = typeof value === 'string' ? value.trim() : '';
    const isoDateTime = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,3})?)?(?:Z|[+-]\d{2}:\d{2})?$/i;
    const zoned = /^\d{4}-\d{2}-\d{2}T.*(?:Z|[+-]\d{2}:?\d{2})$/i.test(raw);
    if (/^\d{4}-\d{2}-\d{2}.+/.test(raw) &&
        (!isoDateTime.test(raw) || !Number.isFinite(new Date(raw).getTime()))) {
      date = '';
    } else if (zoned) {
      const localDate = new Date(raw);
      const originalDate = new Date(`${raw.slice(0, 10)}T00:00:00Z`);
      date = Number.isFinite(localDate.getTime()) && Number.isFinite(originalDate.getTime()) &&
        originalDate.toISOString().slice(0, 10) === raw.slice(0, 10)
        ? Utilities.formatDate(localDate, tz, 'yyyy-MM-dd') : '';
    } else {
      date = normalizeDateYmd_(value, tz);
    }
  }
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  if (match) {
    const year = Number(match[1]);
    const month = Number(match[2]);
    const day = Number(match[3]);
    const parsed = new Date(Date.UTC(year, month - 1, day));
    if (year >= 1000 && parsed.getUTCFullYear() === year &&
        parsed.getUTCMonth() === month - 1 && parsed.getUTCDate() === day) {
      return { year, time: parsed.getTime() };
    }
  }
  throw new Error(`Invalid date in ${sheet}, row ${row}, column ${column}`);
}

function buildCoachAnnualActivityReport(year) {
  const tz = 'Europe/Helsinki';
  const reportYear = year === undefined ? Number(Utilities.formatDate(new Date(), tz, 'yyyy')) : year;
  if (!Number.isInteger(reportYear) || reportYear < 1000 || reportYear > 9999) {
    throw new Error('Invalid report year');
  }

  const lock = LockService.getScriptLock();
  if (!lock.tryLock(5000)) return { ok: false, error: 'concurrent_request' };

  let counts;
  try {
    const names = ['coach_registrations', 'sessions_schedule', 'customer_events', 'customer_event_schedules'];
    const sheets = {};
    names.concat(['report_coaches_list']).forEach(name => {
      const sheet = getSheetByName(name);
      if (!sheet) throw new Error(`Sheet not found: ${name}`);
      sheets[name] = sheet;
    });
    const rows = {};
    names.forEach(name => { rows[name] = sheets[name].getDataRange().getValues().slice(1); });

    const coaches = new Map();
    const relevantTypes = new Set();
    rows.coach_registrations.forEach((row, index) => {
      const name = [row[1], row[2]].map(value => String(value || '').trim()).filter(Boolean).join(' ');
      if (!name) return;
      const date = coachAnnualReportDate_(row[4], 'coach_registrations', index + 2, 'E');
      if (date.year !== reportYear) return;
      const key = name.toLowerCase();
      if (!coaches.has(key)) coaches.set(key, { name, registrations: [], groups: new Set(), eventCount: 0 });
      const type = String(row[3] || '').trim().toLowerCase();
      coaches.get(key).registrations.push({ type, time: date.time });
      if (type) relevantTypes.add(type);
    });

    const schedulesByType = new Map();
    rows.sessions_schedule.forEach((row, index) => {
      const type = String(row[1] || '').trim().toLowerCase();
      if (!relevantTypes.has(type)) return;
      const start = coachAnnualReportDate_(row[3], 'sessions_schedule', index + 2, 'D');
      const end = coachAnnualReportDate_(row[4], 'sessions_schedule', index + 2, 'E');
      if (start.time > end.time) throw new Error(`Invalid date range in sessions_schedule, row ${index + 2}`);
      if (!schedulesByType.has(type)) schedulesByType.set(type, []);
      schedulesByType.get(type).push({ alias: String(row[2] || '').trim(), start: start.time, end: end.time });
    });
    coaches.forEach(coach => {
      coach.registrations.forEach(registration => {
        (schedulesByType.get(registration.type) || []).forEach(schedule => {
          if (schedule.alias && registration.time >= schedule.start && registration.time <= schedule.end) {
            coach.groups.add(schedule.alias);
          }
        });
      });
    });

    const events = new Map();
    rows.customer_events.forEach((row, index) => {
      const coach = coaches.get(String(row[3] || '').trim().toLowerCase());
      if (!coach) return;
      const id = String(row[0] || '').trim();
      if (!id) throw new Error(`Missing event id in customer_events, row ${index + 2}`);
      if (events.has(id)) throw new Error(`Duplicate event id in customer_events, row ${index + 2}`);
      events.set(id, { coach, alias: String(row[2] || '').trim() });
    });
    rows.customer_event_schedules.forEach((row, index) => {
      const event = events.get(String(row[1] || '').trim());
      if (!event) return;
      const date = coachAnnualReportDate_(row[4], 'customer_event_schedules', index + 2, 'E');
      if (date.year !== reportYear) return;
      event.coach.eventCount++;
      if (event.alias) event.coach.groups.add(event.alias);
    });

    const output = [];
    const blocks = [];
    let groupCount = 0;
    [...coaches.values()].sort((a, b) => a.name.localeCompare(b.name)).forEach(coach => {
      const groups = [...coach.groups].sort((a, b) => a.localeCompare(b));
      groupCount += groups.length;
      if (!groups.length) groups.push('');
      const startRow = output.length + 6;
      blocks.push(`A${startRow}:D${startRow + groups.length - 1}`);
      groups.forEach((group, index) => {
        output.push([index === 0 ? coach.name : '', group, '',
          index === 0 ? (coach.registrations.length + coach.eventCount) * 1.5 : '']);
      });
    });

    const report = sheets.report_coaches_list;
    if (report.getMaxColumns() < 4 || report.getMaxRows() < 5 + output.length) {
      throw new Error('Report sheet has insufficient capacity');
    }
    const existingRows = Math.max(0, report.getLastRow() - 5);
    if (existingRows) report.getRange(6, 1, existingRows, 4).clearContent();
    if (output.length) report.getRange(6, 1, output.length, 4).setValues(output);
    const formattedRows = Math.max(existingRows, output.length);
    if (formattedRows) {
      report.getRange(6, 1, formattedRows, 4).setBorder(null, false, false, false, false, false);
    }
    if (blocks.length) {
      report.getRangeList(blocks)
        .setBorder(null, true, true, true, true, false, '#000000', SpreadsheetApp.BorderStyle.SOLID);
    }
    counts = { coaches: coaches.size, groups: groupCount, generated: output.length, written: output.length };
  } finally {
    lock.releaseLock();
  }

  Logger.log(`Coach annual report: coaches=${counts.coaches}, groups=${counts.groups}, rows generated=${counts.generated}, rows written=${counts.written}`);
  return { ok: true, data: counts };
}
