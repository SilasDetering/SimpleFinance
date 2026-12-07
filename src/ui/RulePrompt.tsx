import { useSQLiteContext } from 'expo-sqlite';
import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { fieldText, findConflictingRules, matchesKeyword, suggestKeyword } from '@/domain/categorize';
import type { Category, RuleField, Transaction } from '@/domain/types';
import { addPromptExclusion, learnRuleFromCorrection } from '@/db/repo';
import { BottomSheet, useAnySheetOpen } from './BottomSheet';
import { Button, CategoryBadge } from './components';
import { useData } from './DataProvider';
import { font, radius, space, useTheme } from './theme';

/**
 * Nachfrage nach einer manuellen Umkategorisierung: "Regel anlegen?".
 * Das Stichwort ist vorbelegt (Empfänger ohne Rechtsform) und kann angepasst werden.
 * Eine Live-Vorschau zeigt, wie viele weitere Buchungen die Regel treffen würde.
 */

/**
 * `isActive` meldet, ob der fragende Bildschirm noch da ist. Wurde er inzwischen geschlossen
 * (z. B. Buchung per Wischen zugemacht), entfällt die Nachfrage: Ein iOS-Modal, das während
 * des Zuklappens eines Bildschirms erscheint, bleibt sonst unsichtbar liegen und blockiert die App.
 */
type AskRule = (tx: Transaction, category: Category, isActive?: () => boolean) => void;
const RulePromptContext = createContext<AskRule | null>(null);
/** true, solange eine Nachfrage wartet oder angezeigt wird. */
const RulePromptBusyContext = createContext(false);

const FIELD_LABEL: Record<'counterparty' | 'any', string> = { counterparty: 'Im Empfänger', any: 'Überall' };

