// Small words the charts and pages share

// Monday first, as weeks are everywhere here
export const WEEKDAYS = [
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
  'Sunday'
]

export const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December'
]

// '07', and '00' for 24
export const hh = (hour: number) => String(hour % 24).padStart(2, '0')

// '1 day', '1,200 days'
export const count = (n: number, one: string, many = `${one}s`) =>
  `${n.toLocaleString('en-GB')} ${n === 1 ? one : many}`

export const entries = (n: number) => count(n, 'entry', 'entries')
