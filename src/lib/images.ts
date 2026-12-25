/** Shrinks a picture for keeping with the shop data: see-through areas stay, at most about 100 KB. */
export const smallImage = async (file: File, maxWidth: number, maxHeight: number): Promise<string> => {
  const url = URL.createObjectURL(file);
  try {
    const img = new window.Image();
    img.src = url;
    await img.decode();
    let scale = Math.min(1, maxWidth / img.width, maxHeight / img.height);
    for (;;) {
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(img.width * scale));
      canvas.height = Math.max(1, Math.round(img.height * scale));
      canvas.getContext('2d')!.drawImage(img, 0, 0, canvas.width, canvas.height);
      // Browsers that cannot write WebP give a PNG, which keeps transparency too.
      const data = canvas.toDataURL('image/webp', 0.85);
      if (data.length < 140_000 || canvas.width < 80) return data;
      scale *= 0.75;
    }
  } catch {
    throw new Error('That file is not a picture');
  } finally {
    URL.revokeObjectURL(url);
  }
};
