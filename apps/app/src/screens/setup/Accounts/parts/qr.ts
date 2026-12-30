/**
 * Local-only QR code reader for authenticator setup and Google Authenticator export screenshots.
 * Uses the browser's built-in BarcodeDetector so the image never leaves the user's device.
 */
import { Platform } from 'react-native';

interface BarcodeResult {
  readonly rawValue: string;
}
interface BarcodeDetectorLike {
  detect(image: ImageBitmap): Promise<BarcodeResult[]>;
}
interface BarcodeDetectorCtor {
  new (options: { readonly formats: readonly string[] }): BarcodeDetectorLike;
}

function getDetectorCtor(): BarcodeDetectorCtor | null {
  if (Platform.OS !== 'web') return null;
  const ctor = Reflect.get(globalThis, 'BarcodeDetector');
  return typeof ctor === 'function' ? (ctor as BarcodeDetectorCtor) : null;
}

export function canDecodeQrImage(): boolean {
  return getDetectorCtor() !== null && typeof createImageBitmap === 'function';
}

export async function readQrFromFile(file: File): Promise<string> {
  const Detector = getDetectorCtor();
  if (Detector === null || typeof createImageBitmap !== 'function') {
    throw new Error('This browser cannot scan QR images locally. Paste the setup key instead.');
  }
  const bitmap = await createImageBitmap(file);
  try {
    const detector = new Detector({ formats: ['qr_code'] });
    const found = await detector.detect(bitmap);
    const value = found.find((item) => item.rawValue.trim() !== '')?.rawValue.trim() ?? '';
    if (value === '') {
      throw new Error('No QR code was found in that image.');
    }
    return value;
  } finally {
    bitmap.close();
  }
}
