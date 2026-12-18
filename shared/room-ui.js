// The lobby for an online game (shared/room.js), the same in every game. First how to play:
// Cari lawan (quick match: with `quickTimer`, everyone plays that one, so anyone searching is
// paired; without it, with anyone who chose the same timer) or Ajak rakan (a room
// with a code to share). Then only what applies: the timer (its kind, then one of that kind's
// presets), and for a room the game's own choices (Catur: your colour). A code from a friend
// can always be typed below. Then the waiting card: the room's code, Kongsi and Salin, and
// Batal. Styles: shared/room.css. The game does the rest through the callbacks:
//
//   const lobby = mountLobby(el, { timers, timer, quickTimer, path, roomChoices, stats, onQuick, onCreate, onJoin, onCancel });
//
// stats: () => Promise<{ playing, searching }> (the room client's stats()): shown live, asked
// every 15 s while the lobby is on screen.
//
// roomChoices: the game's own choices for a room, each a row of buttons like the timer's:
//   [{ icon: 'warna', label: 'Warna', note: 'Putih mula dahulu', items: [['w', 'Putih'], …], value, onPick }]
// (roomOptions, a node, still works for anything else.)
//   lobby.showWaiting({ code, link, quick, timer });  lobby.showLobby();
//   lobby.busy('Mencari…') / lobby.busy(false);  lobby.error('…');
//
// quickFact: the last line of the quick-match facts, after Lawan and Masa: how the game sets
// the players apart (default Catur's { icon: 'warna', label: 'Warna', value: 'Rawak' }; Congkak:
// { icon: 'mula', label: 'Mula', value: 'Osom' }).
//
// timers: [{ group: 'Jam catur', name: 'Biasa', timer: { kind, … } }, …]: a group is a kind of
// timer (one choice of kind, then its presets); name is optional (shown over the short label).
import { timerLabel, timerLong, cleanCode } from './room.js';
import { appsWargaShare } from './appswarga.js';

const el = (tag, cls, text) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
};
const sameTimer = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

// Line icons for the quick-match facts (24 × 24, drawn in the text's colour).
const FACT_ICONS = {
  lawan: '<circle cx="9" cy="8" r="3.2"/><path d="M3.5 19.5c0-3.2 2.5-5.6 5.5-5.6s5.5 2.4 5.5 5.6"/><circle cx="16.5" cy="9" r="2.6"/><path d="M15.6 14.1c2.8-.3 5 1.8 5 4.9"/>',
  masa: '<circle cx="12" cy="13" r="7.5"/><path d="M12 9.3v4l2.6 1.6M10 3h4"/>',
  warna: '<circle cx="12" cy="12" r="8"/><path d="M12 4a8 8 0 0 1 0 16z" fill="currentColor"/>',
  mula: '<path d="M6 21V4M6 4.5h11l-2.5 4 2.5 4H6"/>',
};
const factIcon = (kind) => `<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">${FACT_ICONS[kind] ?? FACT_ICONS.warna}</svg>`;
function fact(kind, label) {
  const row = el('div', 'rm-fact');
  row.innerHTML = factIcon(kind);
  const value = el('span', 'rm-fact-value');
  row.append(el('span', 'rm-fact-label', label), value);
  return { row, value };
}
/** A choice in the room panel: its icon, label and a short note on one line, the controls under it. */
function section(kind, label) {
  const box = el('div', 'rm-sec');
  const head = el('div', 'rm-sec-head');
  head.innerHTML = factIcon(kind);
  const note = el('span', 'rm-sec-note');
  head.append(el('span', 'rm-fact-label', label), note);
  box.append(head);
  return { box, note };
}
/** A timer in a few words: "5 min seorang, +3 s/langkah", "30 s setiap langkah". */
const timerShort = (t) => (t?.kind === 'clock' ? `${Math.round(t.base_s / 60)} min seorang, +${t.inc_s} s/langkah`
  : t?.kind === 'move' ? `${t.per_s} s setiap langkah` : 'Tiada had masa');

