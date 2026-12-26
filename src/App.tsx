import { preferences } from './preferences'
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowUpRight, BookmarkPlus, LoaderCircle, SearchX } from 'lucide-react'
import { motion } from 'motion/react'
import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState, useSyncExternalStore, type TouchEvent } from 'react'
import { newsSectionsOf } from '../shared/news'
import type { SystemSettings } from '../shared/settings'
import type { BoardPage, View } from '../shared/types'
import { DEFAULT_GROUP_NAME } from '../shared/sync'
import { parseBookmarkUrl } from '../shared/url'
import { api } from './api'
import { platform } from './platform'
import { onDataChanged } from './storage/client'
import { updateBoardCache, updateIconCache } from './board-cache'
import { recordClick } from './clicks'
import { AddBookmarkDialog } from './components/AddBookmarkDialog'
import { BoardView } from './components/BoardView'
import { CreateGroupDialog } from './components/CreateGroupDialog'
import { PrivateSpaceDialogs, PrivateSpaceFootEntry, type PrivateAction } from './components/PrivateSpace'
import { privateSpace } from './private/session'
import { EditSiteDialog } from './components/EditSiteDialog'
import { NewsPanel } from './components/NewsPanel'
import { SettingsDialog } from './components/SettingsDialog'
import { TodoPanel } from './components/TodoPanel'
import { TopBar } from './components/TopBar'
import { UsageDialog } from './components/UsageDialog'
import { SEARCH_ENGINES, SearchEngineIcon, useSearchEngine } from './engines'
import { searchBoard } from './search'
import { readSettings } from './settings'
import { snapshot } from './snapshot'
import { useTodos } from './todos'
import { navigateToUrl, UiProvider, useUi } from './ui'

const DESKTOP_KEY = 'desktop'
const SWIPE_DISTANCE = 70
const TODO_PANEL_KEY = 'todo-panel'
const PANEL_BESIDE = '(min-width: 1024px)'
const sidebarMedia = typeof matchMedia === 'function'
  ? matchMedia('(min-width: 768px) and (pointer: fine), (min-width: 768px) and (min-height: 501px)')
  : null

function onSidebarChange(listener: () => void) {
  sidebarMedia?.addEventListener('change', listener)
  return () => sidebarMedia?.removeEventListener('change', listener)
}
const sidebarFits = () => sidebarMedia?.matches ?? true

/** Until the user folds or unfolds it: open where it fits beside the bookmarks, folded where it would push them down */
function storedTodoOpen(): boolean {
  const value = localStorage.getItem(TODO_PANEL_KEY)
  return value === 'open' || value === 'closed' ? value === 'open' : window.matchMedia(PANEL_BESIDE).matches
}

function canUseGlobalShortcut(event: KeyboardEvent | ClipboardEvent) {
  if (event.defaultPrevented || document.querySelector('[aria-modal="true"], .popover-panel:not([data-edit-controls])')) return false
  return !(event.target instanceof Element && event.target.closest('input, textarea, select, [contenteditable]:not([contenteditable="false"]), [role="textbox"]'))
}

