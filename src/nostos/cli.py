"""Command-line interface: ``nostos {list,report,charts,plot,dashboard,search}``."""

from __future__ import annotations

import argparse
import io
import re
import sys
import time
import webbrowser
from collections.abc import Sequence
from datetime import timedelta
from pathlib import Path
from types import ModuleType
from typing import Any
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from nostos import __version__, loaders
from nostos.analysis import UNITS
from nostos.loaders import LoaderError
from nostos.loaders.base import local_timezone
from nostos.schema import Conversation

DEFAULT_SOURCES = Path("chats")

_DURATION = re.compile(r"^\s*(\d+(?:\.\d+)?)\s*([smhd]?)\s*$", re.IGNORECASE)
_DURATION_UNITS = {"s": 1, "m": 60, "h": 3600, "d": 86400, "": 60}


def parse_duration(text: str) -> timedelta:
    """'90s', '30m', '6h', '2d'; a bare number means minutes."""
    match = _DURATION.match(text)
    if not match:
        raise argparse.ArgumentTypeError(f"invalid duration {text!r} (examples: 30m, 6h, 2d)")
    value, unit = match.groups()
    return timedelta(seconds=float(value) * _DURATION_UNITS[unit.lower()])


def parse_keywords(text: str) -> tuple[str, ...]:
    words = tuple(w.strip() for w in text.split(",") if w.strip())
    if not words:
        raise argparse.ArgumentTypeError("expected comma-separated words, e.g. hello,world")
    return words


def parse_timezone(text: str) -> str:
    try:
        ZoneInfo(text)
    except (ZoneInfoNotFoundError, ValueError) as exc:
        raise argparse.ArgumentTypeError(f"unknown timezone {text!r}") from exc
    return text


def resolve_source(source: str, sources_dir: Path) -> Path:
    """A path to an export (folder or chat file), or its name inside ``sources_dir``."""
    direct = Path(source).expanduser()
    if direct.exists():
        return direct
    candidate = sources_dir / source
    if candidate.exists():
        return candidate
    raise LoaderError(
        f"{source!r} is not a folder or file, nor one inside {sources_dir}/. "
        "Run 'nostos list' to see what is available."
    )


def _load(args: argparse.Namespace) -> Conversation:
    path = resolve_source(args.source, args.sources)
    started = time.perf_counter()
    # --tz is also how WhatsApp's times, which have no timezone, are read.
    conversation = loaders.load(path, args.platform, timezone=args.tz).in_timezone(args.tz)
    if args.verbose:
        print(
            f"Loaded {len(conversation):,} messages from {path} in "
            f"{time.perf_counter() - started:.2f}s (timezone {args.tz})",
            file=sys.stderr,
        )
    return conversation


def cmd_list(args: argparse.Namespace) -> int:
    if not args.sources.is_dir():
        print(f"No sources folder at {args.sources}/", file=sys.stderr)
        return 1
    found = False
    for entry in sorted(args.sources.iterdir()):
        loader = loaders.detect(entry)
        if loader:
            found = True
            print(f"{entry.name}\t({loader.name})")
    if not found:
        print(f"No conversations found in {args.sources}/", file=sys.stderr)
    return 0


def cmd_report(args: argparse.Namespace) -> int:
    from nostos import report

    conversation = _load(args)
    started = time.perf_counter()
    data = report.build_report(
        conversation, top=args.top, keywords=args.keywords or (), max_gap=args.max_gap
    )
    output = report.to_json(data) if args.format == "json" else report.to_text(data)
    if args.verbose:
        print(f"Analysed in {time.perf_counter() - started:.2f}s", file=sys.stderr)
    if args.output:
        args.output.write_text(output, encoding="utf-8")
        print(f"Wrote {args.output}", file=sys.stderr)
    else:
        sys.stdout.write(output)
    return 0


class CliError(Exception):
    """A problem the user can fix; printed without a traceback."""


def _charts() -> ModuleType:
    # Imported on demand: plotly is slow to import and `report`/`list` don't need it.
    from nostos import charts

    return charts


