# AGENTS.md — postal-clouds

> Companion: `DATA_FLOW.md` documents the provider pipeline and asset registry. Its §2/§5 are
> current; its auth/route text predates `RequireAuth`. `PRD.md` is a product spec for a different
> planned frontend, not the current app — see “Docs that mislead” below.

## Commands & verification

- npm only (`package-lock.json`). `npm run dev` · `npm run build` · `npm run lint` (`eslint .`)
  · `npm test` (`node --test "src/**/*.test.js"`, dependency-free, no DOM). No TypeScript,
  formatter, or CI config.
- Verified this session: `npm run lint`, `npm test`, and `npm run build` all pass. The build prints
  a >500 kB chunk warning and exits 0 — expected with Clerk + Supabase, not a failure.
- No test DOM; a connected browser is not assumed. Runtime layout/timing is only verifiable
  manually through `npm run dev` + a browser; otherwise reason about measurements instead of
  claiming they were executed.
- ESLint ignores only `dist`. Delete scratch dirs such as `.routecheck` before linting, or lint
  reports hundreds of errors from generated files.
- React Compiler is enabled through `@rolldown/plugin-babel` + `reactCompilerPreset()` in
  `vite.config.js`; it is load-bearing. It has crashed on dereferencing a possibly-undefined object
  in JSX/handlers. `react-hooks` also enables `set-state-in-effect`, so do not call `setState`
  synchronously in an effect body (see `LampTransition`’s null-frame rewind).
- A bare `vite build --ssr` is not a valid compiler check. To verify the compiler ran, do a
  throwaway lib-mode SSR build (`vite.routecheck.config.js` + `src/__routecheck.jsx` rendering every
  route in `StaticRouter`) and confirm `memo_cache_sentinel` in `.routecheck/check.js`. Then kill
  the leftover node process and delete all three temp files. Do source-text checks in the shell;
  `node:fs` is stubbed inside the harness.

## Current architecture

Stack: Vite 8 · React 19 · react-router-dom v6 · Clerk · Supabase; JavaScript/JSX only (no
TypeScript).

Provider order in `src/main.jsx` is load-bearing:
`ClerkProvider` → `SupabaseProvider` → `BrowserRouter` → `App`. `SupabaseProvider` calls Clerk’s
`useAuth()`, so it must stay inside `ClerkProvider`.

Routes are a flat table in `src/App.jsx` (no catch-all):

| Path | Page / notes |
|---|---|
| `/` | Preloader (public); `enter` → `/welcome` (signed in) or `/auth/sign-up` |
| `/auth` | Custom Auth page; signed-out buttons go to the Clerk routes |
| `/auth/sign-up/*`, `/auth/sign-in/*` | Custom paper forms using Clerk `useSignUp` / `useSignIn`; both land on `/welcome` |
| `/auth/sso-callback` | Google OAuth round-trip (`AuthenticateWithRedirectCallback`) → `/welcome` |
| `/home` | Home (public) |
| `/welcome` | Post-auth router; complete profiles → saved destination or `/home`, incomplete → `/profile-setup` |
| `/profile-setup` | Setup/edit profile; signed-in only, skippable |
| `/letters` | HouseDesk (received inbox); inside `RequireAuth` → `RequireProfile` |
| `/letters/:letterId` | ReadLetter (single letter, RLS-scoped); inside `RequireAuth` → `RequireProfile` |
| `/post-office` | PostOfficeDesk (sent list, real rows); inside `RequireAuth` → `RequireProfile` |
| `/post-office/drafts` | Drafts list for the signed-in user; inside `RequireAuth` → `RequireProfile` |
| `/post-office/compose` | ComposeLetter (new draft); inside `RequireAuth` → `RequireProfile` |
| `/post-office/compose/:draftId` | ComposeLetter (opens an existing draft); inside `RequireAuth` → `RequireProfile` |
| `/post-office/post` | Post preparation (no id → POST reports “open a saved draft”); inside `RequireAuth` → `RequireProfile` |
| `/post-office/post/:draftId` | Post preparation + POST for a saved draft; inside `RequireAuth` → `RequireProfile` |

