import { useState, useEffect } from 'react'
import { scaleLinear } from 'd3-scale'
import type { StyleSpecification } from 'maplibre-gl'
import { MVTLayer, _Tileset2D as Tileset2D } from '@deck.gl/geo-layers'
import { LUT_BLUES, LUT_OR_RD, LUT_MAGMA_INV, LUT_SIZE, FILL_ALPHA } from './color-lut'
import {
  type Legislature,
  getHouseRep,
  getSenatorsList,
  formatPoliticianName,
} from './legislature'
import { stateName, FIPS_TO_STATE } from './constants'

// ── Types ──────────────────────────────────────────────────────────

export type LossGeoLevel = 'counties' | 'districts' | 'states'

export type AgencyFilter = 'both' | 'nih' | 'nsf'

export const DEFAULT_AGENCY_FILTER: AgencyFilter = 'both'

// ── NSF Directorates ──────────────────────────────────────────────

export const NSF_DIRECTORATES = [
  { key: 'BIO', name: 'Biological Sciences' },
  { key: 'CSE', name: 'Computer & Information Science' },
  { key: 'EDU', name: 'STEM Education' },
  { key: 'ENG', name: 'Engineering' },
  { key: 'GEO', name: 'Geosciences' },
  { key: 'MPS', name: 'Math & Physical Sciences' },
  { key: 'OIA', name: 'Integrative Activities' },
  { key: 'OISE', name: 'International Science & Engineering' },
  { key: 'SBE', name: 'Social, Behavioral & Economic Sciences' },
  { key: 'TIP', name: 'Technology, Innovation & Partnerships' },
] as const

export interface MapGeoConfig {
  tileUrl: string
  maxZoom: number
  uniqueIdProperty: string
  label: string
  domain: [number, number]
  /** Optional alternate domain (e.g. per-capita). Used by baseline map. */
  altDomain?: [number, number]
}

export type TileProps = Record<string, number | string>

// ── No-data territories ────────────────────────────────────────────

/** Generators set this to 1 on a territory whose source has no row. The feature has no values. */
export const NO_DATA_PROPERTY = 'no_data'
export const NO_DATA_MESSAGE = 'Data not available for this territory'
/** Neutral gray, so a territory without data never reads as a $0 loss. */
export const NO_DATA_FILL: [number, number, number, number] = [189, 189, 189, FILL_ALPHA]

export function isNoData(props: Record<string, number | string | undefined>): boolean {
  return Number(props[NO_DATA_PROPERTY]) === 1
}

// ── Color scale ────────────────────────────────────────────────────

export function createLogColorScale(domain: [number, number]) {
  const lower = domain[0] > 1 ? Math.log(domain[0]) : 0
  const upper = Math.log(domain[1])
  return scaleLinear().domain([lower, upper]).range([0, 1]).clamp(true)
}

// ── Layer factories ────────────────────────────────────────────────

// Tileset2D keeps its previous tile index when maxZoom changes and the
// viewport does not. Choropleth geo levels share one layer id, and the
// baseline map shares `baseline-mvt`, so switching from counties (max zoom
// 9) to states (max zoom 7) kept requesting zoom 8 and the state tiles
// 404'd. Drop the cached viewport so the next update overzooms the last
// available level instead.
export class OverzoomTileset extends Tileset2D {
  private indexedMaxZoom: number | null | undefined = undefined

  override update(
    viewport: Parameters<Tileset2D['update']>[0],
    params?: Parameters<Tileset2D['update']>[1],
  ): number {
    const maxZoom = this.opts.maxZoom
    if (maxZoom !== this.indexedMaxZoom) {
      this.indexedMaxZoom = maxZoom
      ;(this as unknown as { _viewport: unknown })._viewport = null
    }
    return super.update(viewport, params)
  }
}

