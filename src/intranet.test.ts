import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { probeIntranetUrl } from './intranet'

const url = 'https://nas.example.ts.net/docs?tab=home'
const fetchMock = vi.fn<typeof fetch>()
let image: HTMLImageElement | undefined

describe('intranet reachability', () => {
  beforeEach(() => {
    fetchMock.mockReset()
    image = undefined
    vi.stubGlobal('fetch', fetchMock)
    vi.stubGlobal('location', new URL('https://bookmarks.example'))
    vi.stubGlobal('Image', class {
      constructor() { image = this as unknown as HTMLImageElement }
      removeAttribute = vi.fn()
    })
  })
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.useRealTimers()
  })

  it.each([
    [200, url, true],
    [200, 'https://nas.example.ts.net/login', true],
    [200, 'https://portal.example/login', false],
    [502, url, false],
    [0, '', false], // Opaque response
  ] as const)('checks status %i and final URL %s', async (status, finalUrl, reachable) => {
    fetchMock.mockResolvedValue({ ok: status === 200, status, url: finalUrl } as Response)
    expect(await probeIntranetUrl(url)).toBe(reachable)
    expect(fetchMock).toHaveBeenCalledWith(url, expect.objectContaining({ mode: 'cors', cache: 'no-store' }))
    expect(image).toBeUndefined()
  })

  it.each(['load', 'error'] as const)('checks the icon after a cross-origin fetch fails (%s)', async (event) => {
    fetchMock.mockRejectedValue(new TypeError('Failed to fetch'))
    const result = probeIntranetUrl(url)
    await vi.waitFor(() => expect(image).toBeDefined())
    expect(image!.src).toMatch(/^https:\/\/nas\.example\.ts\.net\/favicon\.ico\?/)
    if (event === 'load') image!.onload!(new Event('load'))
    else image!.onerror!(new Event('error'))
    expect(await result).toBe(event === 'load')
  })

  it('bounds the icon fallback by the original timeout', async () => {
    vi.useFakeTimers()
    fetchMock.mockRejectedValue(new TypeError('Failed to fetch'))
    const result = probeIntranetUrl(url, undefined, 100)
    await vi.advanceTimersByTimeAsync(100)
    expect(await result).toBe(false)
    expect(image?.removeAttribute).toHaveBeenCalledWith('src')
  })

  it('skips probes that were already cancelled', async () => {
    expect(await probeIntranetUrl(url, AbortSignal.abort())).toBe(false)
    expect(fetchMock).not.toHaveBeenCalled()
    expect(image).toBeUndefined()
  })
})
