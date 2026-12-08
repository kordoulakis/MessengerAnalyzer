import { Button } from "./Button";
import { useTheme } from "./theme";

const LABEL = { auto: "Auto", light: "Light", dark: "Dark" } as const;

export function ThemeToggle() {
  const { choice, cycle } = useTheme();
  return (
    <Button className="pill" onClick={cycle}>
      Theme: {LABEL[choice]}
    </Button>
  );
}
