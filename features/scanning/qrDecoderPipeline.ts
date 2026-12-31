import { readBarcodes, type ReadResult, type ReaderOptions } from 'zxing-wasm/reader';
import { normalizeQrContrast } from './scannerEngine';
import type { QrCandidate } from './scannerTypes';

export function getQrReaderOptions(enhanced: boolean, fullFrame: boolean): ReaderOptions {
  return {
    formats: ['QRCode'],
    // Several neighbouring labels can share one frame; the scanner picks the aimed one.
    maxNumberOfSymbols: 6,
    returnErrors: true,
    tryHarder: true,
    tryRotate: true,
    tryInvert: true,
    tryDenoise: enhanced,
    // Preserve tiny modules in the primary ROI; safe downscaling is reserved for overview passes.
    tryDownscale: fullFrame,
    binarizer: 'LocalAverage',
  };
}

/** Codes read, and codes only located, in the pixels of the image that was given. */
export interface QrFrameReading {
  candidates: QrCandidate[];
  unread: QrCandidate[];
}

function toReading(results: ReadResult[], toSource = (value: QrCandidate) => value): QrFrameReading {
  const located = results.map((result) => {
      const { topLeft, topRight, bottomLeft, bottomRight } = result.position;
      const corners = [topLeft, topRight, bottomRight, bottomLeft];
      const x = corners.reduce((total, point) => total + point.x, 0) / 4;
      const y = corners.reduce((total, point) => total + point.y, 0) / 4;
      const size = (
        Math.hypot(topRight.x - topLeft.x, topRight.y - topLeft.y)
        + Math.hypot(bottomLeft.x - topLeft.x, bottomLeft.y - topLeft.y)
      ) / 2;
      return toSource({ text: result.isValid ? result.text.trim() : '', x, y, size });
    });
  return {
    candidates: located.filter((candidate) => candidate.text),
    unread: located.filter((candidate) => !candidate.text && candidate.size > 0),
  };
}

/** The scan frame is two thirds of the captured region; the rest is padding around it. */
const CLOSE_UP_SHARE = 2 / 3;
/** Close-ups larger than this already have enough pixels per module, and would only take longer. */
const CLOSE_UP_MAX_SIDE = 900;

/**
 * Doubles the middle of the frame. The decoder needs about two camera pixels per module; interpolating
 * lets it read the same small or slightly soft code from further away.
 */
export function magnifyCentre(image: ImageData): { image: ImageData; left: number; top: number } {
  const width = Math.max(2, Math.round(image.width * CLOSE_UP_SHARE));
  const height = Math.max(2, Math.round(image.height * CLOSE_UP_SHARE));
  const left = Math.floor((image.width - width) / 2);
  const top = Math.floor((image.height - height) / 2);
  const grey = new Float32Array(width * height);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const index = ((y + top) * image.width + x + left) * 4;
      grey[y * width + x] = image.data[index] * 0.299 + image.data[index + 1] * 0.587 + image.data[index + 2] * 0.114;
    }
  }
  const output = new Uint8ClampedArray(width * height * 16);
  for (let y = 0; y < height * 2; y += 1) {
    const sourceY = Math.min(height - 1, Math.max(0, (y - 0.5) / 2));
    const row = Math.min(height - 2, Math.floor(sourceY));
    const down = sourceY - row;
    for (let x = 0; x < width * 2; x += 1) {
      const sourceX = Math.min(width - 1, Math.max(0, (x - 0.5) / 2));
      const column = Math.min(width - 2, Math.floor(sourceX));
      const across = sourceX - column;
      const at = row * width + column;
      const value = (grey[at] * (1 - across) + grey[at + 1] * across) * (1 - down)
        + (grey[at + width] * (1 - across) + grey[at + width + 1] * across) * down;
      const index = (y * width * 2 + x) * 4;
      output[index] = value;
      output[index + 1] = value;
      output[index + 2] = value;
      output[index + 3] = 255;
    }
  }
  return { image: new ImageData(output, width * 2, height * 2), left, top };
}

export async function readQrFrame(image: ImageData, enhanced: boolean, fullFrame: boolean): Promise<QrFrameReading> {
  const options = getQrReaderOptions(enhanced, fullFrame);
  const side = Math.max(image.width, image.height) * CLOSE_UP_SHARE;
  if (enhanced && !fullFrame && side <= CLOSE_UP_MAX_SIDE) {
    const closeUp = magnifyCentre(image);
    const toSource = (code: QrCandidate): QrCandidate => ({
      text: code.text,
      x: code.x / 2 + closeUp.left,
      y: code.y / 2 + closeUp.top,
      size: code.size / 2,
    });
    const reading = toReading(await readBarcodes(closeUp.image, options), toSource);
    if (reading.candidates.length) return reading;
  }

  const first = toReading(await readBarcodes(image, options));
  if (first.candidates.length || !enhanced) return first;

  const second = toReading(await readBarcodes(normalizeQrContrast(image), { ...options, tryDenoise: true }));
  return second.candidates.length || !first.unread.length ? second : first;
}

export async function decodeQrCandidates(image: ImageData, enhanced: boolean, fullFrame: boolean): Promise<QrCandidate[]> {
  return (await readQrFrame(image, enhanced, fullFrame)).candidates;
}

export async function decodeQrImage(image: ImageData, enhanced: boolean, fullFrame: boolean): Promise<string> {
  const candidates = await decodeQrCandidates(image, enhanced, fullFrame);
  return candidates[0]?.text ?? '';
}
