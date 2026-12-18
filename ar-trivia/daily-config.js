// Jadual versi 1 mesti sepadan dengan arked_ar_daily_config dalam SQL.
const ids = ['book', 'bot', 'stamp', 'projector', 'umbrella', 'cap', 'bus', 'card'];
export function dailyConfig(date) {
  const day = Math.round((Date.parse(date + 'T00:00:00Z') - Date.UTC(2025, 0, 1)) / 86400000);
  return { version: 1, date, mascot: ids[((day % 8) + 8) % 8],
    questions: [0, 1, 2].map(index => (((day * 3 + index * 7) % 19) + 19) % 19),
    seed: ((day % 2147483629) + 2147483629) % 2147483629, pattern: (((day + Math.floor(day / 8)) % 4) + 4) % 4 };
}
