import { MAX_PHOTO_DATA_URL_LENGTH } from '@cheets/core';

const PHOTO_MAX_BYTES = 400 * 1024;

export async function createPhotoDataUrl(
  file: File,
  { maxBytes = PHOTO_MAX_BYTES, maxLength = MAX_PHOTO_DATA_URL_LENGTH }: { maxBytes?: number; maxLength?: number } = {}
): Promise<string> {
  if (!['image/jpeg', 'image/png', 'image/webp', 'image/avif'].includes(file.type)) {
    throw new Error('Escolha uma foto JPEG, PNG, WebP ou AVIF.');
  }
  if (file.size > 12 * 1024 * 1024) throw new Error('A foto original deve ter até 12 MB.');
  if (!globalThis.createImageBitmap) throw new Error('Este navegador não consegue processar a foto.');
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    throw new Error('Não foi possível abrir esta imagem.');
  }
  try {
    if (!bitmap.width || !bitmap.height || bitmap.width * bitmap.height > 80_000_000) {
      throw new Error('As dimensões da imagem são muito grandes.');
    }
    const attempts: ReadonlyArray<readonly [number, number]> = [
      [1400, 0.82],
      [1200, 0.76],
      [1000, 0.7],
      [800, 0.62],
      [640, 0.54]
    ];
    for (const [maxDimension, quality] of attempts) {
      const scale = Math.min(1, maxDimension / Math.max(bitmap.width, bitmap.height));
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(bitmap.width * scale));
      canvas.height = Math.max(1, Math.round(bitmap.height * scale));
      const context = canvas.getContext('2d');
      if (!context) throw new Error('Não foi possível processar esta imagem.');
      context.fillStyle = '#fff';
      context.fillRect(0, 0, canvas.width, canvas.height);
      context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/jpeg', quality));
      if (!blob) throw new Error('Não foi possível compactar esta imagem.');
      if (blob.size <= maxBytes) {
        const photo = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result));
          reader.onerror = () => reject(new Error('Não foi possível ler a foto.'));
          reader.readAsDataURL(blob);
        });
        if (photo.length <= maxLength) return photo;
      }
    }
  } finally {
    bitmap.close?.();
  }
  throw new Error(`Não foi possível reduzir a imagem para ${Math.round(maxBytes / 1024)} KB. Escolha uma imagem menor.`);
}
