/** A problem with the user's files. The message is shown to the user as is. */
export class LoaderError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "LoaderError";
  }
}