def _chart_options(args: argparse.Namespace, charts: ModuleType) -> Any:
    return charts.ChartOptions(
        by_sender=getattr(args, "by_participant", False),
        keywords=args.keywords or (),
        case_sensitive=getattr(args, "case_sensitive", False),
        unit=args.unit,
        max_gap=args.max_gap,
        window=args.window,
        top=args.top,
    )


def _write_page(page: str, output: Path, open_browser: bool) -> None:
    output.write_text(page, encoding="utf-8")
    print(f"Wrote {output}", file=sys.stderr)
    if open_browser:
        webbrowser.open(output.resolve().as_uri())


def _default_output(args: argparse.Namespace, suffix: str) -> Path:
    source = Path(args.source)
    name = source.stem if source.suffix.lower() == ".txt" else source.name
    return Path(f"{name}-{suffix}.html")


def cmd_charts(args: argparse.Namespace) -> int:
    for name, spec in _charts().CHARTS.items():
        print(f"{name:<16} {spec.description}")
    return 0


def cmd_plot(args: argparse.Namespace) -> int:
    charts = _charts()
    if args.chart not in charts.CHARTS:
        raise CliError(f"Unknown chart {args.chart!r}. Run 'nostos charts' for the list.")
    conversation = _load(args)
    options = _chart_options(args, charts)
    output: Path = args.output or _default_output(args, args.chart)
    try:
        if output.suffix.lower() in charts.IMAGE_SUFFIXES:
            theme = "light" if args.theme == "auto" else args.theme
            charts.export_image(conversation, args.chart, options, output, theme=theme)
            print(f"Wrote {output}", file=sys.stderr)
            return 0
        page = charts.chart_page(conversation, args.chart, options, theme=args.theme)
    except (charts.ChartUnavailable, charts.ExportError) as exc:
        raise CliError(str(exc)) from exc
    _write_page(page, output, args.open if args.open is not None else args.output is None)
    return 0


def cmd_dashboard(args: argparse.Namespace) -> int:
    charts = _charts()
    conversation = _load(args)
    started = time.perf_counter()
    page = charts.dashboard_page(conversation, _chart_options(args, charts), theme=args.theme)
    if args.verbose:
        print(f"Built dashboard in {time.perf_counter() - started:.2f}s", file=sys.stderr)
    output: Path = args.output or _default_output(args, "dashboard")
    _write_page(page, output, args.open if args.open is not None else args.output is None)
    return 0


