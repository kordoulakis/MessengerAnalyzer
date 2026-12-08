/**
 * Draws a chart `Spec` with Nivo, at a fixed pixel width. Chat names only ever reach the
 * page as React text. Default export so `React.lazy` can load it.
 */
import { Bar, type BarDatum, type BarItemProps } from "@nivo/bar";
import { linearGradientDef } from "@nivo/core";
import { HeatMap } from "@nivo/heatmap";
import { Line, type LineCustomSvgLayer } from "@nivo/line";
import { Pie } from "@nivo/pie";
import { useTooltip } from "@nivo/tooltip";
import { animated } from "@react-spring/web";
import { createContext, useContext, useState } from "react";
import { Button } from "../ui/Button";
import type { Look } from "../themes/types";
import { labelMargin, pillRect, trimDays, type Range, type Spec } from "./model";
import { nivoTheme } from "./nivoTheme";
import { monthTick, type Tooltip } from "./tooltips";

type LineSeries = { id: string; data: { x: string | Date; y: number | null }[] };

interface Props {
  spec: Spec;
  look: Look;
  width: number;
}

const reducedMotion = (): boolean =>
  typeof matchMedia === "function" &&
  matchMedia("(prefers-reduced-motion: reduce)").matches;

function TipBox({ tip }: { tip: Tooltip }) {
  return (
    <div style={{ padding: "8px 12px", maxWidth: 280 }}>
      <div style={{ fontWeight: 600, marginBottom: tip.rows.length ? 4 : 0 }}>
        {tip.title}
      </div>
      {tip.rows.map((r, i) => (
        <div key={i} style={{ display: "flex", gap: 6, alignItems: "center" }}>
          {r.color && (
            <span
              style={{
                width: 10,
                height: 10,
                borderRadius: "50%",
                background: r.color,
                flex: "none",
              }}
            />
          )}
          <span>{r.label}</span>
          <span style={{ marginLeft: "auto", paddingLeft: 8 }}>{r.value}</span>
        </div>
      ))}
    </div>
  );
}

const TOP = 36;
/** Room under the plot for tick labels, so the card's "Data table" line never touches them. */
const BOTTOM = 48;
const legend = (look: Look, anchor: "top-left" | "bottom" = "top-left") => ({
  anchor,
  direction: "row" as const,
  translateY: anchor === "top-left" ? -28 : 0,
  itemWidth: 130,
  itemHeight: 16,
  symbolSize: 12,
  symbolShape: "circle" as const,
  itemTextColor: look.palette.text2,
});

/** A custom `lines` layer: each series drawn at its own stroke width. */
const strokes =
  (width: (id: string) => number): LineCustomSvgLayer<LineSeries> =>
  ({ series, lineGenerator }) => (
    <g>
      {series.map((s) => (
        <path
          key={String(s.id)}
          d={lineGenerator(s.data.map((d) => d.position)) ?? ""}
          fill="none"
          stroke={s.color}
          strokeWidth={width(String(s.id))}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      ))}
    </g>
  );

// --------------------------------------------------------------------------- activity

const RANGES: [Range, string][] = [
  ["3m", "3m"],
  ["1y", "1y"],
  ["all", "All"],
];
const AVERAGE = "30-day average";
const EACH_DAY = "Each day";
const activityStrokes = strokes((id) => (id === AVERAGE ? 2.5 : 1));

