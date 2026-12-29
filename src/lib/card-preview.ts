import type { MVTLayer } from '@deck.gl/geo-layers'
import type { MapProps } from 'react-map-gl/maplibre'
import { useEffect, useState } from 'react'
import states from '@/data/table_fy27_states.json'
import districts from '@/data/table_fy27_districts.json'
import { checkTile, type Polygons, TileConflict } from './card-preview-tile'

export const cardPreview = import.meta.env.MODE === 'card-preview'

export function useCardDownload(url: string) {
  const [available, setAvailable] = useState('')
  useEffect(() => {
    if (!cardPreview || !url.startsWith('/')) return
    const controller = new AbortController()
    void fetch(url, { method: 'HEAD', cache: 'no-store', signal: controller.signal })
      .then((response) => {
        if (response.ok && response.headers.get('content-type')?.startsWith('image/png')) {
          setAvailable(url)
        }
      })
      .catch(() => {
        // An aborted or failed probe leaves the download unavailable.
      })
    return () => controller.abort()
  }, [url])
  return !cardPreview || !url.startsWith('/') || available === url
}

export const previewMapEvents: MapProps = cardPreview
  ? {
      onIdle: (event) => {
        event.target.getCanvas().dataset.mapReady = 'true'
      },
      onError: (event) => {
        event.target.getCanvas().dataset.mapError = String(event.error)
      },
    }
  : {}

export function previewTileEvents(
  template: string,
): Partial<Pick<MVTLayer['props'], 'onViewportLoad'>> {
  if (!cardPreview || !template.includes('_budget27_')) return {}
  return {
    // Deck drops the tile argument from onTileError, but keeps failed tiles with null content.
    onViewportLoad: (tiles) => {
      const card = document.querySelector<HTMLElement>('[data-scorecard]')
      if (!card) return
      const failures = JSON.parse(card.dataset.tileErrors ?? '{}') as Record<string, string>
      for (const tile of tiles) {
        if (tile.content != null) continue
        const { z, x, y } = tile.index
        const url = template
          .replace('{z}', String(z))
          .replace('{x}', String(x))
          .replace('{y}', String(y))
        failures[url] = 'tile load or decode failed'
      }
      card.dataset.tileErrors = JSON.stringify(failures)
    },
  }
}

// A basemap can be idle while Deck is still decoding the impact tiles.
export function markLayers(container: HTMLElement | null, layers: MVTLayer[]) {
  if (!container) return
  const card = container.closest<HTMLElement>('[data-scorecard]')
  const attribution: [string, string | number][] = []
  let geography = ''
  try {
    let ready = true
    for (const layer of layers) {
      const state = layer.props.uniqueIdProperty === 'state'
      const target = state ? card?.dataset.state : card?.dataset.geoid
      if (!target) {
        ready = false
        continue
      }
      const expected = state
        ? states.find((row) => row.id === target)
        : districts.find((row) => Number(row.id) === Number(target))
      if (!expected) throw new Error(`Missing FY27 map row: ${target}`)
      geography = state ? target : expected.name
      let found = false
      for (const tile of layer.state.tileset?.selectedTiles ?? []) {
        const polygons: Polygons | undefined = tile.content?.polygons
        if (
          polygons &&
          checkTile(polygons, state ? 'state' : 'GEOID', target, expected, attribution)
        ) {
          found = true
        }
      }
      if (!layer.isLoaded || !found) ready = false
    }
    container.dataset.layersReady = String(ready)
  } catch (error) {
    container.dataset.layersReady = 'false'
    if (error instanceof TileConflict) container.dataset.tileConflict = geography
    container.dataset.mapError = String(error)
  } finally {
    container.dataset.tileAttribution = JSON.stringify(attribution)
  }
}
