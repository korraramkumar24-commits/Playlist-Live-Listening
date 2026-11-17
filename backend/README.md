# Collaborative Playlist & Live Listening-Party Platform (Spotify Jam-Style)

A production-grade, authoritative backend service for synchronized, real-time group listening parties, collaborative playlist creation, AI DJ commentary, and dynamic song recommendations powered by the Google Gemini API (`@google/genai`).

---

## Architecture Overview

Built using a strict **MVC + Service Layer** pattern:

```
backend/
├── src/
│   ├── config/        # Database, Environment, Socket.io, Google Gemini API
│   │   ├── db.js
│   │   ├── env.js
│   │   ├── gemini.js
│   │   └── socket.js
│   ├── models/        # Mongoose Schemas with indexing & lean queries
│   │   ├── Playlist.js
│   │   ├── Room.js
│   │   ├── Track.js
│   │   └── User.js
│   ├── controllers/   # Thin controllers (parse req -> call service -> send res)
│   │   ├── authController.js
│   │   ├── playlistController.js
│   │   ├── roomController.js
│   │   ├── trackController.js
│   │   └── userController.js
│   ├── services/      # Business logic, state calculation, Gemini API calls
│   │   ├── authService.js
│   │   ├── geminiService.js
│   │   ├── playlistService.js
│   │   ├── roomService.js
│   │   ├── trackService.js
│   │   └── userService.js
│   ├── routes/        # Mounted under /api/v1
│   │   ├── authRoutes.js
│   │   ├── playlistRoutes.js
│   │   ├── roomRoutes.js
│   │   ├── trackRoutes.js
│   │   └── userRoutes.js
│   ├── middleware/    # Auth, authorization, validation, error handler, rate limiters
│   │   ├── auth.js
│   │   ├── errorHandler.js
│   │   ├── notFound.js
│   │   ├── rateLimiter.js
│   │   └── validate.js
│   ├── sockets/       # Real-time WebSocket handlers & socket auth
│   │   ├── chatSocketHandler.js
│   │   ├── index.js
│   │   ├── playbackSocketHandler.js
│   │   ├── queueSocketHandler.js
│   │   ├── roomSocketHandler.js
│   │   └── socketAuth.js
│   ├── utils/         # ApiError, ApiResponse, asyncHandler, pagination, logger
│   │   ├── ApiError.js
│   │   ├── ApiResponse.js
│   │   ├── asyncHandler.js
│   │   ├── logger.js
│   │   └── pagination.js
│   ├── validators/    # Request schemas & express-validator rules
│   │   ├── authValidators.js
│   │   ├── playlistValidators.js
│   │   ├── roomValidators.js
│   │   ├── trackValidators.js
│   │   └── userValidators.js
│   ├── app.js         # Express application configuration
│   └── server.js      # HTTP + Socket.io server bootstrap & graceful shutdown
├── tests/             # Automated test suites (Jest + Supertest)
│   ├── auth.test.js
│   ├── helpers.js
│   ├── room_playback.test.js
│   └── track_playlist.test.js
├── .env.example       # Environment configuration template
├── package.json
└── README.md
```

---

## Role-Based Access Control (RBAC)

The system distinguishes between **Global System Roles** and **Room-Level Contextual Roles**:

### 1. Global User Roles (`User.role`)

- **`user`**: Default registered account. Can create rooms, build playlists, upload tracks, and join listening parties.
- **`admin`**: System administrator. Has full global privilege to inspect user directories, deactivate accounts, and purge any track or playlist.

### 2. Room-Level Roles (`Room.participants[i].role`)

- **`host`**: Primary owner and creator of the Jam room. Has authoritative playback control (`play`, `pause`, `seek`, `next`, `previous`), can promote/demote listeners, configure room settings, and transfer room ownership.
- **`co-host`**: Promoted listener with playback control rights.
- **`listener`**: Room participant. Can listen to the synchronized stream, contribute songs to the queue (if permitted by room settings), vote on songs in the queue, cast skip votes, send chat messages, and fire live emoji reactions.

---

## Authoritative Server Playback Engine

> **Rule 4: Never trust the client for playback position.**

In client-driven systems, network latency, tab pausing, or tampered client timestamps cause stream desynchronization. In this architecture:

1. The **server is the single source of truth** for playback.
2. The server records:
   - `playbackState.currentTrack`: Currently playing Track ID / Object.
   - `playbackState.isPlaying`: Boolean playback status.
   - `playbackState.seekPosition`: Frozen or anchor timestamp in seconds.
   - `playbackState.lastUpdatedAt`: Server epoch timestamp of the last state transition.
   - `playbackState.playbackRate`: Multiplier (default `1.0`).
3. Whenever any client connects or requests room status, the server calculates:
   $$ \text{CurrentPosition} = \begin{cases}
   \min\left(\text{seekPosition} + \frac{\text{Date.now()} - \text{lastUpdatedAt}}{1000} \times \text{playbackRate},\ \frac{\text{trackDurationMs}}{1000}\right) & \text{if isPlaying} \\
   \text{seekPosition} & \text{if paused}
   \end{cases}$$
   $$
4. Clients render this verified position with zero drift.

---

## Google Gemini AI Integration (`@google/genai`)

Powered by Google Gemini model `gemini-3.8-flash`:

- **Smart Playlist Generator (`POST /api/v1/playlists/generate-ai`)**: Generates cohesive song tracklists based on mood, genre, and text prompts. Automatically extracts BPM, energy ratings, and vibe annotations.
- **AI DJ Voiceover Commentary (`socket.emit('dj:trigger_commentary')`)**: Creates authentic, charismatic radio DJ introductions and seamless song-to-song transitions based on current mood and crowd size.
- **Contextual Song Recommendations**: Recommends harmonious next songs based on the current queue.

---

## Environment Variables

