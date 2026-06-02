export const normalizeDate = (rawDate: string): string => {
  const [datePart] = rawDate.split(',')
  if (!datePart) return '-'
  const [day, month, year] = datePart.trim().split('/')
  if (!day || !month || !year) return datePart.trim()
  return `${year}-${month.padStart(2, '0')}-${day.padStart(2, '0')}`
}
