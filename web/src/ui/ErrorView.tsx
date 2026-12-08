import { Button } from "./Button";

export function ErrorView({ message, onBack }: { message: string; onBack(): void }) {
  return (
    <main className="narrow">
      <div className="error-panel" role="alert">
        <p className="error-message">{message}</p>
        <Button onClick={onBack}>Back</Button>
      </div>
    </main>
  );
}
