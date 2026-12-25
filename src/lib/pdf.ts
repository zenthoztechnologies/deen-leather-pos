/** A4 in points, the unit PDF uses. */
const W = 595.28;
const H = 841.89;

/** A picture as JPEG, no wider or taller than `max` pixels, on white. */
export const toJpeg = async (file: Blob, max = 2000): Promise<Blob> => {
  const url = URL.createObjectURL(file);
  try {
    const img = new window.Image();
    img.src = url;
    await img.decode();
    const scale = Math.min(1, max / Math.max(img.width, img.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(img.width * scale));
    canvas.height = Math.max(1, Math.round(img.height * scale));
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    return await jpegOf(canvas);
  } catch {
    throw new Error('That file is not a picture');
  } finally {
    URL.revokeObjectURL(url);
  }
};

const jpegOf = (canvas: HTMLCanvasElement) =>
  new Promise<Blob>((done, fail) => canvas.toBlob((b) => (b ? done(b) : fail(new Error('The picture could not be made'))), 'image/jpeg', 0.88));

/** Turns A4 pages on the screen into a PDF that looks the same, with any slips after them. */
export const makePdf = async (pages: HTMLElement[], title: string, slips: Blob[] = []): Promise<Blob> => {
  const [{ default: draw }, { PDFDocument }] = await Promise.all([import('html2canvas-pro'), import('pdf-lib')]);
  const pdf = await PDFDocument.create();
  pdf.setTitle(title);
  for (const page of pages) {
    const canvas = await draw(page, { scale: 2, backgroundColor: '#ffffff', logging: false });
    const image = await pdf.embedJpg(await (await jpegOf(canvas)).arrayBuffer());
    pdf.addPage([W, H]).drawImage(image, { x: 0, y: 0, width: W, height: H });
  }
  for (const slip of slips) {
    if (slip.type === 'application/pdf') {
      const other = await PDFDocument.load(await slip.arrayBuffer(), { ignoreEncryption: true });
      for (const p of await pdf.copyPages(other, other.getPageIndices())) pdf.addPage(p);
      continue;
    }
    const image = await pdf.embedJpg(await (await toJpeg(slip)).arrayBuffer());
    const { width, height } = image.scaleToFit(W - 72, H - 72);
    pdf.addPage([W, H]).drawImage(image, { x: (W - width) / 2, y: (H - height) / 2, width, height });
  }
  return new Blob([(await pdf.save()) as BlobPart], { type: 'application/pdf' });
};
