import { ApiClientError, apiErrorFromBody } from './apiError.js';

export interface UploadProgress {
  loaded: number;
  total: number;
  /** 0–100, or null when the browser can't compute a total. */
  percent: number | null;
}

export interface UploadOptions {
  onProgress?: (p: UploadProgress) => void;
  signal?: AbortSignal;
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

/**
 * POSTs multipart data with XMLHttpRequest, because fetch() has no upload
 * progress events. Rejects with ApiClientError (code ABORTED / NETWORK on
 * client-side failures, the server's error envelope otherwise).
 */
export function xhrUpload<T>(url: string, body: FormData, opts: UploadOptions = {}): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    if (opts.signal?.aborted) {
      reject(new ApiClientError('ABORTED', 'Upload cancelled'));
      return;
    }
    const xhr = new XMLHttpRequest();
    xhr.open('POST', url);

    xhr.upload.onprogress = (e: ProgressEvent) => {
      opts.onProgress?.({
        loaded: e.loaded,
        total: e.total,
        percent: e.lengthComputable && e.total > 0 ? Math.round((e.loaded / e.total) * 100) : null,
      });
    };

    const onAbortSignal = () => xhr.abort();
    opts.signal?.addEventListener('abort', onAbortSignal, { once: true });
    const cleanup = () => opts.signal?.removeEventListener('abort', onAbortSignal);

    xhr.onload = () => {
      cleanup();
      const parsed = parseJson(xhr.responseText);
      if (xhr.status >= 200 && xhr.status < 300) {
        resolve(parsed as T);
        return;
      }
      reject(apiErrorFromBody(parsed, xhr.status, xhr.statusText));
    };
    xhr.onerror = () => {
      cleanup();
      reject(new ApiClientError('NETWORK', 'Network error during upload'));
    };
    xhr.onabort = () => {
      cleanup();
      reject(new ApiClientError('ABORTED', 'Upload cancelled'));
    };

    xhr.send(body);
  });
}
