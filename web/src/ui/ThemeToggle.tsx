import { Button } from "./Button";
import type { ModeChoice } from "../themes/types";

const LABEL = { auto: "Auto", light: "Light", dark: "Dark" } as const;

/** Presentational: the one `useAppearance()` lives in App. */
export function ThemeToggle({ choice, onCycle }: { choice: ModeChoice; onCycle(): void }) {
  return (
    <Button className="pill" onClick={onCycle}>
      Theme: {LABEL[choice]}
    </Button>
  );
}
