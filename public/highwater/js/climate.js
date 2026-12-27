// Climate by latitude. Kept apart from both the ground and the weather, because each needs it.
import { clamp } from './util.js';
/** Degrees warmer or colder than the first valley, which lies at 45. Follows the sea-level means of the real globe. */
export const leanOf = lat => 14.58 - 0.0072 * lat * lat;
/** Half the swing between midsummer and midwinter: almost none at the equator, great toward the poles. */
export const swingOf = lat => clamp((13 * Math.abs(lat)) / 45, 1.6, 19);
/** Days by which the seasons run ahead: south of the equator they are the other way round. */
export const flipOf = lat => (lat < 0 ? 12 : 0);
/** Half the span of daylight, as a part of a day. Midsummer is day 8 of 24. */
export const halfDay = (t, lat = 45) => 0.29 + 0.05 * clamp(lat / 45, -1.7, 1.7) * Math.cos(((t - 8) / 24) * Math.PI * 2);
