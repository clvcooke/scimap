export interface Polygons {
  featureIds: { value: ArrayLike<number> }
  numericProps: Partial<Record<string, { value: ArrayLike<number> }>>
  properties: Record<string, string | number>[]
}

export class TileConflict extends Error {}

export function checkTile(
  polygons: Polygons,
  field: 'state' | 'GEOID',
  target: string,
  expected: Record<string, unknown>,
  attribution: [string, string | number][],
) {
  const ids = polygons.featureIds.value
  let found = false
  for (let i = 0; i < ids.length; i++) {
    if (i && ids[i] === ids[i - 1]) continue
    const row = polygons.properties[ids[i]]
    const value = (key: string) => polygons.numericProps[key]?.value[i] ?? row?.[key]
    if (field === 'state' ? value(field) !== target : Number(value(field)) !== Number(target))
      continue
    found = true
    if (field === 'GEOID') {
      for (const [column, name] of [
        ['rep_name', 'name'],
        ['pol_party', 'party'],
      ] as const) {
        const actual = value(column)
        if (actual !== undefined) attribution.push([name, actual])
      }
    }
    if (Number(value('no_data')) === 1) throw new TileConflict(`${target}: no_data`)
    for (const agency of ['NIH', 'NSF', 'total']) {
      for (const [metric, column, tolerance] of [
        ['econ', 'econ_loss', 0.01],
        ['jobs', 'jobs_lost', 0.0001],
      ] as const) {
        const key = `${metric}_budg_${agency}_cuts`
        const actual = value(key)
        const reference = expected[`${agency.toLowerCase()}_${column}`]
        const float32 = polygons.numericProps[key]?.value instanceof Float32Array
        if (typeof reference !== 'number' || !Number.isFinite(reference)) {
          throw new Error(`${target}: invalid table value for ${key}`)
        }
        const min = float32 ? Math.fround(reference - tolerance / 2) : reference - tolerance
        const max = float32 ? Math.fround(reference + tolerance / 2) : reference + tolerance
        if (
          typeof actual !== 'number' ||
          !Number.isFinite(actual) ||
          actual < min ||
          actual > max
        ) {
          throw new TileConflict(`${target} ${key}: tile ${actual} vs table ${reference}`)
        }
      }
    }
  }
  return found
}
