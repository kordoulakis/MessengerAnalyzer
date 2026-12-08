import { memo } from "react";
import type { DashboardData } from "../analysis/dashboard";
import type { Platform } from "../model";
import type { Summary } from "../worker/protocol";
import { Chart } from "../charts/Chart";
import type { ThemeName } from "../charts/theme";
import { Button } from "./Button";
import { Kpis } from "./Kpis";
import { Search } from "./Search";

const NAMES: Record<Platform, string> = { messenger: "Messenger", instagram: "Instagram", whatsapp: "WhatsApp" };
const OTHER: Partial<Record<Platform, Platform>> = { messenger: "instagram", instagram: "messenger" };

const date = (ms: number) =>
  new Date(ms).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });

export interface DashboardProps {
  summary: Summary;
  /** What to show under the search box: the dashboard, search results, a "no matches" message, or null while searching. */
  content: DashboardData | { empty: string } | null;
  theme: ThemeName;
  query: string;
  caseSensitive: boolean;
  canChooseAnother: boolean;
  onQuery(value: string): void;
  onCaseSensitive(value: boolean): void;
  onSwitchPlatform(to: Platform): void;
  onChooseAnother(): void;
  onOpenOther(): void;
}

/** The KPIs and charts. Memoised: list title events re-render the page, never these. */
const Content = memo(function Content({ content, theme }: { content: DashboardData | { empty: string } | null; theme: ThemeName }) {
  if (content === null) return <p className="empty-message">Searching…</p>;
  if ("empty" in content) return <p className="empty-message">{content.empty}</p>;
  return (
    <>
      <Kpis kpis={content.kpis} />
      <div className="grid">
        {content.charts.map((chart) => (
          <Chart key={chart.id} chart={chart} theme={theme} />
        ))}
      </div>
    </>
  );
});

export function Dashboard(p: DashboardProps) {
  const { summary } = p;
  const other = OTHER[summary.platform];
  return (
    <main className="wide-page">
      <div className="chat-head">
        <div className="chat-head-text">
          <h1 className="t-title">{summary.title}</h1>
          <p className="t-small subtle">
            {summary.participants.join(", ")} ·{" "}
            {summary.messages === 0 ? "no messages" : `${date(summary.from)} to ${date(summary.to)}`}
          </p>
          {other && (
            <p className="t-small subtle">
              Read as {NAMES[summary.platform]} ·{" "}
              <button type="button" className="link" onClick={() => p.onSwitchPlatform(other)}>
                Switch to {NAMES[other]}
              </button>
            </p>
          )}
        </div>
        <div className="chat-head-actions">
          {p.canChooseAnother && <Button onClick={p.onChooseAnother}>Choose another chat</Button>}
          <Button onClick={p.onOpenOther}>Open other files</Button>
        </div>
      </div>
      <Search
        query={p.query}
        caseSensitive={p.caseSensitive}
        onQuery={p.onQuery}
        onCaseSensitive={p.onCaseSensitive}
      />
      <Content content={p.content} theme={p.theme} />
    </main>
  );
}
