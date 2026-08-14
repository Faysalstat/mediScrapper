export function randomJitterMs(maxMs: number): number {
  return Math.floor(Math.random() * maxMs);
}

export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
