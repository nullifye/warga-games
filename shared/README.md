# Arked Warga kit

The shared code every game uses to live in Arked Warga: it implements the
[game contract](https://github.com/nullifye/arcade/blob/main/docs/game-contract.md) (version 1).
Games in this repo import it by relative path (`../../shared/…`). A game on another host copies
this whole folder and imports it the same way.

## Rules for the kit

- **Self-contained:** modules here import only from this folder (`./…`), so the folder works
  wherever it is copied. `tests/kit.test.mjs` checks this.
- **No host assumptions:** nothing depends on the page's own address. The hub's address is
  fixed in `arked-link.js`; the Supabase address and key are in `config.js`.
- **Game logic stays in each game.** The kit is what every game does the same way.

## What's in it

| Module | For |
|---|---|
| `board.js` | Papan Markah: the Hari Ini / Keseluruhan / Kampus tabs, loading, empty and error states; `createBoard({ game })`, then `board.open()` when the board screen shows |
| `leaderboard.js`, `config.js` | `arked_record`, `arked_top`, `arked_campus_rank` over plain fetch; the board's list rows. `recordRound` keeps each round on the phone (`arked.rounds`) under its own round id until the hub has it, and sends unsent ones again when a game opens, the connection returns or the page is shown. Every game uses it, Hikayat Warga too (`queueRound`, `onRound`, `roundStatus`) |
| `arked-link.js` | `?dari=arked`: the back-to-hub button and going back |
| `shared-store.js` | `arked.profile` and `arked.game.<id>`, kept in AppsWarga's storage |
| `profile.js`, `profile-options.js`, `select.js`, `uuid.js` | the profile chip and form, user types and campuses |
| `account.js` | inside AppsWarga, the profile kept against the sign-in email (`arked_link`), so a reinstall or a new phone gets the same player back; `profile.js` uses it. Also bans (any player): `refreshBan` on load (`arked_status`), `isBanned` / `showBanned` at a game's start; `withProfile` already checks |
| `appswarga.js`, `theme-boot.js` | the AppsWarga bridge: theme, close, ready, haptics, share |
| `room.js` | online rooms for any turn-based game (`supabase/rooms.sql` on the hub; contract section 7): `createRoomClient({ game, profile, start })` with `create`, `join`, `quick`, `move` (`{ graceMs }`: the next turn's time waits while the move plays out, up to 60 s), `act`, `start(pick)`, `leave`, `onState`, `onPresence`, `stats` (live counts: `{ playing, searching }`); `clockFor`, `formatClock`, `timerLabel`, `roomLink` / `readRoomParam` (`?bilik=`), `myRooms`, `deciding`, `START_PICKS`. Who moves first is the game's `start`: `seat0` (default), `random`, `osom` (Congkak: both pick, hidden until both have) or `coin` (seat 1 calls); the server decides it. The server's state is the truth: a Realtime broadcast only says "ask again"; without one it polls |
| `room-ui.js`, `room.css` | the lobby: `mountLobby(el, { timers, timer, quickTimer, path, roomChoices, stats, onQuick, onCreate, onJoin, onCancel, onTimer, onPath })`; `stats` (e.g. `() => client.stats()`) shows "N sedang bermain · M sedang mencari" over the lobby and on the search card, every 15 s while it is open. First Cari lawan or Ajak rakan. A room's choices sit in one panel, a section each (icon, label, a short note, buttons): the timer (its kind, a timer's `group`, then that kind's presets, an optional `name` over the short label), then the game's `roomChoices` (Catur: `{ icon: 'warna', label: 'Warna', items, value, onPick }`); `quickTimer` fixes quick match to one timer (Catur: 10+5, Congkak: 30 s a move) and hides the picker there; `quickFact` is the quick-match facts' last line (default Warna: Rawak; Congkak: Mula: Osom) |
| `vendor/realtime.es.js` | `@supabase/realtime-js` bundled as one module (MIT), imported by `room.js` only when a room is entered |
| `rng.js`, `reload.js` | Malaysia's date (`todayKL`), seeded randomness, the version button's reload |
| `touch-buttons.js` | taps that answer at once on iOS: a touched button clicks as the finger lifts; mark self-handled pads `data-own-touch` |
| `icons.js` | small drawn pictures instead of emoji (hearts, clock, trophy, key, flag, …), as SVG on the page or on a canvas |
| `base.css`, `puzzle-page.css` | the shared look: tokens, buttons, bar, dialogs, home, result and board screens |
| `puzzle-page.js`, `puzzle-engines.js`, `puzzle-sound.js`, `memory-icons.js` | a whole page for small grid puzzles (2048, Susun Blok, Memori) |
| `vendor/` | Three.js and Rapier (with their licences), for the 3D games |

Files also copied into the hub (`nullifye/arcade`) must stay identical there: `appswarga.js`,
`select.js`, `profile-options.js`, `config.js`, `shared-store.js`, `account.js`, `uuid.js`
(`tests/kit.test.mjs` checks this when the hub is checked out beside this repo).
