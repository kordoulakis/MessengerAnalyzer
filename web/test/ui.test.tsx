import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { DashboardData } from "../src/analysis/dashboard";
import type { ChatListItem, OpenResult, SearchResult, Summary } from "../src/worker/protocol";

const h = vi.hoisted(() => {
  class FakeClient {
    static instances: FakeClient[] = [];
    /** Runs on each new client, because App creates its client only when files are opened. */
    static setup: (c: FakeClient) => void = () => undefined;
    titleCb: (id: string, title: string, participants: string[]) => void = () => undefined;
    progressCb: (p: unknown) => void = () => undefined;
    open = vi.fn();
    choose = vi.fn();
    search = vi.fn();
    dashboard = vi.fn();
    terminate = vi.fn();
    constructor() {
      FakeClient.instances.push(this);
      FakeClient.setup(this);
    }
    onTitles(cb: FakeClient["titleCb"]) {
      this.titleCb = cb;
    }
    onProgress(cb: (p: unknown) => void) {
      this.progressCb = cb;
    }
  }
  return { FakeClient, chartRenders: { count: 0 } };
});
vi.mock("../src/worker/client", () => ({ NostosClient: h.FakeClient }));
vi.mock("../src/charts/Chart", () => ({
  Chart: ({ chart, look }: { chart: { title: string; table: { columns: string[] } }; look: { mode: string } }) => (
    h.chartRenders.count++,
    <section data-testid="chart" data-theme={look.mode}>
      <h2>{chart.title}</h2>
      <table>
        <thead>
          <tr>
            {chart.table.columns.map((c, i) => (
              <th key={i}>{c}</th>
            ))}
          </tr>
        </thead>
      </table>
    </section>
  ),
}));

import { App } from "../src/ui/App";

const expected = JSON.parse(readFileSync(join(__dirname, "expected", "sample.json"), "utf8"));
/** `sample.json` keeps charts by id with their table inline; the UI gets `ChartData[]`. */
const asData = (raw: { kpis: DashboardData["kpis"]; charts: Record<string, { title: string; subtitle: string; columns: string[]; rows: never[] }> }): DashboardData => ({
  kpis: raw.kpis,
  charts: Object.entries(raw.charts).map(([id, c]) => ({
    id: id as DashboardData["charts"][number]["id"],
    title: c.title,
    subtitle: c.subtitle,
    table: { columns: c.columns, rows: c.rows },
    series: [],
    kept: [],
    wide: false,
    bySender: false,
  })),
});
const dashboard = asData(expected.dashboard);
const searchData = asData(expected.search);
const summary: Summary = {
  title: expected.conversation.title,
  platform: "messenger",
  participants: expected.conversation.participants,
  messages: expected.conversation.messages,
  from: expected.conversation.ts[0],
  to: expected.conversation.ts.at(-1),
};
const chats: ChatListItem[] = [
  { id: "inbox/alex_1", name: "alex", section: "inbox" },
  { id: "inbox/bea_2", name: "bea", section: "inbox" },
  { id: "archived_threads/cy_3", name: "cy", section: "archived" },
];

const fake = () => h.FakeClient.instances.at(-1)!;
const upload = (container: HTMLElement) => {
  const input = container.querySelector<HTMLInputElement>('input[data-testid="file-input"]')!;
  fireEvent.change(input, { target: { files: [new File(["{}"], "message_1.json")] } });
};
const resolved = <T,>(v: T) => Promise.resolve(v);
type Fake = InstanceType<typeof h.FakeClient>;
const start = (setup: (c: Fake) => void) => {
  h.FakeClient.setup = setup;
  render(<App />);
};

async function toChat(container: HTMLElement, platform: Summary["platform"] = "messenger") {
  start((c) => {
    c.dashboard.mockResolvedValue(dashboard);
    c.open.mockReturnValue(resolved({ kind: "single", chatId: "inbox/x_1", summary: { ...summary, platform } } satisfies OpenResult));
  });
  upload(container);
  await screen.findByRole("heading", { name: summary.title });
}

beforeEach(() => {
  localStorage.clear();
  h.FakeClient.instances.length = 0;
  h.FakeClient.setup = () => undefined;
  vi.stubGlobal("matchMedia", (q: string) => ({ matches: false, media: q, addEventListener: () => undefined, removeEventListener: () => undefined }));
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  delete document.documentElement.dataset.theme;
});

