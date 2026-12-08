import { Button } from "./Button";
import type { ThemeChoice } from "./theme";

const LABEL = { auto: "Auto", light: "Light", dark: "Dark" } as const;

/** Presentational: the one `useTheme()` lives in App. */
export function ThemeToggle({ choice, onCycle }: { choice: ThemeChoice; onCycle(): void }) {
  return (
    <Button className="pill" onClick={onCycle}>
      Theme: {LABEL[choice]}
    </Button>
  );
}