export function createChoroplethLayer(
  config: MapGeoConfig,
  colorScale: ReturnType<typeof createLogColorScale>,
  colorProperty: string,
  lut: Uint8Array,
  layerId = 'choropleth-mvt',
) {
  return new MVTLayer({
    id: layerId,
    data: [config.tileUrl],
    binary: true,
    pickable: true,
    autoHighlight: true,
    highlightColor: [0, 0, 0, 50],
    uniqueIdProperty: config.uniqueIdProperty,
    maxZoom: config.maxZoom,
    TilesetClass: OverzoomTileset,
    getLineColor: [255, 255, 255, FILL_ALPHA / 3],
    getLineWidth: 1,
    lineWidthMinPixels: 1,
    lineWidthUnits: 'pixels' as const,
    updateTriggers: { getFillColor: [colorScale, colorProperty] },
    getFillColor: (f: { properties: Record<string, number> }) => {
      if (isNoData(f.properties)) return NO_DATA_FILL
      const v = f.properties[colorProperty] ?? 0
      const idx =
        Math.round(colorScale(v > 0 ? Math.log(v) : 0) * (LUT_SIZE - 1)) * 4
      return [lut[idx], lut[idx + 1], lut[idx + 2], lut[idx + 3]]
    },
  })
}

const STATE_TILE =
  'https://data.scienceimpacts.org/tiles_states_budget26_v2/{z}/{x}/{y}.pbf'

export function createStateOutlineLayer(tileUrl: string = STATE_TILE) {
  return new MVTLayer({
    id: 'state-outline-mvt',
    data: [tileUrl],
    binary: true,
    getLineColor: [255, 255, 255, 200],
    lineWidthMinPixels: 2,
    pickable: false,
    maxZoom: 7,
    getFillColor: [0, 0, 0, 0],
  })
}

// ── Tooltip helpers ────────────────────────────────────────────────

/** Position a fixed-position tooltip near the cursor, flipping to stay in-viewport.
 *  `x`/`y` are container-relative (e.g. from deck.gl); `container` provides the viewport offset. */
export function positionTooltip(el: HTMLElement, x: number, y: number, container?: HTMLElement) {
  const gap = 12
  const offset = container?.getBoundingClientRect() ?? { left: 0, top: 0 }
  const vx = offset.left + x
  const vy = offset.top + y
  const rect = el.getBoundingClientRect()
  el.style.left = `${
    vx + gap + rect.width > window.innerWidth
      ? vx - gap - rect.width
      : vx + gap
  }px`
  el.style.top = `${
    vy + gap + rect.height > window.innerHeight
      ? vy - gap - rect.height
      : vy + gap
  }px`
}

/**
 * Derive the state code and congressional district keys used for legislator
 * lookups, falling back to parsing FIPS/GEOID when tiles don't carry explicit
 * `state_code` / `CD119FP` fields.
 */
export function getLegislatorKeys(props: TileProps): { stateCode: string; cdFp: string } {
  let stateAbbr = props.state != null ? String(props.state) : ''
  if (!stateAbbr && props.FIPS) {
    stateAbbr = FIPS_TO_STATE[String(props.FIPS).padStart(5, '0').slice(0, 2)] ?? ''
  }
  if (!stateAbbr && props.GEOID) {
    stateAbbr = FIPS_TO_STATE[String(props.GEOID).padStart(4, '0').slice(0, 2)] ?? ''
  }
  const stateCode = props.state_code != null ? String(props.state_code) : stateAbbr
  const rawCdFp = props.CD119FP != null
    ? String(props.CD119FP)
    : (props.GEOID ? String(props.GEOID).padStart(4, '0').slice(-2) : '')
  // GEOIDs ending in 98 are territory/DC delegate seats; legislators.json keys them as XX-00
  const cdFp = rawCdFp === '98' ? '00' : rawCdFp
  return { stateCode, cdFp }
}

export function getStateAbbr(props: TileProps): string {
  return props.state != null ? String(props.state) : getLegislatorKeys(props).stateCode
}

