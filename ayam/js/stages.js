// Ayam Seberang's ten stages: Peringkat 1 is a gentle road, Peringkat 10 the hardest. Each is a short
// run (`rows`, ending at a chequered line) in its own environment (`theme`, see themes.js), with its
// own traffic (`gap` and `speed` as a level's, lower gap = closer traffic) and its own mix of
// terrain (`mix`: the share of road, river, rail and grass; `leaves`: the chance a river is lotus
// leaves, not logs, once past row 8). Pure data: the rules and the 3D read it.
export const STAGES = [
  { n: 1, name: 'Taman Kampus', theme: 'siang', rows: 35, gap: 2.1, speed: 0.5, mix: { road: 0.55, river: 0, rail: 0, grass: 0.45 }, leaves: 0 },
  { n: 2, name: 'Pagi Berkabus', theme: 'kabus', rows: 45, gap: 1.9, speed: 0.6, mix: { road: 0.5, river: 0.2, rail: 0, grass: 0.3 }, leaves: 0 },
  { n: 3, name: 'Pantai Pasir', theme: 'pasir', rows: 55, gap: 1.7, speed: 0.7, mix: { road: 0.4, river: 0.3, rail: 0, grass: 0.3 }, leaves: 0 },
  { n: 4, name: 'Petang Santai', theme: 'petang', rows: 65, gap: 1.55, speed: 0.8, mix: { road: 0.4, river: 0.25, rail: 0.15, grass: 0.2 }, leaves: 0 },
  { n: 5, name: 'Hujan Lebat', theme: 'hujan', rows: 75, gap: 1.4, speed: 0.9, mix: { road: 0.4, river: 0.25, rail: 0.2, grass: 0.15 }, leaves: 0 },
  { n: 6, name: 'Kolam Teratai', theme: 'teratai', rows: 85, gap: 1.3, speed: 0.95, mix: { road: 0.4, river: 0.3, rail: 0.1, grass: 0.2 }, leaves: 1 },
  { n: 7, name: 'Bandar Malam', theme: 'malam', rows: 95, gap: 1.28, speed: 0.97, mix: { road: 0.45, river: 0.2, rail: 0.2, grass: 0.15 }, leaves: 0.3 },
  { n: 8, name: 'Padang Salji', theme: 'salji', rows: 105, gap: 1.26, speed: 0.99, mix: { road: 0.4, river: 0.3, rail: 0.2, grass: 0.1 }, leaves: 0.3 },
  { n: 9, name: 'Landasan Maut', theme: 'landasan', rows: 115, gap: 1.24, speed: 1.01, mix: { road: 0.35, river: 0.15, rail: 0.4, grass: 0.1 }, leaves: 0.35 },
  { n: 10, name: 'Gunung Berapi', theme: 'lava', rows: 125, gap: 1.22, speed: 1.03, mix: { road: 0.4, river: 0.3, rail: 0.25, grass: 0.05 }, leaves: 0.4 },
];

export const STAGE_COUNT = STAGES.length;
/** Stage n (1–10), or null. */
export const stageOf = (n) => STAGES[Math.floor(n) - 1] ?? null;

/** How hard a stage feels, 1 (easy) to 10, as stars for the picker. */
export const stageHint = (st) => `${st.rows} baris · ${st.mix.river > 0 ? 'sungai' : 'jalan raya'}${st.mix.rail > 0 ? ' · keretapi' : ''}${st.leaves >= 1 ? ' · teratai' : ''}`;
