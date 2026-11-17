# SideStage frontend

Responsive React 18 + Vite client for the Collaborative Playlist & Live Listening-Party backend.

## Run locally

1. Run the backend and MongoDB first. Its API should be available at `http://localhost:5000/api/v1`.
2. Copy `.env.example` to `.env` and set:

   ```env
   VITE_API_URL=http://localhost:5000/api/v1
   VITE_SOCKET_URL=http://localhost:5000
   VITE_RAZORPAY_KEY_ID=rzp_test_replace_me
   ```

3. From the repository root, run:

   ```powershell
   npm install --prefix frontend
   npm run frontend:dev
   ```

   Open `http://localhost:5173`. Production assets can be checked with `npm run frontend:build`. Run `npm --prefix frontend run lint` and `npm --prefix frontend run format:check` for code quality checks.

## Foundation

The Vite `@/` alias points to `src/`. ESLint uses the flat config in `eslint.config.js`; Prettier settings live in `.prettierrc.json`. The Tailwind palette uses dark canvas/surfaces with purple and pink accents. Shared primitives live in `src/components/ui/`: Button, Input, Textarea, Select, Modal, Dropdown, Tabs, Badge, Avatar, Tooltip, Skeleton, EmptyState, Pagination, ConfirmDialog, and ErrorBoundary. Toast notifications are configured once in the app root.

The authenticated shell provides sidebar navigation, room search, create-room shortcut, account menu, Socket.IO connection status, and a persistent mini room bar when navigating away from an active room. Razorpay's key ID is a public client-side identifier; do not put payment secrets in `VITE_` environment variables.

## Frontend routes

| Route                                                  | Purpose                                                        | Auth         |
| ------------------------------------------------------ | -------------------------------------------------------------- | ------------ |
| `/auth/login`, `/auth/register`                        | Sign in and create an account                                  | Public       |
| `/auth/forgot-password`, `/auth/reset-password/:token` | Password recovery                                              | Public       |
| `/u/:id`                                               | Public listener profile                                        | Public       |
| `/discover`                                            | Search/discover live rooms, join by code, create a room        | Required     |
| `/room/:roomId`                                        | Live authoritative playback, queue voting, Socket.IO room chat | Required     |
| `/library`, `/library/:playlistId`                     | Playlists and saved library                                    | Required     |
| `/assistant`                                           | AI playlist suggestions                                        | Required     |
| `/analytics`                                           | Personal listening analytics                                   | Required     |
| `/profile`                                             | Edit account profile and favorite genres                       | Required     |
| `/admin`                                               | Platform overview and moderation lists                         | Global admin |

## Backend endpoints consumed

- Auth/profile: `POST /auth/register`, `/auth/login`, `/auth/refresh`, `/auth/logout`, `GET /auth/me`, `PUT /users/me`, `PUT /users/me/password`, `POST /auth/forgot-password`, `POST /auth/reset-password/:token`.
- Public profiles: `GET /users/:id/public`.
- Discover/rooms: `GET /discover/rooms`, `/trending`, `/search`, `/genres`; `POST /discover/join-by-code`; room create/detail/join/leave/state/playback endpoints.
- Live room: queue list/add/remove/vote/reorder/import endpoints; room chat list/send/delete/reaction/pin endpoints.
- Music/library: `GET /music/search`, track/provider connection endpoints, and playlist CRUD/tracks/save endpoints.
- AI: `/ai/chat`, `/ai/recommend-tracks`, `/ai/generate-playlist`, room summary/description, moderation.
- Payments: tip order/verification/history, creator earnings/payouts.
- Analytics: personal/room analytics and top room/track endpoints.
- Admin: user, room, report, payout, stats, and audit log endpoints.

All calls use the shared Axios client. The access token is attached automatically; a single in-flight refresh request rotates refresh tokens and replays 401 responses. Invalid/expired refresh tokens clear the session; temporary network/server errors do not discard a still-stored refresh token.

### Phase 1 auth API contract

All response examples below show the backend's `{ success, message, data? }` envelope. Authenticated requests use `Authorization: Bearer <accessToken>`.

