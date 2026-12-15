export const MAX_BYTES = 2 * 1024 * 1024;
export const MIN_SIDE = 128;

export interface Rejection { title: string; hint: string; }
const HINT = 'Use JPG, PNG or WebP up to 2 MB.';

/** Same rules as the server, checked before any bytes are sent. Type comes from the file's BYTES. */
export async function checkImage(file: File): Promise<Rejection | null> {
  const head = new Uint8Array(await file.slice(0, 12).arrayBuffer());
  const isJpg = head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff;
  const isPng = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a].every((b, i) => head[i] === b);
  const ascii = (a: number, b: number) => String.fromCharCode(...head.slice(a, b));
  const isWebp = ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WEBP';
  if (!isJpg && !isPng && !isWebp) return { title: `${file.name} isn't an image.`, hint: HINT };
  if (file.size > MAX_BYTES) return { title: `${file.name} is too large.`, hint: HINT };
  try {
    const bmp = await createImageBitmap(file);
    const small = bmp.width < MIN_SIDE || bmp.height < MIN_SIDE;
    bmp.close();
    if (small) return { title: `${file.name} is too small.`, hint: 'The image must be at least 128 × 128 px.' };
  } catch {
    return { title: `${file.name} can't be read.`, hint: HINT };
  }
  return null;
}
