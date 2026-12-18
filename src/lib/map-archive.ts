import { createContext } from 'react'
import type { Legislature } from './legislature'
import type { MapGeoConfig } from './map-shared'

export interface MapArchive {
  members: Legislature
  outline: string
  tiles: (level: string, config: MapGeoConfig) => MapGeoConfig
}

export const MapArchiveContext = createContext<MapArchive | null>(null)