| Variable                                                                        | Type                    | Default          | Description                                                                              |
| ------------------------------------------------------------------------------- | ----------------------- | ---------------- | ---------------------------------------------------------------------------------------- |
| `PORT`                                                                          | Number                  | _required_       | Port for the HTTP and WebSocket server                                                   |
| `NODE_ENV`                                                                      | String                  | `development`    | `development`, `production`, or `test`                                                   |
| `MONGO_URI`                                                                     | String                  | _required_       | MongoDB connection URI                                                                   |
| `MONGO_ROOT_USERNAME`, `MONGO_ROOT_PASSWORD`                                    | String                  | _unset_          | Docker Compose MongoDB root credentials; not used by local MongoDB                       |
| `JWT_ACCESS_SECRET`                                                             | String                  | _required_       | Secret for signing 15-minute access tokens                                               |
| `JWT_REFRESH_SECRET`                                                            | String                  | _required_       | Secret for signing 7-day refresh tokens                                                  |
| `JWT_ACCESS_EXPIRES_IN`                                                         | String                  | `15m`            | Access token lifespan                                                                    |
| `JWT_REFRESH_EXPIRES_IN`                                                        | String                  | `7d`             | Refresh token lifespan                                                                   |
| `CLIENT_URL`                                                                    | URL                     | _required_       | Allowed client origin for HTTP and Socket.IO                                             |
| `ENCRYPTION_KEY`                                                                | 64-character hex string | _required_       | AES-256 key for encrypted music-provider tokens                                          |
| `ADMIN_EMAIL`                                                                   | String                  | _unset_          | First administrator email for `npm run seed:admin`                                       |
| `ADMIN_USERNAME`                                                                | String                  | _unset_          | First administrator username for `npm run seed:admin`                                    |
| `ADMIN_PASSWORD`                                                                | String                  | _unset_          | First administrator password (minimum 12 characters)                                     |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS`, `EMAIL_FROM` | String                  | _unset_          | Production Nodemailer SMTP configuration; in development, reset links are logged instead |
| `CORS_ORIGIN`                                                                   | String                  | _unset_          | Additional comma-separated allowed origins; wildcard origins are intentionally rejected  |
| `GEMINI_API_KEY`                                                                | String                  | _unset_          | Optional Google Gemini API key; AI features use local fallback behavior when unset      |
| `GEMINI_MODEL`                                                                  | String                  | _required_       | Gemini model identifier                                                                  |
| `SPOTIFY_CLIENT_ID`                                                             | String                  | _unset_          | Optional Spotify OAuth / Web API client ID                                               |
| `SPOTIFY_CLIENT_SECRET`                                                         | String                  | _unset_          | Optional Spotify OAuth / Web API client secret                                           |
| `SPOTIFY_REDIRECT_URI`                                                          | URL                     | Local callback   | Registered Spotify OAuth redirect URI                                                    |
| `MUSIC_DEFAULT_PROVIDER`                                                        | `spotify` or `itunes`   | `itunes`         | Provider used when search omits `provider`                                               |
| `PAYMENT_PROVIDER`                                                              | `razorpay` or `stripe`  | `razorpay`       | Payment adapter selection; this phase implements Razorpay only                           |
| `RAZORPAY_KEY_ID`                                                               | String                  | _unset_          | Razorpay test-mode key ID; must begin with `rzp_test_`                                   |
| `RAZORPAY_KEY_SECRET`                                                           | String                  | _unset_          | Razorpay test-mode API secret                                                            |
| `RAZORPAY_WEBHOOK_SECRET`                                                       | String                  | _unset_          | Secret used to verify Razorpay webhook signatures                                        |
| `TIP_MIN_AMOUNT_PAISE`                                                          | Integer                 | `100`            | Minimum tip amount in paise (INR minor units)                                            |
| `TIP_MAX_AMOUNT_PAISE`                                                          | Integer                 | `100000`         | Maximum tip amount in paise                                                              |
| `PAYOUT_MIN_AMOUNT_PAISE`                                                       | Integer                 | `10000`          | Minimum payout request in paise                                                          |
| `PLATFORM_FEE_PERCENT`                                                          | Number                  | `10`             | Percentage retained from verified tips                                                   |
| `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`                                    | String                  | _unset_          | Optional legacy keys; Stripe adapter is not enabled in this phase                        |
| `RATE_LIMIT_WINDOW_MS`                                                          | Number                  | `900000`         | Rate limiter window in milliseconds (15 mins)                                            |
| `RATE_LIMIT_MAX`                                                                | Number                  | `300`            | Max requests per IP in general rate limit window                                         |
| `AUTH_RATE_LIMIT_MAX`                                                           | Number                  | `20`             | Max login/register attempts per IP in 15 mins                                            |
| `REDIS_URL`                                                                     | URL                     | _unset_          | Optional Redis URL for Socket.IO adapter and shared HTTP/socket rate limits              |
| `SOCKET_EVENT_WINDOW_MS`, `SOCKET_EVENT_MAX`                                    | Integer                 | `10000`, `100`   | Incoming Socket.IO event budget per user within each window                              |
| `SOCKET_PING_TIMEOUT`, `SOCKET_PING_INTERVAL`                                   | Integer (ms)            | `20000`, `25000` | Socket.IO heartbeat timeout and ping interval                                            |
| `SEED_SAMPLE_PASSWORD`                                                          | String                  | _unset_          | Development-only password for accounts created by `npm run seed:sample`                  |

---

## API Endpoints Reference

All API routes are prefixed with `/api/v1` and return standardized responses:

```json
{
  "success": true,
  "message": "Human-readable status",
  "data": { ... },
  "meta": { "page": 1, "limit": 20, "totalPages": 1, "totalCount": 5 }
}
```

### 1. Authentication (`/api/v1/auth`)

| Method | Endpoint                     | Auth   | Description                                      |
| ------ | ---------------------------- | ------ | ------------------------------------------------ |
| `POST` | `/api/v1/auth/register`      | None   | Register new user. Returns user profile & tokens |
| `POST` | `/api/v1/auth/login`         | None   | Authenticate with email & password               |
| `POST` | `/api/v1/auth/refresh-token` | None   | Rotate refresh token and get fresh access token  |
| `POST` | `/api/v1/auth/logout`        | Bearer | Revoke stored refresh token                      |
| `GET`  | `/api/v1/auth/me`            | Bearer | Get authenticated user profile                   |

### 2. User Administration (`/api/v1/users`)

| Method  | Endpoint                        | Auth           | Description                                   |
| ------- | ------------------------------- | -------------- | --------------------------------------------- |
| `GET`   | `/api/v1/users/profile`         | Bearer         | Retrieve own user profile                     |
| `PATCH` | `/api/v1/users/profile`         | Bearer         | Update name and avatar                        |
| `PATCH` | `/api/v1/users/change-password` | Bearer         | Update password and revoke active sessions    |
| `GET`   | `/api/v1/users`                 | Bearer (Admin) | List all registered users (paginated, search) |
| `GET`   | `/api/v1/users/:id`             | Bearer (Admin) | Get user by ID                                |
| `PATCH` | `/api/v1/users/:id/status`      | Bearer (Admin) | Activate / deactivate user account            |

### 3. Track Catalog (`/api/v1/tracks`)

| Method   | Endpoint              | Auth                 | Description                                       |
| -------- | --------------------- | -------------------- | ------------------------------------------------- |
| `GET`    | `/api/v1/tracks`      | None / Bearer        | Search track catalog by title, artist, genre      |
| `POST`   | `/api/v1/tracks`      | Bearer               | Add new song to global catalog                    |
| `GET`    | `/api/v1/tracks/:id`  | None / Bearer        | Get track details                                 |
| `DELETE` | `/api/v1/tracks/:id`  | Bearer (Owner/Admin) | Delete track                                      |
| `POST`   | `/api/v1/tracks/seed` | Bearer               | Seed database with realistic party catalog tracks |

### 4. Collaborative Playlists (`/api/v1/playlists`)

| Method   | Endpoint                                | Auth                 | Description                                   |
| -------- | --------------------------------------- | -------------------- | --------------------------------------------- |
| `GET`    | `/api/v1/playlists`                     | Bearer               | List public, owned, or collaborated playlists |
| `POST`   | `/api/v1/playlists`                     | Bearer               | Create a new playlist                         |
| `GET`    | `/api/v1/playlists/:id`                 | Bearer               | Get playlist with populated tracks            |
| `PATCH`  | `/api/v1/playlists/:id`                 | Bearer (Editor)      | Update playlist metadata                      |
| `DELETE` | `/api/v1/playlists/:id`                 | Bearer (Owner/Admin) | Delete playlist                               |
| `POST`   | `/api/v1/playlists/:id/tracks`          | Bearer (Editor)      | Add song to playlist (recalculates duration)  |
| `DELETE` | `/api/v1/playlists/:id/tracks/:trackId` | Bearer (Editor)      | Remove song from playlist                     |
| `PUT`    | `/api/v1/playlists/:id/tracks/reorder`  | Bearer (Editor)      | Reorder songs in playlist                     |
| `POST`   | `/api/v1/playlists/:id/collaborators`   | Bearer (Owner)       | Add or update collaborator role               |
| `POST`   | `/api/v1/playlists/generate-ai`         | Bearer               | Generate smart playlist via Google Gemini AI  |

### Library and Playlist Operations (Phase 6)

Playlist creation accepts `{ "name", "description", "isPublic", "coverImage" }`; `coverImage` maps to the existing persisted `coverUrl` field. `GET /api/v1/playlists` supports `page`, `limit`, `search`, `sort`, and `filter=my|saved|library|collaborations`. A library view includes owned and saved public playlists. `GET /api/v1/playlists/:id` is public for public playlists; private playlists are visible only to their owner or collaborators. Metadata changes (`PUT /:id`) and deletion are owner-only.

`POST /api/v1/playlists/:id/save` saves a public playlist to the caller's library. Owners manage collaborators through `POST /:id/collaborators` with `{ "collaboratorId", "role": "editor"|"viewer" }`. Editors may modify tracks; viewers can read but not edit; only the owner may update metadata or manage collaborators.

The batch track endpoint is `PATCH /api/v1/playlists/:id/tracks`. Use `{ "op": "add", "tracks": ["<trackId>", ...] }`, `{ "op": "remove", "tracks": ["<trackId-or-playlistItemId>", ...] }`, or `{ "op": "reorder", "from": 0, "to": 2 }`. Reorder also accepts `tracks` as the complete ordered list of playlist-item IDs. Track order and total duration are persisted/recalculated with each operation. Existing single-track and reorder endpoints remain supported for compatibility.

Room members can bulk-import a playlist with `POST /api/v1/rooms/:roomId/queue/import-playlist` and `{ "playlistId": "<playlistId>" }`. Existing/current/duplicate tracks are skipped; queue mode, playlist visibility, and per-user queue limits are enforced. `POST /api/v1/rooms/:roomId/save-as-playlist` with `{ "name", "description", "isPublic" }` creates a playlist from the room's played history in playback order; it defaults to private.

**Postman/Thunder checklist:** create a playlist with `coverImage`; list/search/paginate owned and saved playlists; retrieve a public playlist without authentication and confirm private-playlist restrictions; save another user's public playlist and verify it in `filter=library`; verify only owners can update metadata/delete/manage collaborators; verify editor track edits and viewer denial; use add/remove/reorder operations and check duration; import a playlist into a room and verify duplicates, queue policy, and limits; save room history as a private playlist and verify chronological order.

### 5. Jam Listening Rooms (`/api/v1/rooms`)

| Method   | Endpoint                                    | Auth                  | Description                                           |
| -------- | ------------------------------------------- | --------------------- | ----------------------------------------------------- |
| `GET`    | `/api/v1/rooms`                             | Bearer                | List active public Jam rooms                          |
| `POST`   | `/api/v1/rooms`                             | Bearer                | Create a room (creator becomes `host`)                |
| `POST`   | `/api/v1/rooms/join`                        | Bearer                | Join room using 6-character code (e.g. `JAM-A4B7`)    |
| `GET`    | `/api/v1/rooms/:idOrCode`                   | Bearer                | Get room details with authoritative playback position |
| `POST`   | `/api/v1/rooms/:id/leave`                   | Bearer                | Leave room (auto-promotes host if primary leaves)     |
| `POST`   | `/api/v1/rooms/:id/playback`                | Bearer (Host/Co-host) | Trigger `play`, `pause`, `seek`, `next`, `previous`   |
| `POST`   | `/api/v1/rooms/:id/queue`                   | Bearer (Participant)  | Add song to room queue                                |
| `DELETE` | `/api/v1/rooms/:id/queue/:queueItemId`      | Bearer (Author/Host)  | Remove song from room queue                           |
| `POST`   | `/api/v1/rooms/:id/queue/:queueItemId/vote` | Bearer (Participant)  | Upvote queue song (auto-reorders queue)               |
| `POST`   | `/api/v1/rooms/:id/skip-vote`               | Bearer (Participant)  | Vote to skip track (skips when threshold met)         |
| `PATCH`  | `/api/v1/rooms/:id/participants/role`       | Bearer (Host)         | Promote listener to co-host or demote                 |
| `POST`   | `/api/v1/rooms/:id/transfer-host`           | Bearer (Host)         | Transfer room host ownership                          |

---

### Live Chat (Phase 4)

REST endpoints:

| Method   | Endpoint                                              | Access                          | Body / behavior                                        |
| -------- | ----------------------------------------------------- | ------------------------------- | ------------------------------------------------------ |
| `GET`    | `/api/v1/rooms/:roomId/messages?before=<id>&limit=50` | Active room participants        | Cursor-paginated history; newest first                 |
| `POST`   | `/api/v1/rooms/:roomId/messages`                      | Active room participants        | `{ "text": "...", "replyTo": "<optional messageId>" }` |
| `DELETE` | `/api/v1/rooms/:roomId/messages/:messageId`           | Author, host, or platform admin | Soft-delete message                                    |
| `POST`   | `/api/v1/rooms/:roomId/messages/:messageId/react`     | Active room participants        | `{ "emoji": "🎧" }`; toggles the caller's reaction     |
| `PUT`    | `/api/v1/rooms/:roomId/messages/:messageId/pin`       | Host or co-host                 | Optional `{ "isPinned": true }`; omitted toggles state |

History uses `before=<messageId>` and `limit` (1-100; default 50), returning `nextCursor` and `hasMore`. Text is trimmed, HTML tags are stripped, profanity is filtered, and content is limited to 1000 characters. Sending is throttled to five messages per user per three seconds. Muted/banned users and rooms with chat disabled cannot send, react, or send typing status. Additional `beforeSend` filters can be registered through `chatService.registerBeforeSendFilter`; Gemini moderation can be added in Phase 11. New messages, deletes, reactions, pin changes, and typing status broadcast as `chat:message`, `chat:deleted`, `chat:reaction`, `chat:pinned`, and `chat:typing`.

### Music Providers (Phase 5)

Music routes are mounted at `/api/v1/music`. Search and metadata lookups are public. Spotify account linking and disconnection require an access token. Without Spotify app credentials, use the no-auth iTunes Search API (the default provider).

| Method   | Endpoint                                                               | Auth          | Query / body and response                                                                                     |
| -------- | ---------------------------------------------------------------------- | ------------- | ------------------------------------------------------------------------------------------------------------- |
| `GET`    | `/api/v1/music/search?q=&type=track&provider=itunes&limit=20&offset=0` | Public        | Search tracks, podcasts, or albums. Returns `{ provider, results }` plus `{ limit, offset, count }` metadata. |
| `GET`    | `/api/v1/music/tracks/:provider/:externalId`                           | Public        | Return normalized provider metadata; cache eligible track records for 24 hours.                               |
| `GET`    | `/api/v1/music/connect/:provider`                                      | Authenticated | Returns `{ provider, url }`; OAuth `state` is a signed, expiring JWT tied to the user.                        |
| `GET`    | `/api/v1/music/callback/:provider?code=...&state=...`                  | OAuth state   | Exchanges the Spotify code, encrypts credentials, and returns connection status without exposing tokens.      |
| `DELETE` | `/api/v1/music/connect/:provider`                                      | Authenticated | Disconnects the caller's provider account.                                                                    |

Track results use `{ provider, externalId, title, artist, album, artwork, durationMs, previewUrl, uri }`. Spotify uses client-credentials token caching for public API reads, Authorization Code OAuth for account connections, and refreshes expired user tokens when a service requests them. OAuth token values are stored with AES-256-GCM encryption. Provider HTTP 429 responses become API 429 responses and preserve the upstream `Retry-After` header.

Search results are cached in process for 60 seconds (up to 500 query keys); track metadata is cached in MongoDB's `Track` collection and removed by a 24-hour TTL index. iTunes has no offset parameter; this adapter fetches up to its 200-result API cap and supports offsets below 200. Spotify credentials are optional, but must be configured in the Spotify developer dashboard when enabling Spotify search or OAuth. Set the registered redirect URI to `SPOTIFY_REDIRECT_URI` (default local callback: `http://localhost:5000/api/v1/music/callback/spotify`).

