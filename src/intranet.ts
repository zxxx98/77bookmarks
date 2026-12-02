// A decodable image lets a site without CORS support prove more than an opaque HTTP response.
function probeFavicon(target: URL, signal: AbortSignal): Promise<boolean> {
  if (signal.aborted) return Promise.resolve(false)
  return new Promise((resolve) => {
    const image = new Image()
    const icon = new URL('/favicon.ico', target)
    icon.searchParams.set('_probe', String(Date.now()))
    const finish = (reachable: boolean) => {
      image.onload = image.onerror = null
      signal.removeEventListener('abort', onAbort)
      image.removeAttribute('src')
      resolve(reachable)
    }
    const onAbort = () => finish(false)
    signal.addEventListener('abort', onAbort, { once: true })
    image.onload = () => finish(true)
    image.onerror = () => finish(false)
    image.referrerPolicy = 'no-referrer'
    image.src = icon.href
  })
}

export async function probeIntranetUrl(url: string, outerSignal?: AbortSignal, timeoutMs = 2500): Promise<boolean> {
  const controller = new AbortController()
  const signal = outerSignal ? AbortSignal.any([controller.signal, outerSignal]) : controller.signal
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    const target = new URL(url)
    if (signal.aborted || !['http:', 'https:'].includes(target.protocol)) return false
    let response: Response
    try {
      response = await fetch(target.href, {
        mode: 'cors',
        cache: 'no-store',
        credentials: 'omit',
        referrerPolicy: 'no-referrer',
        signal,
      })
    } catch {
      if (target.origin === location.origin) return false
      return await probeFavicon(target, signal)
    }
    return response.ok && new URL(response.url).origin === target.origin
  } catch {
    return false
  } finally {
    clearTimeout(timer)
    controller.abort()
  }
}
