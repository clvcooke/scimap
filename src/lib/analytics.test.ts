import { describe, it, expect, vi, beforeEach } from 'vitest'
import posthog from 'posthog-js'
import { TRACKED_URL_PARAMS, buildGeographyEventProps, initAnalytics, repParty } from './analytics'

vi.mock('posthog-js', () => ({
  default: {
    init: vi.fn(),
    capture: vi.fn(),
    setPersonProperties: vi.fn(),
    opt_out_capturing: vi.fn(),
  },
}))

describe('FY27 scorecard attribution', () => {
  it.each([
    [{ GEOID: 1198 }, 'DC', '98', 'D'],
    [{ state: 'DC', CD119FP: '98' }, 'DC', '98', 'D'],
    [{ GEOID: '0200' }, 'AK', '00', 'R'],
    [{ GEOID: '0101' }, 'AL', '01', 'R'],
  ] as const)(
    'keeps the card ID and resolves the roster party for %o',
    (props, state, id, party) => {
      expect(buildGeographyEventProps(props, 'districts', 'fy27')).toMatchObject({
        state_code: state,
        district_id: id,
        rep_party: party,
      })
      expect(repParty(state, id)).toBe(party)
    },
  )

  it.each(['fy26', 'baseline', 'grants', 'idc'] as const)('preserves %s district IDs', (map) => {
    expect(buildGeographyEventProps({ GEOID: 1198 }, 'districts', map).district_id).toBe('00')
  })
})

describe('TRACKED_URL_PARAMS', () => {
  it('is a non-empty list of param names', () => {
    expect(TRACKED_URL_PARAMS.length).toBeGreaterThan(0)
    for (const name of TRACKED_URL_PARAMS) {
      expect(typeof name).toBe('string')
      expect(name.length).toBeGreaterThan(0)
    }
  })

  it('has no duplicate param names', () => {
    expect(new Set(TRACKED_URL_PARAMS).size).toBe(TRACKED_URL_PARAMS.length)
  })

  it('tracks prolific_PID and condition', () => {
    expect(TRACKED_URL_PARAMS).toContain('prolific_PID')
    expect(TRACKED_URL_PARAMS).toContain('condition')
  })
})

describe('initAnalytics — PostHog config', () => {
  /** Minimal fake router; we only assert on the posthog.init config here. */
  const fakeRouter = { subscribe: () => () => undefined }

  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('keeps interactive card previews out of both analytics services', () => {
    const subscribe = vi.fn()
    vi.stubEnv('MODE', 'card-preview')
    try {
      initAnalytics({ subscribe } as never)
      expect(posthog.init).not.toHaveBeenCalled()
      expect(posthog.setPersonProperties).not.toHaveBeenCalled()
      expect(subscribe).not.toHaveBeenCalled()
      expect(window.gtag).toBeUndefined()
      expect(document.querySelector('script[src*="googletagmanager.com"]')).toBeNull()
    } finally {
      vi.unstubAllEnvs()
    }
  })

  it('registers TRACKED_URL_PARAMS as custom_campaign_params so PostHog persists them as person properties', () => {
    initAnalytics(fakeRouter as never)

    expect(document.querySelector('script[src*="googletagmanager.com"]')).not.toBeNull()
    expect(Array.from(window.dataLayer?.[1] as ArrayLike<unknown>)).toEqual([
      'config',
      'G-CCM3BQY1WQ',
    ])
    const initCall = vi.mocked(posthog.init).mock.calls[0]
    expect(initCall).toBeDefined()
    const config = initCall![1] as { custom_campaign_params?: string[] }

    // Every tracked param must be handed to PostHog's campaign-param capture,
    // which is what writes them to the person profile ($set + $initial_/$set_once).
    for (const name of TRACKED_URL_PARAMS) {
      expect(config.custom_campaign_params).toContain(name)
    }
  })
})