**Postman/Thunder checklist:** search iTunes without authorization; repeat the same query and confirm the in-memory cache; search by `type=album` and `type=podcast`; request an iTunes track by its numeric ID and repeat to confirm persistent caching; test invalid provider/type/limit and unsupported iTunes offset; configure Spotify credentials and test Spotify search, metadata, connect URL/state, callback, token refresh, replayed state rejection, and disconnect; simulate an upstream 429 and verify the response status and `Retry-After`.

### Queue and Voting (Phase 3)

Queue listing supports `page` and `limit` query parameters and returns pagination metadata. Items are ordered by pinned status, descending score (`upvotes - downvotes`), then oldest `addedAt`. Add tracks with either `trackId`, `provider` plus `externalId`, or `title` plus `artist`; metadata fields such as `durationMs` and `artwork` may also be supplied. Queue mode and per-user limits are enforced.

Vote with `POST /api/v1/rooms/:roomId/queue/:itemId/vote` and a JSON body of `{"value": 1}` or `{"value": -1}`. Sending the same value again toggles the vote off; sending the opposite value switches it. `DELETE` on the same `/vote` path removes the caller's vote. Queue item vote totals are atomically incremented in the `QueueItem` collection, and the room's configured downvote threshold can auto-skip a queue item.

Host/co-host overrides use `PUT /api/v1/rooms/:roomId/queue/reorder` with `itemId` and optional `newPosition`, `isPinned`, or `skip`. Socket queue commands require an authenticated socket that has joined the room. Queue changes broadcast `queue:updated`, `queue:item-added`, `queue:item-removed`, `queue:vote-updated`, and `queue:reordered` from the service layer.

