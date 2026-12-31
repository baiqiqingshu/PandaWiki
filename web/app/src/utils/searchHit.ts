export type SearchHit = {
  release_id: string;
  block: number;
  start: number;
  end: number;
  checksum: string;
  snippet?: string;
};

export const encodeHit = (hit: SearchHit) =>
  [hit.release_id, hit.block, hit.start, hit.end, hit.checksum].join('.');

export function parseHit(value: string): SearchHit | undefined {
  const match = /^([\w-]{1,128})\.(-1|\d+)\.(\d+)\.(\d+)\.([0-9a-f]{64})$/.exec(
    value,
  );
  if (!match) return;
  const [, release_id, block, start, end, checksum] = match;
  if (
    ![block, start, end].every(n => Number.isSafeInteger(+n)) ||
    +end <= +start
  )
    return;
  return { release_id, block: +block, start: +start, end: +end, checksum };
}