| Method and path                    | Auth                | Body                                                            | Successful response data                 |
| ---------------------------------- | ------------------- | --------------------------------------------------------------- | ---------------------------------------- |
| `POST /auth/register`              | Public              | `{ name, email, username, password }`                           | `{ user, accessToken, refreshToken }`    |
| `POST /auth/login`                 | Public              | `{ email, password }` (`email` also accepts username)           | `{ user, accessToken, refreshToken }`    |
| `POST /auth/refresh`               | Public              | `{ refreshToken }`                                              | `{ user, accessToken, refreshToken }`    |
| `POST /auth/logout`                | Bearer access token | None                                                            | No data; success message                 |
| `GET /auth/me`                     | Bearer access token | None                                                            | `{ user }`                               |
| `PUT /users/me`                    | Bearer access token | Any of `{ name, avatar, bio, preferences: { favoriteGenres } }` | `{ user }`                               |
| `PUT /users/me/password`           | Bearer access token | `{ currentPassword, newPassword }`                              | No data; success message                 |
| `POST /auth/forgot-password`       | Public              | `{ email }`                                                     | No data; non-enumerating success message |
| `POST /auth/reset-password/:token` | Public              | `{ password }`                                                  | No data; success message                 |
| `GET /users/:id/public`            | Public              | None; `id` may be a user ID or username                         | `{ profile }`                            |

Login/register and recovery forms use Zod validation and a live password-strength meter. Suspended/banned account responses appear in an accessible inline alert. Avatar selection generates a local image preview; because this backend exposes no file-upload route, save the avatar by providing a hosted image URL.

Manual auth checks: register then verify token rotation; sign in and reload to confirm startup refresh and `/auth/me`; verify access tokens are absent from local storage; navigate to a protected room while signed out and confirm successful login returns to the requested URL; verify an expired/reused refresh token exits to login; exercise forgot/reset flows including mismatched password confirmation; update profile and password; confirm banned/suspended login errors; visit `/u/:id` signed out; verify `/admin` is restricted to global admins.

### Phase 2 room API contract

All endpoints below are under `/api/v1` and require a valid access token. Responses use the common `{ success, message, data }` envelope.

| Method and path                | Authorization                                              | Body                                                                                                    | Successful response data                                                                                 |
| ------------------------------ | ---------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| `POST /rooms`                  | Authenticated user (creator becomes host)                  | `{ title, description?, type?, genres?, tags?, isPublic?, maxParticipants?, chatEnabled?, queueMode? }` | `{ room }`                                                                                               |
| `GET /rooms/:roomId`           | Authenticated; private-room visibility rules apply         | None                                                                                                    | `{ room }` with user room role and live participant count                                                |
| `PUT /rooms/:roomId`           | Room host                                                  | Any supported room setting, e.g. `{ title, isPublic, chatEnabled, queueMode, maxParticipants }`         | `{ room }`                                                                                               |
| `DELETE /rooms/:roomId`        | Room host or global admin                                  | None                                                                                                    | Success message; clients receive `room:closed`                                                           |
| `POST /rooms/:roomId/join`     | Authenticated; pass invite code/passcode for private rooms | `{ inviteCode?, passcode? }`                                                                            | `{ room }`                                                                                               |
| `POST /rooms/:roomId/leave`    | Authenticated room member                                  | None                                                                                                    | Success message                                                                                          |
| `POST /rooms/:roomId/playback` | Room host or co-host                                       | `{ action: "play" \| "pause" \| "seek" \| "skip" \| "next", positionMs? }`                              | `{ playbackState }`                                                                                      |
| `GET /rooms/:roomId/state`     | Authenticated; room visibility rules apply                 | None                                                                                                    | `{ roomId, currentTrack, positionMs, isPlaying, startedAtServerTime, serverTime, queue, playbackState }` |

Room creation has a live preview and includes genre/tags, public/private visibility, capacity, queue mode, and chat toggle. Playback progress is derived from the server snapshot's `positionMs` and `serverTime`; listeners cannot control playback. Host/co-host progress seeking submits a seek command to the API/socket, never a local authoritative position. The browser audio element only plays available preview/stream URLs; a provider may not expose full-track playback.

Socket events used by the room lifecycle:

| Direction       | Event                                                   | Payload / behavior                                                                                                                            |
| --------------- | ------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| Client → server | `room:join`                                             | `{ roomId, inviteCode? }`; ACK returns `{ success, room, state }`                                                                             |
| Client → server | `room:leave`                                            | `{ roomId }`; emitted when leaving the room lifecycle or closing the tab                                                                      |
| Client → server | `playback:control`                                      | `{ roomId, action, positionMs? }`; server authorizes host/co-host and returns an ACK                                                          |
| Client → server | `sync:ping`                                             | `{ clientTime }`                                                                                                                              |
| Client → server | `sync:request-state`                                    | `{ roomId }`; requests a fresh `room:state` snapshot                                                                                          |
| Server → client | `room:state`, `playback:update`                         | Authoritative room/playback snapshots                                                                                                         |
| Server → client | `participant:joined`, `participant:left`, `room:closed` | Presence and room lifecycle changes                                                                                                           |
| Server → client | `sync:pong`                                             | `{ serverTime, clientTime }`; five samples are collected, the three lowest-RTT offsets are reduced by median, then resampled every 30 seconds |

Room manual checklist: create a public room and a private room; verify the preview reflects room name, visibility, queue mode, and chat; join a private room with its invite code; confirm the host can seek/play/pause/skip and a listener cannot; join from another browser and check participant count/state sync; navigate away and return using the mini room bar; force a socket reconnect and confirm the state refreshes; test copy/share invite and settings update; leave explicitly and close the tab; close the room as host and verify the closed-room dialog redirects to Discover.

### Phase 3 queue API contract

Queue routes are under `/api/v1` and require an authenticated room participant unless the role column says otherwise. Responses follow `{ success, message, data, meta? }`.

| Method and path                            | Authorization                                                 | Body                                                                                  | Successful response data                                                   |
| ------------------------------------------ | ------------------------------------------------------------- | ------------------------------------------------------------------------------------- | -------------------------------------------------------------------------- |
| `GET /rooms/:roomId/queue`                 | Host, co-host, or listener                                    | Optional pagination query: `page`, `limit`                                            | `{ queue, totalItems }` plus pagination metadata; items include `userVote` |
| `POST /rooms/:roomId/queue`                | Joined participant; host/co-host required for host-only rooms | `{ provider, externalId, title, artist, durationMs?, artwork?, album?, previewUrl? }` | `{ queueItem, queue, currentTrack }`                                       |
| `DELETE /rooms/:roomId/queue/:itemId`      | Item adder, host, co-host, or admin                           | None                                                                                  | `{ queue }`                                                                |
| `POST /rooms/:roomId/queue/:itemId/vote`   | Joined participant                                            | `{ value: 1 \| -1 }`                                                                  | `{ hasVoted, userVote, score, upvotes, downvotes, queue }`                 |
| `DELETE /rooms/:roomId/queue/:itemId/vote` | Joined participant                                            | None                                                                                  | `{ itemId, score, upvotes, downvotes, voteCount, queue }`                  |
| `PUT /rooms/:roomId/queue/reorder`         | Host or co-host                                               | `{ itemId, newPosition }`                                                             | `{ queue }`                                                                |

The queue panel displays voter state and score; clicking the same vote removes it, while choosing the opposite vote switches it. Votes are optimistic with rollback on API failure. Socket updates merge queue snapshots and item/vote/reorder changes into the TanStack Query cache. Host/co-host users can drag with pointer or keyboard to reorder; removals are available to the adder and moderators. Queue history is shown below the active lineup. The add-track drawer uses the existing music search endpoint; host-only mode disables it for listeners, while per-user limits and duplicates are enforced by the API and surfaced through its error message.

Queue manual checklist: add tracks as host and listener; verify host-only blocks listener additions; test a duplicate and the per-user queue limit; upvote, downvote, switch direction, and toggle the same vote off; verify counts/score/order update optimistically and rollback after a rejected vote; remove as adder and as host/co-host, then verify unauthorized removal is rejected; drag and keyboard-reorder as host/co-host and confirm listeners cannot reorder; confirm queue changes appear in a second browser via sockets; check current/Up next highlights and recently played history after skipping a track.

### Phase 4 chat API contract

Chat routes are under `/api/v1`. Message listing, sending, reactions, and deletion require room participation; pinning requires the host or a co-host. Responses use `{ success, message, data, meta? }`.