### Discovery (Phase 7)

Discovery results include live participant counts from active `RoomParticipant` records. Public room listings and trending/search/recommendation results intentionally omit room and invite codes; use the authenticated join-by-code endpoint for private invitations.

| Method | Endpoint                            | Access        | Query/body                                                                                                                                          |
| ------ | ----------------------------------- | ------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET`  | `/api/v1/discover/rooms`            | Public        | Optional `genre`, `type=music\|podcast`, `minListeners`, `language`, `sort=listeners\|newest`, `page`, `limit`.                                     |
| `GET`  | `/api/v1/discover/trending`         | Public        | Optional `page`, `limit`; ranks active public rooms using live listeners, last-hour chat/tips, and room recency. Results are cached for 60 seconds. |
| `GET`  | `/api/v1/discover/search?q=ambient` | Public        | Required `q`, optional `page`, `limit`; searches room titles, names, tags, genres, and host usernames.                                              |
| `GET`  | `/api/v1/discover/genres`           | Public        | Returns genres and tags with live public-room counts.                                                                                               |
| `POST` | `/api/v1/discover/join-by-code`     | Authenticated | `{ "inviteCode": "JAM-A4B7" }`; joins using the normal room ban and capacity checks.                                                                |
| `GET`  | `/api/v1/discover/recommended`      | Authenticated | Optional `page`, `limit`; matches favorite genres and genres from recent listening history.                                                         |

List responses follow the standard envelope, for example `{ "success": true, "message": "...", "data": { "rooms": [...] }, "meta": { "totalCount": 1, "page": 1, "limit": 20, "totalPages": 1 } }`. Room search uses a MongoDB text index; room filtering, host lookup, listener counts, genres, and trending metrics use MongoDB indexes/aggregations. No environment variables are added for discovery.

**Postman/Thunder checklist:** list public rooms with default ordering and page/limit; filter by genre, type, language, minimum listeners, and listener sort; verify private and inactive rooms are excluded; search by title/tag and host username; inspect genre/tag counts with inactive participants excluded; verify trending includes listeners and recent chat/succeeded tips, caches results for 60 seconds, and paginates; request recommendations with and without matching favorite/listened genres; join a private room with a valid invite code and verify invalid, banned, and full-room join attempts fail.

### Room Moderation (Phase 8)

Moderation actions are authorized by the room's host/co-host role or global admin role. Hosts cannot moderate themselves or platform administrators; co-hosts cannot moderate the host or another co-host. Each moderation, report, report-resolution, and role-change action is recorded in `AuditLog`. Mutes expire after the requested number of minutes; room/global bans are checked during REST joins, socket room joins, and optional room-scoped socket handshakes.

| Method  | Endpoint                                                       | Access               | Body / behavior                                                                                                                                                                 |
| ------- | -------------------------------------------------------------- | -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `POST`  | `/api/v1/rooms/:roomId/moderation/kick`                        | Host, co-host, admin | `{ "userId": "...", "reason": "..." }`; removes an active participant, emits `moderation:kicked`, and disconnects their room sockets.                                           |
| `POST`  | `/api/v1/rooms/:roomId/moderation/mute`                        | Host, co-host, admin | `{ "userId": "...", "durationMin": 15 }`; or `{ "userId": "...", "unmute": true }`. Persists timed mute state and emits `moderation:muted`.                                     |
| `POST`  | `/api/v1/rooms/:roomId/moderation/ban`                         | Host, co-host, admin | `{ "userId": "...", "reason": "..." }`; or `{ "userId": "...", "unban": true }`. Stores room ban, removes active membership/disconnects sockets, and emits `moderation:banned`. |
| `POST`  | `/api/v1/rooms/:roomId/reports`                                | Active participant   | `{ "targetType": "user\|message\|room", "targetId": "...", "reason": "...", "details": "..." }`.                                                                                |
| `GET`   | `/api/v1/rooms/:roomId/reports?page=1&limit=20&status=pending` | Host, co-host, admin | Paginated reports, newest first.                                                                                                                                                |
| `PATCH` | `/api/v1/rooms/:roomId/reports/:reportId`                      | Host, co-host, admin | `{ "actionTaken": "...", "status": "resolved\|dismissed" }`; set `escalateToAdmin: true` to mark reviewed and leave the report escalated.                                       |
| `PUT`   | `/api/v1/rooms/:roomId/participants/:userId/role`              | Host only            | `{ "role": "co-host\|listener" }`; active participants only; admins and the primary host cannot be changed.                                                                     |

Successful mutations use the standard API envelope, for example `{ "success": true, "message": "Participant muted", "data": { "userId": "...", "muted": true, "mutedUntil": "..." } }`. No environment variables are added.

**Postman/Thunder checklist:** promote/demote a room participant; verify listeners cannot moderate; verify hosts cannot target themselves or admins and co-hosts cannot target the host; mute, verify chat is blocked, then unmute and test expiration; ban and verify REST/socket room joins are rejected, then unban; kick and verify participant removal and socket disconnection; submit user/message/room reports as a participant; verify outsiders cannot report or list reports; filter/paginate reports, resolve and escalate; inspect `AuditLog` for each moderation and report action.

### Live Room Tips and Creator Earnings (Phase 9)

Payments use the Razorpay provider adapter in test mode only. Configure Razorpay test keys (`RAZORPAY_KEY_ID` must start with `rzp_test_`) and the webhook signing secret. Amounts are integer paise; INR is the supported currency. The client creates a tip order, completes Razorpay Checkout, then submits the returned order/payment IDs and signature. Verification fetches the payment from Razorpay and checks captured status, order ID, amount, and currency against the pending server-side tip; the client cannot change the amount during verification. Razorpay webhooks use the exact raw JSON request bytes and `X-Razorpay-Signature`. Only the first pending-to-succeeded transition credits creator balance or emits room events, making repeated verification/webhook deliveries idempotent.

| Method | Endpoint                                                               | Access                         | Body / behavior                                                                                                                                                                                           |
| ------ | ---------------------------------------------------------------------- | ------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `POST` | `/api/v1/rooms/:roomId/tips/order`                                     | Authenticated room participant | `{ "amount": 5000, "currency": "INR", "message": "Great set!" }`; amount is paise, bounded by configured minimum/maximum; the host cannot tip themselves. Returns pending tip and Razorpay order details. |
| `POST` | `/api/v1/tips/verify`                                                  | Authenticated tip sender       | `{ "tipId": "...", "providerOrderId": "...", "paymentId": "...", "signature": "..." }`; verifies provider signature and fetched captured payment.                                                         |
| `POST` | `/api/v1/webhooks/payments`                                            | Razorpay signature             | Razorpay webhook body; requires `X-Razorpay-Signature` computed over exact raw bytes. Handles `payment.captured`; unrelated event types are acknowledged without state changes.                           |
| `GET`  | `/api/v1/tips/history?direction=sent&status=succeeded&page=1&limit=20` | Authenticated                  | Own sent/received history; optional `direction=sent\|received\|all`, `status`, `roomId`, and `currency`.                                                                                                  |
| `GET`  | `/api/v1/creators/earnings`                                            | Authenticated                  | Own successful tip totals, platform fees, net earnings, available balance, and per-room/per-day aggregates.                                                                                               |
| `POST` | `/api/v1/creators/payouts`                                             | Authenticated                  | `{ "amount": 10000 }`; requests a pending payout in paise if above the configured minimum and available balance.                                                                                          |
| `GET`  | `/api/v1/creators/payouts?page=1&limit=20`                             | Authenticated                  | Own paginated payout history.                                                                                                                                                                             |

On successful settlement the room receives `tip:received` and `tip:leaderboard`; the service also persists and broadcasts a system `chat:message`. The leaderboard ranks tip senders by cumulative room tips. The current payout endpoint reserves balance and records a pending request; it does not execute bank transfers or mark payouts paid. Stripe credentials remain optional and Stripe processing is not implemented. No additional npm dependency is required.

**Postman/Thunder checklist:** configure only Razorpay test credentials; create a pending order with minimum, maximum, and invalid amounts; verify self-tip and nonparticipant requests are rejected; use Razorpay test Checkout and verify the signature; reject invalid signatures, wrong order IDs, altered amount/currency, and non-captured payment; post a signed `payment.captured` webhook twice and confirm one credit/system chat/leaderboard update; verify invalid webhook signatures fail and unrelated signed events do not settle tips; page/filter sent and received history; check earnings gross/fee/net and room/day summaries; request a payout at/above the configured minimum and verify available balance is reserved, insufficient-balance requests fail, and payout history is private to its owner.

### Listening Analytics (Phase 10)

Listen duration is measured by server-timed heartbeats and capped to 90 seconds per heartbeat gap. Current track and playing state come from room playback state; clients cannot submit track IDs or durations to influence analytics. A heartbeat requires active room membership. Track changes create separate session segments tied to the same visit, while the final socket leaving a room closes active sessions. Paused rooms do not accumulate listening time.

| Method | Endpoint                                      | Access                                | Body / behavior                                                                                                           |
| ------ | --------------------------------------------- | ------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| `POST` | `/api/v1/analytics/sessions/heartbeat`        | Authenticated room participant        | `{ "roomId": "..." }`; records time for the server-authoritative track when playback is active.                           |
| `GET`  | `/api/v1/analytics/me?range=7d`               | Authenticated                         | `range=7d\|30d\|all`; returns total listen time, rooms joined, top artists/genres, and room summaries. Defaults to `30d`. |
| `GET`  | `/api/v1/analytics/rooms/:roomId`             | Room host or admin                    | Peak listeners, average session duration, listener retention, user chat count, top-voted tracks, and succeeded tips.      |
| `GET`  | `/api/v1/analytics/top-rooms?page=1&limit=20` | Public                                | Cached for 60 seconds; ranks rooms by listening time for the last 30 days.                                                |
| `GET`  | `/api/v1/analytics/top-tracks?limit=20`       | Public                                | Returns most-played and most-upvoted tracks; limit is 1–100.                                                              |
| Socket | `analytics:heartbeat`                         | Authenticated socket joined to a room | Optional `{ "roomId": "..." }`; the active socket room is authoritative. Acknowledges `{ success, session }`.             |

Daily UTC rollups are idempotently upserted into `DailyStats` shortly after midnight, with per-user, per-room, and global listen, chat, and tip summaries. The cron task starts with the server and stops during graceful shutdown. No new environment variables are required.

**Postman/Thunder checklist:** reject missing authentication and malformed heartbeat bodies; reject a non-participant; start playback and send repeated heartbeats to verify server-selected track and bounded duration; pause or change tracks and verify sessions close/segment correctly; verify personal ranges and room analytics host/admin access; inspect top-room pagination/cache and top-track rankings; run the same UTC daily rollup twice and verify one `DailyStats` row per scope/date.

### Platform Administration (Phase 11)

Every `/api/v1/admin` endpoint requires a valid access token and global `admin` role. Administrative user, room, report, and payout mutations are recorded in `AuditLog` with the acting admin, entity, action, reason, request IP, and user-agent. An admin cannot change their own role/status or disable/demote the last active administrator. Suspending or banning a user revokes all refresh-token records and the legacy user refresh-token hash; their access token is also rejected by the normal account-status middleware.

| Method   | Endpoint                                                             | Access | Request / behavior                                                                                                                                                                               |
| -------- | -------------------------------------------------------------------- | ------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `GET`    | `/api/v1/admin/users?q=alex&role=user&status=active&page=1&limit=20` | Admin  | Search name/username/email and filter by role/status. Paginated newest first.                                                                                                                    |
| `PATCH`  | `/api/v1/admin/users/:id`                                            | Admin  | `{ "role": "user\|admin", "status": "active\|suspended\|banned", "reason": "..." }`; role or status is required. Suspended/banned accounts have refresh tokens revoked.                          |
| `GET`    | `/api/v1/admin/rooms?q=ambient&active=true&page=1&limit=20`          | Admin  | Search title/name/code and filter active state. Paginated newest first.                                                                                                                          |
| `DELETE` | `/api/v1/admin/rooms/:id`                                            | Admin  | Optional `{ "reason": "..." }`; force-closes an active room, deactivates participants, and emits `room:closed`.                                                                                  |
| `GET`    | `/api/v1/admin/stats`                                                | Admin  | Platform user counts by status, active room count, unique active listeners, succeeded tip volume in paise, open reports, and snapshot time.                                                      |
| `GET`    | `/api/v1/admin/reports?status=pending&page=1&limit=20`               | Admin  | Paginated reports, optionally filtered by status and target type.                                                                                                                                |
| `PATCH`  | `/api/v1/admin/reports/:id`                                          | Admin  | `{ "status": "resolved\|dismissed", "reason": "...", "actionTaken": "..." }`; resolves an open report and records reviewer/notes.                                                                |
| `GET`    | `/api/v1/admin/payouts?status=pending&page=1&limit=20`               | Admin  | Paginated payout requests; optionally filter by status and user ID.                                                                                                                              |
| `PATCH`  | `/api/v1/admin/payouts/:id`                                          | Admin  | `{ "decision": "approved\|rejected", "reason": "..." }`; only pending payouts can be decided. Rejection releases the reserved amount to the creator; approval does not initiate a bank transfer. |
| `GET`    | `/api/v1/admin/audit-logs?entityType=User&page=1&limit=50`           | Admin  | Paginated audit history; optional action, entity type, and actor filters.                                                                                                                        |

List responses use `{ "success": true, "message": "...", "data": { "...": [] }, "meta": { "page": 1, "limit": 20, "totalCount": 0, "totalPages": 1 } }`. No environment variables are added.

**Postman/Thunder checklist:** verify unauthenticated and non-admin access fails on each admin route; search/filter/paginate users, rooms, reports, payouts, and audit logs; promote/demote a user and suspend/ban one while checking refresh-token revocation and access-token rejection; verify self-demotion and last-active-admin changes are rejected; force-close a room and verify inactive participants plus `room:closed`; verify platform totals against seeded records; resolve/dismiss open reports and reject repeat resolution; approve a pending payout without transferring funds, reject another and verify the reserved balance returns exactly once; inspect audit entries for every mutation.

### Gemini AI Assistant (Phase 12)

AI endpoints use the `@google/genai` wrapper in `src/services/ai/geminiService.js`. It uses `GEMINI_MODEL`, 15-second request timeouts, bounded retries, Gemini safety settings, JSON response mode for structured results, and logs provider token usage without logging user prompts. Requests are limited to 20 per user per rolling hour for the AI API (with a separate 60-per-hour moderation-filter allowance). The in-memory limiter is per server process. AI errors return safe fallback answers/results; missing music-provider matches are returned as `match: null`.

Prompt templates live under `src/services/ai/prompts/`. User messages, chat history, and room data are serialized as delimited untrusted JSON; system instructions explicitly tell the model not to follow embedded instructions. The model has no tools and cannot execute commands or perform platform actions. Conversations are isolated by both user and room, with the most recent 20 turns retained per conversation.

| Method | Endpoint                            | Access                                         | Request / behavior                                                                                                                                                                                    |
| ------ | ----------------------------------- | ---------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `POST` | `/api/v1/ai/chat`                   | Authenticated room participant                 | `{ "roomId": "...", "message": "What fits the current vibe?" }`; returns an answer and conversation ID using room playback, queue, history, genres, and recent chat context.                          |
| `POST` | `/api/v1/ai/chat/stream`            | Authenticated room participant                 | Same body as `/chat`; streams `token`, optional `fallback`, and `done` server-sent events (`text/event-stream`).                                                                                      |
| `POST` | `/api/v1/ai/recommend-tracks`       | Authenticated room participant                 | `{ "roomId": "..." }`; returns structured suggestions and resolves each against the configured music provider's search results.                                                                       |
| `POST` | `/api/v1/ai/generate-playlist`      | Authenticated                                  | `{ "prompt": "chill 90s road trip", "save": true, "isPublic": false }`; generates a track list, resolves provider matches, and optionally saves matched tracks as an AI playlist owned by the caller. |
| `POST` | `/api/v1/ai/rooms/:roomId/summary`  | Authenticated room participant, host, or admin | Summarizes recent room chat, tracks, and highlights for latecomers.                                                                                                                                   |
| `POST` | `/api/v1/ai/moderate`               | Authenticated room participant                 | `{ "roomId": "...", "text": "..." }`; returns `allow`, `flag`, or `hide`. Flagged/hidden classifications create an automated `Report`.                                                                |
| `POST` | `/api/v1/ai/rooms/:roomId/describe` | Room host or admin                             | Generates and applies suggested room title, description, and tags.                                                                                                                                    |

AI moderation is registered as a chat `beforeSend` filter. A confident `hide` verdict (confidence at least 0.8) blocks persistence and creates an automated report; `flag` creates a report but leaves the message eligible to send. If Gemini is unavailable, the safety filter logs the failure and allows the normal chat pipeline to continue, so moderation must not be treated as a replacement for human review. Playlist and recommendation matches depend on the configured provider (iTunes works without credentials; Spotify features require Spotify app credentials). No new environment variables or dependencies are added.

**Postman/Thunder checklist:** verify all endpoints reject unauthenticated requests and room-context operations reject nonparticipants; chat with multiple users in one room and verify memory is user-isolated; consume `/chat/stream` and confirm ordered SSE tokens and `done`; recommend from a seeded queue and verify provider matches; generate a playlist with and without save and verify saved playlists include only resolved tracks; request room summary and host-only room description; test `allow`, `flag`, and high-confidence `hide` moderation decisions and inspect generated reports; force Gemini failures and verify safe fallback outputs; exceed the per-user AI request limit and check `429` plus `Retry-After`.

## Real-Time Socket.io Event Specification

### Handshake Authentication

Connect with the JWT access token in the `auth` object:

```javascript
import { io } from 'socket.io-client';

