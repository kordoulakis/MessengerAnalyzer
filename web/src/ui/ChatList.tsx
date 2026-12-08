import { useId, useMemo, useState } from "react";
import type { ChatListItem } from "../worker/protocol";
import type { ChatTitles } from "./state";

const SECTIONS: { key: ChatListItem["section"]; heading: string }[] = [
  { key: "inbox", heading: "Chats" },
  { key: "archived", heading: "Archived" },
  { key: "requests", heading: "Message requests" },
  { key: "other", heading: "Other" },
];

export function ChatList({
  chats,
  titles,
  onPick,
}: {
  chats: ChatListItem[];
  titles: ChatTitles;
  onPick(id: string): void;
}) {
  const [filter, setFilter] = useState("");
  const id = useId();
  const rows = useMemo(() => {
    const needle = filter.trim().toLowerCase();
    return chats
      .map((c) => ({ id: c.id, section: c.section, label: titles[c.id]?.title || c.name, name: c.name }))
      .filter((r) => !needle || r.label.toLowerCase().includes(needle) || r.name.toLowerCase().includes(needle));
  }, [chats, titles, filter]);

  return (
    <main className="narrow">
      <h1 className="t-title">Choose a chat</h1>
      <label htmlFor={id} className="t-small search-label">
        Find a chat
      </label>
      <input
        id={id}
        className="field"
        type="search"
        autoComplete="off"
        value={filter}
        onChange={(e) => setFilter(e.target.value)}
      />
      {rows.length === 0 && <p className="t-small muted-text">No chats match.</p>}
      {SECTIONS.map(({ key, heading }) => {
        const inSection = rows.filter((r) => r.section === key);
        if (inSection.length === 0) return null;
        return (
          <section key={key} className="chat-section">
            <h2 className="t-small section-heading">{heading}</h2>
            <ul className="chat-rows">
              {inSection.map((r) => (
                <li key={r.id}>
                  <button type="button" className="chat-row" onClick={() => onPick(r.id)}>
                    {r.label}
                  </button>
                </li>
              ))}
            </ul>
          </section>
        );
      })}
    </main>
  );
}
