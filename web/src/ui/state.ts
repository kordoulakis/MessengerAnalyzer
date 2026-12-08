/** The app's one state machine: which screen is showing and what it holds. */
import type { DashboardData } from "../analysis/dashboard";
import type { ChatListItem, Progress, SearchResult, Summary } from "../worker/protocol";

export interface ChatTitles {
  [chatId: string]: { title: string; participants: string[] };
}

/** The chats of a download, kept so "Choose another chat" and error "Back" can return to them. */
export interface ChatChoice {
  chats: ChatListItem[];
  titles: ChatTitles;
}

export type Screen =
  | { screen: "start" }
  | { screen: "loading"; progress: Progress | null }
  | { screen: "choose" }
  | {
      screen: "chat";
      /** What `client.choose` needs to re-read this chat; null only if unknown. */
      chatId: string | null;
      summary: Summary;
      dashboard: DashboardData;
      query: string;
      caseSensitive: boolean;
      /** Results of the current query; null while it waits (never an earlier query's). */
      results: SearchResult | null;
    }
  | { screen: "error"; message: string; back: "start" | "choose" };

export interface State {
  view: Screen;
  /** Set when the input held more than one chat; cleared on return to start. */
  list: ChatChoice | null;
}

export type Action =
  | { type: "loading" }
  | { type: "progress"; progress: Progress }
  | { type: "choices"; chats: ChatListItem[] }
  | { type: "titles"; id: string; title: string; participants: string[] }
  | { type: "showList" }
  | { type: "chat"; chatId: string; summary: Summary; dashboard: DashboardData }
  | { type: "query"; query: string }
  | { type: "caseSensitive"; value: boolean }
  | { type: "results"; results: SearchResult | null }
  | { type: "error"; message: string; back: "start" | "choose" }
  | { type: "reset" };

export const initial: State = { view: { screen: "start" }, list: null };

export function reducer(state: State, action: Action): State {
  const { view } = state;
  switch (action.type) {
    case "loading":
      return { ...state, view: { screen: "loading", progress: null } };
    case "progress":
      return view.screen === "loading" ? { ...state, view: { screen: "loading", progress: action.progress } } : state;
    case "choices":
      return { list: { chats: action.chats, titles: {} }, view: { screen: "choose" } };
    case "titles":
      return state.list
        ? {
            ...state,
            list: {
              ...state.list,
              titles: { ...state.list.titles, [action.id]: { title: action.title, participants: action.participants } },
            },
          }
        : state;
    case "showList":
      return state.list ? { ...state, view: { screen: "choose" } } : state;
    case "chat":
      return {
        ...state,
        view: {
          screen: "chat",
          chatId: action.chatId,
          summary: action.summary,
          dashboard: action.dashboard,
          query: "",
          caseSensitive: false,
          results: null,
        },
      };
    case "query":
      return view.screen === "chat" ? { ...state, view: { ...view, query: action.query, results: null } } : state;
    case "caseSensitive":
      return view.screen === "chat" ? { ...state, view: { ...view, caseSensitive: action.value, results: null } } : state;
    case "results":
      return view.screen === "chat" ? { ...state, view: { ...view, results: action.results } } : state;
    case "error":
      return { ...state, view: { screen: "error", message: action.message, back: action.back } };
    case "reset":
      return initial;
  }
}
