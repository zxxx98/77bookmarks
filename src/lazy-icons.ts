import { useQueryClient } from '@tanstack/react-query'
import { useCallback, useState } from 'react'
import { api } from './api'
import { updateIconCache } from './board-cache'
import { privateSpace } from './private/session'
import { iconChange } from './storage/changes'
import { ICON_BATCH_SIZE } from './storage/messages'

/** Collect reads from the same viewport update into bounded, ordered messages. */
export function createIconReader(read: typeof api.icons) {
  type Request = { resolve: (value: string | null) => void; reject: (error: unknown) => void }
  const pending = new Map<number, Request[]>()
  async function flush() {
    const entries = [...pending]
    pending.clear()
    for (let start = 0; start < entries.length; start += ICON_BATCH_SIZE) {
      const batch = entries.slice(start, start + ICON_BATCH_SIZE)
      try {
        const data = privateSpace.active() ? [] : await read(batch.map(([id]) => id))
        batch.forEach(([, requests], index) => requests.forEach(({ resolve }) => resolve(data[index] ?? null)))
      } catch (error) {
        for (const [, requests] of batch) for (const { reject } of requests) reject(error)
      }
    }
  }
  return (id: number) => new Promise<string | null>((resolve, reject) => {
    if (!pending.size) queueMicrotask(flush)
    const requests = pending.get(id) ?? []
    requests.push({ resolve, reject })
    pending.set(id, requests)
  })
}

const readIcon = createIconReader(api.icons)
const nearby = new Map<Element, () => void>()
let observer: IntersectionObserver | undefined
function observe(element: Element, load: () => void) {
  if (typeof IntersectionObserver === 'undefined') {
    load()
    return
  }
  observer ??= new IntersectionObserver((entries) => {
    for (const entry of entries) {
      if (!entry.isIntersecting) continue
      const start = nearby.get(entry.target)
      nearby.delete(entry.target)
      observer!.unobserve(entry.target)
      start?.()
    }
  }, { rootMargin: '300px' })
  nearby.set(element, load)
  observer.observe(element)
  return () => {
    nearby.delete(element)
    observer!.unobserve(element)
  }
}

// Share the two discovery slots across all visible groups, including after a desktop switch.
const queue = new Set<() => Promise<void>>()
let running = 0
function drain() {
  while (running < 2 && queue.size) {
    const job = queue.values().next().value!
    queue.delete(job)
    running++
    void job().finally(() => {
      setTimeout(() => { running--; drain() }, 150)
    })
  }
}

/** 0 discovers a missing icon, a positive version reads it, null does no work. */
export function useLazyIcon(id: number, version: number | null) {
  const client = useQueryClient()
  const [image, setImage] = useState<{ id: number; version: number; src: string }>()
  const ref = useCallback((element: HTMLSpanElement | null) => {
    if (!element || version === null || privateSpace.active()) return
    const generation = privateSpace.generation()
    let disposed = false
    const current = () => !disposed && generation === privateSpace.generation()
    const discover = async () => {
      if (!current()) return
      // Cache a miss for this tab so filtering the board doesn't keep retrying it.
      const result = await client.fetchQuery({
        queryKey: ['discover-icon', id],
        queryFn: () => api.discoverIcon(id).catch(() => null),
        staleTime: (query) => query.state.data === null ? Infinity : 0,
      }).catch(() => null)
      if (result && current()) updateIconCache(client, iconChange(id, result, true))
    }
    const stop = observe(element, () => {
      if (version === 0) {
        queue.add(discover)
        drain()
      } else {
        void client.fetchQuery({
          queryKey: ['icon', id, version],
          queryFn: () => readIcon(id),
          staleTime: Infinity,
        }).then((src) => {
          if (src && current()) setImage({ id, version, src })
        }, () => undefined)
      }
    })
    return () => {
      disposed = true
      stop?.()
      queue.delete(discover)
    }
  }, [client, id, version])
  return { ref, src: image?.id === id && image.version === version ? image.src : undefined }
}
