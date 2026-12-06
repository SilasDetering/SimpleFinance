import { isFileUrl, setIncomingFile } from '@/ui/incomingFile';

/**
 * Wird von Expo Router für jede URL aufgerufen, mit der die App geöffnet wird.
 * Eine geteilte CSV kommt als file://-URL an: die merken wir uns für den
 * Import und zeigen den Verlauf, statt eine unbekannte Route zu öffnen.
 */
export function redirectSystemPath({ path }: { path: string; initial: boolean }) {
  try {
    if (path && isFileUrl(path)) {
      setIncomingFile(path);
      return '/';
    }
  } catch {
    return '/';
  }
  return path;
}
