/** What the sky over San Francisco looks like right now, wherever you are. */
export type Sky = "night" | "dawn" | "day" | "dusk";

const RADIANS = Math.PI / 180;
const [LAT, LNG] = [37.77, -122.42];

/** From the sun's height, good to about a degree. */
export function sky(now: Date): Sky {
  const yearDay = (now.getTime() - Date.UTC(now.getUTCFullYear(), 0, 0)) / 86_400_000;
  const tilt = -23.44 * Math.cos((360 / 365) * (yearDay + 10) * RADIANS) * RADIANS;
  const hour = (now.getTime() / 3_600_000) % 24;
  const turned = (((hour + LNG / 15 - 12 + 36) % 24) - 12) * 15; // degrees since noon
  const height = Math.asin(
    Math.sin(LAT * RADIANS) * Math.sin(tilt) + Math.cos(LAT * RADIANS) * Math.cos(tilt) * Math.cos(turned * RADIANS),
  ) / RADIANS;
  if (height < -7) return "night";
  if (height > 9) return "day";
  return turned < 0 ? "dawn" : "dusk";
}
