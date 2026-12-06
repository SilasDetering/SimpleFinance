/**
 * Dateien, die von außen an die App übergeben werden (iOS „Teilen“ /
 * „Öffnen mit SimpleFinance“). Die URL kommt über +native-intent an, bevor
 * die Datenbank bereit ist, deshalb wird sie hier zwischengespeichert und
 * vom Verlauf-Bildschirm abgeholt.
 */
export interface IncomingFile {
  uri: string;
  name: string;
}

let pending: IncomingFile | null = null;
let lastUri: string | null = null;
const listeners = new Set<() => void>();

/** true, wenn die URL eine lokale Datei ist (und kein App-Link wie simplefinance://…). */
export function isFileUrl(url: string): boolean {
  return /^(file|content):\/\//i.test(url);
}

export function fileNameFromUrl(url: string): string {
  const last = url.split(/[?#]/)[0].split('/').filter(Boolean).pop() ?? 'import.csv';
  try {
    return decodeURIComponent(last);
  } catch {
    return last;
  }
}

export function setIncomingFile(url: string) {
  // iOS meldet dieselbe URL beim Kaltstart u. U. doppelt (initial + Event)
  if (url === lastUri) return;
  lastUri = url;
  pending = { uri: url, name: fileNameFromUrl(url) };
  listeners.forEach((l) => l());
}

/** Holt die wartende Datei ab (nur einmal). */
export function takeIncomingFile(): IncomingFile | null {
  const f = pending;
  pending = null;
  return f;
}

export function subscribeIncomingFile(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