function Activity({
  spec,
  look,
  width,
  animate,
}: Props & { spec: Extract<Spec, { kind: "activity" }>; animate: boolean }) {
  const [range, setRange] = useState<Range>("all");
  const days = trimDays(spec.days, range);
  const offset = spec.days.length - days.length;
  const at = (d: { date: string }) => new Date(`${d.date}T00:00:00Z`);
  const data: LineSeries[] = [
    { id: EACH_DAY, data: days.map((d) => ({ x: at(d), y: d.n })) },
    { id: AVERAGE, data: days.map((d) => ({ x: at(d), y: d.avg })) },
  ];
  return (
    <div className="activity">
      <div className="range-buttons">
        {RANGES.map(([r, label]) => (
          <Button
            key={r}
            aria-pressed={range === r}
            onClick={() => setRange(r)}
          >
            {label}
          </Button>
        ))}
      </div>
      <Line
        width={width}
        height={spec.height}
        data={data}
        theme={nivoTheme(look)}
        animate={animate}
        colors={[spec.context, spec.line]}
        margin={{ top: TOP, right: 16, bottom: BOTTOM, left: 48 }}
        xScale={{ type: "time", format: "native", precision: "day" }}
        yScale={{ type: "linear", min: 0, max: "auto" }}
        curve="monotoneX"
        enablePoints={days.length === 1}
        pointSize={5}
        pointColor={{ from: "seriesColor" }}
        enableArea
        areaOpacity={1}
        defs={[
          linearGradientDef("avg-fill", [
            { offset: 0, color: spec.line, opacity: 0.3 },
            { offset: 100, color: spec.line, opacity: 0 },
          ]),
          linearGradientDef("no-fill", [
            { offset: 0, color: spec.context, opacity: 0 },
          ]),
        ]}
        fill={[
          { match: { id: AVERAGE }, id: "avg-fill" },
          { match: { id: EACH_DAY }, id: "no-fill" },
        ]}
        axisBottom={{ format: "%Y", tickValues: "every 1 year", tickSize: 0 }}
        axisLeft={{ tickValues: 4, tickSize: 0 }}
        gridYValues={4}
        enableGridX={false}
        useMesh
        legends={[
          {
            ...legend(look),
            // The daily line is deliberately pale; its swatch must still read.
            data: [
              { id: EACH_DAY, label: EACH_DAY, color: `color-mix(in srgb, ${spec.line} 40%, transparent)` },
              { id: AVERAGE, label: AVERAGE, color: spec.line },
            ].reverse(),
          },
        ]}
        layers={["grid", "axes", "areas", activityStrokes, "points", "mesh", "legends"]}
        tooltip={({ point }) => (
          <TipBox tip={spec.tip(offset + point.indexInSeries)} />
        )}
      />
    </div>
  );
}

// --------------------------------------------------------------------------- bars

interface BarCtx {
  tip: (index: number, series: number) => Tooltip;
  /** Position in the spec for a position in the drawn data (horizontal bars are drawn reversed). */
  original: (i: number) => number;
  seriesIndex: (key: string) => number;
  radius: number;
  horizontal: boolean;
  labels?: string[];
  labelColor: string;
}
/** The row field that holds the label a bar is indexed by (a series cannot be called this). */
const INDEX = "_index_";
const BarContext = createContext<BarCtx | null>(null);

/** A bar drawn as a pill, never shorter than 2 px, with a tooltip on hover. */
function PillBar<D extends BarDatum>({ bar, style }: BarItemProps<D>) {
  const ctx = useContext(BarContext);
  const { showTooltipFromEvent, hideTooltip } = useTooltip();
  if (!ctx || bar.height <= 0 || bar.width <= 0) return null;
  const i = ctx.original(bar.data.index);
  const show = (e: React.MouseEvent) =>
    showTooltipFromEvent(
      <TipBox tip={ctx.tip(i, ctx.seriesIndex(String(bar.data.id)))} />,
      e,
    );
  // Nivo 0.99 places a bar with `style.transform`; `bar.x` is not its position. So the bar
  // is drawn at 0,0 inside a group that carries that transform.
  const at = { x: 0, y: 0, width: bar.width, height: bar.height };
  const r = ctx.horizontal
    ? (() => {
        const w = Math.max(bar.width, 2);
        return {
          x: 0,
          y: 0,
          width: w,
          height: bar.height,
          rx: Math.max(0, Math.min(ctx.radius, w / 2, bar.height / 2)),
        };
      })()
    : pillRect(at, ctx.radius);
  const label = ctx.labels?.[i];
  return (
    <animated.g
      transform={style.transform}
      onMouseEnter={show}
      onMouseMove={show}
      onMouseLeave={hideTooltip}
    >
      <rect {...r} fill={bar.color} />
      {label !== undefined && (
        <text
          x={r.x + r.width + 6}
          y={r.y + r.height / 2}
          dominantBaseline="central"
          fill={ctx.labelColor}
          fontSize={12}
        >
          {label}
        </text>
      )}
    </animated.g>
  );
}