- **Clerk auth is live.** `SignIn`/`SignUp` are custom forms built on Clerk’s `useSignIn()` /
  `useSignUp()` hooks, sharing `pages/Auth/AuthPaper` (paper frame + zigzag + “powered by clerk”)
  and `AuthField`. Both start with a Google button (`authenticateWithRedirect` → the public
  `/auth/sso-callback` route → `/welcome`) above an “or” rule and the email form. Sign-up collects
  first/last name, username, email and password; if Clerk requires email verification it swaps to a
  code state on the same sheet. Sign-in is email + password, with a “forgot password?” link
  (reset code + new password) and an email-code second-factor state. Both call `setActive` and
  navigate to `/welcome`; already-signed-in visitors are redirected there. `#clerk-captcha` is
  present for Clerk bot protection. The old prebuilt `routing="path"` config is gone, so Clerk
  dashboard requirements (enabled fields, verification strategy, Google connection) now matter.
  `RequireAuth` renders `AuthPrompt` instead of redirecting; closing it navigates to `/home`.
  Prompt copy switches on `/post-office` vs the house area.
- **Profile completion gates member areas.** `/welcome` reads `public.users` through
  `useProfileStatus`; `isProfileComplete` means the row exists *and* both `map_x`/`map_y` are set.
  Incomplete users are sent to `/profile-setup` on sign-in and on every future sign-in until setup is
  finished; complete users go to their saved destination (Clerk return-to) or `/home`. Member routes
  sit behind `RequireProfile`, which shows the `AuthPrompt` `profile` variant (one “Complete setup”
  button) instead of the page. Public pages such as `/home` stay open to incomplete users.
  `RequireAuth` keeps the saved destination through `/welcome` and `/profile-setup`.
- **Supabase is wired and used by features.** Profiles and letter drafts read/write it.
  `createSupabaseClient(getToken)` uses the `accessToken` callback, so each request gets Clerk’s
  Bearer token. In this mode `supabase.auth.*` throws — use Clerk for auth. `useSupabase()` returns
  `null` outside the provider.
- **Profiles are created only by completing setup.** Nothing inserts `public.users` in the
  background. `ProfileSetup` creates the row on the explicit save, with id = Clerk `sub`,
  username = Clerk username, display name/bio (optional), and the mandatory `map_x`/`map_y`.
  Display name and bio stay optional; the location is required and marked `*`. Accounts with no
  Clerk username cannot be inserted and the page explains why. Skipping with the X navigates to
  `/home` and leaves the Clerk account with no Supabase row. On insert the page dispatches
  `postal-clouds:profile-ready` (exported from `src/lib/profileState.js`) so open screens can reload
  the directory.
- **Profile edits autosave, but the first row does not.** `ProfileSetup` debounces display name/bio
  for 0.5 s, serializes writes, flushes on hide/unmount, and shows `saving…`/`auto-saved`. Autosave
  only ever *updates* an existing row; the first insert is armed solely by the save button and
  requires a map location, so closing early never creates a profile. The save button writes
  immediately and navigates to the saved destination or `/home`; there is no leave prompt here.
- **Account deletion sits outside the card, opposite the save button.** A red underlined
  `delete account` text (no box) asks Yes/No. Deletion follows the product rules: the user's own
  drafts, still-`SCHEDULED` letters and time capsules (scheduled or delivered) are deleted
  explicitly; every other sent letter is kept with `sender_id` set null (“unknown sender”); letters
  received from others are kept with `recipient_id` set null. Signature files are removed by token
  only for the deleted rows, so kept letters still show their signature. Then the `public.users` row
  and finally the Clerk user go. `sender_id` and `recipient_id` are nullable with
  `ON DELETE SET NULL`; the “Senders can delete drafts and capsules” / “Users can delete their own
  profile” policies and the `DELETE` grants come from
  `supabase/migrations/20261211000000_ensure_letters_sender_fk.sql`,
  `20261210000000_allow_profile_delete.sql` and `20261212000000_account_deletion_rules.sql`; without
  them the deletes fail, match nothing, or leave the mailbox consequence to a cascade. The old
  “recipient required unless draft” check is gone because it made the recipient SET NULL fail; the
  post page still refuses to post without a recipient.
