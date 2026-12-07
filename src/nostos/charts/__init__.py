"""Interactive charts (Plotly): single-chart pages, a dashboard, keyword search and image export.

Image export additionally needs the ``export`` extra (kaleido) and a
Chrome/Chromium browser.
"""

from __future__ import annotations

from dataclasses import replace
from pathlib import Path

import polars as pl

from nostos import analysis as an
from nostos.analysis.activity import period_range
from nostos.charts.figures import (
    CHARTS,
    Chart,
    ChartOptions,
    ChartUnavailable,
    build,
    kept_senders,
    keyword_breakdown,
)
from nostos.charts.html import Kpi, Section, ThemeMode, render_page
from nostos.charts.theme import DARK, LIGHT, THEMES, ThemeName
from nostos.report import format_duration
from nostos.schema import Conversation

IMAGE_SUFFIXES = {".png", ".jpg", ".jpeg", ".webp", ".svg", ".pdf"}


class ExportError(RuntimeError):
    """Static image export failed (usually kaleido or Chrome is missing)."""


def _section(conv: Conversation, name: str, opts: ChartOptions) -> Section:
    return Section(
        id=f"chart-{name}",
        light=build(conv, name, opts, LIGHT),
        dark=build(conv, name, opts, DARK),
        wide=CHARTS[name].wide,
    )


def _date_range(conv: Conversation) -> str:
    ts = conv.messages["timestamp"]
    if ts.is_empty():
        return "no messages"
    first, last = ts.dt.date().min(), ts.dt.date().max()
    return f"{first:%d %b %Y} – {last:%d %b %Y}"  # type: ignore[str-format,str-bytes-safe]


def chart_page(
    conv: Conversation,
    name: str,
    opts: ChartOptions,
    *,
    theme: ThemeMode = "auto",
) -> str:
    section = _section(conv, name, opts)
    section.wide = True
    return render_page(
        title=conv.title,
        subtitle=f"{', '.join(conv.participants)} · {_date_range(conv)}",
        sections=[section],
        theme=theme,
    )


def _kpis(conv: Conversation, opts: ChartOptions) -> list[Kpi]:
    m = conv.messages
    span = period_range(m, "day").height
    responses = an.response_time_summary(m, max_gap=opts.max_gap)
    busiest = an.top_periods(m, "day", 1)
    words = an.average_words(m)
    kpis = [
        Kpi("Messages", f"{len(m):,}", f"{len(conv.participants)} participants"),
        Kpi("Days", f"{span:,}", f"{len(m) / max(span, 1):,.0f} messages a day"),
        Kpi(
            "Typical reply",
            format_duration(responses["median_seconds"]),  # type: ignore[arg-type]
            f"median of {responses['responses']:,} replies",
        ),
        Kpi("Words per message", "–" if words is None else f"{words:.1f}", "text messages only"),
    ]
    if busiest.height:
        day, count = busiest.row(0)
        kpis.append(Kpi("Busiest day", f"{day:%d %b %Y}", f"{count:,} messages"))
    return kpis


def dashboard_page(
    conv: Conversation,
    opts: ChartOptions,
    *,
    theme: ThemeMode = "auto",
) -> str:
    """Every chart on one page, with headline numbers on top."""
    group = len(conv.participants) > 1
    few = 1 < len(kept_senders(conv)) <= 4
    per_chart = {
        "activity": ChartOptions(**{**opts.__dict__, "by_sender": False}),
        "monthly": ChartOptions(**{**opts.__dict__, "by_sender": group}),
        "response-times": ChartOptions(**{**opts.__dict__, "by_sender": group}),
        "response-trend": ChartOptions(**{**opts.__dict__, "by_sender": few}),
        "words": ChartOptions(**{**opts.__dict__, "by_sender": few}),
    }
    sections = []
    for name in CHARTS:
        try:
            sections.append(_section(conv, name, per_chart.get(name, opts)))
        except ChartUnavailable:
            continue
    return render_page(
        title=conv.title,
        subtitle=f"{', '.join(conv.participants)} · {_date_range(conv)}",
        sections=sections,
        kpis=_kpis(conv, opts),
        theme=theme,
    )


def _retitled(section: Section, title: str, subtitle: str) -> Section:
    section.light = replace(section.light, title=title, subtitle=subtitle)
    section.dark = replace(section.dark, title=title, subtitle=subtitle)
    return section