/** A row of buttons of which one is chosen (aria-pressed), as a labelled group. */
function segmented(label, items, onPick) {
  const box = el('div', 'rm-seg');
  box.setAttribute('role', 'group');
  box.setAttribute('aria-label', label);
  const buttons = items.map(([value, text]) => {
    const b = el('button', null, text);
    b.type = 'button';
    b.addEventListener('click', () => onPick(value));
    box.append(b);
    return [b, value];
  });
  return { box, set(value) { for (const [b, v] of buttons) b.setAttribute('aria-pressed', String(v === value)); } };
}

export function mountLobby(root, {
  timers = [], timer = null, quickTimer = null, path = 'quick', roomChoices = [], roomOptions = null, options = null, stats = null, quickFact = null,
  onQuick = () => {}, onCreate = () => {}, onJoin = () => {}, onCancel = () => {}, onTimer = () => {}, onPath = () => {},
} = {}) {
  roomOptions ??= options; // the older name
  let chosen = timers.find((t) => sameTimer(t.timer, timer))?.timer ?? timers[0]?.timer ?? null;
  let way = path === 'room' ? 'room' : 'quick';
  const groupOf = (t) => timers.find((x) => sameTimer(x.timer, t))?.group;
  const groups = [...new Set(timers.map((t) => t.group))];
  const lastIn = new Map(); // the preset last chosen in each kind, to go back to
  const box = el('div', 'rm-lobby');

  // ---------- choosing ----------
  const pick = el('section', 'rm-card');
  const ways = segmented('Cara bermain', [['quick', 'Cari lawan'], ['room', 'Ajak rakan']], (w) => {
    way = w;
    render();
    onPath(way);
  });
  ways.box.classList.add('rm-ways');
  const wayHint = el('p', 'rm-hint');
  // Cari lawan with one timer for everyone: what the game will be, as three short facts.
  const facts = el('div', 'rm-facts');
  const qf = { icon: 'warna', label: 'Warna', value: 'Rawak', ...quickFact };
  const fWho = fact('lawan', 'Lawan'), fTime = fact('masa', 'Masa'), fColour = fact(qf.icon, qf.label);
  fWho.value.textContent = 'Sesiapa yang mencari';
  fColour.value.textContent = qf.value;
  facts.append(fWho.row, fTime.row, fColour.row);

  const kinds = segmented('Jenis had masa', groups.map((g) => [g, g]), (g) => {
    if (groupOf(chosen) === g) return;
    chosen = lastIn.get(g) ?? timers.find((t) => t.group === g)?.timer ?? chosen;
    render();
    onTimer(chosen);
  });
  const chips = el('div', 'rm-chips');
  chips.setAttribute('role', 'group');
  chips.setAttribute('aria-label', 'Had masa');
  const presets = timers.map((t) => {
    const b = el('button', 'rm-chip');
    b.type = 'button';
    if (t.name) {
      b.append(el('b', null, t.name), el('small', null, timerLabel(t.timer)));
    } else {
      b.append(el('b', null, timerLabel(t.timer).replace(/ \/ langkah$/, '')));
    }
    b.title = timerLong(t.timer);
    b.addEventListener('click', () => { chosen = t.timer; render(); onTimer(chosen); });
    chips.append(b);
    return [b, t];
  });
  // The room panel (and a quick match without a set timer): the timer, then the game's choices.
  const timerSec = section('masa', 'Masa');
  if (groups.length > 1) timerSec.box.append(kinds.box);
  timerSec.box.append(chips);
  const roomBox = el('div', 'rm-room-options');
  for (const c of roomChoices) {
    const sec = section(c.icon, c.label);
    sec.note.textContent = c.note ?? '';
    const seg = segmented(c.label, c.items, (v) => { c.value = v; seg.set(v); c.onPick?.(v); });
    seg.set(c.value);
    sec.box.append(seg.box);
    roomBox.append(sec.box);
  }
  if (roomOptions) roomBox.append(roomOptions);
  const panel = el('div', 'rm-panel');
  panel.append(timerSec.box, roomBox);

  const goBtn = el('button', 'btn btn-primary btn-wide rm-go');
  goBtn.type = 'button';
  goBtn.addEventListener('click', () => (way === 'quick' ? onQuick(quickTimer ?? chosen) : onCreate(chosen)));
  // Who is about: players in a game now, and searching. Hidden until known.
  const live = el('p', 'rm-live');
  live.hidden = true;
  pick.append(live, ways.box, wayHint, facts, panel, goBtn);

  const joinCard = el('form', 'rm-card rm-join');
  joinCard.noValidate = true;
  joinCard.append(el('h2', 'rm-title', 'Ada kod bilik?'));
  const joinRow = el('div', 'rm-join-row');
  const input = el('input', 'rm-code-input');
  Object.assign(input, { maxLength: 7, placeholder: 'cth. K7QX2M', autocomplete: 'off', spellcheck: false, inputMode: 'text' });
  input.setAttribute('aria-label', 'Kod bilik');
  input.setAttribute('autocapitalize', 'characters');
  const joinBtn = el('button', 'btn btn-primary', 'Masuk');
  joinBtn.type = 'submit';
  joinRow.append(input, joinBtn);
  joinCard.append(joinRow);
  input.addEventListener('input', () => {
    const pos = input.selectionStart;
    input.value = input.value.toUpperCase().replace(/[^A-Z0-9]/g, '');
    input.setSelectionRange(pos, pos);
    joinBtn.disabled = !cleanCode(input.value);
  });
  joinBtn.disabled = true;
  joinCard.addEventListener('submit', (e) => {
    e.preventDefault();
    const code = cleanCode(input.value);
    if (code) onJoin(code);
  });

  const status = el('p', 'rm-status');
  status.setAttribute('role', 'status');

  // ---------- waiting ----------
  const wait = el('section', 'rm-card rm-wait');
  wait.hidden = true;
  const waitTitle = el('h2', 'rm-title');
  const spinner = el('div', 'rm-spinner');
  spinner.setAttribute('aria-hidden', 'true');
  const codeBox = el('div', 'rm-code');
  const codeHint = el('p', 'rm-hint');
  const shareRow = el('div', 'rm-share');
  const shareBtn = el('button', 'btn btn-primary', 'Kongsi pautan');
  shareBtn.type = 'button';
  const copyBtn = el('button', 'btn btn-ghost', 'Salin kod');
  copyBtn.type = 'button';
  shareRow.append(shareBtn, copyBtn);
  const waitNote = el('p', 'rm-hint');
  const cancelBtn = el('button', 'btn btn-ghost btn-wide', 'Batal');
  cancelBtn.type = 'button';
  cancelBtn.addEventListener('click', () => onCancel());
  const waitLive = el('p', 'rm-live');
  waitLive.hidden = true;
  wait.append(waitTitle, spinner, codeBox, codeHint, waitLive, shareRow, waitNote, cancelBtn);
  let waiting = null;
  shareBtn.addEventListener('click', async () => {
    if (!waiting) return;
    const text = `Jom main dalam talian dengan saya! Kod bilik: ${waiting.code}`;
    if (await appsWargaShare({ text, url: waiting.link, title: document.title })) return;
    try {
      if (navigator.share) { await navigator.share({ text, url: waiting.link, title: document.title }); return; }
    } catch (err) {
      if (err?.name === 'AbortError') return;
    }
    copy(`${text}\n${waiting.link}`, 'Pautan disalin');
  });
  copyBtn.addEventListener('click', () => waiting && copy(waiting.code, 'Kod disalin'));
  async function copy(text, done) {
    try {
      await navigator.clipboard.writeText(text);
      status.textContent = done;
    } catch {
      status.textContent = `Kod bilik: ${waiting?.code ?? ''}`;
    }
  }

  box.append(pick, joinCard, wait, status);
  root.replaceChildren(box);

  // ---------- live counts ----------
  let counts = null;
  function renderLive() {
    for (const p of [live, waitLive]) p.hidden = !counts;
    if (!counts) return;
    const { playing, searching } = counts;
    const parts = [];
    if (playing) parts.push(`${playing} sedang bermain`);
    if (searching) parts.push(`${searching} sedang mencari`);
    const text = parts.length ? parts.join(' · ') : 'Belum ada pemain lain dalam talian';
    for (const p of [live, waitLive]) {
      p.textContent = text;
      p.classList.toggle('on', parts.length > 0);
    }
    if (waiting?.quick) waitNote.textContent = searching || playing ? 'Biarkan skrin ini terbuka.' : 'Biarkan skrin ini terbuka, atau ajak rakan bermain.';
  }
  let asking = false;
  async function askStats() {
    if (!stats || asking || document.visibilityState !== 'visible' || !root.isConnected || root.closest('[hidden]')) return;
    asking = true;
    try { counts = await stats(); } catch { counts = null; }
    asking = false;
    renderLive();
  }
  if (stats) {
    setInterval(askStats, 15000);
    document.addEventListener('visibilitychange', askStats);
  }

  function render() {
    ways.set(way);
    const fixed = way === 'quick' && quickTimer;
    wayHint.textContent = way === 'quick' && !fixed ? 'Bertemu sesiapa yang memilih had masa yang sama. Warna buah ditentukan secara rawak.' : '';
    facts.hidden = !fixed;
    if (fixed) fTime.value.textContent = timerShort(quickTimer);
    panel.hidden = !!fixed;
    timerSec.note.textContent = timerShort(chosen);
    const g = groupOf(chosen);
    if (g) lastIn.set(g, chosen);
    kinds.set(g);
    for (const [b, t] of presets) {
      b.hidden = t.group !== g;
      b.setAttribute('aria-pressed', String(sameTimer(t.timer, chosen)));
    }
    roomBox.hidden = way !== 'room' || (!roomChoices.length && !roomOptions);
    const shown = fixed ? quickTimer : chosen;
    const name = fixed ? null : timers.find((t) => sameTimer(t.timer, chosen))?.name;
    const label = (name ? `${name} ${timerLabel(shown)}` : timerLabel(shown)).replace(' / langkah', '/langkah');
    // With one timer for everyone, the facts above already say it; else the button names the choice.
    goBtn.textContent = way === 'room' ? 'Buat bilik & dapatkan kod' : fixed ? 'Cari lawan' : `Cari lawan · ${label}`;
  }
  render();

  return {
    get timer() { return chosen; },
    get path() { return way; },
    setTimer(t) { chosen = t; render(); },
    showLobby() {
      waiting = null;
      pick.hidden = false;
      joinCard.hidden = false;
      wait.hidden = true;
      this.busy(false);
      setTimeout(askStats);
    },
    showWaiting({ code, link, quick = false, timer: t = chosen }) {
      waiting = { code, link, quick };
      pick.hidden = true;
      joinCard.hidden = true;
      wait.hidden = false;
      status.textContent = '';
      waitTitle.textContent = quick ? 'Mencari lawan…' : 'Menunggu rakan anda…';
      codeBox.textContent = quick ? '' : code;
      codeBox.hidden = quick;
      codeHint.textContent = quick ? `${timerLabel(t)} · ${timerShort(t)}` : 'Kongsi kod ini atau pautannya. Permainan bermula sebaik rakan anda masuk.';
      shareRow.hidden = quick;
      waitNote.textContent = quick ? 'Biarkan skrin ini terbuka.' : timerLong(t);
      cancelBtn.disabled = false;
      renderLive();
      setTimeout(askStats);
    },
    busy(text) {
      const on = !!text;
      for (const b of [goBtn, joinBtn, cancelBtn]) b.disabled = on || (b === joinBtn && !cleanCode(input.value));
      input.disabled = on;
      status.textContent = on ? text : '';
      status.classList.remove('err');
    },
    error(text) {
      this.busy(false);
      status.textContent = text;
      status.classList.add('err');
    },
    setCode(code) { input.value = code ?? ''; joinBtn.disabled = !cleanCode(input.value); },
  };
}