- **Map location is part of the profile.** `public.users.map_x`/`map_y` are nullable
  `double precision` normalised 0..1 canvas coordinates. A `users_map_pair` check requires both null
  or both inside `0..1`, and the partial unique index `users_map_point_uidx` enforces “one pixel holds
  one user”. `ProfileSetup` shows `PostalMap` beneath bio; a click snaps to a pixel centre, and for
  an existing row the coordinates ride the same 0.5 s autosave as the text fields (a first row is
  only written by the save button). Water clicks, taken pixels, and the
  post-box footprint (`isOfficePixel`) are marked with a red X at the clicked pixel and never
  written; a collision that slipped past the loaded list surfaces as the `23505`/`map_point` save
  error. Everyone’s saved positions are read from `public.users` (the authenticated select policy)
  and drawn as red dots; only the signed-in user’s own dot carries a username label
  (`occupantLabels={false}`), and it is drawn from local state so it updates before the write lands.
  Rows without coordinates stay valid but count as incomplete; `seed_users.sql` seeds deterministic
  land pixels so the test profiles show up as dots.
- **The map is a React port, not an iframe.** `src/components/PostalMap/PostalMap.jsx` renders the
  640×640 canvas; `mapEngine.js` holds the deterministic terrain, land, and pixel-snapping helpers
  and is covered by `mapEngine.test.js`; `mapPostBox.js` holds the post-box data URL copied verbatim
  from `public/assets/map/postalclouds-map.html`. The seed (`postal-clouds`), `MAP_SIZE` (640), and
  `MAP_CELL` (4) define what a stored coordinate means — do not change them once positions exist.
  The static terrain is painted once into an offscreen canvas and blitted on each redraw; async
  loads, resize ticks, and marker changes are coalesced with `requestAnimationFrame`, so a redraw
  never recomputes the terrain. Wheel/pinch zoom (1–4×) and drag pan are clamped to the world, so
  the frame never shows blank space; clicks are converted through the current view before snapping.
  `maxPins`/pins preserve the original two-pin “You/Friend” behavior for non-profile use; profile
  uses `maxPins={1}`, so a click replaces the dot.
- `src/lib/TestSupabase.jsx` is a debug component currently commented out in `App.jsx`; enabling it
  runs a one-row `users` query and logs the result.
- **Env:** `VITE_CLERK_PUBLISHABLE_KEY`, `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY`,
  `VITE_CLOUDINARY_CLOUD_NAME`, `VITE_CLOUDINARY_UPLOAD_PRESET`. `.env` contains real keys (don’t
  print or commit it); `.env.example` has blanks. A blank Clerk key white-screens the app. Blank
  Cloudinary values leave signatures local; drafts still save and an autosave toast reports it.

## Non-obvious constraints

- **Artwork is read-only.** Never edit/redraw/rename `public/assets/**`. Lamp frame paths live only
  in the `FRAMES` registry in `src/components/effects/LampTransition.jsx`. `write-post-office`
  deliberately ends `pdesk-1 → 2 → 3 → 1`; `pdesk-4.svg` is unused — do not “fix” it.
- **Desk layout:** HouseDesk/PostOfficeDesk/Preloader use an `aspect-ratio: 1440/1024` box sized
  `min(100%, 100dvh * 1440 / 1024)` with the SVG as a CSS background, so percentage positions map
  1:1 to viewBox coordinates. Home is a horizontally scrolling `100dvh` world. There is no global
  `box-sizing` reset; Compose opts in locally.
- **PostOfficeDesk reuses HouseDesk’s `.house-desk*` styles** (heading/inbox/rows/read button) but
  imports only `PostOfficeDesk.css`. It works because `App.jsx` eagerly imports HouseDesk; preserve
  that import or move the shared rules if you introduce lazy routes.
- **Type:** Irish Grover is global; only the compose letter/ruler use Times New Roman. The Google
  Fonts link ships Irish Grover 400 only (bold is synthetic). Material Symbols is loaded only for
  the logout icon.
- **`react-signature-canvas` interop:** its UMD build exports `{ default: Component }`, so a bare
  default import is an object at runtime. `SignaturePad` normalizes it; keep that fallback.
