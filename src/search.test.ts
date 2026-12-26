import { describe, expect, it } from 'vitest'
import type { Group } from '../shared/types'
import { searchBoard } from './search'

const groups: Group[] = [{
  id: 1,
  name: '默认',
  sites: [
    { id: 10, origin: 'https://docs.example', title: 'Docs', description: '内部开发手册', intranetUrl: 'http://192.168.1.10:8080', iconVersion: 0, iconUrl: null, links: [{ id: 100, path: '/api/reference', title: 'API' }] },
    { id: 11, origin: 'https://mail.example', title: 'Mail', iconVersion: 0, iconUrl: null, links: [] },
  ],
} as Group]

describe('board search', () => {
  it('opens and counts the card itself when the card matches', () => {
    expect(searchBoard(groups, 'mail')).toMatchObject({ firstUrl: 'https://mail.example', firstTarget: { siteId: 11 } })
    expect(searchBoard(groups, '开发手册')).toMatchObject({ firstUrl: 'https://docs.example', firstIntranetUrl: 'http://192.168.1.10:8080', firstTarget: { siteId: 10 } })
  })

  it('opens and counts the matching link when only a link matches', () => {
    const result = searchBoard(groups, 'reference')
    expect(result).toMatchObject({ firstUrl: 'https://docs.example/api/reference', firstTarget: { linkId: 100 } })
    expect([...result.matchedLinks]).toEqual([100])
  })

  it('reuses complete groups while still highlighting matching sub-links', () => {
    const result = searchBoard(groups, 'a')
    expect(result.groups[0]).toBe(groups[0])
    expect([...result.matchedLinks]).toEqual([100])
    expect(searchBoard(groups, 'mail').groups[0]).not.toBe(groups[0])
  })

  it('has nothing to open without a query or a match', () => {
    expect(searchBoard(groups, ' ')).toMatchObject({ firstUrl: null, firstTarget: null })
    expect(searchBoard(groups, 'nothing')).toMatchObject({ firstUrl: null, firstTarget: null, groups: [] })
  })
})
