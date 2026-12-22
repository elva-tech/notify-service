/**
 * Previous calendar day bounds for daily reports (Asia/Kolkata default).
 */

function previousCalendarDateYmd(now = new Date(), timeZone = 'Asia/Kolkata') {
  const fmt = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  const today = fmt.format(now);
  const d = new Date(`${today}T12:00:00.000Z`);
  d.setUTCDate(d.getUTCDate() - 1);
  return fmt.format(d);
}

function zonedTimeToUtcMs(parts, timeZone) {
  const guess = new Date(Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute, 0));
  const dtf = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  });
  const partsMap = Object.fromEntries(dtf.formatToParts(guess).filter((p) => p.type !== 'literal').map((p) => [p.type, p.value]));
  const asUtc = Date.UTC(
    Number(partsMap.year),
    Number(partsMap.month) - 1,
    Number(partsMap.day),
    Number(partsMap.hour),
    Number(partsMap.minute),
    Number(partsMap.second),
  );
  return guess.getTime() - (asUtc - guess.getTime());
}

function previousCalendarDayBounds(reportDateYmd, timeZone = 'Asia/Kolkata') {
  const [y, m, d] = reportDateYmd.split('-').map(Number);
  const startMs = zonedTimeToUtcMs({ year: y, month: m, day: d, hour: 0, minute: 0 }, timeZone);
  const endMs = zonedTimeToUtcMs({ year: y, month: m, day: d + 1, hour: 0, minute: 0 }, timeZone);
  return {
    reportDate: reportDateYmd,
    timezone: timeZone,
    startUtc: new Date(startMs).toISOString(),
    endUtc: new Date(endMs).toISOString(),
    startMs,
    endMs,
  };
}

module.exports = {
  previousCalendarDateYmd,
  previousCalendarDayBounds,
};