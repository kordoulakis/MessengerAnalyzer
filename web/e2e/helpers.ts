import { join } from "node:path";
import type { Page } from "@playwright/test";

export const GENERATED = join(import.meta.dirname, "..", "test", "generated");
export const META_ZIPS = [join(GENERATED, "meta-part1.zip"), join(GENERATED, "meta-part2.zip")];
export const SEARCH_LABEL = "Search words or phrases";

/** The lazy Plotly chunks (see src/charts/plotly.ts); the file names come from Rollup. */
export const PLOTLY_CHUNK = /\/assets\/(core|cartesian|bar|scatter|heatmap)-[^/]+\.js$/;

/** Pick files through the hidden file input, as the "Choose files" button would. */
export const pickFiles = (page: Page, files: string[]) => page.getByTestId("file-input").setInputFiles(files);
