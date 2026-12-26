import { QueryClient } from '@tanstack/react-query'
import { describe, expect, it, vi } from 'vitest'
import type { BoardPage } from '../shared/types'
import { createIconReader } from './lazy-icons'
import { updateIconCache } from './board-cache'
import { ICON_BATCH_SIZE } from './storage/messages'
import { privateSpace } from './private/session'

describe('visible icon reads', () => {
  it('coalesces duplicate ids, splits large batches and preserves missing entries', async () => {
    const read = vi.fn(async (ids: number[]) => ids.map((id) => id === 2 ? null : String(id)))
    const load = createIconReader(read)
    const ids = [1, ...Array.from({ length: ICON_BATCH_SIZE + 1 }, (_, i) => i + 1)]
    expect(await Promise.all(ids.map(load))).toEqual(ids.map((id) => id === 2 ? null : String(id)))
    expect(read).toHaveBeenCalledTimes(2)
    expect(read.mock.calls[0][0]).toHaveLength(ICON_BATCH_SIZE)
    expect(read.mock.calls[1][0]).toEqual([ICON_BATCH_SIZE + 1])
  })

  it('does not send pending reads after entering a private space', async () => {
    const read = vi.fn(async () => [])
    const pending = createIconReader(read)(1)
    const active = vi.spyOn(privateSpace, 'active').mockReturnValue(true)
    try {
      expect(await pending).toBeNull()
      expect(read).not.toHaveBeenCalled()
    } finally { active.mockRestore() }
  })
})

it('patches only the matching card and ignores late discovery after a manual choice', () => {
  const client = new QueryClient()
  const page: BoardPage = {
    desktops: [{ id: 1, name: '桌面', view: 'large', groupCount: 2, siteCount: 2 }],
    desktop: {
      id: 1, name: '桌面', view: 'large',
      groups: [1, 2].map((id) => ({
        id, name: String(id), pinned: false,
        sites: [{ id, origin: 'https://site' + id + '.test', title: String(id), iconVersion: 0, iconUrl: null, links: [] }],
      })),
    },
  }
  client.setQueryData(['board', 1], page, { updatedAt: 123 })
  const cached = () => client.getQueryData<BoardPage>(['board', 1])!
  const change = { kind: 'icon' as const, id: 1, iconVersion: 0, iconUrl: 'https://custom.test/icon.png' }
  updateIconCache(client, change)
  const updated = cached()
  expect(updated.desktop.groups[0].sites[0].iconUrl).toBe(change.iconUrl)
  expect(updated.desktop.groups[1]).toBe(page.desktop.groups[1])
  expect(client.getQueryState(['board', 1])?.dataUpdatedAt).toBe(123)
  updateIconCache(client, change)
  updateIconCache(client, { ...change, iconVersion: 99, iconUrl: null, automatic: true })
  expect(cached()).toBe(updated)
  client.clear()
})
