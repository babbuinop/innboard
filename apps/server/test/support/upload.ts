import { request as httpRequest } from 'node:http';

/** One request with a big body, answered or not: resolves with whatever response arrives. */
export function rawUpload(
  base: string,
  path: string,
  body: Uint8Array,
  cookie: string,
  method: 'POST' | 'PUT' = 'POST',
): Promise<{ status: number; text: string; reset: boolean }> {
  return new Promise((resolve, reject) => {
    const url = new URL(path, base);
    const request = httpRequest(
      {
        host: url.hostname,
        port: url.port,
        path: url.pathname + url.search,
        method,
        headers: {
          'content-type': 'image/png',
          'content-length': body.length,
          'x-view': 'gm',
          cookie,
          origin: url.origin,
        },
      },
      (response) => {
        const chunks: Buffer[] = [];
        response.on('data', (chunk: Buffer) => chunks.push(chunk));
        response.on('end', () =>
          resolve({
            status: response.statusCode ?? 0,
            text: Buffer.concat(chunks).toString('utf8'),
            reset: false,
          }),
        );
      },
    );
    request.on('error', (error: NodeJS.ErrnoException) => {
      // The server may close the connection before the answer is read; the caller decides what that means.
      if (error.code === 'EPIPE' || error.code === 'ECONNRESET') {
        resolve({ status: 0, text: '', reset: true });
      } else reject(error);
    });
    request.end(body);
  });
}