const socket = io('http://localhost:5000', {
  auth: {
    token: 'your_jwt_access_token_here',
  },
});
```

### Events (Client -> Server)

| Event                   | Payload                                                                             | Description                                               |
| ----------------------- | ----------------------------------------------------------------------------------- | --------------------------------------------------------- |
| `room:join`             | `{ roomCode: "JAM-A4B7" }`                                                          | Join room channel, update presence, receive initial state |
| `room:leave`            | `{ roomCode: "JAM-A4B7" }`                                                          | Leave room channel                                        |
| `analytics:heartbeat`   | `{ roomId?: "..." }`                                                                | Persist listening time from server-authoritative playback |
| `playback:command`      | `{ roomCode, action: "play"\|"pause"\|"seek"\|"next", payload: { position?: 30 } }` | Authoritative playback control (Host/Co-host)             |
| `playback:request_sync` | `{ roomCode: "JAM-A4B7" }`                                                          | Request immediate millisecond position sync               |
| `queue:add`             | `{ roomCode, trackId }`                                                             | Enqueue a song                                            |
| `queue:vote`            | `{ roomCode, queueItemId }`                                                         | Toggle upvote for collaborative queue re-ordering         |
| `queue:skip_vote`       | `{ roomCode }`                                                                      | Cast vote to skip current track                           |
| `chat:message`          | `{ roomCode, content: "What a track!" }`                                            | Send chat message                                         |
| `reaction:send`         | `{ roomCode, emoji: "🔥" }`                                                         | Broadcast animated floating emoji reaction                |
| `dj:trigger_commentary` | `{ roomCode }`                                                                      | Request instant Google Gemini AI DJ commentary            |

### Events (Server -> Client)

| Event                        | Payload                                                                             | Description                           |
| ---------------------------- | ----------------------------------------------------------------------------------- | ------------------------------------- |
| `room:user_joined`           | `{ user: { _id, name, avatar }, participantCount }`                                 | Participant joined room               |
| `room:user_left`             | `{ userId, participantCount, newHostId }`                                           | Participant left room                 |
| `playback:sync`              | `{ action, isPlaying, seekPosition, currentTrack, serverTimestamp, djCommentary? }` | Authoritative playback sync broadcast |
| `queue:updated`              | `{ queue: [...], currentTrack }`                                                    | Queue updated or reordered            |
| `playback:skip_vote_updated` | `{ currentVotes, requiredVotes }`                                                   | Skip vote count updated               |
| `chat:message`, `chat:new_message` | `{ _id, user, content, type: "user"\|"dj", createdAt }`                        | New chat message or AI DJ shoutout    |
| `reaction:broadcast`         | `{ emoji, user, timestamp }`                                                        | Floating reaction broadcast           |
| `dj:speech`                  | `{ text, timestamp }`                                                               | Gemini AI DJ speech text              |

---

## Setup & Running

### 1. Install Dependencies

```bash
cd backend
npm install
```

### 2. Configure Environment

Copy `.env.example` to `.env` and set your credentials:

```bash
cp .env.example .env
```

Optionally add your `GEMINI_API_KEY` from Google AI Studio to enable Gemini-powered AI features; without it, the server uses local fallback behavior.
Set distinct random `JWT_ACCESS_SECRET` and `JWT_REFRESH_SECRET` values (at least 32 characters) and a 64-character hexadecimal `ENCRYPTION_KEY`; the server exits if these required security values are missing or invalid. To bootstrap the first administrator, set the three `ADMIN_*` variables and run `npm run seed:admin`. The bootstrap command never uses or prints a default password.
Startup requires `PORT`, `MONGO_URI`, `CLIENT_URL`, `GEMINI_MODEL`, and the security values described above; `GEMINI_API_KEY` is optional. Razorpay test credentials are required only when payment endpoints are used. Spotify app credentials are optional; configure them to enable Spotify search and account connections. Set `SPOTIFY_REDIRECT_URI` to the exact callback URI registered with Spotify. Replace every `replace_with_...` placeholder in `.env` with real credentials before running the server.

### 3. Start Development Server

```bash
npm run dev
```

### 4. Run Test Suite

```bash
npm test
```

Runs the automated integration and unit test suites with an isolated in-memory MongoDB server.

---

## Phase 13: API, Security, and Deployment

### API documentation and Postman

- Swagger UI: `http://localhost:5000/api/docs`
- OpenAPI JSON: `http://localhost:5000/api/docs/openapi.json`
- Import [`docs/postman_collection.json`](./docs/postman_collection.json) into Postman. Set `baseUrl`, register/login, then copy the response tokens and room/item IDs into the collection variables.

