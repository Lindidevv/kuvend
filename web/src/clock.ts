// The real day, as a position between the four paintings: 0 morning, 1 afternoon, 2 evening, 3 night.
// Sunrise and sunset come from the date, so a December 17:00 is dusk and a June one is full afternoon.
// No location is asked for: a middle latitude, and the hemisphere read from the computer's time zone.

const LATITUDE = 42;
const SOUTH = /^(Australia|Antarctica)\/|^Pacific\/(Auckland|Fiji|Tahiti|Noumea|Tongatapu)|^Africa\/(Johannesburg|Harare|Maputo|Windhoek|Gaborone|Lusaka)|^Indian\/(Mauritius|Reunion|Antananarivo)|^America\/(Sao_Paulo|Argentina|Buenos_Aires|Santiago|Montevideo|Asuncion|La_Paz|Lima|Bahia)/;

function southern() {
  try {
    return SOUTH.test(Intl.DateTimeFormat().resolvedOptions().timeZone ?? "");
  } catch {
    return false;
  }
}

/** Local clock hours of sunrise, solar noon and sunset on this date. */
export function sunTimes(d: Date) {
  const day = (Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) - Date.UTC(d.getFullYear(), 0, 1)) / 86_400_000;
  const tilt = -23.44 * Math.cos((2 * Math.PI * (day + 10)) / 365.25) * (southern() ? -1 : 1);
  const rad = Math.PI / 180;
  const half = (Math.acos(-Math.tan(LATITUDE * rad) * Math.tan(tilt * rad)) / rad) / 15;
  // Summer time pushes the sun's noon an hour later on the clock.
  const standard = Math.max(new Date(d.getFullYear(), 0, 1).getTimezoneOffset(), new Date(d.getFullYear(), 6, 1).getTimezoneOffset());
  const noon = 12 + (standard - d.getTimezoneOffset()) / 60;
  return { rise: noon - half, noon, set: noon + half };
}

export function hourOf(d = new Date()): number {
  const { rise, noon, set } = sunTimes(d);
  // Dawn borrows the evening and golden paintings on its way to morning.
  const path: [number, number][] = [[0, 3], [rise - 1.6, 3], [rise - 0.5, 2], [rise + 0.4, 1], [rise + 1.6, 0], [noon - 1, 0], [noon + 2, 1], [set - 1, 1.2], [set + 0.2, 2], [set + 1.6, 3], [24, 3]];
  const h = d.getHours() + d.getMinutes() / 60;
  for (let i = 1; i < path.length; i++) {
    const [h0, p0] = path[i - 1];
    const [h1, p1] = path[i];
    if (h <= h1) return p0 + ((p1 - p0) * (h - h0)) / (h1 - h0);
  }
  return 3;
}

/** A painting picked by hand stays this long; after that the sky follows the clock again. */
export const holdUntil = (now: number) => now + 3 * 60 * 60_000;

export type Greeting = "morning" | "afternoon" | "evening" | "night";
export function greetingAt(d = new Date()): Greeting {
  const h = d.getHours();
  return h < 4 || h >= 22 ? "night" : h < 12 ? "morning" : h < 17 ? "afternoon" : "evening";
}
