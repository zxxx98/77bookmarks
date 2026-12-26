import type { QueryClient } from '@tanstack/react-query'
import type { BoardPage, Site, UsageStats } from '../shared/types'
import type { IconChange } from './storage/changes'

/** Optimistic metadata changes must not make outdated desktop details fresh. */
export function updateBoardCache(client: QueryClient, update: (page: BoardPage) => BoardPage) {
  for (const query of client.getQueryCache().findAll({ queryKey: ['board'] })) {
    const { data, dataUpdatedAt, isInvalidated } = query.state
    if (!data) continue
    const next = update(data as BoardPage)
    if (next === data) continue
    client.setQueryData(query.queryKey, next, { updatedAt: dataUpdatedAt })
    if (isInvalidated) void client.invalidateQueries({ queryKey: query.queryKey, exact: true, refetchType: 'none' })
  }
}

/** Preserve all other card and group references, including on duplicate notifications. */
export function updateIconCache(client: QueryClient, change: IconChange) {
  const { id, iconUrl, iconVersion } = change
  function patch<T extends Pick<Site, 'id' | 'iconUrl' | 'iconVersion'>>(sites: T[]) {
    const index = sites.findIndex((site) => site.id === id)
    if (index < 0) return sites
    const site = sites[index]
    if (change.automatic && (site.iconVersion !== 0 || site.iconUrl)) return sites
    if (site.iconUrl === iconUrl && site.iconVersion === iconVersion) return sites
    const next = sites.slice()
    next[index] = { ...site, iconUrl, iconVersion }
    return next
  }
  updateBoardCache(client, (page) => {
    const groups = page.desktop.groups
    for (const [index, group] of groups.entries()) {
      const sites = patch(group.sites)
      if (sites === group.sites) continue
      const next = groups.slice()
      next[index] = { ...group, sites }
      return { ...page, desktop: { ...page.desktop, groups: next } }
    }
    return page
  })
  const usage = client.getQueryData<UsageStats>(['usage'])
  if (usage) {
    const sites = patch(usage.sites)
    if (sites !== usage.sites) client.setQueryData(['usage'], { ...usage, sites })
  }
}