export default function App() {
  const queryClient = useQueryClient()
  // The interface starts over when a private space opens or closes, so this holds for its lifetime.
  // Which desktop of a private space was shown is nobody's business and is not remembered.
  const [isPrivate] = useState(privateSpace.active)
  const [desktopId, setDesktopId] = useState(() => (isPrivate ? 0 : Number(localStorage.getItem(DESKTOP_KEY))))
  const previousPage = useRef<BoardPage | undefined>(undefined)
  const board = useQuery({
    queryKey: ['board', desktopId],
    queryFn: () => api.board(desktopId),
    retry: false,
    placeholderData: keepPreviousData,
    // What this browser showed last time, until the answer arrives; it counts as outdated from the start
    initialData: () => (isPrivate ? undefined : snapshot.board(desktopId)),
    initialDataUpdatedAt: 0,
  })
  const settings = useQuery({ queryKey: ['settings'], queryFn: api.settings, placeholderData: readSettings })
  const systemSettings = settings.data ?? readSettings()
  const { siteName } = systemSettings

  useEffect(() => {
    document.title = siteName
  }, [siteName])

  useEffect(() => {
    if (platform.kind !== 'extension') return
    // New tabs pull remote edits through the single background engine. Disabled sync
    // returns immediately without making network requests.
    void api.syncNow(false).catch(() => undefined)
  }, [])

  useEffect(() => onDataChanged((change) => {
    if (change.kind === 'sync') return
    if (change.kind === 'icon') {
      if (!isPrivate && !privateSpace.active()) updateIconCache(queryClient, change)
      return
    }
    const keys = change.kind === 'todos' ? ['todos']
      : change.kind === 'settings' ? ['settings', 'board']
      : change.kind === 'board' ? ['board', 'board-search', 'usage']
      : change.kind === 'click' ? (systemSettings.autoSortByUsage ? ['usage', 'board'] : ['usage'])
      : ['board', 'board-search', 'todos', 'usage', 'settings']
    for (const key of keys) void queryClient.invalidateQueries({ queryKey: [key] })
  }), [queryClient, isPrivate, systemSettings.autoSortByUsage])

  useEffect(() => {
    if (!board.data || board.isPlaceholderData) return
    previousPage.current = board.data
    const resolvedId = board.data.desktop.id
    if (!isPrivate) preferences.setItem(DESKTOP_KEY, String(resolvedId))
    // Only what the store answered is worth keeping, not the snapshot itself
    if (!isPrivate && board.dataUpdatedAt > 0) snapshot.saveBoard(board.data)
    if (desktopId !== resolvedId) {
      // A page that came from the snapshot stays outdated under its real id too
      queryClient.setQueryData(['board', resolvedId], board.data, { updatedAt: board.dataUpdatedAt })
      setDesktopId(resolvedId)
    }
  }, [board.data, board.dataUpdatedAt, board.isPlaceholderData, desktopId, queryClient, isPrivate])

  const page = board.data ?? previousPage.current
  if (page) return (
    <UiProvider>
      <Home
        board={page}
        desktopId={desktopId}
        onSelectDesktop={setDesktopId}
        loading={board.isPlaceholderData || !board.data}
        loadError={!board.data ? board.error?.message : undefined}
        staleError={board.data && !board.isPlaceholderData && board.isError ? board.error?.message : undefined}
        onRetryBoard={() => { void board.refetch() }}
        settingsReady={settings.isSuccess && !settings.isPlaceholderData}
        settingsError={settings.isError}
        onRetrySettings={() => { void settings.refetch() }}
        settings={systemSettings}
        isPrivate={isPrivate}
      />
    </UiProvider>
  )
  if (board.isPending) {
    return (
      <main className="grid min-h-dvh place-items-center">
        <LoaderCircle className="animate-spin text-faint" />
      </main>
    )
  }
  return (
    <main className="grid min-h-dvh place-items-center p-6 text-center">
      <div>
        <p className="text-sm text-muted">加载失败：{board.error?.message}</p>
        <button className="btn btn-soft mt-4" onClick={() => board.refetch()}>
          重试
        </button>
      </div>
    </main>
  )
}

interface HomeProps {
  board: BoardPage
  desktopId: number
  onSelectDesktop: (id: number) => void
  loading: boolean
  loadError?: string
  /** The page shown could not be refreshed; it is what was loaded before */
  staleError?: string
  onRetryBoard: () => void
  settingsReady: boolean
  settingsError: boolean
  onRetrySettings: () => void
  settings: SystemSettings
  /** A private space is shown instead of the ordinary board */
  isPrivate: boolean
}

