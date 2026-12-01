export const TRAY_THEMES = [
  { id: 'emerald', name: 'Emerald Tray', felt: 0x0b533c, wood: 0x3b1f14 },
  { id: 'obsidian', name: 'Obsidian Night', felt: 0x1e293b, wood: 0x090b10 },
  { id: 'crimson', name: 'Royal Crimson', felt: 0x5c1923, wood: 0x2b1810 },
];
const KEY = 'yahtzee3d.themePrefs.v1';
export const getTrayTheme = (id) => TRAY_THEMES.find((t) => t.id === id) || TRAY_THEMES[0];
export function loadThemePrefs() {
  try {
    const p = JSON.parse(localStorage.getItem(KEY) || '{}');
    return { trayId: getTrayTheme(p.trayId).id };
  } catch { return { trayId: TRAY_THEMES[0].id }; }
}
export function saveThemePrefs(p) { try { localStorage.setItem(KEY, JSON.stringify(p)); } catch {} }
