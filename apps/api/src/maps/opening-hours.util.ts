/**
 * Evaluates explicit OpenStreetMap `opening_hours` tags against a reference timestamp
 * in India Standard Time (UTC+5:30).
 *
 * Returns:
 * - `true` / `false` ONLY when the opening hours string is explicitly recognized and verified.
 * - `null` when missing or complex/ambiguous — never guesses open status.
 */
const DAY_INDEX_BY_OSM: Record<string, number> = {
  Su: 0,
  Mo: 1,
  Tu: 2,
  We: 3,
  Th: 4,
  Fr: 5,
  Sa: 6,
};

const IST_OFFSET_MINUTES = 5 * 60 + 30;

function toIstParts(now: Date): { dayOfWeek: number; minuteOfDay: number } {
  const istMs = now.getTime() + IST_OFFSET_MINUTES * 60 * 1000;
  const ist = new Date(istMs);
  return {
    dayOfWeek: ist.getUTCDay(),
    minuteOfDay: ist.getUTCHours() * 60 + ist.getUTCMinutes(),
  };
}

function parseTimeRange(
  rangeStr: string,
): { startMin: number; endMin: number } | null {
  const match = /^(\d{1,2}):(\d{2})\s*-\s*(\d{1,2}):(\d{2})$/.exec(
    rangeStr.trim(),
  );
  if (!match) return null;
  const startH = Number(match[1]);
  const startM = Number(match[2]);
  const endH = Number(match[3]);
  const endM = Number(match[4]);
  if (
    startH > 24 ||
    endH > 24 ||
    startM > 59 ||
    endM > 59 ||
    (startH === 24 && startM > 0) ||
    (endH === 24 && endM > 0)
  ) {
    return null;
  }
  return {
    startMin: startH * 60 + startM,
    endMin: endH * 60 + endM,
  };
}

function dayMatchesSpec(spec: string, dayOfWeek: number): boolean | null {
  const trimmed = spec.trim();
  if (!trimmed) return true;
  const segments = trimmed.split(',');
  let recognized = false;
  for (const seg of segments) {
    const part = seg.trim();
    const rangeMatch = /^([A-Z][a-z])-([A-Z][a-z])$/.exec(part);
    if (rangeMatch) {
      const start = DAY_INDEX_BY_OSM[rangeMatch[1]];
      const end = DAY_INDEX_BY_OSM[rangeMatch[2]];
      if (start === undefined || end === undefined) return null;
      recognized = true;
      if (start <= end) {
        if (dayOfWeek >= start && dayOfWeek <= end) return true;
      } else {
        if (dayOfWeek >= start || dayOfWeek <= end) return true;
      }
      continue;
    }
    const singleDay = DAY_INDEX_BY_OSM[part];
    if (singleDay !== undefined) {
      recognized = true;
      if (dayOfWeek === singleDay) return true;
      continue;
    }
    return null;
  }
  return recognized ? false : null;
}

export function evaluateOpeningHours(
  rawOpeningHours: string | null | undefined,
  now: Date = new Date(),
): boolean | null {
  if (!rawOpeningHours) return null;
  const trimmed = rawOpeningHours.trim();
  if (!trimmed) return null;

  if (trimmed === '24/7' || trimmed.toLowerCase() === '24 hours') {
    return true;
  }

  const { dayOfWeek, minuteOfDay } = toIstParts(now);

  // Supports simple single/comma rules like "Mo-Sa 09:00-22:00" or "08:00-23:00"
  const rules = trimmed.split(';').map((r) => r.trim()).filter(Boolean);
  let sawAnyRecognized = false;

  for (const rule of rules) {
    if (rule.toLowerCase().includes('off') || rule.toLowerCase().includes('closed')) {
      return null;
    }

    const withDaysMatch = /^([A-Za-z,-]+)\s+(\d{1,2}:\d{2}\s*-\s*\d{1,2}:\d{2})$/.exec(
      rule,
    );
    if (withDaysMatch) {
      const dayMatch = dayMatchesSpec(withDaysMatch[1], dayOfWeek);
      const timeRange = parseTimeRange(withDaysMatch[2]);
      if (dayMatch === null || !timeRange) return null;
      sawAnyRecognized = true;
      if (!dayMatch) continue;
      if (isMinuteWithinRange(minuteOfDay, timeRange.startMin, timeRange.endMin)) {
        return true;
      }
      continue;
    }

    const timeOnly = parseTimeRange(rule);
    if (timeOnly) {
      sawAnyRecognized = true;
      if (isMinuteWithinRange(minuteOfDay, timeOnly.startMin, timeOnly.endMin)) {
        return true;
      }
      continue;
    }

    return null;
  }

  return sawAnyRecognized ? false : null;
}

function isMinuteWithinRange(
  minute: number,
  startMin: number,
  endMin: number,
): boolean {
  if (startMin === endMin) return true;
  if (startMin < endMin) {
    return minute >= startMin && minute < endMin;
  }
  // Overnight window e.g. 20:00-04:00
  return minute >= startMin || minute < endMin;
}
