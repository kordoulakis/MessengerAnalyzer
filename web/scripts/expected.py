"""Write the Python package's numbers for each web test fixture.

    .venv/bin/python web/scripts/expected.py      (from the repository root)

For every fixture in web/test/fixtures it writes web/test/expected/<fixture>.json:
the dashboard KPIs and chart tables, and the keyword-search KPIs and chart tables,
exactly as ``nostos.charts.dashboard_page`` and ``search_page`` compute them. The
TypeScript port's tests read these files and must match them. Output is
deterministic, so re-running leaves ``git status`` clean.
"""

from __future__ import annotations

import json
from dataclasses import replace
from datetime import date, datetime, timedelta
from pathlib import Path
from typing import Any

import polars as pl

from nostos import analysis as an
from nostos import loaders
from nostos.charts import _kpis, _search_kpis
from nostos.charts.figures import (
    CHARTS,
    Chart,
    ChartOptions,
    ChartUnavailable,
    build,
    kept_senders,
    keyword_breakdown,
)
from nostos.charts.theme import LIGHT
from nostos.schema import Conversation

ROOT = Path(__file__).resolve().parents[2]
FIXTURES = ROOT / "web" / "test" / "fixtures"
OUT = ROOT / "web" / "test" / "expected"
TZ = "Europe/Athens"

# fixture path (relative to FIXTURES) -> search keywords
FIXTURE_KEYWORDS: dict[str, list[str]] = {
    "example": ["bro"],
    "messenger": ["hello", "hello hello"],
    "instagram": ["message"],
    "whatsapp-iphone.txt": ["Hi"],
    "whatsapp-android.txt": ["Hi"],
    "sample": ["coffee"],
    "sample10": ["coffee"],
}


def value(v: Any) -> Any:
    """JSON form of one table cell: dates/datetimes as ISO strings (local), enums as str."""
    if v is None or isinstance(v, bool | int | str):
        return v
    if isinstance(v, float):
        return v
    if isinstance(v, datetime):
        return v.replace(tzinfo=None).isoformat(timespec="seconds")
    if isinstance(v, date):
        return v.isoformat()
    if isinstance(v, timedelta):
        return v.total_seconds()
    return str(v)


def chart_json(chart: Chart) -> dict[str, Any]:
    table = chart.table
    return {
        "title": chart.title,
        "subtitle": chart.subtitle,
        "columns": table.columns,
        "rows": [[value(v) for v in row] for row in table.rows()],
    }


def kpis_json(kpis: list[Any]) -> list[dict[str, str]]:
    return [{"label": k.label, "value": k.value, "note": k.note} for k in kpis]


def dashboard(conv: Conversation, opts: ChartOptions) -> dict[str, Any]:
    # Mirrors nostos.charts.dashboard_page: same per-chart options, same skipping.
    group = len(conv.participants) > 1
    few = 1 < len(kept_senders(conv)) <= 4
    per_chart = {
        "activity": ChartOptions(**{**opts.__dict__, "by_sender": False}),
        "monthly": ChartOptions(**{**opts.__dict__, "by_sender": group}),
        "response-times": ChartOptions(**{**opts.__dict__, "by_sender": group}),
        "response-trend": ChartOptions(**{**opts.__dict__, "by_sender": few}),
        "words": ChartOptions(**{**opts.__dict__, "by_sender": few}),
    }
    charts: dict[str, Any] = {}
    for name in CHARTS:
        try:
            chart = build(conv, name, per_chart.get(name, opts), LIGHT)
        except ChartUnavailable:
            continue
        if name == "top-words":
            chart = visible_top_words(chart, conv, opts)
        charts[name] = chart_json(chart)
    return {"kpis": kpis_json(_kpis(conv, opts)), "charts": charts}


# Deliberate web-only divergence, decided by the user: the web app's top-words chart
# leaves out "words" made only of combining marks or format characters (a lone U+FE0F
# left from "❤️", a ZWJ), which Python lists as blank bar labels. The expected list is
# still Python's: its full word counts, with the same filter, then the top N.
INVISIBLE_WORD = r"^[\p{M}\p{Cf}]+$"


def visible_top_words(chart: Chart, conv: Conversation, opts: ChartOptions) -> Chart:
    counts = an.word_frequencies(conv.messages, case_sensitive=opts.case_sensitive)
    data = counts.filter(~pl.col("word").str.contains(INVISIBLE_WORD)).head(opts.top)
    return replace(chart, table=data, title=f"Top {data.height} words")


def retitled(chart: Chart, title: str, subtitle: str) -> Chart:
    # Mirrors nostos.charts._retitled.
    return replace(chart, title=title, subtitle=subtitle)


def search(conv: Conversation, keywords: list[str]) -> dict[str, Any]:
    # Mirrors nostos.charts.search_page (default case-insensitive options).
    opts = ChartOptions(keywords=keywords)
    hits = an.filter_keywords(conv.messages, opts.keywords, case_sensitive=opts.case_sensitive)
    if hits.is_empty():
        raise SystemExit(f"fixture {conv.title!r} has no messages mentioning {keywords}")
    found = replace(conv, messages=hits)
    group = len(conv.participants) > 1
    sections = {
        "activity": retitled(
            build(conv, "activity", replace(opts, by_sender=False), LIGHT),
            "When it was said",
            f"Messages mentioning it each day, with a {opts.window}-day rolling average.",
        ),
        "monthly": retitled(
            build(found, "monthly", replace(opts, by_sender=group), LIGHT),
            "Mentions per month",
            "Messages mentioning it each month, stacked by participant.",
        ),
        "participants": retitled(
            build(found, "participants", opts, LIGHT),
            "Who said it most",
            "Messages mentioning it, per person.",
        ),
        "keywords": keyword_breakdown(found, opts, LIGHT),
        "rhythm": retitled(
            build(found, "rhythm", opts, LIGHT),
            "Time of day",
            "Messages mentioning it by day of the week and hour of the day.",
        ),
    }
    return {
        "keywords": keywords,
        "kpis": kpis_json(_search_kpis(conv, hits)),
        "charts": {name: chart_json(chart) for name, chart in sections.items()},
    }


def main() -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    for fixture, keywords in FIXTURE_KEYWORDS.items():
        conv = loaders.load(FIXTURES / fixture, timezone=TZ).in_timezone(TZ)
        data = {
            "tz": TZ,
            "conversation": {
                "title": conv.title,
                "platform": conv.platform,
                "participants": list(conv.participants),
                "messages": len(conv),
                # One entry per message in conversation order.
                "ts": conv.messages["timestamp"].dt.epoch("ms").to_list(),
                "senders": conv.messages["sender"].to_list(),
                "kinds": conv.messages["kind"].cast(str).to_list(),
            },
            "dashboard": dashboard(conv, ChartOptions()),
            "search": search(conv, keywords),
        }
        name = Path(fixture).stem
        text = json.dumps(data, ensure_ascii=False, indent=2) + "\n"
        (OUT / f"{name}.json").write_text(text, encoding="utf-8", newline="\n")
        print(f"{name}: {len(data['dashboard']['charts'])} charts, {len(conv)} messages")


if __name__ == "__main__":
    main()
