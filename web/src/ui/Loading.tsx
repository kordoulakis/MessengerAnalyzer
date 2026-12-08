import type { Progress as Stage } from "../worker/protocol";
import { Progress } from "./Progress";

export function loadingLabel(progress: Stage | null): { label: string; value?: number } {
  if (!progress) return { label: "Opening…" };
  switch (progress.stage) {
    case "files":
      return {
        label: `Reading your files (${progress.done} of ${progress.total})`,
        value: progress.total > 0 ? progress.done / progress.total : 0,
      };
    case "messages":
      return { label: `Reading messages (${progress.done.toLocaleString("en-US")} so far)` };
    case "analysing":
      return { label: "Working out the numbers" };
  }
}

export function Loading({ progress }: { progress: Stage | null }) {
  const { label, value } = loadingLabel(progress);
  return (
    <main className="narrow loading" aria-live="polite">
      <Progress label={label} {...(value !== undefined ? { value } : {})} />
    </main>
  );
}
