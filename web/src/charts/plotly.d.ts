// Minimal types for the custom Plotly bundle: only what the app calls.
declare module "plotly.js/lib/core" {
  const core: {
    register(modules: unknown[]): void;
    react(root: HTMLElement, data: object[], layout: object, config: object): Promise<unknown>;
    purge(root: HTMLElement): void;
  };
  export default core;
}
declare module "plotly.js/lib/bar" {
  const bar: unknown;
  export default bar;
}
declare module "plotly.js/lib/scatter" {
  const scatter: unknown;
  export default scatter;
}
declare module "plotly.js/lib/heatmap" {
  const heatmap: unknown;
  export default heatmap;
}