def cmd_search(args: argparse.Namespace) -> int:
    charts = _charts()
    conversation = _load(args)
    args.keywords = args.words
    try:
        page = charts.search_page(conversation, _chart_options(args, charts), theme=args.theme)
    except charts.ChartUnavailable as exc:
        raise CliError(str(exc)) from exc
    slug = re.sub(r"\W+", "-", args.words[0]).strip("-").lower() or "search"
    output: Path = args.output or _default_output(args, f"search-{slug}")
    _write_page(page, output, args.open if args.open is not None else args.output is None)
    return 0


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        prog="nostos",
        description="Nostos: look back on your conversations with statistics and charts.",
    )
    parser.add_argument("--version", action="version", version=f"%(prog)s {__version__}")

    sources = argparse.ArgumentParser(add_help=False)
    sources.add_argument(
        "--sources",
        type=Path,
        default=DEFAULT_SOURCES,
        help="folder holding your conversations (default: %(default)s)",
    )

    chat = argparse.ArgumentParser(add_help=False, parents=[sources])
    chat.add_argument(
        "source", help="conversation folder or WhatsApp .txt file, or its name in --sources"
    )
    chat.add_argument(
        "--platform",
        choices=[ld.name for ld in loaders.LOADERS],
        help="export format (default: detect)",
    )
    chat.add_argument(
        "--tz",
        type=parse_timezone,
        default=local_timezone(),
        help="IANA timezone for dates and hours, e.g. Europe/Athens (default: this machine's); "
        "WhatsApp times are also read in it",
    )
    chat.add_argument(
        "--max-gap",
        type=parse_duration,
        help="ignore response times longer than this (e.g. 6h); they are usually new conversations",
    )
    chat.add_argument("-v", "--verbose", action="store_true", help="print timings to stderr")

    common = argparse.ArgumentParser(add_help=False, parents=[chat])
    common.add_argument("--keywords", type=parse_keywords, help="comma-separated words")

    sub = parser.add_subparsers(dest="command", required=True, metavar="COMMAND")

    p = sub.add_parser("list", parents=[sources], help="list conversations in the sources folder")
    p.set_defaults(func=cmd_list)

    p = sub.add_parser("report", parents=[common], help="print every statistic")
    p.add_argument("--format", choices=["text", "json"], default="text")
    p.add_argument("-o", "--output", type=Path, help="write to a file instead of stdout")
    p.add_argument(
        "--top", type=int, default=5, help="entries in top-N lists (default: %(default)s)"
    )
    p.set_defaults(func=cmd_report)

    p = sub.add_parser("charts", help="list available charts")
    p.set_defaults(func=cmd_charts)

    html = argparse.ArgumentParser(add_help=False)
    html.add_argument(
        "--theme",
        choices=["auto", "light", "dark"],
        default="auto",
        help="colour theme; auto follows the viewer's system setting (default: %(default)s)",
    )
    html.add_argument(
        "--open",
        action=argparse.BooleanOptionalAction,
        default=None,
        help="open the page in a browser (default: only when -o is not given)",
    )
    html.add_argument("--unit", choices=list(UNITS), default="minutes", help="unit for reply times")
    html.add_argument(
        "--window", type=int, default=30, help="days in the rolling average (default: %(default)s)"
    )
    html.add_argument(
        "--top", type=int, default=20, help="words in the top-words chart (default: %(default)s)"
    )

    p = sub.add_parser("plot", parents=[common, html], help="draw one interactive chart")
    p.add_argument("chart", help="chart name; see 'nostos charts'")
    p.add_argument(
        "-o",
        "--output",
        type=Path,
        help="output file: .html (interactive) or .png/.svg/.pdf (needs the export extra); "
        "default: SOURCE-CHART.html",
    )
    p.add_argument("--by-participant", action="store_true", help="one series per participant")
    p.add_argument("--case-sensitive", action="store_true", help="match --keywords exactly")
    p.set_defaults(func=cmd_plot)

    p = sub.add_parser(
        "dashboard", parents=[common, html], help="every chart and headline number on one page"
    )
    p.add_argument(
        "-o", "--output", type=Path, help="output .html (default: SOURCE-dashboard.html)"
    )
    p.set_defaults(func=cmd_dashboard)

    p = sub.add_parser(
        "search",
        parents=[chat, html],
        help="who said some words or phrases, when, and how often",
    )
    p.add_argument(
        "words",
        type=parse_keywords,
        help='comma-separated words or phrases, e.g. "love,love you,love u"',
    )
    p.add_argument("--case-sensitive", action="store_true", help="match capitalisation exactly")
    p.add_argument(
        "-o", "--output", type=Path, help="output .html (default: SOURCE-search-WORD.html)"
    )
    p.set_defaults(func=cmd_search)

    return parser


def _utf8_output() -> None:
    # Redirected or piped output uses the locale encoding (cp1252 on Windows), which
    # can't hold Greek names, emoji or "≤". Chat text needs UTF-8 everywhere.
    for stream in (sys.stdout, sys.stderr):
        if isinstance(stream, io.TextIOWrapper):
            stream.reconfigure(encoding="utf-8")


def main(argv: Sequence[str] | None = None) -> int:
    _utf8_output()
    args = build_parser().parse_args(argv)
    try:
        return int(args.func(args))
    except (LoaderError, CliError) as exc:
        print(f"error: {exc}", file=sys.stderr)
        return 2
    except KeyboardInterrupt:
        return 130


if __name__ == "__main__":  # pragma: no cover
    raise SystemExit(main())