function Home({ board, desktopId, onSelectDesktop, loading, loadError, staleError, onRetryBoard, settingsReady, settingsError, onRetrySettings, settings, isPrivate }: HomeProps) {
  const { siteName, openInNewTab, layoutColumns, defaultIntranet = true } = settings
  const queryClient = useQueryClient()
  const { toast, openBookmark } = useUi()
  useEffect(() => {
    if (staleError) toast(`暂时显示上次的内容：${staleError}`, 'error')
  }, [staleError, toast])
  const [engine] = useSearchEngine()
  const [query, setQuery] = useState('')
  const [editing, setEditing] = useState(false)
  const startEditing = useCallback(() => setEditing(true), [])
  // null closes the dialog; an empty string opens it without a pasted URL
  const [addingUrl, setAddingUrl] = useState<string | null>(null)
  const [creatingGroup, setCreatingGroup] = useState<{ id: number; name: string } | null>(null)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [usageOpen, setUsageOpen] = useState(false)
  const [privateAction, setPrivateAction] = useState<PrivateAction | null>(null)
  const sidebarVisible = useSyncExternalStore(onSidebarChange, sidebarFits)
  const todos = useTodos(sidebarVisible)
  const newsSections = isPrivate ? [] : newsSectionsOf(settings)
  // Remembered per browser, like the desktop shown
  const [todoOpen, setTodoOpen] = useState(storedTodoOpen)
  const [todoFocus, setTodoFocus] = useState(0)
  const showTodos = useCallback((open: boolean) => {
    setTodoOpen(open)
    try {
      preferences.setItem(TODO_PANEL_KEY, open ? 'open' : 'closed')
    } catch { /* The panel still folds, it just isn't remembered. */ }
  }, [])
  const [editingSiteId, setEditingSiteId] = useState<number | null>(null)
  const searchRef = useRef<HTMLInputElement>(null)

  // The desktop shown is remembered per browser. A remembered one that no longer exists falls back to the first
  const { desktops } = board
  const desktopIndex = Math.max(
    0,
    desktops.findIndex((d) => d.id === (loading ? desktopId : board.desktop.id)),
  )
  const selected = desktops.find((d) => d.id === desktopId)
  const desktop = loading ? { ...(selected ?? { id: desktopId, name: '加载中…', view: 'large' as View }), groups: [] } : board.desktop
  /** Side the next desktop slides in from: 1 from the right, -1 from the left, 0 on first load */
  const [slide, setSlide] = useState(0)

  const switchDesktop = useCallback(
    (id: number, direction?: 1 | -1) => {
      const index = desktops.findIndex((d) => d.id === id)
      if (id === desktop.id) return
      // A desktop that isn't loaded yet (just created or imported) is always further right
      setSlide(direction ?? (index < 0 || index > desktopIndex ? 1 : -1))
      onSelectDesktop(id)
      setEditing(false)
      setAddingUrl(null)
      setCreatingGroup(null)
      setEditingSiteId(null)
      window.scrollTo({ top: 0 })
    },
    [desktops, desktop.id, desktopIndex, onSelectDesktop],
  )

  const stepDesktop = useCallback(
    (step: 1 | -1) => {
      if (desktops.length > 1) switchDesktop(desktops[(desktopIndex + step + desktops.length) % desktops.length].id, step)
    },
    [desktops, desktopIndex, switchDesktop],
  )

  // Saves run one after another, so that quick changes can't reach the local store out of order
  const viewSaves = useRef<Promise<unknown>>(Promise.resolve())
  const setView = useCallback(
    (view: View) => {
      const id = desktop.id
      updateBoardCache(queryClient, (page) => ({ ...page, desktops: page.desktops.map((d) => d.id === id ? { ...d, view } : d), desktop: page.desktop.id === id ? { ...page.desktop, view } : page.desktop }))
      viewSaves.current = viewSaves.current
        .then(() => api.updateDesktop(id, { view }))
        .catch((error: Error) => {
          toast(error.message, 'error')
          return queryClient.invalidateQueries({ queryKey: ['board'] })
        })
    },
    [queryClient, toast, desktop.id],
  )
  const filter = useDeferredValue(query.trim())
  const result = useMemo(() => searchBoard(desktop.groups, filter), [desktop.groups, filter])
  const searching = filter !== ''

  const [collapsedGroupIds, setCollapsedGroupIds] = useState<Set<number>>(() => {
    try {
      const raw = isPrivate ? null : localStorage.getItem(`collapsed-groups-${desktop.id}`)
      return raw ? new Set(JSON.parse(raw)) : new Set()
    } catch {
      return new Set()
    }
  })

  useEffect(() => {
    try {
      const raw = isPrivate ? null : localStorage.getItem(`collapsed-groups-${desktop.id}`)
      setCollapsedGroupIds(raw ? new Set(JSON.parse(raw)) : new Set())
    } catch {
      setCollapsedGroupIds(new Set())
    }
  }, [desktop.id, isPrivate])

  const allCollapsed = desktop.groups.length > 0 && desktop.groups.every((g) => collapsedGroupIds.has(g.id))

  const toggleCollapseAll = useCallback(() => {
    setCollapsedGroupIds((prev) => {
      const isAll = desktop.groups.length > 0 && desktop.groups.every((g) => prev.has(g.id))
      const next = isAll ? new Set<number>() : new Set(desktop.groups.map((g) => g.id))
      try {
        if (!isPrivate) preferences.setItem(`collapsed-groups-${desktop.id}`, JSON.stringify([...next]))
      } catch {}
      return next
    })
  }, [desktop.groups, desktop.id, isPrivate])

  const toggleGroupCollapse = useCallback((groupId: number) => {
    setCollapsedGroupIds((prev) => {
      const next = new Set(prev)
      if (next.has(groupId)) {
        next.delete(groupId)
      } else {
        next.add(groupId)
      }
      try {
        if (!isPrivate) preferences.setItem(`collapsed-groups-${desktop.id}`, JSON.stringify([...next]))
      } catch {}
      return next
    })
  }, [desktop.id, isPrivate])

  // Only aggregate counts cross the network while searching another desktop.
  const [searchTerm, setSearchTerm] = useState('')
  useEffect(() => {
    const timer = setTimeout(() => setSearchTerm(query.trim()), 200)
    return () => clearTimeout(timer)
  }, [query])
  const otherMatches = useQuery({ queryKey: ['board-search', searchTerm], queryFn: () => api.search(searchTerm), enabled: !!searchTerm && desktops.length > 1, retry: false })
  const elsewhere = useMemo(() => {
    if (!searching || searchTerm !== query.trim()) return []
    return (otherMatches.data ?? [])
      .filter((match) => match.desktopId !== desktop.id)
      .flatMap((match) => {
        const item = desktops.find((d) => d.id === match.desktopId)
        return item ? [{ desktop: item, count: match.count }] : []
      })
  }, [otherMatches.data, desktops, desktop.id, query, searchTerm, searching])
  const editingSite = editingSiteId === null ? null : desktop.groups.flatMap((g) => g.sites).find((s) => s.id === editingSiteId) ?? null

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      // defaultPrevented: a keyboard drag is using the arrow keys
      if (!canUseGlobalShortcut(event) || event.isComposing || event.metaKey || event.ctrlKey) return

      if (event.altKey && (event.key.toLowerCase() === 'c' || event.code === 'KeyC')) {
        event.preventDefault()
        toggleCollapseAll()
        return
      }

      if (event.altKey && (event.key.toLowerCase() === 't' || event.code === 'KeyT')) {
        if (!sidebarVisible) return
        event.preventDefault()
        showTodos(true)
        setTodoFocus((count) => count + 1)
        return
      }

      // The only way into the private spaces, with Shift to create one, and the quickest way out
      if (event.altKey && (event.key.toLowerCase() === 'p' || event.code === 'KeyP')) {
        event.preventDefault()
        if (isPrivate) privateSpace.lock()
        else setPrivateAction(event.shiftKey ? 'create' : 'unlock')
        return
      }

      if (event.altKey) return

      if (editing && (event.key === 'Enter' || event.key === 'Escape')) {
        event.preventDefault()
        // A long press can leave the card link focused; don't keep its keyboard focus ring on exit
        if (document.activeElement instanceof HTMLElement) document.activeElement.blur()
        setEditing(false)
      } else if (/^[a-z0-9]$/i.test(event.key)) {
        event.preventDefault()
        setQuery((current) => current + event.key)
        searchRef.current?.focus()
      } else if (event.key === 'Tab' && desktops.length > 1) {
        event.preventDefault()
        stepDesktop(event.shiftKey ? -1 : 1)
      } else if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
        if (desktops.length > 1) event.preventDefault()
        stepDesktop(event.key === 'ArrowLeft' ? -1 : 1)
      }
    }
    const onPaste = (event: ClipboardEvent) => {
      if (!canUseGlobalShortcut(event)) return
      // The paste event exposes the clipboard without requesting clipboard-read permission
      const url = event.clipboardData?.getData('text/plain').trim()
      if (!url || !parseBookmarkUrl(url)) return
      event.preventDefault()
      if (!loading) setAddingUrl(url)
    }
    window.addEventListener('keydown', onKey)
    window.addEventListener('paste', onPaste)
    return () => {
      window.removeEventListener('keydown', onKey)
      window.removeEventListener('paste', onPaste)
    }
  }, [desktops.length, editing, stepDesktop, loading, toggleCollapseAll, showTodos, sidebarVisible, isPrivate])

  // A horizontal swipe switches desktops on touch screens. Off in edit mode, where touches drag cards
  const touchStart = useRef<{ x: number; y: number } | null>(null)
  const onTouchStart = (event: TouchEvent) => {
    const touch = event.touches.length === 1 ? event.touches[0] : null
    touchStart.current = touch && !editing ? { x: touch.clientX, y: touch.clientY } : null
  }
  const onTouchEnd = (event: TouchEvent) => {
    const start = touchStart.current
    touchStart.current = null
    if (!start || editing) return
    const dx = event.changedTouches[0].clientX - start.x
    const dy = event.changedTouches[0].clientY - start.y
    if (Math.abs(dx) >= SWIPE_DISTANCE && Math.abs(dx) > Math.abs(dy) * 2) stepDesktop(dx < 0 ? 1 : -1)
  }

  const showWelcome = desktop.groups.length <= 1 && desktop.groups.every((g) => g.name === DEFAULT_GROUP_NAME && g.sites.length === 0)
  const noResults = searching && result.groups.length === 0

  const handleSearchEngine = useCallback(() => {
    const trimmed = query.trim()
    if (!trimmed) return
    navigateToUrl(engine.buildUrl(trimmed), openInNewTab)
  }, [engine, query, openInNewTab])

  const handleSearchBookmark = useCallback(() => {
    // Shift+Enter must use what was just typed, even before the deferred board commits.
    const match = query.trim() === filter ? result : searchBoard(desktop.groups, query)
    if (!match.firstUrl) return
    if (match.firstTarget) recordClick(match.firstTarget)
    if (match.firstIntranetUrl) {
      openBookmark({
        title: match.firstTitle ?? match.firstUrl,
        extranetUrl: match.firstUrl,
        intranetUrl: match.firstIntranetUrl,
        openInNewTab,
        defaultIntranet: defaultIntranet !== false,
      })
      return
    }
    navigateToUrl(match.firstUrl, openInNewTab)
  }, [query, filter, result, desktop.groups, openInNewTab, defaultIntranet, openBookmark])

  return (
    <>
      <TopBar
        siteName={siteName}
        desktops={desktops}
        desktop={desktop}
        onSwitchDesktop={switchDesktop}
        onStepDesktop={stepDesktop}
        onView={setView}
        allCollapsed={allCollapsed}
        onToggleCollapseAll={toggleCollapseAll}
        query={query}
        onQuery={setQuery}
        onSearchEnter={handleSearchEngine}
        onSearchBookmark={handleSearchBookmark}
        searchRef={searchRef}
        editing={editing}
        onToggleEditing={() => !loading && setEditing(!editing)}
        onAdd={() => !loading && setAddingUrl('')}
        onCreateGroup={() => !loading && setCreatingGroup({ id: desktop.id, name: desktop.name })}
        onSettings={() => setSettingsOpen(true)}
        onUsage={() => (isPrivate ? toast('隐私空间里不记录使用统计') : setUsageOpen(true))}
        onPrivate={setPrivateAction}
        todoOpen={todoOpen}
        todoCount={todos.todos?.filter((todo) => todo.doneAt === null).length}
        onToggleTodos={sidebarVisible ? () => showTodos(!todoOpen) : undefined}
      />
      <main className="mx-auto flex min-h-[calc(100dvh-4rem)] max-w-7xl flex-col gap-9 overflow-x-clip px-4 pt-8 pb-24 sm:px-6 lg:flex-row lg:items-start lg:gap-6">
        {sidebarVisible && (
          <aside className={`relative z-10 flex flex-col gap-5 lg:sticky lg:top-22 lg:order-last lg:w-[290px] lg:shrink-0 ${newsSections.length ? 'lg:max-h-[calc(100dvh-6.5rem)] lg:overflow-y-auto' : todoOpen ? '' : 'lg:hidden'}`}>
            <TodoPanel list={todos} open={todoOpen} onToggle={() => showTodos(!todoOpen)} focusSignal={todoFocus} openInNewTab={openInNewTab} />
            {newsSections.length > 0 && <NewsPanel sections={newsSections} openInNewTab={openInNewTab} />}
          </aside>
        )}
        {/* Swiping here switches desktops; the to-do panel keeps its own touches */}
        <div className="min-w-0 flex-1" onTouchStart={onTouchStart} onTouchEnd={onTouchEnd}>
        <motion.div
          key={desktop.id}
          initial={slide === 0 ? false : { opacity: 0, x: slide * 36 }}
          animate={{ opacity: 1, x: 0 }}
          transition={{ duration: 0.28, ease: [0.2, 0.8, 0.2, 1] }}
        >
          {loading ? (
            <div role="status" aria-label={loadError ? '桌面加载失败' : '正在加载桌面'} className="grid place-items-center gap-3 py-28">
              {loadError ? <>
                <p className="text-sm text-muted">加载失败：{loadError}</p>
                <button className="btn btn-soft" onClick={onRetryBoard}>重试</button>
              </> : <LoaderCircle className="animate-spin text-faint" />}
            </div>
          ) : showWelcome && !editing && !searching ? (
            <div className="grid animate-rise place-items-center py-28 text-center">
              <span className="mb-4 grid size-14 place-items-center rounded-card border-[length:var(--border-w)] border-line bg-accent-soft text-accent">
                <BookmarkPlus size={26} />
              </span>
              <h2 className="font-display text-lg font-semibold">{desktops.length > 1 ? `「${desktop.name}」还没有书签` : '还没有书签'}</h2>
              <p className="mt-1 mb-5 max-w-xs text-sm text-muted">粘贴一个网址，域名会成为卡片，子路径会成为卡片上的链接。</p>
              <button className="btn btn-primary" onClick={() => setAddingUrl('')}>
                添加第一个书签
              </button>
            </div>
          ) : noResults ? (
            <div className={`grid place-items-center text-center text-muted ${elsewhere.length ? 'pt-24 pb-8' : 'py-24'}`}>
              <SearchX size={28} className="mb-3 text-faint" />
              <p className="text-sm">
                {desktops.length > 1 ? `「${desktop.name}」中` : ''}没有找到与「{query.trim()}」相关的书签
              </p>
              <div className="mt-5 flex flex-wrap items-center justify-center gap-2">
                <button
                  type="button"
                  className="btn btn-primary h-8 gap-1.5 px-3 text-xs"
                  onClick={handleSearchEngine}
                >
                  <SearchEngineIcon id={engine.id} size={14} />
                  <span>在 {engine.name} 搜索「{query.trim()}」</span>
                  <ArrowUpRight size={13} className="opacity-75" />
                </button>
              </div>
              <div className="mt-3 flex flex-wrap items-center justify-center gap-1.5 text-xs text-muted">
                <span className="text-faint">其他引擎：</span>
                {SEARCH_ENGINES.filter((e) => e.id !== engine.id).map((e) => (
                  <a
                    key={e.id}
                    href={e.buildUrl(query.trim())}
                    target={openInNewTab ? '_blank' : undefined}
                    rel={openInNewTab ? 'noreferrer' : undefined}
                    className="flex items-center gap-1.5 rounded-pill border border-line bg-surface px-2.5 py-1 text-muted transition hover:border-accent/50 hover:text-fg"
                  >
                    <SearchEngineIcon id={e.id} size={12} />
                    <span>{e.name}</span>
                  </a>
                ))}
              </div>
            </div>
          ) : (
            <BoardView
              openInNewTab={openInNewTab}
              defaultIntranet={defaultIntranet !== false}
              layoutColumns={layoutColumns}
              besidePanel={sidebarVisible && (todoOpen || newsSections.length > 0)}
              desktop={desktop}
              groups={result.groups}
              editing={editing}
              sortable={!searching}
              matchedLinks={result.matchedLinks}
              collapsedGroupIds={collapsedGroupIds}
              onToggleGroupCollapse={toggleGroupCollapse}
              onEditSite={setEditingSiteId}
              onStartEditing={startEditing}
            />
          )}

          {elsewhere.length > 0 && (
            <div className={`flex flex-wrap items-center gap-2 text-sm text-muted ${noResults ? 'justify-center' : 'mt-10 border-t border-line pt-5'}`}>
              <span>其他桌面：</span>
              {elsewhere.map((entry) => (
                <button
                  key={entry.desktop.id}
                  className="flex max-w-full items-center gap-1.5 rounded-pill border-[length:var(--border-w)] border-line bg-surface px-3 py-1 transition hover:border-accent/50 hover:text-accent"
                  onClick={() => switchDesktop(entry.desktop.id)}
                >
                  <span className="truncate font-medium">{entry.desktop.name}</span>
                  <span className="shrink-0 font-mono text-xs text-faint tabular-nums">{entry.count} 个结果</span>
                </button>
              ))}
            </div>
          )}
        </motion.div>
        </div>
      </main>
      <PrivateSpaceFootEntry onAction={setPrivateAction} />
      <PrivateSpaceDialogs action={privateAction} onClose={() => setPrivateAction(null)} />
      <AddBookmarkDialog open={addingUrl !== null} initialUrl={addingUrl ?? ''} onClose={() => setAddingUrl(null)} desktop={desktop} />
      {creatingGroup && <CreateGroupDialog desktop={creatingGroup} onClose={() => setCreatingGroup(null)} onCreated={() => { setQuery(''); setCreatingGroup(null) }} />}
      <EditSiteDialog site={editingSite} desktop={desktop} desktops={desktops} onClose={() => setEditingSiteId(null)} />
      <UsageDialog open={usageOpen} onClose={() => setUsageOpen(false)} desktops={desktops} desktop={desktop} />
      <SettingsDialog ready={settingsReady} loadError={settingsError} onRetry={onRetrySettings} open={settingsOpen} onClose={() => setSettingsOpen(false)} settings={settings} desktops={desktops} desktop={desktop} onImported={switchDesktop} />
    </>
  )
}
