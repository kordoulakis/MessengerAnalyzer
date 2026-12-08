/** Lazy, cached load of a Plotly bundle with only the trace types the charts use. */

export interface PlotlyLike {
  react(root: HTMLElement, data: object[], layout: object, config: object): Promise<unknown>;
  purge(root: HTMLElement): void;
}

let loaded: Promise<PlotlyLike> | undefined;

export function loadPlotly(): Promise<PlotlyLike> {
  loaded ??= (async () => {
    const [core, bar, scatter, heatmap] = await Promise.all([
      import("plotly.js/lib/core"),
      import("plotly.js/lib/bar"),
      import("plotly.js/lib/scatter"),
      import("plotly.js/lib/heatmap"),
    ]);
    core.default.register([bar.default, scatter.default, heatmap.default]);
    return core.default;
  })();
  return loaded;
}