| Method and path                                          | Authorization                                | Request              | Response data                                 |
| -------------------------------------------------------- | -------------------------------------------- | -------------------- | --------------------------------------------- |
| `GET /rooms/:roomId/messages?before=:messageId&limit=40` | Room participant                             | Cursor and page size | `{ messages, nextCursor, hasMore }`           |
| `POST /rooms/:roomId/messages`                           | Room participant; chat enabled and not muted | `{ text, replyTo? }` | `{ message }`                                 |
| `DELETE /rooms/:roomId/messages/:messageId`              | Author, host, or admin                       | None                 | `{ messageId }`                               |
| `POST /rooms/:roomId/messages/:messageId/react`          | Room participant; chat enabled and not muted | `{ emoji }`          | `{ messageId, emoji, hasReacted, reactions }` |
| `PUT /rooms/:roomId/messages/:messageId/pin`             | Host or co-host                              | `{ isPinned }`       | `{ messageId, isPinned }`                     |

The chat panel loads the newest cursor page first and fetches older messages as the scroll reaches the top. It stays pinned to the bottom unless the user scrolls up, in which case incoming messages are counted in a jump-to-latest pill. Sending uses `chat:send` with REST fallback when the socket is unavailable; typing uses debounced `chat:typing`. Message, deletion, reaction, and pin socket events update the TanStack Query cache. Reactions, replies, soft deletion, role badges, system messages, report actions, pinned-message banner, emoji picker, mute/chat-disabled states, and client-side 5-per-3-second feedback are supported.

Chat manual checklist: verify participant-only history and older-page cursor loading; send a regular message and a reply, and confirm it appears once in two connected clients; scroll upward, receive a message, and verify scroll position is retained and the new-message pill appears; test typing indicators and disconnect/reconnect fallback; toggle emoji reactions from both clients; delete as author and host and confirm deleted content remains as a placeholder; pin/unpin as host/co-host and confirm the banner; report a message and confirm the report API accepts it; verify listener controls hide pin, muted users cannot send/react, chat-disabled rooms disable the composer, the character counter stops at 1000, and rate-limit feedback appears after rapid sends; check system messages for joins, tips, and track activity.

### Phase 5 music API contract

| Method and path                                       | Authorization                           | Request                                     | Response data                                                                       |
| ----------------------------------------------------- | --------------------------------------- | ------------------------------------------- | ----------------------------------------------------------------------------------- |
| `GET /music/search?q=&provider=&type=&limit=&offset=` | Public                                  | Search term, provider, type, and pagination | `{ provider, results }`                                                             |
| `GET /music/tracks/:provider/:externalId`             | Public                                  | Provider and external track ID              | `{ track }`                                                                         |
| `GET /music/connections`                              | Authenticated                           | None                                        | `{ connections: [{ provider, providerUserId, profileUrl, product, isConnected }] }` |
| `GET /music/connect/:provider`                        | Authenticated                           | Provider                                    | `{ provider, url }`                                                                 |
| `GET /music/callback/:provider?code=&state=`          | OAuth state validates user and provider | Provider callback parameters                | `{ connection }`                                                                    |
| `DELETE /music/connect/:provider`                     | Authenticated                           | Provider                                    | Disconnect confirmation                                                             |

The room search drawer supports Spotify and iTunes, track/podcast/album types, 300ms debouncing, provider pagination, preview playback, queue addition, and playlist addition. Preview controls share a single audio element so only one sample plays at a time. Playlist saves resolve provider metadata through the track cache first. Profile settings query the authenticated connection list, connect or disconnect Spotify, and the callback route completes OAuth through the backend before returning to the initiating route.

Spotify OAuth callback configuration: set backend `SPOTIFY_REDIRECT_URI` to the frontend callback URL, such as `http://localhost:5173/connect/callback/spotify`, and register that exact URL in the Spotify developer dashboard. The callback page forwards the provider's `code` and signed `state` to `GET /api/v1/music/callback/spotify`; it requires the authenticated session to remain available in the browser. Without Spotify credentials, music search can use iTunes and Spotify connection/search errors are shown with retry guidance.

Music manual checklist: search with debounce and verify requests use the selected provider/type; scroll to load more and retry a failed/rate-limited request; play two different previews and confirm only the latest plays; add a track to the queue and an editable playlist; verify podcasts/albums do not offer queue/playlist track actions; connect Spotify and verify the callback success/error screen returns to settings; disconnect and confirm before tokens are removed; test search and connection failure when Spotify is not configured.

