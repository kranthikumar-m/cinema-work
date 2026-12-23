import { unstable_cache } from "next/cache";

const RETRY_AFTER_EMPTY_MS = 5 * 60 * 1000;

class EmptyResultError extends Error {
  constructor(readonly value: unknown) {
    super("The data source returned nothing; keeping any previously cached result.");
    this.name = "EmptyResultError";
  }
}

const emptyResults = new Map<string, { value: unknown; retryAt: number }>();

function isEmptyList(value: unknown): boolean {
  return Array.isArray(value) && value.length === 0;
}

/**
 * `unstable_cache` for data that is only empty when its source failed. An empty
 * result is returned to the caller but never cached, so one failed scrape can't
 * blank a page for hours. Throwing inside the cached callback also makes Next
 * keep serving the last good result when a background refresh comes back empty.
 * After an empty result the source is left alone for a few minutes. `isEmpty`
 * can also reject results that are present but incomplete.
 */
export function cacheNonEmpty<Args extends unknown[], T>(
  build: (...args: Args) => Promise<T>,
  keyParts: string[],
  options: { revalidate: number; tags?: string[] },
  isEmpty: (value: T) => boolean = isEmptyList
): (...args: Args) => Promise<T> {
  const cached = unstable_cache(
    async (...args: Args): Promise<T> => {
      const key = JSON.stringify([keyParts, args]);
      const previous = emptyResults.get(key);
      if (previous && previous.retryAt > Date.now()) {
        throw new EmptyResultError(previous.value);
      }

      const value = await build(...args);
      if (isEmpty(value)) {
        emptyResults.set(key, { value, retryAt: Date.now() + RETRY_AFTER_EMPTY_MS });
        throw new EmptyResultError(value);
      }

      emptyResults.delete(key);
      return value;
    },
    keyParts,
    options
  );

  return async (...args: Args) => {
    try {
      return await cached(...args);
    } catch (error) {
      if (error instanceof EmptyResultError) return error.value as T;
      throw error;
    }
  };
}
