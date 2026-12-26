/** Even at the 100 KB per-icon limit, a batch fits comfortably in a Chrome message. */
export const ICON_BATCH_SIZE = 64
/** Message names shared by the pages and the extension's background worker */
export const DATA_MESSAGE = '77bookmarks:data'
export const DATA_CHANGED = '77bookmarks:changed'
export const SYNC_MESSAGE = '77bookmarks:sync'
export const TITLE_MESSAGE = '77bookmarks:page-title'
export const NEWS_MESSAGE = '77bookmarks:news-feed'
export const NEWS_ARTICLE_MESSAGE = '77bookmarks:news-article'
