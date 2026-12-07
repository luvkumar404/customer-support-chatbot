export class IngestionError extends Error {
  constructor(
    public code: string,
    message: string,
    public retryable = false,
  ) {
    super(message);
    this.name = "IngestionError";
  }
}

export function safeIngestionError(error: unknown) {
  return error instanceof IngestionError
    ? error
    : new IngestionError(
        "DEPENDENCY",
        "A processing service is temporarily unavailable. Please retry.",
        true,
      );
}
