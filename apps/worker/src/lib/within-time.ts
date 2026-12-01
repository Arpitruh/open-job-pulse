/** Bound waiting for infrastructure operations; the underlying command may still
 * finish later, so callers must use stable/idempotent job IDs. */
export async function withinTime<T>(task: Promise<T>, ms: number, message: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([task, new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error(message)), ms);
    })]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}