- **SignaturePad load timing:** it restores at mount, preferring an already-loaded CORS image
  (`initialImage`) over `initialData`. Compose keys it with `signatureLoadVersion` so the saved
  Cloudinary image can arrive after the first render and still be loaded into a fresh canvas.
- **Cloudinary CORS:** Cloudinary’s image delivery host (`res.cloudinary.com`) sends
  `Access-Control-Allow-Origin` for browser requests. Dev (`http://localhost:5173`) and the deployed
  origin therefore need no per-origin allowlist for the direct `crossOrigin="anonymous"` load. If the
  account ever front-ends delivery with a custom domain/CDN, that host must return the same header;
  otherwise `imageUrlToDataUrl()` remains the fallback. Do not delete the fallback until the direct
  path has been browser-verified in the configured account.
- **Compose capacity:** an off-screen `.compose__ruler` mirror plus binary search. No `maxLength`,
  no trimming, and no scrollbar. Typed or pasted text shrinks the font automatically down to
  `MIN_FONT_SIZE` (12) and recalculates the slider `max` from the complete text. Once even 12px
  cannot fit more, `planEdit` drops the input (the letter stays unchanged) and the inline
  non-blocking warning is shown; deleting text is still accepted. `letters.font_size` stores the
  last chosen size, so reopening measures once at that size (`fitLoadedLetter` fast path) instead
  of binary-searching; without a stored size it prefers 18px, falling back to 12px, warning if it
  exceeds one page. `[edit]` recomputes the real slider ceiling once. Text is
  local state plus draft autosave. Signatures use `react-signature-canvas`; the PNG is uploaded to
  Cloudinary by the same autosave queue, and the secure URL is stored in `letters.signature_path`.
  The local PNG stays in the session recovery buffer until the upload finishes.
- Keep the scoped `react-refresh/only-export-components` disables in `src/main.jsx` and
  `src/lib/SupabaseProvider.jsx`; they are intentional (entry point / provider + hook module).

## Current state / traps

- `HouseDesk` lists real `letters` rows where `recipient_id = userId` and `status = 'DELIVERED'`;
  `PostOfficeDesk` lists real rows where `sender_id = userId`, including `SCHEDULED` and
  `IN_TRANSIT`. The old duplicated `RECEIVED_LETTERS`/`SENT_LETTERS` arrays are gone.
  `ReadLetter` loads one row by `:letterId`; RLS decides readability (senders see their own,
  recipients only `DELIVERED`), so a null result means “not available”, not an error. HouseDesk
  opens `StampsOverlay` (a temporary overlay, not a route).
