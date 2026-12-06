# GAS Backend

- `clasp push` to sync local → Apps Script; `clasp pull` for reverse.
- Version & deploy as a **web app**; copy the `/exec` URL for the frontend.

## Script Properties (Apps Script → Project Settings)
- `SHEET_ID`: target spreadsheet id
- `COACH_PASSWORD`: coach password for `coachLogin` password mode
- `ADMIN_PASSWORD`: admin password for `adminLogin`

## Public camp registration

`POST resolveCamp` resolves `{ camp }`; `POST registerTraineeBatchForCamp`
accepts the camp ID, selected schedule IDs and trainee identity. The backend
validates camp membership and date eligibility again under a script lock and
writes one `trainee_registrations` row per selected session in one batch.
See `wire-react-to-gas` for the full contract. No separate enrollment sheet
or record is used.

## Coach annual activity report

`buildCoachAnnualActivityReport(year)` regenerates columns A–D of
`report_coaches_list` from row 6 onward; rows 1–5 and other columns are
preserved. Pass a calendar year as a number, or omit it to use the current
Europe/Helsinki year. There is no UI or route integration. A caller can invoke
the function with an explicit argument; running it directly from the Apps
Script editor without arguments uses the default year.

Solid borders separate the report columns and each coach's group of rows.
Regeneration removes stale report borders below shorter results.

The report includes coaches registered during the year and counts in-year
registration and customer event schedule rows at 1.5 hours each. Matching
schedule aliases use the registration date; event aliases require an in-year
event schedule. Invalid relevant dates fail before clearing. If writing or
border formatting fails, fix the cause and rerun; the previous report is not
automatically restored.
