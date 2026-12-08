import { join } from "node:path";
import type { Page } from "@playwright/test";

export const GENERATED = join(import.meta.dirname, "..", "test", "generated");
export const META_ZIPS = [join(GENERATED, "meta-part1.zip"), join(GENERATED, "meta-part2.zip")];
export const SEARCH_LABEL = "Search words or phrases";

/** The lazy chart chunk (Nivo, d3, react-spring; see vite.config.ts); the file name comes from Rollup. */
export const CHARTS_CHUNK = /\/assets\/charts-[^/]+\.js$/;

/** Pick files through the hidden file input, as the "Choose files" button would. */
export const pickFiles = (page: Page, files: string[]) => page.getByTestId("file-input").setInputFiles(files);

/** Ten people in one chat (the Messenger JSON layout), for legends that have to wrap. */
export const SAMPLE10 = join(import.meta.dirname, "..", "test", "fixtures", "sample10");
