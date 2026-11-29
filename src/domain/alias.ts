import { normalize } from './categorize';

/**
 * Automatische Benennung beim Import: Hat eine frühere Buchung einen eigenen Namen (Alias),
 * bekommt eine neue Buchung denselben Namen, wenn sie offensichtlich dieselbe Zahlung ist.
 * Typischer Fall: PayPal-Lastschriften, bei denen der Empfänger immer „PayPal" heißt.
 *
 * „Dieselbe Zahlung" heißt: gleicher Empfänger und gleicher Verwendungszweck (wechselnde Nummern
 * wie Rechnungs- oder PayPal-Referenzen ignoriert) und ein Betrag mit gleichem Vorzeichen und
 * höchstens 10 % Abweichung. Damit allgemeine Zwecke wie
 * „PayPal Zahlung" nicht verschiedene Händler zusammenwerfen, muss der Zweck neben solchen
 * Füllwörtern noch etwas Eigenes enthalten (z. B. den Händlernamen).
 */

export interface AliasCandidate {
  counterparty: string;
  purpose: string;
  amountCents: number;
}

export interface AliasTemplate extends AliasCandidate {
  alias: string;
  bookingDate: string;
}

export const ALIAS_AMOUNT_TOLERANCE = 0.1;

/** Wörter, die in vielen Verwendungszwecken stehen und allein nichts über den Händler sagen. */
const GENERIC_WORDS = new Set(
  (
    'paypal europe sarl s a r l et cie sca c ihr ihre einkauf bei zahlung zahlungen lastschrift ueberweisung ' +
    'rechnung rechnungsnr nr kundennr kunden kundennummer referenz ref vom fuer von an und der die das ' +
    'danke vielen dank bestellung order payment purchase karte kartenzahlung gutschrift abbuchung beitrag'
  ).split(' '),
);

/** Text ohne wechselnde Bestandteile: Ziffernfolgen, PayPal-Referenzen, Satzzeichen. */
export function stableText(s: string): string {
  return normalize(s)
    .replace(/[a-z]*\d[a-z0-9]*/g, ' ') // alles mit Ziffern (Referenzen, Daten, Nummern)
    .replace(/[^a-z]+/g, ' ')
    .replace(/\bpp\b/g, ' ') // Rest der PayPal-Referenz „PP.1234.PP"
    .replace(/\s+/g, ' ')
    .trim();
}

/** Beträge mit gleichem Vorzeichen und höchstens 10 % Abweichung. */
export function amountsMatch(a: number, b: number): boolean {
  if (a === 0 || b === 0 || Math.sign(a) !== Math.sign(b)) return false;
  const ref = Math.max(Math.abs(a), Math.abs(b));
  return Math.abs(Math.abs(a) - Math.abs(b)) <= ref * ALIAS_AMOUNT_TOLERANCE;
}

/** Lässt sich der Text (ohne Leerzeichen) vollständig in Füllwörter zerlegen? */
function onlyGenericWords(joined: string): boolean {
  const ok: boolean[] = [true];
  for (let i = 1; i <= joined.length; i++) {
    ok[i] = false;
    for (let j = Math.max(0, i - 16); j < i && !ok[i]; j++) ok[i] = ok[j] && GENERIC_WORDS.has(joined.slice(j, i));
  }
  return ok[joined.length];
}

/** Text für den Vergleich: stabil und ohne Leerzeichen, weil die Bank-CSV Wörter umbricht („Einka uf"). */
function compactText(s: string): string {
  return stableText(s).replace(/ /g, '');
}

/** Enthält der Verwendungszweck mehr als Nummern und Füllwörter? Nur dann taugt er zum Wiedererkennen. */
export function isDistinctivePurpose(purpose: string): boolean {
  const joined = compactText(purpose);
  return joined.length >= 3 && !onlyGenericWords(joined);
}

/**
 * Schlüssel für „dieselbe Zahlung": stabiler Empfänger + stabiler Verwendungszweck.
 * null, wenn der Zweck nicht aussagekräftig genug ist.
 */
export function aliasKey(tx: Pick<AliasCandidate, 'counterparty' | 'purpose'>): string | null {
  if (!isDistinctivePurpose(tx.purpose)) return null;
  return `${compactText(tx.counterparty)}|${compactText(tx.purpose)}`;
}

/** Eigener Name für eine neue Buchung, übernommen von der jüngsten passenden früheren Buchung, sonst null. */
export function findAlias(tx: AliasCandidate, templates: AliasTemplate[]): string | null {
  const key = aliasKey(tx);
  if (!key) return null;
  let best: AliasTemplate | null = null;
  for (const tpl of templates) {
    if (!tpl.alias.trim()) continue;
    if (aliasKey(tpl) !== key) continue;
    if (!amountsMatch(tx.amountCents, tpl.amountCents)) continue;
    if (!best || tpl.bookingDate > best.bookingDate) best = tpl;
  }
  return best ? best.alias.trim() : null;
}
