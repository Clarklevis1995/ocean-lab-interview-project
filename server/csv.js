import { stringify } from 'csv-stringify/sync'

export function* chunks(db, { select, params, includeStatus }) {
  const columns = ['learner_name', 'course_title', 'serial_number', 'issue_date']
  if (includeStatus) columns.push('status')
  const rows = db.prepare(select).iterate(...params)
  let buffer = []
  let first = true
  for (const row of rows) {
    const values = [row.learnerName, row.courseTitle, row.serial, row.issuedDate]
    if (includeStatus) values.push(row.status)
    buffer.push(values)
    if (buffer.length === 1000) {
      yield stringify(first ? [columns, ...buffer] : buffer)
      first = false
      buffer = []
    }
  }
  if (first || buffer.length) yield stringify(first ? [columns, ...buffer] : buffer)
}
