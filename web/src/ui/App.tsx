import { useCallback, useEffect, useReducer, useRef } from "react";
import type { Platform } from "../model";
import { NostosClient } from "../worker/client";
import { GENERIC_ERROR } from "../worker/protocol";
import { ChatList } from "./ChatList";
import { Dashboard } from "./Dashboard";
import { ErrorView } from "./ErrorView";
import { Loading } from "./Loading";
import { Start } from "./Start";
import { ThemePicker } from "./ThemePicker";
import { ThemeToggle } from "./ThemeToggle";
import { initial, reducer, type Action } from "./state";
import { useAppearance } from "./appearance";
import "./styles.css";

const DEBOUNCE_MS = 200;

const keywordsOf = (query: string): string[] =>
  query
    .split(",")
    .map((k) => k.trim())
    .filter((k) => k !== "");

export function App() {
  const [state, dispatch] = useReducer(reducer, initial);
  const { appearance, look, cycleMode, setTheme } = useAppearance();
  const clientRef = useRef<NostosClient | null>(null);
  /** Numbers every open/choose; only the newest one's settlement may touch the UI. */
  const latest = useRef(0);
  /** True while an open/choose is pending: a second one must not start. */
  const busy = useRef(false);

  const getClient = useCallback((): NostosClient => {
    if (clientRef.current) return clientRef.current;
    const client = new NostosClient();
    const live = (): boolean => clientRef.current === client;
    client.onProgress((progress) => live() && dispatch({ type: "progress", progress }));
    client.onTitles((id, title, participants) => live() && dispatch({ type: "titles", id, title, participants }));
    clientRef.current = client;
    return client;
  }, []);

  /** Drop the worker (a crashed one is dead) and forget everything pending. */
  const dropClient = useCallback(() => {
    clientRef.current?.terminate();
    clientRef.current = null;
    latest.current++;
    busy.current = false;
  }, []);

  useEffect(() => dropClient, [dropClient]);

  // A file dropped outside the drop area must not make the browser open it (and lose the chat).
  useEffect(() => {
    const over = (e: DragEvent) => {
      if (e.defaultPrevented) return; // the drop area accepts it
      e.preventDefault();
      if (e.dataTransfer) e.dataTransfer.dropEffect = "none";
    };
    const drop = (e: DragEvent) => e.preventDefault();
    window.addEventListener("dragover", over);
    window.addEventListener("drop", drop);
    return () => {
      window.removeEventListener("dragover", over);
      window.removeEventListener("drop", drop);
    };
  }, []);

  const hasList = state.list !== null;

  /** Start an open/choose; its result lands on the screen unless a newer one began (never settling is fine). */
  const begin = useCallback(
    (task: (client: NostosClient) => Promise<Action>) => {
      if (busy.current) return;
      busy.current = true;
      const token = ++latest.current;
      dispatch({ type: "loading" });
      task(getClient()).then(
        (action) => {
          if (token !== latest.current) return;
          busy.current = false;
          dispatch(action);
        },
        (e: unknown) => {
          if (token !== latest.current) return;
          busy.current = false;
          const message = e instanceof Error ? e.message : GENERIC_ERROR;
          // A crashed worker is dead: only a fresh start (and client) can recover.
          dispatch({ type: "error", message, back: message !== GENERIC_ERROR && hasList ? "choose" : "start" });
        },
      );
    },
    [getClient, hasList],
  );

  const openFiles = useCallback(
    (files: File[]) =>
      begin(async (client) => {
        const opened = await client.open(files);
        if (opened.kind === "choose") return { type: "choices", chats: opened.chats };
        const dashboard = await client.dashboard();
        return { type: "chat", chatId: opened.chatId, summary: opened.summary, dashboard };
      }),
    [begin],
  );

  const chooseChat = useCallback(
    (chatId: string, platform?: Platform) =>
      begin(async (client) => {
        const summary = await (platform ? client.choose(chatId, platform) : client.choose(chatId));
        const dashboard = await client.dashboard();
        return { type: "chat", chatId, summary, dashboard };
      }),
    [begin],
  );

  const toStart = useCallback(() => {
    dropClient(); // a fresh client for the next open
    dispatch({ type: "reset" });
  }, [dropClient]);

  const view = state.view;
  const inChat = view.screen === "chat";
  const query = view.screen === "chat" ? view.query : "";
  const caseSensitive = view.screen === "chat" ? view.caseSensitive : false;

  useEffect(() => {
    if (!inChat) return;
    const keywords = keywordsOf(query);
    if (keywords.length === 0) return;
    let current = true;
    const timer = setTimeout(() => {
      getClient()
        .search(keywords, caseSensitive)
        .then(
          (results) => current && dispatch({ type: "results", results }),
          (e: unknown) => {
            if (!current) return;
            const message = e instanceof Error ? e.message : GENERIC_ERROR;
            if (message === GENERIC_ERROR) dropClient();
            dispatch({ type: "error", message, back: "start" });
          },
        );
    }, DEBOUNCE_MS);
    // A newer query (or a cleared box) makes this one obsolete, whether or not it ever settles.
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [inChat, query, caseSensitive, getClient, dropClient]);

  let body;
  switch (view.screen) {
    case "start":
      body = (
        <Start onFiles={openFiles} onError={() => dispatch({ type: "error", message: GENERIC_ERROR, back: "start" })} />
      );
      break;
    case "loading":
      body = <Loading progress={view.progress} />;
      break;
    case "choose":
      body = state.list && <ChatList chats={state.list.chats} titles={state.list.titles} onPick={(id) => chooseChat(id)} />;
      break;
    case "error":
      body = (
        <ErrorView
          message={view.message}
          onBack={() => {
            if (view.back === "choose" && state.list) dispatch({ type: "showList" });
            else toStart();
          }}
        />
      );
      break;
    case "chat": {
      // A blank query shows the dashboard; a query still waiting for its results shows "Searching…".
      const content = keywordsOf(view.query).length === 0 ? view.dashboard : view.results;
      body = (
        <Dashboard
          summary={view.summary}
          content={content}
          look={look}
          query={view.query}
          caseSensitive={view.caseSensitive}
          canChooseAnother={hasList}
          onQuery={(value) => dispatch({ type: "query", query: value })}
          onCaseSensitive={(value) => dispatch({ type: "caseSensitive", value })}
          onSwitchPlatform={(to) => view.chatId !== null && chooseChat(view.chatId, to)}
          onChooseAnother={() => dispatch({ type: "showList" })}
          onOpenOther={toStart}
        />
      );
    }
  }

  return (
    <>
      <header className="app-header">
        {view.screen === "start" ? <span /> : <span className="t-card">Nostos</span>}
        <span className="app-header-controls">
          <ThemePicker themeId={appearance.themeId} onChange={setTheme} />
          <ThemeToggle choice={appearance.mode} onCycle={cycleMode} />
        </span>
      </header>
      {body}
    </>
  );
}