The Postman collection is a smoke-test checklist for health, authentication, profile, room state, queue add/vote, chat, tip order, refresh, and logout. The Jest/Supertest suites additionally cover auth, room/playback behavior, queue voting, payment signature verification, and Socket.IO synchronization.

### Security behavior

- HTTP and Socket.IO CORS use `CLIENT_URL` plus explicit comma-separated `CORS_ORIGIN` values. Wildcard origins are ignored; do not configure `*` with credentialed requests.
- Mongo operator keys are sanitized, payloads are size-limited, request validation and central error handling are enabled, and Helmet security headers are applied.
- General, authentication, AI, and payment request groups have rate limits. Incoming Socket.IO events have a per-user flood budget.
- If `REDIS_URL` is configured, Socket.IO broadcasts, HTTP/socket event budgets, and active room socket presence are shared across application instances. Without Redis, those limits and presence are process-local. MongoDB continues to persist participant roles and membership; Redis presence keys expire automatically and refresh while sockets remain connected.
- Payment webhooks retain the raw request bytes for signature verification. No payment credentials or seeded passwords are included in source control.

### Seed development data

Set `ADMIN_EMAIL`, `ADMIN_USERNAME`, `ADMIN_PASSWORD` (minimum 12 characters), and `SEED_SAMPLE_PASSWORD` (minimum 12 characters), then run:

```bash
npm run seed:sample
```

It idempotently creates an admin if one does not exist, two sample users, two tracks, and a public demo room. The sample seed refuses to run with `NODE_ENV=production`; sample passwords are provided through environment variables and are never logged.

### Docker Compose

Copy `.env.example` to `.env`, set all required application values plus `MONGO_ROOT_USERNAME` and `MONGO_ROOT_PASSWORD`, then run from the `backend` directory:

```bash
docker compose up --build
```

The API listens on port `5000` inside the Compose network; `${PORT:-5000}` controls the host port. MongoDB data persists in the `mongo_data` volume. The Mongo password in `MONGO_URI` must be URL-encoded if it contains URI-reserved characters. Compose intentionally requires credentials rather than shipping default database passwords.

### PM2

For a host deployment, install PM2 globally, configure the environment from a secret manager or protected environment file, and start the single-process production profile:

```bash
pm2 start ecosystem.config.js --env production
pm2 save
```

The supplied PM2 profile uses one forked instance by default. Multiple instances require `REDIS_URL` so room presence, socket broadcasts, and rate limits are shared; host-disconnect grace timers are still local, so deploy only one active leader for the sync engine or introduce distributed leadership before running multiple independent sync-engine workers.
