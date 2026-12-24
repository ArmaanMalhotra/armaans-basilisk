// About how long until air drag brings a satellite down. Same drag law as armaans_basilisk/lifetime.py, at average solar activity.
import type { Scenario } from '../types'

/** [altitude km, density kg/m³], NRLMSIS 2.1 global mean, F10.7 = 140. Copied from lifetime.py. */
const AIR = [[120.0,1.6912e-08],[130.0,6.0603e-09],[140.0,2.9217e-09],[150.0,1.6461e-09],[160.0,1.0185e-09],[170.0,6.7077e-10],[180.0,4.6179e-10],[190.0,3.2854e-10],[200.0,2.397e-10],[220.0,1.3496e-10],[240.0,8.0252e-11],[260.0,4.967e-11],[280.0,3.1709e-11],[300.0,2.0751e-11],[320.0,1.3859e-11],[340.0,9.4143e-12],[360.0,6.4865e-12],[380.0,4.5236e-12],[400.0,3.1877e-12],[420.0,2.2669e-12],[440.0,1.6251e-12],[460.0,1.1735e-12],[480.0,8.5317e-13],[500.0,6.2421e-13],[520.0,4.5948e-13],[540.0,3.4027e-13],[560.0,2.535e-13],[580.0,1.9003e-13],[600.0,1.4337e-13],[620.0,1.0889e-13],[640.0,8.3304e-14],[660.0,6.4216e-14],[680.0,4.9909e-14],[700.0,3.913e-14],[720.0,3.0967e-14],[740.0,2.4749e-14],[760.0,1.9985e-14],[780.0,1.6312e-14],[800.0,1.346e-14],[820.0,1.1229e-14],[840.0,9.4708e-15],[860.0,8.0731e-15],[880.0,6.9521e-15],[900.0,6.0448e-15],[920.0,5.3034e-15],[940.0,4.6915e-15],[960.0,4.1816e-15],[980.0,3.7524e-15],[1000.0,3.3876e-15]]
const RE = 6378137, MU = 3.986004418e14
function density(h: number): number {
  if (h >= 1000) return AIR[AIR.length - 1][1]
  const i = Math.max(1, AIR.findIndex((r) => r[0] >= h)), [a, x] = AIR[i - 1], [b, y] = AIR[i], k = (h - a) / (b - a)
  return Math.exp(Math.log(x) * (1 - k) + Math.log(y) * k)
}
/** Hours, or null if it stays up for more than 25 years or the orbit is not a simple circle. */
export function hoursToFall(s: Scenario): number | null {
  const o = s.orbit
  if (o.type !== 'sun_synchronous' && !(o.type === 'keplerian' && o.eccentricity < 0.002 && o.altitude_km)) return null
  let h = o.altitude_km!, t = 0
  const b = s.spacecraft.mass_kg / (s.environment.drag_coefficient * s.environment.drag_area_m2)
  while (h > 120) {
    const rate = density(h) * Math.sqrt(MU * (RE + h * 1000)) / b / 1000  // km lost per second
    const dt = Math.min(1, h * 0.01) / rate
    t += dt; h -= rate * dt
    if (t > 25 * 3.156e7) return null
  }
  return t / 3600
}
