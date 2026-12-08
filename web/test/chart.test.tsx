import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ChartData } from "../src/analysis/dashboard";

import { Chart } from "../src/charts/Chart";
import { lookFor, themeById } from "../src/themes";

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

beforeEach(() => {
  vi.stubGlobal(
    "ResizeObserver",
    class {
      constructor(private cb: ResizeObserverCallback) {}
      observe(el: Element) {
        this.cb([{ target: el, contentRect: { width: 600 } } as unknown as ResizeObserverEntry], this as unknown as ResizeObserver);
      }
      unobserve() {}
      disconnect() {}
    },
  );
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("<Chart>", () => {
  it("renders title, subtitle and data table, then the chart", async () => {
    const { container } = render(<Chart chart={chart} look={lookFor(themeById("default"), "light")} />);
    expect(screen.getByText("Message types")).toBeTruthy();
    expect(screen.getByText("Text, photos, calls and everything else.")).toBeTruthy();
    expect(screen.getByText("Data table")).toBeTruthy();
    expect(screen.getByText("2,700")).toBeTruthy();
    await waitFor(() => expect(container.querySelector(".plot svg[role=img][width=\"600\"]")).toBeTruthy());
  });
});
