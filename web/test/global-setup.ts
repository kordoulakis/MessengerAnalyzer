import { fixturesExist, makeFixtures } from "../scripts/make-fixtures";

/** Builds test/generated/*.zip when they are missing. */
export default async function setup(): Promise<void> {
  if (!fixturesExist()) await makeFixtures();
}
