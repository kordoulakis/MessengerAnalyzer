import { THEMES } from "../themes";

/** Chooses the look; with a single theme there is nothing to choose. */
export function ThemePicker({ themeId, onChange }: { themeId: string; onChange(id: string): void }) {
  if (THEMES.length < 2) return null;
  return (
    <label className="theme-picker">
      <span className="theme-picker-label">Look</span>
      <select value={themeId} onChange={(e) => onChange(e.target.value)}>
        {THEMES.map((t) => (
          <option key={t.id} value={t.id}>
            {t.name}
          </option>
        ))}
      </select>
    </label>
  );
}
