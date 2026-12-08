import { fixturesExist, makeFixtures, makeLarge } from "../scripts/make-fixtures";

/** Builds the zip fixtures, and the 300,000-message folder when the repo's venv is there. */
export default async function setup(): Promise<void> {
  if (!fixturesExist()) await makeFixtures();
  makeLarge();
}