describe("start screen", () => {
  it("shows privacy line and drop button", () => {
    render(<App />);
    expect(screen.getByText("Nostos")).toBeTruthy();
    expect(screen.getByText("See how you talk: statistics and charts from your chat history.")).toBeTruthy();
    expect(screen.getByText("Your chats never leave this device. Nothing is uploaded.")).toBeTruthy();
    const choose = screen.getByRole("button", { name: "Choose files" });
    expect(choose.className).toContain("btn-primary");
    expect(document.querySelectorAll(".btn-primary")).toHaveLength(1);
    expect(screen.getByText("How to get your chats")).toBeTruthy();
    expect(screen.getAllByText(/choose JSON, not HTML/i).length).toBeGreaterThan(0);
    const input = document.querySelector<HTMLInputElement>('input[data-testid="file-input"]')!;
    expect(input.accept).toBe(".txt,.zip,.json");
    expect(input.multiple).toBe(true);
  });

  it("drop area highlights while dragging", () => {
    render(<App />);
    const area = screen.getByRole("group", { name: "Drop your files here" });
    fireEvent.dragEnter(area);
    expect(area.className).toContain("dragging");
    fireEvent.dragLeave(area);
    expect(area.className).not.toContain("dragging");
    fireEvent.dragEnter(area);
    expect(area.className).toContain("dragging");
    fireEvent.drop(area, { dataTransfer: { files: [], items: [] } });
    expect(area.className).not.toContain("dragging");
  });

  it("a file dropped outside the drop area is not opened by the browser", () => {
    render(<App />);
    for (const type of ["dragover", "drop"]) {
      const e = new Event(type, { bubbles: true, cancelable: true });
      document.body.dispatchEvent(e);
      expect(e.defaultPrevented, type).toBe(true);
    }
  });

  it("a drop that cannot be read shows the generic error", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    render(<App />);
    const area = screen.getByRole("group", { name: "Drop your files here" });
    const entry = {
      isFile: false,
      isDirectory: true,
      fullPath: "/x",
      createReader: () => ({ readEntries: (_ok: unknown, fail: (e: unknown) => void) => fail(new Error("denied")) }),
    };
    fireEvent.drop(area, { dataTransfer: { files: [], items: [{ kind: "file", webkitGetAsEntry: () => entry }] } });
    await screen.findByText("Something went wrong reading these files.");
  });
});

