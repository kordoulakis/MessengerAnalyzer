export type Mode = "light" | "dark";
export type ModeChoice = "auto" | Mode;

export interface Tile {
  bg: string;
  fg: string;
}

export interface Palette {
  page: string;
  surface: string;
  text: string;
  text2: string;
  muted: string;
  grid: string;
  axis: string;
  border: string;
  cardShadow: string;
  /** Exactly 8 slots, in assignment order. */
  people: readonly string[];
  other: string;
  context: string;
  line: string;
  /** Low to high, 5..9 steps. */
  sequential: readonly string[];
  tiles: readonly [Tile, Tile, Tile, Tile, Tile];
}

export interface Shape {
  cardRadius: number;
  tileRadius: number;
  barRadius: number;
  segmentGap: number;
  heatCell: "square" | "circle";
  ringCornerRadius: number;
  titleWeight: number;
  numberWeight: number;
  tintedTiles: boolean;
}

export interface ThemeDef {
  id: string;
  name: string;
  light: Palette;
  dark: Palette;
  shape: Shape;
}

export interface Look {
  theme: ThemeDef;
  mode: Mode;
  palette: Palette;
  shape: Shape;
}