function Bars({
  spec,
  look,
  width,
  animate,
}: Props & { spec: Extract<Spec, { kind: "bars" }>; animate: boolean }) {
  const horizontal = spec.orientation === "horizontal";
  const n = spec.index.length;
  const order = spec.index.map((_, i) => (horizontal ? n - 1 - i : i));
  const rows = order.map((i) => ({
    ...Object.fromEntries(spec.series.map((s, k) => [s.name, spec.values[k]?.[i] ?? 0])),
    [INDEX]: spec.index[i] as string,
  }));
  const grouped = spec.layout === "grouped";
  const ctx: BarCtx = {
    tip: spec.tip,
    original: (i) => order[i] as number,
    seriesIndex: (key) => spec.series.findIndex((s) => s.name === key),
    radius: look.shape.barRadius,
    horizontal,
    labelColor: look.palette.text2,
  };
  const percent = spec.valueSuffix === "%";
  return (
    <BarContext.Provider value={ctx}>
      <Bar
        width={width}
        height={spec.height}
        data={rows}
        keys={spec.series.map((s) => s.name)}
        indexBy={INDEX}
        layout={spec.orientation}
        groupMode={grouped ? "grouped" : "stacked"}
        theme={nivoTheme(look)}
        animate={animate}
        colors={spec.series.map((s) => s.color)}
        margin={{
          top: TOP,
          right: 16,
          bottom: BOTTOM,
          left: horizontal ? spec.labelWidth : 48,
        }}
        padding={0.22}
        borderRadius={look.shape.barRadius}
        innerPadding={grouped ? 0 : look.shape.segmentGap}
        barComponent={PillBar}
        enableLabel={false}
        valueFormat={(v) => `${v}${spec.valueSuffix}`}
        axisBottom={
          horizontal
            ? { tickSize: 0 }
            : {
                tickSize: 0,
                format: (v: string) =>
                  spec.indexAxis === "month" ? monthTick(v) : v,
              }
        }
        axisLeft={horizontal ? { tickSize: 0 } : { tickValues: 4, tickSize: 0 }}
        enableGridX={horizontal}
        enableGridY={!horizontal}
        gridYValues={4}
        legends={
          spec.series.length > 1
            ? [{ ...legend(look), dataFrom: "keys" }]
            : []
        }
        {...(percent && !horizontal ? { maxValue: 100 } : {})}
      />
    </BarContext.Provider>
  );
}

function Ranked({
  spec,
  look,
  width,
  animate,
}: Props & { spec: Extract<Spec, { kind: "ranked" }>; animate: boolean }) {
  const n = spec.labels.length;
  const order = spec.labels.map((_, i) => n - 1 - i);
  const rows = order.map((i) => ({ value: spec.values[i] ?? 0, [INDEX]: spec.labels[i] as string }));
  const ctx: BarCtx = {
    tip: (i) => spec.tip(i),
    original: (i) => order[i] as number,
    seriesIndex: () => 0,
    radius: look.shape.barRadius,
    horizontal: true,
    labels: spec.valueLabels,
    labelColor: look.palette.text,
  };
  return (
    <BarContext.Provider value={ctx}>
      <Bar
        width={width}
        height={spec.height}
        data={rows}
        keys={["value"]}
        indexBy={INDEX}
        layout="horizontal"
        theme={nivoTheme(look)}
        animate={animate}
        colors={[spec.color]}
        margin={{ top: 8, right: 100, bottom: 8, left: spec.labelWidth }}
        padding={0.3}
        borderRadius={look.shape.barRadius}
        barComponent={PillBar}
        enableLabel={false}
        axisLeft={{ tickSize: 0 }}
        axisBottom={null}
        enableGridY={false}
      />
    </BarContext.Provider>
  );
}

// --------------------------------------------------------------------------- heat

function Heat({
  spec,
  look,
  width,
  animate,
}: Props & { spec: Extract<Spec, { kind: "heat" }>; animate: boolean }) {
  const top = Math.max(0, ...spec.values.flat());
  const data = spec.days.map((day, d) => ({
    id: day,
    data: spec.hours.map((h, i) => ({ x: h, y: spec.values[d]?.[i] ?? 0 })),
  }));
  return (
    <HeatMap
      width={width}
      height={spec.height}
      data={data}
      theme={nivoTheme(look)}
      animate={animate}
      margin={{ top: 28, right: 12, bottom: 84, left: 96 }}
      colors={{ type: "quantize", colors: [...spec.scale] }}
      cellComponent={spec.cell === "circle" ? "circle" : "rect"}
      borderRadius={look.shape.barRadius}
      xInnerPadding={0.08}
      yInnerPadding={0.1}
      enableLabels={false}
      axisTop={{
        tickSize: 0,
        format: (h: string) => (Number(h) % 3 === 0 ? h : ""),
      }}
      axisLeft={{ tickSize: 0 }}
      legends={[
        {
          anchor: "bottom-left",
          translateY: 36,
          length: 240,
          thickness: 10,
          ticks: top < 4 ? top + 1 : 4,
          tickFormat: (v: number) => String(Math.round(v)),
          direction: "row",
          tickPosition: "after",
          tickSize: 3,
          tickSpacing: 6,
          tickOverlap: false,
          title: "Messages",
          titleAlign: "start",
          titleOffset: 4,
        },
      ]}
      tooltip={({ cell }) => (
        <TipBox
          tip={spec.tip(
            spec.days.indexOf(cell.serieId),
            spec.hours.indexOf(String(cell.data.x)),
          )}
        />
      )}
    />
  );
}