describe("chat list", () => {
  it("filters and opens a chat", async () => {
    start((c) => c.open.mockReturnValue(resolved({ kind: "choose", chats } satisfies OpenResult)));
    upload(document.body);
    await screen.findByRole("heading", { name: "Chats" });
    expect(screen.getByRole("heading", { name: "Archived" })).toBeTruthy();
    act(() => fake().titleCb("inbox/bea_2", "Beatrice", ["Beatrice", "Me"]));
    expect(screen.getByRole("button", { name: "Beatrice" })).toBeTruthy();
    fireEvent.change(screen.getByRole("searchbox", { name: "Find a chat" }), { target: { value: "BEAT" } });
    expect(screen.queryByRole("button", { name: "alex" })).toBeNull();
    fake().choose.mockReturnValue(resolved(summary));
    fake().dashboard.mockResolvedValue(dashboard);
    fireEvent.click(screen.getByRole("button", { name: "Beatrice" }));
    await screen.findByRole("heading", { name: summary.title });
    expect(fake().choose).toHaveBeenCalledWith("inbox/bea_2");
    expect(screen.getByRole("button", { name: "Choose another chat" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Choose another chat" }));
    expect(screen.getByRole("heading", { name: "Chats" })).toBeTruthy();
  });

  it("titles arriving after a chat is open do not re-render its charts", async () => {
    start((c) => c.open.mockReturnValue(resolved({ kind: "choose", chats } satisfies OpenResult)));
    upload(document.body);
    await screen.findByRole("heading", { name: "Chats" });
    fake().choose.mockReturnValue(resolved(summary));
    fake().dashboard.mockResolvedValue(dashboard);
    fireEvent.click(screen.getByRole("button", { name: "alex" }));
    await screen.findByRole("heading", { name: summary.title });
    const before = h.chartRenders.count;
    act(() => fake().titleCb("inbox/bea_2", "Beatrice", ["Beatrice", "Me"]));
    act(() => fake().titleCb("archived_threads/cy_3", "Cy", ["Cy", "Me"]));
    expect(h.chartRenders.count).toBe(before);
    expect(screen.getAllByTestId("chart")).toHaveLength(dashboard.charts.length);
  });
});

describe("chat screen", () => {
  beforeEach(() => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
  });

  it("typing a search shows results; clearing returns to dashboard", async () => {
    const c = document.body;
    await toChat(c);
    fake().search.mockResolvedValue(searchData satisfies SearchResult);
    const box = screen.getByLabelText("Search words or phrases") as HTMLInputElement;
    expect(box.placeholder).toBe("love, love you, love u");
    fireEvent.change(box, { target: { value: "coffee" } });
    act(() => void vi.advanceTimersByTime(199));
    expect(fake().search).not.toHaveBeenCalled();
    act(() => void vi.advanceTimersByTime(2));
    expect(fake().search).toHaveBeenCalledWith(["coffee"], false);
    await waitFor(() => expect(screen.getAllByTestId("chart")[0]!.textContent).toContain(searchData.charts[0]!.title));
    expect(screen.getAllByTestId("chart")).toHaveLength(searchData.charts.length);
    fireEvent.change(box, { target: { value: "" } });
    await waitFor(() => expect(screen.getAllByTestId("chart")).toHaveLength(dashboard.charts.length));
    expect(screen.getAllByTestId("chart")[0]!.textContent).toContain(dashboard.charts[0]!.title);
  });

  it("blank search shows dashboard", async () => {
    await toChat(document.body);
    const box = screen.getByLabelText("Search words or phrases");
    fireEvent.change(box, { target: { value: " , , " } });
    act(() => void vi.advanceTimersByTime(500));
    expect(fake().search).not.toHaveBeenCalled();
    expect(screen.getAllByTestId("chart")).toHaveLength(dashboard.charts.length);
  });

  it("no matches shows the message", async () => {
    await toChat(document.body);
    fake().search.mockResolvedValue({ empty: "No messages mention “zzz”." });
    fireEvent.change(screen.getByLabelText("Search words or phrases"), { target: { value: "zzz" } });
    act(() => void vi.advanceTimersByTime(250));
    await screen.findByText("No messages mention “zzz”.");
    expect(screen.queryAllByTestId("chart")).toHaveLength(0);
  });

  it("a new query never shows the previous query's results while it waits", async () => {
    await toChat(document.body);
    fake().search.mockResolvedValueOnce({ empty: "first" }).mockReturnValueOnce(new Promise(() => undefined));
    const box = screen.getByLabelText("Search words or phrases");
    fireEvent.change(box, { target: { value: "a" } });
    act(() => void vi.advanceTimersByTime(250));
    await screen.findByText("first");
    fireEvent.change(box, { target: { value: "ab" } });
    expect(screen.queryByText("first")).toBeNull();
    expect(screen.getByText("Searching…")).toBeTruthy();
    expect(screen.queryAllByTestId("chart")).toHaveLength(0);
    act(() => void vi.advanceTimersByTime(250));
    expect(screen.queryByText("first")).toBeNull();
    expect(screen.getByText("Searching…")).toBeTruthy();
  });

  it("changing case sensitivity drops the old results too", async () => {
    await toChat(document.body);
    fake().search.mockResolvedValueOnce({ empty: "first" }).mockReturnValueOnce(new Promise(() => undefined));
    fireEvent.change(screen.getByLabelText("Search words or phrases"), { target: { value: "a" } });
    act(() => void vi.advanceTimersByTime(250));
    await screen.findByText("first");
    fireEvent.click(screen.getByRole("checkbox"));
    expect(screen.queryByText("first")).toBeNull();
  });

  it("an empty chat says it has no messages, as Python does", async () => {
    start((c) => {
      c.dashboard.mockResolvedValue(dashboard);
      c.open.mockReturnValue(
        resolved({ kind: "single", chatId: "x", summary: { ...summary, messages: 0, from: 0, to: 0 } } satisfies OpenResult),
      );
    });
    upload(document.body);
    await screen.findByRole("heading", { name: summary.title });
    expect(screen.getByText(/· no messages$/)).toBeTruthy();
    expect(screen.queryByText(/1970/)).toBeNull();
  });

  it("a superseded search never overwrites newer results", async () => {
    await toChat(document.body);
    const first = new Promise<SearchResult>(() => undefined); // never settles, like the client
    fake().search.mockReturnValueOnce(first).mockResolvedValueOnce({ empty: "second" });
    const box = screen.getByLabelText("Search words or phrases");
    fireEvent.change(box, { target: { value: "a" } });
    act(() => void vi.advanceTimersByTime(250));
    fireEvent.change(box, { target: { value: "ab" } });
    act(() => void vi.advanceTimersByTime(250));
    await screen.findByText("second");
  });

  it("platform switch calls choose with the other platform", async () => {
    await toChat(document.body);
    expect(screen.getByText(/Read as Messenger/)).toBeTruthy();
    fake().choose.mockResolvedValue({ ...summary, platform: "instagram" });
    fireEvent.click(screen.getByRole("button", { name: "Switch to Instagram" }));
    await screen.findByText(/Read as Instagram/);
    expect(fake().choose).toHaveBeenCalledWith("inbox/x_1", "instagram");
    expect(screen.getByRole("button", { name: "Switch to Messenger" })).toBeTruthy();
  });

  it("no platform line for WhatsApp", async () => {
    await toChat(document.body, "whatsapp");
    expect(screen.queryByText(/Read as/)).toBeNull();
    expect(screen.queryByRole("button", { name: "Choose another chat" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Open other files" }));
    expect(screen.getByRole("button", { name: "Choose files" })).toBeTruthy();
    expect(fake().terminate).toHaveBeenCalled();
  });

  it("switching mode keeps the open chat, the search query and its results", async () => {
    await toChat(document.body);
    fake().search.mockResolvedValue(searchData satisfies SearchResult);
    const box = screen.getByLabelText("Search words or phrases") as HTMLInputElement;
    fireEvent.change(box, { target: { value: "coffee" } });
    act(() => void vi.advanceTimersByTime(201));
    await waitFor(() => expect(screen.getAllByTestId("chart")[0]!.textContent).toContain(searchData.charts[0]!.title));
    const calls = fake().search.mock.calls.length;
    const toggle = screen.getByRole("button", { name: /Theme:/ });
    fireEvent.click(toggle);
    fireEvent.click(toggle);
    expect(toggle.textContent).toBe("Theme: Dark");
    expect((screen.getByLabelText("Search words or phrases") as HTMLInputElement).value).toBe("coffee");
    expect(screen.getByRole("heading", { name: summary.title })).toBeTruthy();
    expect(screen.getAllByTestId("chart")).toHaveLength(searchData.charts.length);
    expect(screen.getAllByTestId("chart")[0]!.textContent).toContain(searchData.charts[0]!.title);
    act(() => void vi.advanceTimersByTime(1000));
    expect(fake().search.mock.calls.length).toBe(calls);
    expect(fake().terminate).not.toHaveBeenCalled();
  });

  it("theme toggle re-renders charts", async () => {
    await toChat(document.body);
    for (const c of screen.getAllByTestId("chart")) expect(c.getAttribute("data-theme")).toBe("light");
    const toggle = screen.getByRole("button", { name: /Theme:/ });
    fireEvent.click(toggle);
    fireEvent.click(toggle);
    expect(toggle.textContent).toBe("Theme: Dark");
    for (const c of screen.getAllByTestId("chart")) expect(c.getAttribute("data-theme")).toBe("dark");
  });
});

describe("loading and errors", () => {
  it("loading screen shows each progress stage", async () => {
    start((c) => c.open.mockReturnValue(new Promise(() => undefined)));
    upload(document.body);
    expect(screen.getByText("Opening…")).toBeTruthy();
    act(() => fake().progressCb({ stage: "files", done: 3, total: 12 }));
    expect(screen.getByText("Reading your files (3 of 12)")).toBeTruthy();
    expect(screen.getByRole("progressbar").getAttribute("aria-valuenow")).toBe("25");
    act(() => fake().progressCb({ stage: "messages", done: 120000 }));
    expect(screen.getByText("Reading messages (120,000 so far)")).toBeTruthy();
    expect(screen.getByRole("progressbar").hasAttribute("aria-valuenow")).toBe(false);
    act(() => fake().progressCb({ stage: "analysing" }));
    expect(screen.getByText("Working out the numbers")).toBeTruthy();
  });

  it("loader error shows message and back button", async () => {
    start((c) => c.open.mockRejectedValue(new Error("Facebook gave you HTML files.")));
    upload(document.body);
    await screen.findByText("Facebook gave you HTML files.");
    const back = screen.getByRole("button", { name: "Back" });
    expect(back.className).toContain("btn-secondary");
    fireEvent.click(back);
    expect(screen.getByRole("button", { name: "Choose files" })).toBeTruthy();
  });

  it("a crash error goes back to start with a fresh client", async () => {
    start((c) => c.open.mockRejectedValue(new Error("Something went wrong reading these files.")));
    upload(document.body);
    const dead = fake();
    await screen.findByText("Something went wrong reading these files.");
    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    expect(dead.terminate).toHaveBeenCalled();
    upload(document.body);
    expect(fake()).not.toBe(dead);
  });

  it("an error while choosing goes back to the list", async () => {
    start((c) => c.open.mockResolvedValue({ kind: "choose", chats }));
    upload(document.body);
    await screen.findByRole("heading", { name: "Chats" });
    fake().choose.mockRejectedValue(new Error("Empty chat."));
    fireEvent.click(screen.getByRole("button", { name: "alex" }));
    await screen.findByText("Empty chat.");
    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    expect(screen.getByRole("heading", { name: "Chats" })).toBeTruthy();
    expect(within(document.body).getByRole("searchbox", { name: "Find a chat" })).toBeTruthy();
  });
});