## Phase 6 playlist library

The library has separate **My playlists** and **Saved** tabs, playlist search, create/edit forms with a live cover-image URL preview, and a detail page with public/private state, owner actions, collaborator permissions, and a sortable tracklist. Track additions from music search, removals, and reordering update the playlist cache optimistically and restore it if the request fails. A playlist cover is sent as the API-supported `coverImage` URL; binary image upload is not exposed by the backend.

| Method and path                             | Authorization                                    | Frontend use                                        |
| ------------------------------------------- | ------------------------------------------------ | --------------------------------------------------- |
| `POST /playlists`                           | Authenticated                                    | Create a playlist                                   |
| `GET /playlists?filter=my                   | saved&search=&page=&limit=`                      | Authenticated                                       | Library tabs and search |
| `GET /playlists/:id`                        | Public playlist or authorized owner/collaborator | Playlist detail                                     |
| `PUT /playlists/:id`                        | Owner                                            | Update name, description, cover URL, and visibility |
| `DELETE /playlists/:id`                     | Owner                                            | Delete playlist                                     |
| `PATCH /playlists/:id/tracks`               | Owner/editor                                     | Add/remove tracks and reorder                       |
| `POST /playlists/:id/save`                  | Authenticated                                    | Save a public playlist                              |
| `POST /playlists/:id/collaborators`         | Owner                                            | Add or update a collaborator as editor/viewer       |
| `POST /rooms/:roomId/queue/import-playlist` | Room participant                                 | Import tracks into the room queue                   |
| `POST /rooms/:roomId/save-as-playlist`      | Host UI                                          | Save played room history as a playlist              |

Playlist checklist: create private and public playlists; edit metadata and cover URL and verify the preview; search and switch between My playlists and Saved; add a track from search and from a playlist detail page; remove and drag-reorder tracks, then simulate a failed mutation and confirm rollback; save a public playlist; try owner/editor/viewer controls and add a collaborator by user ID; in a room, import an available playlist and confirm duplicates are skipped; as host, save played history with private and public visibility; verify loading, empty, and API error states.

## Socket.IO events used

The room client authenticates via `handshake.auth.token`, then uses `room:join`, `room:leave`, `sync:ping`, and `sync:request-state`. It consumes room snapshots, `playback:update`, participant joined/left, `queue:updated`, `queue:item-added`, `queue:item-removed`, `queue:vote-updated`, `queue:reordered`, `chat:message`, `chat:deleted`, `chat:reaction`, `chat:pinned`, and `chat:typing`; it sends `chat:send` and debounced `chat:typing`, plus `playback:control` as host/co-host. Playback position is derived from the server's position and server-time anchor; listener controls are disabled.

## Manual smoke checklist

1. Start backend and frontend. Visit `/api/v1/health`, then open the Vite app at port 5173.
2. Register an account, sign out, sign in, reload, and confirm the session restores. Check field validation and the forgot-password flow.
3. Create a public room; verify it opens with host controls. Join it from a second browser/user and check participant count and socket connection indicator.
4. Search music and enqueue a track. Confirm listeners can vote but cannot start/pause/skip; confirm host/co-host playback controls work and position continues from the server anchor.
5. Send chat in both browsers and verify messages arrive once in each client. Try queue votes, chat validation, and room leave/rejoin.
6. Create a playlist, inspect the library, and try the AI playlist generator with a configured Gemini key.
7. Check analytics after listening activity; sign in with an admin account to verify `/admin` is gated and loads platform data.
8. Test an INR tip using Razorpay test checkout credentials; verify only after the provider returns real signature/payment data.
9. Update profile details and favorite genres, then change the password; use the theme toggle and mobile menu at narrow viewport widths and verify keyboard focus, dialog Escape close, and disabled permission controls.

## Notes

- The frontend does not pretend to stream full provider audio; the backend supplies provider metadata and may include preview URLs. Room playback position remains server-authoritative.
- The configured API origin must be included in backend `CLIENT_URL` or `CORS_ORIGIN`. Local browser origin is `http://localhost:5173`.
- `VITE_` values are bundled into client code. Never put private API keys or backend secrets in frontend environment variables.
- Access tokens are kept in memory only. The refresh token and profile are persisted in local storage; on startup the client rotates the refresh token and then verifies the current user via `/auth/me`.