// --------------------------------------------------------------------------- ring

function Ring({
  spec,
  look,
  width,
  animate,
}: Props & { spec: Extract<Spec, { kind: "ring" }>; animate: boolean }) {
  const data = spec.slices.map((s, i) => ({
    id: i,
    label: s.name,
    value: s.value,
    color: s.color,
  }));
  const pct = (i: number) =>
    `${Math.round((spec.slices[i]?.share ?? 0) * 100)}%`;
  return (
    <Pie
      width={width}
      height={spec.height}
      data={data}
      theme={nivoTheme(look)}
      animate={animate}
      margin={{ top: 24, right: 110, bottom: 24, left: 110 }}
      innerRadius={0.6}
      padAngle={2}
      cornerRadius={look.shape.ringCornerRadius}
      colors={{ datum: "data.color" }}
      borderWidth={0}
      arcLinkLabel={(d) => d.label as string}
      arcLinkLabelsColor={{ from: "color" }}
      arcLinkLabelsTextColor={look.palette.text}
      arcLinkLabelsThickness={2}
      arcLabel={(d) => pct(d.data.id)}
      arcLabelsTextColor={look.palette.surface}
      arcLabelsSkipAngle={12}
      tooltip={({ datum }) => <TipBox tip={spec.tip(datum.data.id)} />}
    />
  );
}

// --------------------------------------------------------------------------- lines

function Lines({
  spec,
  look,
  width,
  animate,
}: Props & { spec: Extract<Spec, { kind: "lines" }>; animate: boolean }) {
  const data: LineSeries[] = spec.series.map((s) => ({
    id: s.name,
    data: spec.x.map((x, i) => ({ x, y: s.values[i] ?? null })),
  }));
  // A series with one value has no line to draw, so show its points.
  const sparse = spec.series.some((s) => s.values.filter((v) => v !== null && v !== undefined).length <= 1);
  const ends = spec.ends;
  const endLayer: LineCustomSvgLayer<LineSeries> = ({ xScale, yScale }) => (
    <g>
      {ends?.map((e) => (
        <text
          key={e.name}
          x={xScale(e.x) + 8}
          y={yScale(e.y)}
          dominantBaseline="central"
          fill={look.palette.text}
          fontSize={12}
        >
          {e.name}
        </text>
      ))}
    </g>
  );
  return (
    <Line
      width={width}
      height={spec.height}
      data={data}
      theme={nivoTheme(look)}
      animate={animate}
      colors={spec.series.map((s) => s.color)}
      margin={{
        top: TOP,
        right: ends ? labelMargin(ends.map((e) => e.name)) : 16,
        bottom: BOTTOM,
        left: 76,
      }}
      xScale={{ type: "point" }}
      yScale={{ type: "linear", min: 0, max: "auto" }}
      curve="monotoneX"
      lineWidth={2}
      enablePoints={sparse}
      pointSize={6}
      pointColor={{ from: "seriesColor" }}
      axisBottom={{ tickSize: 0, format: (v: string) => monthTick(v) }}
      axisLeft={{
        tickSize: 0,
        tickValues: 4,
        legend: spec.yLabel,
        legendPosition: "middle",
        legendOffset: -64,
      }}
      gridYValues={4}
      enableGridX={false}
      useMesh
      legends={spec.series.length > 1 ? [legend(look)] : []}
      layers={[
        "grid",
        "axes",
        "lines",
        "points",
        "mesh",
        "legends",
        ...(ends ? [endLayer] : []),
      ]}
      tooltip={({ point }) => (
        <TipBox
          tip={spec.tip(spec.x.indexOf(String(point.data.x)), point.seriesIndex)}
        />
      )}
    />
  );
}

// --------------------------------------------------------------------------- entry

export default function ChartView({ spec, look, width }: Props) {
  const animate = !reducedMotion();
  const p = { look, width, animate };
  switch (spec.kind) {
    case "activity":
      return <Activity spec={spec} {...p} />;
    case "bars":
      return <Bars spec={spec} {...p} />;
    case "ranked":
      return <Ranked spec={spec} {...p} />;
    case "heat":
      return <Heat spec={spec} {...p} />;
    case "ring":
      return <Ring spec={spec} {...p} />;
    case "lines":
      return <Lines spec={spec} {...p} />;
  }
}
