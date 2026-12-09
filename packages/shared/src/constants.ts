// Values come from the PRD (sections 5.1, 5.3, 5.4, 5.7, 5.8). Shared so client and server agree.

export const PASSWORD_MIN_LENGTH = 10;
export const PASSWORD_MAX_LENGTH = 128;
export const ACCESS_TOKEN_TTL_SECONDS = 15 * 60;
export const REFRESH_TOKEN_TTL_SECONDS = 7 * 24 * 60 * 60;

export const IMAGE_MAX_BYTES = 5 * 1024 * 1024;
export const IMAGE_MIME_TYPES = ['image/png', 'image/jpeg', 'image/webp', 'image/gif'] as const;

export const COLLAB_TICKET_TTL_SECONDS = 30;
export const COLLAB_DOC_EVICT_DELAY_MS = 30_000;
export const AWARENESS_TIMEOUT_MS = 30_000;

export const PERSIST_DEBOUNCE_MS = 500;
export const COMPACTION_UPDATE_THRESHOLD = 200;
export const COMPACTION_INTERVAL_MS = 5 * 60_000;
export const VERSION_INTERVAL_MS = 10 * 60_000;
export const VERSION_UPDATE_THRESHOLD = 100;

/** WebSocket close codes in the application range (4000-4999). */
export const WS_CLOSE_UNAUTHENTICATED = 4401;
export const WS_CLOSE_FORBIDDEN = 4403;

export const DOCUMENT_TITLE_MAX_LENGTH = 200;
export const DEFAULT_DOCUMENT_TITLE = 'Untitled document';
export const DOCUMENT_SEARCH_MAX_LENGTH = 100;
export const DOCUMENT_LIST_DEFAULT_LIMIT = 20;
export const DOCUMENT_LIST_MAX_LIMIT = 50;

/** Name of the Yjs fragment that holds a document's rich text (editor and server must agree). */
export const COLLAB_CONTENT_FIELD = 'content';

/** Close code: the person's role changed, so reconnect (a new ticket carries the new role). */
export const WS_CLOSE_PERMISSIONS_CHANGED = 4410;
