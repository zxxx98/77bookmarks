import type { Site } from '../../shared/types'
import type { LocalService, ServiceMethod } from './service'

export type IconChange = Pick<Site, 'id' | 'iconVersion' | 'iconUrl'> & { kind: 'icon'; automatic?: boolean }
export type DataChange = IconChange | { kind: 'all' | 'board' | 'click' | 'settings' | 'todos' | 'sync' }

/** Only send the icon version and custom URL. Image bytes stay in the local store. */
export function iconChange(id: number, result: Awaited<ReturnType<LocalService['setIcon']>>, automatic = false): IconChange {
  return { kind: 'icon', id, iconVersion: result.iconVersion, iconUrl: result.iconUrl, automatic }
}

export function changeFor(method: ServiceMethod, args: unknown[], result: unknown): DataChange {
  switch (method) {
    case 'setIcon':
    case 'removeIcon': {
      const source = args[1] as { onlyIfMissing?: boolean } | undefined
      return iconChange(Number(args[0]), result as Awaited<ReturnType<LocalService['setIcon']>>, source?.onlyIfMissing)
    }
    case 'addTodo':
    case 'updateTodo':
    case 'deleteTodo':
    case 'clearDoneTodos':
    case 'orderTodos': return { kind: 'todos' }
    case 'recordClick': return { kind: 'click' }
    case 'updateSettings':
    case 'removeNewsSource': return { kind: 'settings' }
    case 'importBackup':
    case 'vaultWrite': return { kind: 'all' }
    default: return { kind: 'board' }
  }
}
