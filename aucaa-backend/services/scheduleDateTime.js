const parseLocalDateTime = (value) => {
  if (typeof value !== 'string') return null

  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(value)
  if (!match) return null

  const [, yearText, monthText, dayText, hourText, minuteText] = match
  const [year, month, day, hour, minute] = [yearText, monthText, dayText, hourText, minuteText].map(Number)
  if (year < 1000 || month < 1 || month > 12 || day < 1 || day > 31 || hour > 23 || minute > 59) return null

  const calendarDate = new Date(Date.UTC(year, month - 1, day, hour, minute))
  if (
    calendarDate.getUTCFullYear() !== year ||
    calendarDate.getUTCMonth() + 1 !== month ||
    calendarDate.getUTCDate() !== day
  ) return null

  const localDate = new Date(year, month - 1, day, hour, minute)
  if (
    localDate.getFullYear() !== year ||
    localDate.getMonth() + 1 !== month ||
    localDate.getDate() !== day ||
    localDate.getHours() !== hour ||
    localDate.getMinutes() !== minute
  ) return null

  return {
    date: localDate,
    mysqlValue: `${yearText}-${monthText}-${dayText} ${hourText}:${minuteText}:00`,
  }
}

module.exports = { parseLocalDateTime }
