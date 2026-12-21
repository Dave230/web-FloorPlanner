import { validateProject } from './project.js';

// A shared project lives entirely in the URL fragment (#p=1.<data>): JSON, deflate-compressed, base64url.
// A preview link adds "&view=1": it opens the plan full screen for looking only (see app.js).
// The fragment is never sent to a server. Incoming data is untrusted, so it is size-limited and validated.
const prefix = '#p=1.';
const maxEncoded = 200_000;
const maxJson = 1_000_000;

function toBase64Url(bytes) {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
}

function fromBase64Url(text) {
  if (!/^[\w-]*$/.test(text)) throw new Error('Nieprawidłowe znaki w linku.');
  return Uint8Array.from(atob(text.replaceAll('-', '+').replaceAll('_', '/')), char => char.charCodeAt(0));
}

async function transform(bytes, stream, limit) {
  const reader = new Blob([bytes]).stream().pipeThrough(stream).getReader();
  const chunks = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > limit) {
      await reader.cancel();
      throw new Error('Dane w linku są zbyt duże.');
    }
    chunks.push(value);
  }
  const result = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) { result.set(chunk, offset); offset += chunk.length; }
  return result;
}

export async function createShareLink(project, view = false) {
  // Mounting progress belongs to the author's floor, not to the shared plan.
  const data = { ...project, planning: { ...project.planning, progress: { key: '', done: [] } } };
  const json = new TextEncoder().encode(JSON.stringify(data));
  const packed = await transform(json, new CompressionStream('deflate-raw'), Infinity);
  return location.origin + location.pathname + prefix + toBase64Url(packed) + (view ? '&view=1' : '');
}

export function hasShareLink(hash) {
  return hash.startsWith('#p=');
}

export function isViewLink(hash) {
  return hash.startsWith(prefix) && hash.split('&').slice(1).includes('view=1');
}

export async function readShareLink(hash) {
  if (!hash.startsWith(prefix)) throw new Error('Nieznana wersja linku.');
  const encoded = hash.slice(prefix.length).split('&')[0];
  if (encoded.length > maxEncoded) throw new Error('Link jest zbyt długi.');
  const json = await transform(fromBase64Url(encoded), new DecompressionStream('deflate-raw'), maxJson);
  const source = JSON.parse(new TextDecoder().decode(json));
  return { ...validateProject(source), id: crypto.randomUUID() };
}
