import { useSQLiteContext } from 'expo-sqlite';
import { useNavigation } from 'expo-router';
import { useCallback, useEffect, useRef } from 'react';
import { isPromptExcluded } from '@/domain/categorize';
import type { Category, Transaction } from '@/domain/types';
import { setTransactionCategory } from '@/db/repo';
import { useData } from './DataProvider';
import { useAskRule } from './RulePrompt';

/**
 * Ändert die Kategorie einer Buchung und fragt danach, ob daraus eine Regel
 * werden soll ("Lernen aus Korrekturen"). Das Stichwort ist dabei anpassbar.
 */
export function useCategoryChange() {
  const db = useSQLiteContext();
  const { reload, promptExclusions } = useData();
  const askRule = useAskRule();
  const navigation = useNavigation();
  // Ist der Bildschirm noch offen? Nach dem Schließen darf keine Nachfrage mehr erscheinen.
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  return useCallback(
    async (tx: Transaction, category: Category) => {
      if (tx.categoryId === category.id && tx.categoryManual) return;
      await setTransactionCategory(db, tx.id, category.id);
      await reload();
      if (!mounted.current) return;
      if (tx.source !== 'csv' || !tx.counterparty.trim()) return;
      // Für ausgenommene Empfänger (z. B. PayPal) nicht nachfragen –
      // außer die Buchung hat einen eigenen Namen, dann lohnt sich eine Regel darauf
      if (!tx.alias && isPromptExcluded(tx.counterparty, promptExclusions)) return;
      // Das Sheet erscheint erst, wenn die Kategorie-Auswahl ganz zugeklappt ist (siehe RulePrompt)
      askRule(tx, category, () => mounted.current && navigation.isFocused());
    },
    [db, reload, askRule, promptExclusions, navigation],
  );
}
