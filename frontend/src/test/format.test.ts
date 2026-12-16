import { fmtDuration, fmtPct, humanize, initials, toDate } from '../lib/format'

test('naive backend timestamps are read as UTC', () => {
  expect(toDate('2026-01-02T03:04:05')?.toISOString()).toBe('2026-01-02T03:04:05.000Z')
  expect(toDate('2026-01-02T03:04:05+00:00')?.toISOString()).toBe('2026-01-02T03:04:05.000Z')
  expect(toDate('nonsense')).toBeNull()
  expect(toDate(null)).toBeNull()
})

test('formatters', () => {
  expect(fmtPct(12.345)).toBe('+12.3%')
  expect(fmtPct(-3)).toBe('-3.0%')
  expect(fmtPct(null)).toBe('—')
  expect(fmtDuration(42)).toBe('42 s')
  expect(fmtDuration(125)).toBe('2 min 5 s')
  expect(fmtDuration(3720)).toBe('1 h 2 min')
  expect(humanize('memory_pressure')).toBe('Memory pressure')
  expect(initials('Ada Lovelace')).toBe('AL')
  expect(initials('x_42')).toBe('X')
})
