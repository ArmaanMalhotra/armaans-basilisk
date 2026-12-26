// Places to pick from. Station positions are the public sites of commercial and university networks.
import stations from '../../../armaans_basilisk/stations.json' with { type: 'json' }
import type { GroundStation, Target } from '../types'
import { TARGET_ELEVATION_DEG, TARGET_SUN_DEG } from './defaults'
const st = (name: string, lat_deg: number, lon_deg: number, alt_m: number, min_elevation_deg: number): GroundStation => ({ name, lat_deg, lon_deg, alt_m, min_elevation_deg, g_over_t_dBK: null })
export const STATIONS: GroundStation[] = stations.map((g) => st(g.name, g.lat_deg, g.lon_deg, g.alt_m, g.min_elevation_deg))
const tg = (name: string, lat_deg: number, lon_deg: number): Target => ({ name, lat_deg, lon_deg, alt_m: 0, min_elevation_deg: TARGET_ELEVATION_DEG, min_sun_elevation_deg: TARGET_SUN_DEG })
export const TARGETS: Target[] = [
  tg('Chicago', 41.88, -87.63), tg('Los Angeles', 34.05, -118.24), tg('Mexico City', 19.43, -99.13), tg('Sao Paulo', -23.55, -46.63), tg('London', 51.51, -0.13), tg('Madrid', 40.42, -3.7),
  tg('Cairo', 30.04, 31.24), tg('Lagos', 6.52, 3.38), tg('Nairobi', -1.29, 36.82), tg('Dubai', 25.2, 55.27), tg('Delhi', 28.61, 77.21), tg('Jakarta', -6.2, 106.85), tg('Tokyo', 35.68, 139.77), tg('Sydney', -33.87, 151.21),
]
/** A new target with the usual limits. The radar and radio payloads do not need daylight. */
export const makeTarget = (name: string, lat: number, lon: number, needsSun: boolean): Target => ({ ...tg(name, lat, lon), min_sun_elevation_deg: needsSun ? TARGET_SUN_DEG : null })
export const makeStation = (name: string, lat: number, lon: number) => st(name, lat, lon, 0, 10)
