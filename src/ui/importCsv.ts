import * as DocumentPicker from 'expo-document-picker';
import { File } from 'expo-file-system';
import type { SQLiteDatabase } from 'expo-sqlite';
import { Platform } from 'react-native';
import { decodeText } from '@/domain/encoding';
import { parseIngCsv } from '@/domain/ingCsv';
import { ACCOUNT_GIRO } from '@/domain/types';
import { importParsedCsv, type ImportSummary } from '@/db/repo';
import { waitForSheetsClosed } from './BottomSheet';

/** Liest eine lokale Datei (file:// oder im Browser blob:) als Bytes. */
async function readBytes(uri: string): Promise<Uint8Array> {
  // Im Browser (nur für Entwicklung) gibt es kein expo-file-system, dort per fetch lesen
  return Platform.OS === 'web' ? new Uint8Array(await (await fetch(uri)).arrayBuffer()) : new File(uri).bytes();
}

/**
 * Importiert eine ING-CSV von einer lokalen Datei-URI ins Girokonto (Encoding wird erkannt).
 * Gemeinsamer Weg für Dateiauswahl und „Öffnen mit SimpleFinance“ aus dem Teilen-Menü.
 */
export async function importCsvFromUri(db: SQLiteDatabase, uri: string, name: string | null): Promise<ImportSummary> {
  const { text } = decodeText(await readBytes(uri));
  return importParsedCsv(db, ACCOUNT_GIRO, name, parseIngCsv(text));
}

/** Öffnet die Dateiauswahl erst, wenn kein Bottom Sheet mehr zuklappt (sonst zeigt iOS sie nicht). */
async function pickOne(types: string[]): Promise<DocumentPicker.DocumentPickerAsset | null> {
  await waitForSheetsClosed();
  const result = await DocumentPicker.getDocumentAsync({ type: types, copyToCacheDirectory: true, multiple: false });
  if (result.canceled || !result.assets?.length) return null;
  return result.assets[0];
}

/** Öffnet den Datei-Dialog und importiert die gewählte ING-CSV. null, wenn abgebrochen wurde. */
export async function pickAndImportCsv(db: SQLiteDatabase): Promise<ImportSummary | null> {
  const asset = await pickOne([
    'text/csv',
    'text/comma-separated-values',
    'application/csv',
    'application/vnd.ms-excel',
    'text/plain',
    '*/*',
  ]);
  if (!asset) return null;
  return importCsvFromUri(db, asset.uri, asset.name ?? null);
}

/** Datei wählen und als Text lesen (für das JSON-Backup). null bei Abbruch. */
export async function pickTextFile(types: string[]): Promise<{ name: string; text: string } | null> {
  const asset = await pickOne(types);
  if (!asset) return null;
  return { name: asset.name ?? 'backup.json', text: decodeText(await readBytes(asset.uri)).text };
}

/** Löscht die Kopie, die iOS beim Teilen im Inbox-Ordner der App ablegt. Fehler werden ignoriert. */
export function removeInboxCopy(uri: string) {
  if (Platform.OS === 'web' || !/\/Inbox\//.test(uri)) return;
  try {
    new File(uri).delete();
  } catch {
    // egal, iOS räumt den Ordner notfalls selbst auf
  }
}