export function RulePromptProvider({ children }: { children: React.ReactNode }) {
  const t = useTheme();
  const db = useSQLiteContext();
  const { transactions, rules, categoryById, reload } = useData();
  const [state, setState] = useState<{ tx: Transaction; category: Category } | null>(null);
  const [keyword, setKeyword] = useState('');
  const [field, setField] = useState<'counterparty' | 'any'>('counterparty');
  const [saving, setSaving] = useState(false);
  // Sperre gegen doppeltes Antippen, bevor `saving` gerendert ist
  const busy = useRef(false);

  // Anfrage merken und erst zeigen, wenn die Kategorie-Auswahl ganz geschlossen ist
  const [pending, setPending] = useState<{ tx: Transaction; category: Category; isActive?: () => boolean } | null>(null);
  const otherSheetOpen = useAnySheetOpen();
  const ask = useCallback<AskRule>((tx, category, isActive) => setPending({ tx, category, isActive }), []);

  useEffect(() => {
    if (!pending || otherSheetOpen) return;
    const { tx, category, isActive } = pending;
    setPending(null);
    if (isActive && !isActive()) return;
    // Mit eigenem Namen (z. B. „AldiTalk Flat" bei PayPal) ist der das bessere Stichwort
    setKeyword(tx.alias?.trim() || suggestKeyword(tx.counterparty));
    setField('counterparty');
    setState({ tx, category });
  }, [pending, otherSheetOpen]);

  const close = () => setState(null);

  // Wie viele andere, automatisch kategorisierte Buchungen würde die Regel treffen?
  const affected = useMemo(() => {
    const k = keyword.trim();
    if (!state || k.length < 2) return 0;
    return transactions.filter((tx) => {
      if (tx.id === state.tx.id || tx.categoryManual || tx.source !== 'csv') return false;
      return matchesKeyword(fieldText(tx, field), k);
    }).length;
  }, [transactions, keyword, field, state]);

  // Bestehende gelernte Regeln, die diese Buchung in eine andere Kategorie schicken würden
  const conflicts = useMemo(
    () => (state ? findConflictingRules(state.tx, rules, state.category.id) : []),
    [state, rules],
  );

  const create = async () => {
    if (!state || keyword.trim().length < 2 || busy.current) return;
    busy.current = true;
    setSaving(true);
    try {
      await learnRuleFromCorrection(db, keyword.trim(), state.category.id, field as RuleField, conflicts.map((r) => r.id));
      await reload();
      close();
    } finally {
      busy.current = false;
      setSaving(false);
    }
  };

  const valid = keyword.trim().length >= 2;
  const excludeName = state ? suggestKeyword(state.tx.counterparty) : '';

  const neverAsk = async () => {
    if (!state || busy.current) return;
    busy.current = true;
    try {
      await addPromptExclusion(db, excludeName);
      await reload();
      close();
    } finally {
      busy.current = false;
    }
  };

  return (
    <RulePromptContext.Provider value={ask}>
      <RulePromptBusyContext.Provider value={!!pending || !!state}>
      {children}
      </RulePromptBusyContext.Provider>
      <BottomSheet visible={!!state} onClose={close} title="Regel anlegen?">
        {state ? (
          <View style={{ gap: space.lg }}>
            <View style={styles.target}>
              <CategoryBadge category={state.category} size={32} />
              <Text style={[font.body, { color: t.text, flex: 1 }]}>
                Buchungen mit diesem Stichwort landen künftig automatisch in{' '}
                <Text style={font.bodyStrong}>„{state.category.name}"</Text>.
              </Text>
            </View>

            <View style={{ gap: space.sm }}>
              <Text style={[font.caption, { color: t.textMuted, textTransform: 'uppercase' }]}>Stichwort</Text>
              <TextInput
                value={keyword}
                onChangeText={setKeyword}
                autoCapitalize="none"
                autoCorrect={false}
                returnKeyType="done"
                onSubmitEditing={create}
                placeholder="z. B. REWE"
                placeholderTextColor={t.textFaint}
                style={[font.body, styles.input, { color: t.text, backgroundColor: t.surface }]}
              />
              <View style={{ flexDirection: 'row', gap: space.sm }}>
                {(['counterparty', 'any'] as const).map((f) => (
                  <Pressable
                    key={f}
                    onPress={() => setField(f)}
                    style={[styles.fieldChip, { borderColor: field === f ? t.text : t.border }]}
                  >
                    <Text style={[font.small, { color: field === f ? t.text : t.textMuted }]}>{FIELD_LABEL[f]}</Text>
                  </Pressable>
                ))}
              </View>
              <Text style={[font.small, { color: t.textMuted }]}>
                {!valid
                  ? 'Mindestens 2 Zeichen.'
                  : affected > 0
                    ? `${affected} weitere ${affected === 1 ? 'Buchung wird' : 'Buchungen werden'} ebenfalls angepasst.`
                    : 'Aktuell trifft das Stichwort keine weiteren Buchungen.'}
              </Text>
            </View>

            {conflicts.length > 0 ? (
              <View style={[styles.conflict, { backgroundColor: t.surface }]}>
                <Text style={[font.smallStrong, { color: t.text }]}>
                  {conflicts.length === 1 ? 'Ersetzt diese Regel:' : 'Ersetzt diese Regeln:'}
                </Text>
                {conflicts.map((r) => (
                  <Text key={r.id} style={[font.small, { color: t.textMuted }]}>
                    „{r.keyword}" → {categoryById.get(r.categoryId)?.name ?? 'unbekannte Kategorie'}
                  </Text>
                ))}
              </View>
            ) : null}

            <View style={{ gap: space.sm }}>
              <Button title={conflicts.length > 0 ? 'Regel ersetzen' : 'Regel anlegen'} onPress={create} disabled={!valid || saving} />
              <Button title="Nur diese Buchung" variant="secondary" onPress={close} />
              {state.tx.alias ? null : (
              <Pressable onPress={neverAsk} hitSlop={6} style={styles.neverAsk} accessibilityRole="button">
                <Text style={[font.small, { color: t.textMuted, textAlign: 'center' }]}>
                  Für „{excludeName}" nicht mehr fragen
                </Text>
              </Pressable>
              )}
            </View>
          </View>
        ) : null}
      </BottomSheet>
    </RulePromptContext.Provider>
  );
}

/** true, solange eine Regel-Nachfrage wartet oder offen ist (dann z. B. nicht wegwischen lassen). */
export function useRulePromptBusy(): boolean {
  return useContext(RulePromptBusyContext);
}

export function useAskRule(): AskRule {
  const ctx = useContext(RulePromptContext);
  if (!ctx) throw new Error('useAskRule muss innerhalb von RulePromptProvider verwendet werden');
  return ctx;
}

const styles = StyleSheet.create({
  target: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  input: { borderRadius: radius.md, paddingHorizontal: space.md, paddingVertical: 12 },
  neverAsk: { paddingVertical: space.sm },
  conflict: { borderRadius: radius.md, padding: space.md, gap: 2 },
  fieldChip: { borderWidth: 1, borderRadius: radius.pill, paddingHorizontal: space.md, paddingVertical: 4 },
});