/**
 * Read the county display name from tile properties. Some tile schemas expose it
 * as `county` (terminations/grants); others merge it through from the source CSV
 * as `name` (FY27 budget).
 */
export function getCountyName(props: TileProps): string | undefined {
  const raw = props.county ?? props.name
  if (raw == null) return undefined
  const str = String(raw)
  return str && str !== 'NA' ? str : undefined
}

/**
 * Build the common location + politician header HTML for a tooltip.
 * Returns `{ locationLine, politicianHtml }`.
 */
export function buildTooltipHeader(
  props: TileProps,
  geoLevel: LossGeoLevel,
  members?: Legislature,
): { locationLine: string; politicianHtml: string } {
  const { stateCode, cdFp } = getLegislatorKeys(props)
  const stateAbbr = getStateAbbr(props)

  const county = geoLevel === 'counties' ? getCountyName(props) : undefined

  let locationLine = stateName(stateAbbr)
  if (county) locationLine = `${county}, ${stateAbbr}`
  if (geoLevel === 'districts' && props.GEOID) {
    const geoid = String(props.GEOID).padStart(4, '0')
    const num = geoid.slice(-2)
    if (num === '98' && stateAbbr !== 'DC') {
      locationLine = stateName(stateAbbr)
    } else {
      const distLabel = num === '00' ? 'At-Large' : num === '98' ? 'No District' : `District ${parseInt(num, 10)}`
      locationLine = `${stateAbbr} (${distLabel})`
    }
  }

  let html = ''
  if (geoLevel === 'districts' && stateCode && cdFp) {
    const rep = getHouseRep(`${stateCode}-${cdFp}`, members)
    if (rep) html += `<div>Rep: ${formatPoliticianName(rep.name, rep.party)}</div>`
  }
  if ((geoLevel === 'districts' || geoLevel === 'states') && stateCode) {
    html += getSenatorsList(stateCode, members)
      .map((s) => `<div>Sen: ${formatPoliticianName(s.name, s.party)}</div>`)
      .join('')
  }

  return { locationLine, politicianHtml: html }
}

/**
 * Tooltip for a no-data territory: its name and legislators, and no amounts.
 * ChoroplethMap passes its generic geo-level key; the header only branches on
 * 'counties' and 'districts', so any other key reads as a state.
 */
export function renderNoDataTooltip(props: TileProps, geoLevel: string, members?: Legislature): string {
  const { locationLine, politicianHtml } = buildTooltipHeader(props, geoLevel as LossGeoLevel, members)
  return (
    `<div class="font-semibold">${locationLine}</div>` +
    politicianHtml +
    `<div class="mt-1">${NO_DATA_MESSAGE}</div>`
  )
}

// ── Labels-only basemap style ─────────────────────────────────────
// Fetch the full Positron style once, strip everything except symbol
// (text/icon) layers, and set a transparent background so the labels
// render on top of the DeckGL choropleth without hiding it.

const POSITRON_URL =
  'https://basemaps.cartocdn.com/gl/positron-gl-style/style.json'

let _labelsStylePromise: Promise<StyleSpecification> | null = null

export function getLabelsStyle(): Promise<StyleSpecification> {
  _labelsStylePromise ??= fetch(POSITRON_URL)
      .then((r) => r.json())
      .then((style: StyleSpecification) => ({
        ...style,
        layers: style.layers
          .filter((l) => l.type === 'symbol')
          .map((l) => ({
            ...l,
            paint: {
              ...l.paint,
              'text-color': '#2c2c2c',
              'text-halo-color': 'rgba(255,255,255,0.85)',
              'text-halo-width': 2,
            },
          })),
      }))
  return _labelsStylePromise
}

export function useLabelsStyle() {
  const [style, setStyle] = useState<StyleSpecification | undefined>()
  useEffect(() => { void getLabelsStyle().then(setStyle) }, [])
  return style
}

// ── LUT re-exports (so consumers don't need to import color-lut directly) ──

export { LUT_BLUES, LUT_OR_RD, LUT_MAGMA_INV }
