import { createMemoryHistory, createRouter } from '@tanstack/react-router'
import { expect, it, vi } from 'vitest'
import { routeTree } from '@/routeTree.gen'

const flags = vi.hoisted(() => ({ enabled: false }))
vi.mock('./map-archive', async (load) => ({
  ...(await load<typeof import('./map-archive')>()),
  get archiveReady() {
    return flags.enabled
  },
}))

it.each([
  [false, 'grants', 404],
  [true, 'unknown', 404],
  [true, 'constructor', 404],
  [true, 'grants', 200],
  [true, 'baseline', 200],
  [true, 'fy27', 200],
  [true, 'fy26', 200],
  [true, 'idc', 200],
] as const)('direct archive entry: enabled=%s map=%s returns %i', async (enabled, map, status) => {
  flags.enabled = enabled
  const path = `/insights/archive/2026/${map}`
  const router = createRouter({
    routeTree,
    history: createMemoryHistory({
      initialEntries: [`${path}?lat=39&lng=-77&zoom=8&release=test-b`],
    }),
  })
  await router.load()
  expect(router.state.statusCode).toBe(status)
  expect(router.state.location.pathname).toBe(path)
  if (status === 200) expect(router.state.matches.at(-1)?.loaderData).toBe(map)
})
