import { useWindowDimensions, type ViewStyle } from 'react-native';
import { space } from './theme';

/*
 * Layout für große Bildschirme (iPad hoch und quer, Split View).
 * Listen und Formulare bleiben schmal genug, dass Name und Betrag zusammen lesbar sind;
 * Seiten aus Karten (Auswertungen, Budget, Einstellungen) teilen sich ab TWO_COLUMN_MIN in zwei Spalten.
 * Auf dem iPhone (unter READABLE_WIDTH) ändert sich nichts.
 */

/** Höchstbreite für Listen und Formulare (inkl. Innenabstand) */
export const READABLE_WIDTH = 720;
/** Höchstbreite für zweispaltige Seiten (inkl. Innenabstand) */
export const WIDE_WIDTH = 1180;
/** Ab dieser Fensterbreite zwei Spalten (iPad hochkant ab 768 pt, iPad mini bleibt einspaltig) */
export const TWO_COLUMN_MIN = 760;

/** Inhalt einer ScrollView/Liste mittig auf READABLE_WIDTH begrenzen (für contentContainerStyle). */
export const readable: ViewStyle = { width: '100%', maxWidth: READABLE_WIDTH, alignSelf: 'center' };
/** Wie `readable`, aber breiter für zweispaltige Seiten. */
export const wide: ViewStyle = { width: '100%', maxWidth: WIDE_WIDTH, alignSelf: 'center' };

export interface Layout {
  /** Fensterbreite */
  width: number;
  /** Zwei Spalten nebeneinander */
  twoColumns: boolean;
  /** Breite einer Spalte ohne äußeren Innenabstand (für Diagramme) */
  columnWidth: number;
  /** Breite des Inhalts einer `readable`-Seite ohne äußeren Innenabstand */
  readableWidth: number;
}

export function useLayout(): Layout {
  const { width } = useWindowDimensions();
  const twoColumns = width >= TWO_COLUMN_MIN;
  const wideInner = Math.min(width, WIDE_WIDTH) - space.lg * 2;
  return {
    width,
    twoColumns,
    columnWidth: twoColumns ? (wideInner - space.lg) / 2 : width - space.lg * 2,
    readableWidth: Math.min(width, READABLE_WIDTH) - space.lg * 2,
  };
}
