import zlib from 'node:zlib';
import fs from 'node:fs';
import path from 'node:path';

export function gzipToFile(content: string, filePath: string): void {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, zlib.gzipSync(content));
}

export function readGzipFile(filePath: string): string {
  return zlib.gunzipSync(fs.readFileSync(filePath)).toString('utf-8');
}
