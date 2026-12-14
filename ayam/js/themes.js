// Ayam Seberang's worlds: the road passes through the day. Every ZONE rows the light changes
// (Siang, Petang, Malam, Hujan, then round again), and the last TURN rows of a world blend into the
// next. Pure data and arithmetic (colours as 0xRRGGBB); the 3D reads it. Looks only: no world is
// harder than another.
export const ZONE = 80;
export const TURN = 10;

export const THEMES = [
  { id: 'siang', name: 'Siang', sky: 0xbfe7ff, ground: 0x9fb28c, sun: 0xfff4dd, hemi: 1.35, light: 1.5, grassA: 0x86d06a, grassB: 0x78c25d, road: 0x4b4e5a, water: 0x3aa6e8, rain: 0 },
  { id: 'petang', name: 'Petang', sky: 0xffb98a, ground: 0xb08a6e, sun: 0xffa45c, hemi: 1.1, light: 1.45, grassA: 0x9cc65e, grassB: 0x8db853, road: 0x55485a, water: 0xf09a7a, rain: 0 },
  { id: 'malam', name: 'Malam', sky: 0x14213d, ground: 0x203050, sun: 0x8ea6ff, hemi: 0.75, light: 0.55, grassA: 0x4a8f5a, grassB: 0x3f8250, road: 0x2e3140, water: 0x1f5fa8, rain: 0 },
  { id: 'hujan', name: 'Hujan', sky: 0x9fb3c4, ground: 0x7d8c8f, sun: 0xdde8f0, hemi: 1.05, light: 0.7, grassA: 0x6fb072, grassB: 0x63a368, road: 0x3f4350, water: 0x4a86b8, rain: 1 },
];

// The stages' own worlds (stages.js): a fixed look all the way, with their own foliage colours too.
export const STAGE_THEMES = [
  { id: 'kabus', name: 'Pagi Berkabus', sky: 0xd9dde6, ground: 0x9aa59a, sun: 0xfff1e6, hemi: 1.2, light: 1, grassA: 0x9bc58a, grassB: 0x8fbb7f, road: 0x5a5e6b, water: 0x7fb1cf, rain: 0 },
  { id: 'pasir', name: 'Pantai Pasir', sky: 0xcdeeff, ground: 0xd8c08a, sun: 0xfff0c8, hemi: 1.4, light: 1.55, grassA: 0xe6d08a, grassB: 0xdcc47c, road: 0x6b6258, water: 0x2fc4c9, rain: 0, leaf: 0x6faa3f, leaf2: 0x8cc652, trunk: 0x9b6b3d },
  { id: 'teratai', name: 'Kolam Teratai', sky: 0xb8e6d8, ground: 0x7fa88f, sun: 0xfff6d9, hemi: 1.3, light: 1.3, grassA: 0x6fc58a, grassB: 0x62b87d, road: 0x4a5560, water: 0x2f9d8f, rain: 0, leaf: 0x1f8a55, leaf2: 0x35ad6e },
  { id: 'salji', name: 'Padang Salji', sky: 0xe3f1fb, ground: 0xcfdbe6, sun: 0xffffff, hemi: 1.5, light: 1.2, grassA: 0xf2f7fb, grassB: 0xe4edf5, road: 0x6a7280, water: 0x8fd0f0, rain: 0, leaf: 0xeaf3f8, leaf2: 0xffffff, trunk: 0x6b4a30 },
  { id: 'landasan', name: 'Landasan Maut', sky: 0x8a8f9e, ground: 0x6e7280, sun: 0xe6e0d8, hemi: 1, light: 1, grassA: 0x7f9a6a, grassB: 0x738d60, road: 0x3a3d48, water: 0x4a6f90, rain: 0, leaf: 0x4f7a4a, leaf2: 0x628e58 },
  { id: 'lava', name: 'Gunung Berapi', sky: 0x3a1a1a, ground: 0x4a2a24, sun: 0xff9a5c, hemi: 0.8, light: 0.9, grassA: 0x5a4a44, grassB: 0x4f403b, road: 0x2a2226, water: 0xe8561e, rain: 0, leaf: 0x4a3a3a, leaf2: 0x6b4a40, trunk: 0x2b2220 },
];
let fixed = null; // a stage's world, when a stage is being played
/** Fixes the look to one world (a theme id) for a stage; null goes back to the road through the day. */
export const setStageTheme = (id) => { fixed = id ? [...THEMES, ...STAGE_THEMES].find((t) => t.id === id) ?? null : null; };

export const themeIndex = (row) => Math.floor(Math.max(0, row) / ZONE) % THEMES.length;
export const themeAt = (row) => fixed ?? THEMES[themeIndex(row)];

const mix = (a, b, k) => {
  const ch = (shift) => Math.round(((a >> shift) & 255) * (1 - k) + ((b >> shift) & 255) * k);
  return (ch(16) << 16) | (ch(8) << 8) | ch(0);
};

/** The world's look at a (fractional) row: its own colours, blending into the next world's last TURN rows. */
export function themeMix(row) {
  if (fixed) return fixed;
  const i = themeIndex(row);
  const a = THEMES[i], b = THEMES[(i + 1) % THEMES.length];
  const into = Math.max(0, Math.max(0, row) - ((Math.floor(Math.max(0, row) / ZONE) + 1) * ZONE - TURN));
  const k = Math.min(1, into / TURN);
  if (!k) return a;
  const out = {};
  for (const key of Object.keys(a)) {
    out[key] = typeof a[key] === 'number' && key !== 'hemi' && key !== 'light' && key !== 'rain' ? mix(a[key], b[key], k) : typeof a[key] === 'number' ? a[key] * (1 - k) + b[key] * k : a[key];
  }
  out.name = k > 0.5 ? b.name : a.name;
  return out;
}
