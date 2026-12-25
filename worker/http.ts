export class HttpError extends Error {
  constructor(
    readonly status: number,
    message: string
  ) {
    super(message);
  }
}

export const json = (body: unknown, status = 200) => jsonText(JSON.stringify(body), status);

/** For replies assembled from JSON already stored as text, which saves parsing it on the free plan's small CPU allowance. */
export const jsonText = (body: string, status = 200) =>
  new Response(body, { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });

/** Reads the body, refusing anything over the limit without holding it all in memory. */
export const readBody = async (request: Request, maxBytes: number): Promise<Uint8Array> => {
  const reader = request.body?.getReader();
  if (!reader) return new Uint8Array();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > maxBytes) {
      await reader.cancel();
      throw new HttpError(413, 'Too much data in one go');
    }
    chunks.push(value);
  }
  const out = new Uint8Array(size);
  let at = 0;
  for (const c of chunks) {
    out.set(c, at);
    at += c.byteLength;
  }
  return out;
};

export const readText = async (request: Request, maxBytes: number) => new TextDecoder().decode(await readBody(request, maxBytes));

export const readJson = async (request: Request, maxBytes = 16_384): Promise<Record<string, unknown>> => {
  const text = await readText(request, maxBytes);
  try {
    const body: unknown = JSON.parse(text);
    if (body && typeof body === 'object' && !Array.isArray(body)) return body as Record<string, unknown>;
  } catch {
    // Reported below.
  }
  throw new HttpError(400, 'Bad request');
};