def _search_kpis(conv: Conversation, hits: pl.DataFrame) -> list[Kpi]:
    first, last = hits.row(0, named=True), hits.row(-1, named=True)
    per_sender = an.messages_per_sender(hits)
    top, top_count = per_sender.row(0)[:2]
    share_of_theirs = top_count / conv.messages.filter(pl.col("sender") == top).height
    day, day_count = an.top_periods(hits, "day", 1).row(0)
    return [
        Kpi(
            "Messages",
            f"{hits.height:,}",
            f"{hits.height / max(len(conv), 1):.1%} of all messages",
        ),
        Kpi("Said most by", top, f"{top_count:,} messages · {share_of_theirs:.1%} of theirs"),
        Kpi("First said", f"{first['timestamp']:%d %b %Y}", f"by {first['sender']}"),
        Kpi("Last said", f"{last['timestamp']:%d %b %Y}", f"by {last['sender']}"),
        Kpi("Busiest day", f"{day:%d %b %Y}", f"{day_count:,} messages"),
    ]


def search_page(
    conv: Conversation,
    opts: ChartOptions,
    *,
    theme: ThemeMode = "auto",
) -> str:
    """Who said ``opts.keywords``, when, and how often, on one page."""
    if not opts.keywords:
        raise ChartUnavailable("Give at least one word or phrase to search for")
    hits = an.filter_keywords(conv.messages, opts.keywords, case_sensitive=opts.case_sensitive)
    quoted = ", ".join(f"“{k}”" for k in opts.keywords)
    if hits.is_empty():
        raise ChartUnavailable(f"No messages mention {quoted}")
    # Same participants as the whole chat, so everyone keeps their colour.
    found = replace(conv, messages=hits)
    group = len(conv.participants) > 1
    sections = [
        _retitled(
            _section(conv, "activity", replace(opts, by_sender=False)),
            "When it was said",
            f"Messages mentioning it each day, with a {opts.window}-day rolling average.",
        ),
        _retitled(
            _section(found, "monthly", replace(opts, by_sender=group)),
            "Mentions per month",
            "Messages mentioning it each month, stacked by participant.",
        ),
        _retitled(
            _section(found, "participants", opts),
            "Who said it most",
            "Messages mentioning it, per person.",
        ),
        Section(
            id="chart-keywords",
            light=keyword_breakdown(found, opts, LIGHT),
            dark=keyword_breakdown(found, opts, DARK),
        ),
        _retitled(
            _section(found, "rhythm", opts),
            "Time of day",
            "Messages mentioning it by day of the week and hour of the day.",
        ),
    ]
    return render_page(
        title=quoted,
        subtitle=f"{conv.title} · {_date_range(conv)}",
        sections=sections,
        kpis=_search_kpis(conv, hits),
        theme=theme,
    )


def export_image(
    conv: Conversation,
    name: str,
    opts: ChartOptions,
    path: Path,
    *,
    theme: ThemeName = "light",
    width: int = 1200,
    scale: float = 2,
) -> None:
    """Write one chart as a static image; the format follows ``path``'s suffix."""
    selected = THEMES[theme]
    chart = build(conv, name, opts, selected)
    fig = chart.figure
    # Plotly draws a legend when two or more traces can appear in it; leave room for it.
    legend_traces = [t for t in fig.data if t.showlegend is not False and t.type != "heatmap"]
    top = 96 + (40 if len(legend_traces) >= 2 else 0)
    fig.update_layout(
        title={
            "text": chart.title,
            "subtitle": {
                "text": chart.subtitle,
                "font": {"color": selected.text_secondary, "size": 13},
            },
            "x": 0,
            "xanchor": "left",
            "y": 0.98,
            "yanchor": "top",
            "pad": {"l": 8},
            "font": {"color": selected.text, "size": 18},
        },
        margin={"t": top, "l": 16, "b": 16},
        width=width,
        height=chart.height + top,
    )
    try:
        import kaleido  # noqa: PLC0415 - optional dependency, only needed for export

        # Call kaleido directly: through plotly it would load MathJax from a CDN,
        # and export must not touch the network. plotly.js comes from the local
        # plotly package.
        image = kaleido.calc_fig_sync(
            fig.to_dict(),
            opts={
                "format": path.suffix.lower().lstrip("."),
                "width": width,
                "height": chart.height + top,
                "scale": scale,
            },
            kopts={"mathjax": False},
        )
        path.write_bytes(image)
    except Exception as exc:  # kaleido raises various errors when Chrome is missing
        raise ExportError(
            "Image export needs kaleido and Chrome: pip install -e '.[export]', "
            f"then run plotly_get_chrome. ({exc})"
        ) from exc


__all__ = [
    "CHARTS",
    "IMAGE_SUFFIXES",
    "Chart",
    "ChartOptions",
    "ChartUnavailable",
    "ExportError",
    "chart_page",
    "dashboard_page",
    "export_image",
    "search_page",
]
