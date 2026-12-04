# Ruvie Future Cloud Sync Architecture (Vercel + Neon PostgreSQL) — Design Only (T07.1)

**Status:** Design specification & local contract boundary only. **Zero cloud infrastructure is provisioned, connected, or deployed in v1.** Ruvie Desktop operates 100% offline/local-first by default with zero cloud network calls.

---

## 1. Strict Privacy & Security Boundaries

If optional opt-in cloud sync is ever added in a future release:

1. **Allowlisted User State ONLY:** Sync payloads strictly use `SyncEnvelopeV1` (`crates/media-core/src/sync/mod.rs`):
   - Portable `media_items` catalog metadata + `external_refs` (UUID + provider IDs)
   - `library_entries` (status, favorite flag, rating, notes)
   - `playlists` and ordered `playlist_items`
   - `watch_progress` and `read_progress`
   - `sync_tombstones` (deletions with `mutation_id` and `deleted_at`)
2. **Strictly Excluded (Never Transmitted to Cloud):**
   - BYOK provider API keys / OS Credential Vault secrets
   - Local filesystem paths (`sources.locator`, `subtitle_locator`)
   - Transient signed URLs, download URLs, or remote auth headers
   - Downloaded media files, HLS segments, CBZ archives, or thumbnails
   - Raw Neon PostgreSQL connection strings (never bundled into desktop or web clients)
3. **No Media Proxy or Download Worker:** Future Vercel endpoints handle **authenticated metadata sync only** — never video proxying, scraping, or background media downloading.

---

## 2. Architecture Seam

```mermaid
flowchart LR
    DESK["Ruvie Desktop (Tauri + SQLite)"] -- "Optional Opt-In HTTPS (Bearer Session)" --> VAPI["Future Vercel Serverless API"]
    WEB["Future Ruvie Web UI (Browser PlatformAdapter)"] -- "Authenticated HTTPS" --> VAPI
    VAPI -- "Server-side Pooler (NEON_DATABASE_URL env only)" --> NEON[("Neon PostgreSQL (RLS per user_id)")]
```

- **Frontend Seam:** `src/platform/contracts.ts` defines `PlatformAdapter`; `src/platform/browser/adapter.ts` currently returns explicit unsupported-native errors for disk/vault/download operations and can be replaced cleanly with a `vercelPlatformAdapter` for web library browsing/syncing without altering feature components.
- **Rust Seam:** Local mutations already append versioned records into `sync_changes` (`client_revision`, `mutation_id`) and `sync_tombstones` (`entity_type`, `entity_id`, `mutation_id`, `deleted_at`), ready for an optional future `SyncClient` crate/module.

---

## 3. Authentication, Isolation & API Contract (v1)

Every future endpoint requires a verified session token (e.g., short-lived JWT / OAuth session cookie) and derives `user_id` strictly server-side from the verified token — never from request body parameters.

### Endpoints
| Method & Path | Purpose | Idempotency & Pagination |
| --- | --- | --- |
| `POST /api/v1/sync/push` | Push batched `SyncEnvelopeV1` mutations (`mutations[]` + `tombstones[]`) | Deduplicated server-side by `(user_id, mutation_id)` unique constraint. Returns `{ acceptedMutationIds, rejectedMutations, serverRevision }`. |
| `GET /api/v1/sync/pull?cursor=<server_rev>&limit=100` | Pull incremental changes since `cursor` | Cursor-paginated strictly by monotonic `server_revision`; returns `{ items, tombstones, nextCursor, hasMore }`. |
| `GET /api/v1/account/export` | Export all user-owned sync rows as `SyncEnvelopeV1` JSON | Portable format identical to desktop local export. |
| `DELETE /api/v1/account/data` | Hard-delete all cloud rows for authenticated `user_id` | Irreversible privacy deletion; leaves local desktop SQLite untouched. |

---

## 4. Conflict & Tombstone Policy

1. **Monotonic Server Revision:** Neon assigns a server-side `BIGSERIAL` `server_revision` on every accepted write.
2. **Deterministic Tie-Breaking:** For scalar entities (`library_entries`, `watch_progress`, `read_progress`), compare `(updated_at UTC, mutation_id lexical)` — newer UTC timestamp wins; ties break deterministically by higher `mutation_id`.
3. **Tombstone Precedence:** A deletion tombstone `(entity_type, entity_id, deleted_at)` wins over any mutation with `updated_at <= deleted_at`. Tombstones are retained for a defined GC window (e.g., 90 days) before compaction; clients older than the compaction watermark perform a full re-sync.
4. **Playlist Conflict Preservation:** Concurrent additions to the same playlist merge by unioning `playlist_items` (deduplicated by `(media_item_id, episode_id, chapter_id)`), then re-ranking deterministically so neither device silently loses user-added entries.

---

## 5. Proposed Future Neon PostgreSQL Schema (Migration Blueprint)

```sql
-- Server-side Neon Postgres only (NEVER accessed directly from desktop/web bundles)
CREATE TABLE sync_users (
    id UUID PRIMARY KEY,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE sync_mutations (
    user_id UUID NOT NULL REFERENCES sync_users(id) ON DELETE CASCADE,
    mutation_id UUID NOT NULL,
    server_revision BIGSERIAL NOT NULL,
    received_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (user_id, mutation_id)
);

CREATE TABLE sync_entities (
    user_id UUID NOT NULL REFERENCES sync_users(id) ON DELETE CASCADE,
    entity_type TEXT NOT NULL CHECK (entity_type IN ('media_item', 'library_entry', 'playlist', 'watch_progress', 'read_progress')),
    entity_id TEXT NOT NULL,
    payload_json JSONB NOT NULL,
    updated_at TIMESTAMPTZ NOT NULL,
    server_revision BIGINT NOT NULL,
    deleted_at TIMESTAMPTZ,
    PRIMARY KEY (user_id, entity_type, entity_id)
);

CREATE INDEX idx_sync_entities_user_rev ON sync_entities (user_id, server_revision ASC);

-- Enforce strict per-user isolation with PostgreSQL Row-Level Security:
ALTER TABLE sync_entities ENABLE ROW LEVEL SECURITY;
CREATE POLICY sync_entities_owner_isolation ON sync_entities
    USING (user_id = current_setting('app.current_user_id', true)::uuid);
```