- **Post preparation (`/post-office/post/:draftId`)** is live. Its recipient picker reads
  `public.users` (`id, username, display_name`), so the live database needs the permissive
  “Authenticated users can view profiles” select policy in `supabase/reset.sql`. Selecting a user
  writes only `recipient_id` to that DRAFT row; the picker pins the sender first with a “YOU” badge,
  and choosing yourself selects TIME CAPSULED and disables REGULAR/EXPRESS. Delivery type
  (REGULAR / EXPRESS / TIME CAPSULED) and the capsule date are local choices held in
  `sessionStorage` (`postal-clouds:post-details:<draftId>`) until POST stamps them onto the row.
  TIME CAPSULED (or its calendar shortcut) opens a
  floating day/month/year scroll wheel (`TimeCapsuleDate.jsx`); nothing is stamped until SET, then
  `wax.png` drops onto the envelope with a ring/sparks/shake and “sealed until dd/mm/yyyy”.
  POST writes the real transition: REGULAR → `IN_TRANSIT` + `deliver_at` (+2 days), EXPRESS →
  `IN_TRANSIT` + `deliver_at` (+2 hours), TIME CAPSULED → `SCHEDULED` + `scheduled_for`; `sent_at`
  is always set and `pg_cron` alone writes `DELIVERED`. Post's leave guard is the compact Yes/No
  `LeaveConfirm` (not compose's illustrated prompt); confirmed Back exits to
  `/post-office/drafts`, the home button prompts too.
- **Draft flow:** Compose autosaves title/content/font size/signature to `public.letters`
  (`status = 'DRAFT'`) after 1.5 s, keeps a per-tab `sessionStorage` recovery buffer, and updates
  the same row through `/post-office/compose/:draftId`. `font_size` is nullable
  (`20261113120000_add_letter_font_size.sql`); old rows fall back to the fitting search. `Drafts`
  lists the user’s draft rows and reopens them. A blank title is stored as `Untitled` (renameable) instead of blocking the save, and
  a letter with no title, text, or signature is not written at all, so a blank composer creates
  nothing. A draft opened by URL starts read-only; `[edit]` makes changes local (`sessionStorage`
  only) until `[save]` writes the row. Leaving mid-edit asks Yes/No, and reopening always ignores
  the leftover buffer in favour of the saved row. `is_explicitly_saved` is true only after a
  deliberate `[draft]`, `[save]`, or `[>]` click; autosave omits the column so it neither sets
  nor clears the flag, and `Drafts` tags rows where it is false as `auto-saved`. `[>]` saves
  (never creates a second row, never sets `SENT`) and opens `/post-office/post/:draftId`; for a
  brand-new letter the save is awaited with `navigateOnInsert: false`, so the post route uses the
  returned id.
- **Profile gate:** `/welcome` routes complete profiles to their saved destination (or `/home`) and
  incomplete ones to `/profile-setup`. `RequireProfile` wraps every member route and shows the
  `AuthPrompt` `profile` variant until the `users` row exists **and** both map coordinates are set.
  Profiles are created only by the save button; display name/bio (and, for an existing row, map
  coordinates) autosave after 0.5 s. `postal-clouds:profile-ready` is dispatched on insert so open
  screens reload the directory.
- **Signature storage:** Cloudinary receives the PNG through an unsigned upload preset; the
  `secure_url` goes in `letters.signature_path` and the upload’s one-shot `delete_token` in
  `letters.signature_delete_token` (`return_delete_token=true`). On reopen, the URL is loaded with
  `crossOrigin = "anonymous"` and drawn straight onto the canvas; if that fails,
  `imageUrlToDataUrl()` (fetch → blob → data URL) is kept as the fallback. Account deletion removes
  files that have a token; assets uploaded before that column existed, or while the preset did not
  return a token, cannot be removed from the browser.
- **Uncommitted work:** this is a git repo, but the current feature work is uncommitted; do not
  assume a deletion or overwrite can be recovered from history.
- **Docs that mislead:** `README.md` is the stock Vite template. `PRD.md` describes Tailwind,
  Supabase Auth, and routes `/login`, `/signup`, `/compose`, `/inbox`, `/sent`, `/board`,
  `/directory`; none of those are current routes. It also names `VITE_SUPABASE_ANON_KEY`, but the
  client reads `VITE_SUPABASE_PUBLISHABLE_KEY`. Use `PRD.md` for intent/backend contracts only.

## Open work

1. Browser-verify the full mail loop against a live project: a posted REGULAR/EXPRESS letter moving
   to `IN_TRANSIT`, a TIME CAPSULED letter moving to `SCHEDULED` with `scheduled_for`, and the
   `pg_cron` job flipping it to `DELIVERED` for the recipient. The client-side queries and status
   writes exist; the cron side is schema/deployment, not repo code.
2. Browser-verify compose (type and paste past capacity: no text lost, font shrinks to 12px, further
   input is dropped with the warning, and the paper never scrolls), the signature pad (draw, clear,
   resize, reload recovery), and the Cloudinary upload/reopen/clear path with a configured unsigned
   preset.
3. `reset.sql` now mirrors the deployed `letter_delivery_type`
   (`REGULAR`/`EXPRESS`/`TIME_CAPSULED`); keep it in sync if a label is ever added, because the
   account-deletion filter and delete policy compare `delivery_type::text = 'TIME_CAPSULED'`.
4. Replacing or clearing a signature still leaves the previous Cloudinary file behind: only account
   deletion removes files, via the stored delete token. Cleaning up superseded uploads needs a
   signed server-side delete because the browser only has an unsigned preset.
