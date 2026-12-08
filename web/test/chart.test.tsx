import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ChartData } from "../src/analysis/dashboard";

const react = vi.fn();
const purge = vi.fn();
vi.mock("../src/charts/plotly", () => ({ loadPlotly: () => Promise.resolve({ react, purge }) }));

import { Chart } from "../src/charts/Chart";

const chart: ChartData = {
  id: "kinds",
  title: "Message types",
  subtitle: "Text, photos, calls and everything else.",
  table: { columns: ["kind", "messages"], rows: [["text", 2700], ["audio", 61]] },
  series: [],
  kept: [],
  wide: false,
  bySender: false,
};

afterEach(cleanup);

describe("<Chart>", () => {
  it("renders title, subtitle and data table, and draws with Plotly", async () => {
    const { unmount } = render(<Chart chart={chart} theme="light" />);
    expect(screen.getByText("Message types")).toBeTruthy();
    expect(screen.getByText("Text, photos, calls and everything else.")).toBeTruthy();
    expect(screen.getByText("Data table")).toBeTruthy();
    expect(screen.getByText("2,700")).toBeTruthy();
    await waitFor(() => expect(react).toHaveBeenCalledTimes(1));
    expect(react.mock.calls[0]?.[3]).toMatchObject({ responsive: true, displaylogo: false });
    unmount();
    expect(purge).toHaveBeenCalled();
  });
});
