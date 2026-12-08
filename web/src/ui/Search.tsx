import { useId } from "react";

export function Search({
  query,
  caseSensitive,
  onQuery,
  onCaseSensitive,
}: {
  query: string;
  caseSensitive: boolean;
  onQuery(value: string): void;
  onCaseSensitive(value: boolean): void;
}) {
  const id = useId();
  return (
    <div className="search">
      <label htmlFor={id} className="t-small search-label">
        Search words or phrases
      </label>
      <div className="search-row">
        <input
          id={id}
          className="field"
          type="text"
          autoComplete="off"
          placeholder="love, love you, love u"
          value={query}
          onChange={(e) => onQuery(e.target.value)}
        />
        <label className="t-small check">
          <input type="checkbox" checked={caseSensitive} onChange={(e) => onCaseSensitive(e.target.checked)} />
          Match capitals
        </label>
      </div>
    </div>
  );
}
