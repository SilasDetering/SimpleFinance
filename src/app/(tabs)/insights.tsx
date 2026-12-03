import { router } from 'expo-router';
import React, { useMemo, useRef, useState } from 'react';
import { PanResponder, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { BarChart, LineChart } from 'react-native-gifted-charts';
import { SafeAreaView } from 'react-native-safe-area-context';
import { incomeExpense } from '@/domain/cash';
import { formatDate, formatMonth, formatMonthShort } from '@/domain/dates';
import { formatCents, formatCentsShort, formatPercent } from '@/domain/money';
import { detectRecurring, recurringTotal } from '@/domain/recurring';
import {
  balanceSeries,
  categoryVsAverage,
  expensesByCategory,
  inPeriod,
  monthlySeries,
  monthsWithData,
  savingsRate,
  topCounterparties,
  type Period,
} from '@/domain/stats';
import { isHorizontalIntent, monthSwipeDirection } from '@/domain/swipe';
import { ACCOUNT_GIRO, CATEGORY_OTHER } from '@/domain/types';
import { Card, CategoryBadge, Columns, Divider, HelpLabel, Icon, SectionTitle } from '@/ui/components';
import { useData } from '@/ui/DataProvider';
import { DonutChart } from '@/ui/DonutChart';
import { useLayout, wide } from '@/ui/layout';
import { font, radius, space, useTheme } from '@/ui/theme';

export default function InsightsScreen() {
  const t = useTheme();
  // Auf dem iPad zwei Spalten; Diagramme richten sich nach der Spaltenbreite
  const { columnWidth } = useLayout();
  // Auswertungen rechnen mit `ledger` (offene Erstattungen und Rückzahlungen ausgeblendet),
  // der Kontostand-Verlauf mit allen Buchungen
  const { transactions: allTransactions, ledger: transactions, categoryById, lookup, cashBalanceCents, features } = useData();
  const months = useMemo(() => monthsWithData(transactions), [transactions]);
  const latest = months[months.length - 1];
  // Ohne explizite Auswahl wird automatisch der neueste Monat gezeigt
  const [chosen, setPeriod] = useState<Period | null>(null);
  // Memoisiert, damit die Auswertungen unten nicht bei jedem Render (z. B. jedem Ziehen
  // über das Donut) neu berechnet werden, nur weil `period` ein neues Objekt ist
  const period = useMemo<Period>(
    () =>
      chosen && (chosen.kind === 'all' || months.includes(chosen.month))
        ? chosen
        : latest
          ? { kind: 'month', month: latest }
          : { kind: 'all' },
    [chosen, months, latest],
  );
  const [barMonths, setBarMonths] = useState<6 | 12>(6);
  const [showAllRecurring, setShowAllRecurring] = useState(false);
  // Im Donut ausgewählte Kategorie (per Antippen oder Ziehen)
  const [selectedCat, setSelectedCat] = useState<string | null>(null);
  // Während der Finger auf dem Donut liegt, scrollt die Seite nicht mit
  const [chartGesture, setChartGesture] = useState(false);

  const monthIndex = period.kind === 'month' ? months.indexOf(period.month) : -1;
  const canPrev = period.kind === 'month' && monthIndex > 0;
  const canNext = period.kind === 'month' && monthIndex >= 0 && monthIndex < months.length - 1;
  const step = (dir: -1 | 1) => {
    if (period.kind !== 'month') return;
    const next = months[monthIndex + dir];
    if (next) setPeriod({ kind: 'month', month: next });
  };
  const stepRef = useRef(step);
  stepRef.current = step;

  const pan = useRef(
    PanResponder.create({
      // Nur klar waagerechte Gesten wechseln den Monat, schräges Scrollen nicht
      onMoveShouldSetPanResponder: (_, g) => isHorizontalIntent(g.dx, g.dy),
      onPanResponderRelease: (_, g) => {
        const dir = monthSwipeDirection(g.dx, g.dy);
        if (dir !== 0) stepRef.current(dir);
      },
    }),
  ).current;

  const openCategory = (categoryId: string) =>
    router.push({
      pathname: '/category-transactions',
      params: { id: categoryId, month: period.kind === 'month' ? period.month : 'all' },
    });

  const openIncome = () =>
    router.push({
      pathname: '/income-transactions',
      params: { month: period.kind === 'month' ? period.month : 'all' },
    });

  const inRange = useMemo(() => transactions.filter((tx) => inPeriod(tx, period)), [transactions, period]);
  const totals = useMemo(() => incomeExpense(inRange, lookup), [inRange, lookup]);
  const rate = savingsRate(totals.incomeCents, totals.expenseCents);
  const byCategory = useMemo(() => expensesByCategory(inRange, lookup), [inRange, lookup]);
  const deviations = useMemo(
    () => (period.kind === 'month' ? categoryVsAverage(transactions, lookup, period.month).slice(0, 3) : []),
    [transactions, lookup, period],
  );
  const endMonth = period.kind === 'month' ? period.month : latest;
  const bars = useMemo(
    () => (endMonth ? monthlySeries(transactions, lookup, endMonth, barMonths) : []),
    [transactions, lookup, endMonth, barMonths],
  );
  const top = useMemo(() => topCounterparties(inRange, lookup, 5), [inRange, lookup]);
  const recurring = useMemo(() => detectRecurring(transactions, lookup), [transactions, lookup]);
  const balance = useMemo(
    () => balanceSeries(allTransactions.filter((tx) => tx.accountId === ACCOUNT_GIRO)),
    [allTransactions],
  );

  const chartWidth = columnWidth - space.lg * 2 - 40;
  const pieValues = useMemo(() => byCategory.map((c) => c.cents), [byCategory]);
  const pieColors = useMemo(
    () => byCategory.map((c) => categoryById.get(c.categoryId)?.color ?? t.textFaint),
    [byCategory, categoryById, t],
  );
  const selectedIndex = selectedCat ? byCategory.findIndex((c) => c.categoryId === selectedCat) : -1;
  const selectedShare = selectedIndex >= 0 ? byCategory[selectedIndex] : null;
  const catName = (id: string) => categoryById.get(id)?.name ?? (id === CATEGORY_OTHER ? 'Sonstiges' : 'Unbekannt');

  // Diagramme als memoisierte Elemente: Antippen/Ziehen am Donut rendert sie nicht neu
  const barChart = useMemo(() => {
    const barData = bars.flatMap((b) => [
      {
        value: b.incomeCents / 100,
        frontColor: t.income,
        spacing: 3,
        label: formatMonthShort(b.month),
        labelWidth: 34,
        labelTextStyle: { color: t.textMuted, fontSize: 11 },
      },
      { value: b.expenseCents / 100, frontColor: t.dark ? '#5B6270' : '#C7CCD4' },
    ]);
    // Pro Monat zwei Balken plus 3 px und 14 px Abstand, dazu 6 px am Anfang: so passt alles in die Breite
    const barGroupWidth = Math.max(8, Math.floor((chartWidth - 6 - bars.length * (3 + 14)) / (bars.length * 2)));
    return (
      <BarChart
        data={barData}
        barWidth={barGroupWidth}
        spacing={14}
        initialSpacing={6}
        width={chartWidth}
        height={160}
        noOfSections={3}
        barBorderRadius={3}
        yAxisThickness={0}
        xAxisThickness={0}
        rulesColor={t.border}
        yAxisTextStyle={{ color: t.textFaint, fontSize: 10 }}
        formatYLabel={formatAxisLabel}
        yAxisLabelWidth={40}
        disableScroll
        isAnimated={false}
      />
    );
  }, [bars, chartWidth, t]);

  const lineChart = useMemo(() => {
    const step2 = Math.max(1, Math.ceil(balance.length / 60));
    const lineData = balance.filter((_, i) => i % step2 === 0 || i === balance.length - 1).map((p) => ({ value: p.cents / 100 }));
    if (lineData.length <= 1) return null;
    const lineMin = Math.min(...lineData.map((d) => d.value), 0);
    return (
      <LineChart
        data={lineData}
        areaChart
        hideDataPoints
        thickness={2}
        color={t.accent}
        startFillColor={t.accent}
        endFillColor={t.accent}
        startOpacity={0.2}
        endOpacity={0.01}
        width={chartWidth}
        height={150}
        adjustToWidth
        initialSpacing={0}
        noOfSections={3}
        yAxisThickness={0}
        xAxisThickness={0}
        rulesColor={t.border}
        yAxisTextStyle={{ color: t.textFaint, fontSize: 10 }}
        formatYLabel={formatAxisLabel}
        yAxisLabelWidth={40}
        mostNegativeValue={lineMin < 0 ? lineMin : undefined}
        disableScroll
        isAnimated={false}
      />
    );
  }, [balance, chartWidth, t]);

  if (allTransactions.length === 0) {
    return (
      <SafeAreaView style={{ flex: 1, backgroundColor: t.bg }} edges={['top']}>
        <View style={{ padding: space.lg }}>
          <Text style={[font.body, { color: t.textMuted, marginTop: space.sm }]}>
            Sobald du eine CSV importiert hast, findest du hier deine Übersicht.
          </Text>
        </View>
      </SafeAreaView>
    );
  }

  const recurringShown = showAllRecurring ? recurring : recurring.slice(0, 4);

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: t.bg }} edges={['top']}>
      <ScrollView
        scrollEnabled={!chartGesture}
        contentContainerStyle={[wide, { padding: space.lg, paddingBottom: space.xxl, gap: space.lg }]}
        {...pan.panHandlers}
      >
        {/* Zeitraum-Auswahl */}
        <View style={[styles.periodRow, styles.header]}>
          <Pressable onPress={() => step(-1)} disabled={!canPrev} hitSlop={10} style={{ opacity: canPrev ? 1 : 0.25 }} accessibilityLabel="Vorheriger Monat">
            <Icon name="chevron-back" size={22} color={t.text} />
          </Pressable>
          <Text style={[font.h2, { color: t.text, flex: 1, textAlign: 'center' }]}>
            {period.kind === 'month' ? formatMonth(period.month) : 'Gesamter Zeitraum'}
          </Text>
          <Pressable onPress={() => step(1)} disabled={!canNext} hitSlop={10} style={{ opacity: canNext ? 1 : 0.25 }} accessibilityLabel="Nächster Monat">
            <Icon name="chevron-forward" size={22} color={t.text} />
          </Pressable>
        </View>
        <View style={[styles.segment, styles.header, { backgroundColor: t.surface }]}>
          {(['month', 'all'] as const).map((k) => (
            <Pressable
              key={k}
              onPress={() => setPeriod(k === 'all' ? { kind: 'all' } : { kind: 'month', month: latest })}
              style={[styles.segmentItem, period.kind === k && { backgroundColor: t.bg }]}
            >
              <Text style={[font.smallStrong, { color: period.kind === k ? t.text : t.textMuted }]}>
                {k === 'month' ? 'Monat' : 'Gesamt'}
              </Text>
            </Pressable>
          ))}
        </View>

        <Columns
          left={
            <>
              {/* Kennzahlen */}
              <Card>
                <View style={styles.kpis}>
                  <Kpi label="Einnahmen" value={formatCents(totals.incomeCents)} color={t.income} onPress={openIncome} />
                  <Kpi label="Ausgaben" value={formatCents(totals.expenseCents)} />
                </View>
                <Divider />
                <View style={[styles.kpis, { paddingTop: space.md }]}>
                  <Kpi label="Saldo" value={formatCents(totals.saldoCents, { sign: true })} color={totals.saldoCents >= 0 ? t.income : t.text} />
                  <Kpi label="Sparquote" value={rate === null ? '–' : formatPercent(rate)} />
                </View>
              </Card>

              {/* Ausgaben nach Kategorie */}
              <Card>
                <SectionTitle>Ausgaben nach Kategorie</SectionTitle>
                {byCategory.length === 0 ? (
                  <Text style={[font.small, { color: t.textMuted }]}>Keine Ausgaben in diesem Zeitraum.</Text>
                ) : (
                  <>
                    <View style={{ alignItems: 'center', paddingVertical: space.md }}>
                      <DonutChart
                        values={pieValues}
                        colors={pieColors}
                        gapColor={t.surface}
                        selectedIndex={selectedIndex >= 0 ? selectedIndex : null}
                        onSelect={(i) => setSelectedCat(i === null ? null : byCategory[i]?.categoryId ?? null)}
                        onGestureActive={setChartGesture}
                        onPressCenter={() => (selectedShare ? openCategory(selectedShare.categoryId) : undefined)}
                        onPressSelected={() => setSelectedCat(null)}
                      >
                        {selectedShare ? (
                          <>
                            <Text style={[font.caption, { color: t.textMuted, textAlign: 'center' }]} numberOfLines={1}>
                              {catName(selectedShare.categoryId)}
                            </Text>
                            <Text style={[font.bodyStrong, { color: t.text }]}>{formatCentsShort(selectedShare.cents)}</Text>
                            <Text style={[font.small, { color: t.textMuted }]}>{formatPercent(selectedShare.share)}</Text>
                          </>
                        ) : (
                          <>
                            <Text style={[font.caption, { color: t.textMuted }]}>Ausgaben</Text>
                            <Text style={[font.bodyStrong, { color: t.text }]}>{formatCentsShort(totals.expenseCents)}</Text>
                          </>
                        )}
                      </DonutChart>
                    </View>
                    {byCategory.map((c) => {
                      const cat = categoryById.get(c.categoryId);
                      const isSelected = c.categoryId === selectedCat;
                      return (
                        <Pressable
                          key={c.categoryId}
                          onPress={() => openCategory(c.categoryId)}
                          style={({ pressed }) => [
                            styles.catRow,
                            styles.catRowSelectable,
                            { opacity: pressed ? 0.6 : selectedCat && !isSelected ? 0.45 : 1 },
                            isSelected && { backgroundColor: `${cat?.color ?? t.textFaint}22` },
                          ]}
                          accessibilityRole="button"
                          accessibilityState={{ selected: isSelected }}
                        >
                          <View style={[styles.dot, { backgroundColor: cat?.color ?? t.textFaint }]} />
                          <Text style={[isSelected ? font.bodyStrong : font.body, { color: t.text, flex: 1 }]} numberOfLines={1}>
                            {catName(c.categoryId)}
                          </Text>
                          <Text style={[font.small, { color: t.textMuted, width: 48, textAlign: 'right' }]}>{formatPercent(c.share)}</Text>
                          <Text style={[font.bodyStrong, { color: t.text, minWidth: 88, textAlign: 'right', fontVariant: ['tabular-nums'] }]}>
                            {formatCents(c.cents)}
                          </Text>
                          <Icon name="chevron-forward" size={14} color={t.textFaint} />
                        </Pressable>
                      );
                    })}
                  </>
                )}
              </Card>

              {/* Vergleich zum Durchschnitt */}
              {deviations.length > 0 ? (
                <Card>
                  <SectionTitle>Im Vergleich zu deinem Ø</SectionTitle>
                  {deviations.map((d) => {
                    const cat = categoryById.get(d.categoryId);
                    const up = d.deviation > 0;
                    return (
                      <Pressable
                        key={d.categoryId}
                        onPress={() => openCategory(d.categoryId)}
                        style={({ pressed }) => [styles.catRow, { opacity: pressed ? 0.6 : 1 }]}
                        accessibilityRole="button"
                      >
                        <CategoryBadge category={cat} size={28} />
                        <View style={{ flex: 1 }}>
                          <Text style={[font.body, { color: t.text }]}>{cat?.name ?? 'Sonstiges'}</Text>
                          <Text style={[font.small, { color: t.textMuted }]}>
                            {formatCents(d.currentCents)} statt Ø {formatCents(d.averageCents)}
                          </Text>
                        </View>
                        <Text style={[font.bodyStrong, { color: up ? t.warning : t.income }]}>
                          {up ? '+' : '−'}
                          {formatPercent(Math.abs(d.deviation))}
                        </Text>
                      </Pressable>
                    );
                  })}
                </Card>
              ) : null}
            </>
          }
          right={
            <>
              {/* Einnahmen vs. Ausgaben */}
              <Card>
                <SectionTitle
                  right={
                    <View style={{ flexDirection: 'row', gap: space.sm }}>
                      {([6, 12] as const).map((n) => (
                        <Pressable key={n} onPress={() => setBarMonths(n)} hitSlop={6}>
                          <Text style={[font.smallStrong, { color: barMonths === n ? t.text : t.textFaint }]}>{n} M</Text>
                        </Pressable>
                      ))}
                    </View>
                  }
                >
                  Einnahmen vs. Ausgaben
                </SectionTitle>
                {barChart}
                <View style={styles.legend}>
                  <Legend color={t.income} label="Einnahmen" />
                  <Legend color={t.dark ? '#5B6270' : '#C7CCD4'} label="Ausgaben" />
                </View>
              </Card>

              {/* Top-Empfänger */}
              {top.length > 0 ? (
                <Card>
                  <SectionTitle>Top 5 Empfänger</SectionTitle>
                  {top.map((c, i) => (
                    <View key={c.name} style={styles.catRow}>
                      <Text style={[font.smallStrong, { color: t.textFaint, width: 16 }]}>{i + 1}</Text>
                      <View style={{ flex: 1 }}>
                        <Text style={[font.body, { color: t.text }]} numberOfLines={1}>
                          {c.name}
                        </Text>
                        <Text style={[font.small, { color: t.textMuted }]}>{c.count}× gebucht</Text>
                      </View>
                      <Text style={[font.bodyStrong, { color: t.text, fontVariant: ['tabular-nums'] }]}>{formatCents(c.cents)}</Text>
                    </View>
                  ))}
                </Card>
              ) : null}

              {/* Fixkosten */}
              <Card>
                <SectionTitle>Fixkosten & Abos</SectionTitle>
                {recurring.length === 0 ? (
                  <Text style={[font.small, { color: t.textMuted }]}>
                    Noch keine wiederkehrenden Zahlungen erkannt (dafür braucht es mindestens 3 Monate Daten).
                  </Text>
                ) : (
                  <>
                    <Text style={[font.title, { color: t.text }]}>
                      {formatCents(recurringTotal(recurring))}
                      <Text style={[font.body, { color: t.textMuted }]}> / Monat</Text>
                    </Text>
                    <Text style={[font.small, { color: t.textMuted, marginBottom: space.sm }]}>
                      {recurring.length} wiederkehrende Zahlungen
                    </Text>
                    {recurringShown.map((r) => (
                      <View key={r.name} style={styles.catRow}>
                        <CategoryBadge category={r.categoryId ? categoryById.get(r.categoryId) : undefined} size={28} />
                        <View style={{ flex: 1 }}>
                          <Text style={[font.body, { color: t.text }]} numberOfLines={1}>
                            {r.name}
                          </Text>
                          <Text style={[font.small, { color: t.textMuted }]}>zuletzt {formatDate(r.lastDate)}</Text>
                        </View>
                        <Text style={[font.bodyStrong, { color: t.text, fontVariant: ['tabular-nums'] }]}>{formatCents(r.monthlyCents)}</Text>
                      </View>
                    ))}
                    {recurring.length > 4 ? (
                      <Pressable onPress={() => setShowAllRecurring((v) => !v)} style={{ paddingTop: space.sm }}>
                        <Text style={[font.smallStrong, { color: t.accent }]}>{showAllRecurring ? 'Weniger anzeigen' : `Alle ${recurring.length} anzeigen`}</Text>
                      </Pressable>
                    ) : null}
                  </>
                )}
              </Card>

              {/* Kontostand-Verlauf */}
              {lineChart ? (
                <Card>
                  <SectionTitle>Kontostand-Verlauf</SectionTitle>
                  {lineChart}
                  <View style={[styles.legend, { justifyContent: 'space-between' }]}>
                    <Text style={[font.small, { color: t.textFaint }]}>{formatDate(balance[0].date)}</Text>
                    <Text style={[font.small, { color: t.textFaint }]}>{formatDate(balance[balance.length - 1].date)}</Text>
                  </View>
                </Card>
              ) : null}

              {/* Bargeld (in den Einstellungen ausblendbar) */}
              {features.cash ? (
                <Pressable
                  onPress={() => router.push('/cash')}
                  accessibilityRole="button"
                  accessibilityLabel="Bargeld-Bestand aufschlüsseln"
                  style={({ pressed }) => ({ opacity: pressed ? 0.7 : 1 })}
                >
                  <Card>
                    <HelpLabel
                      label="Bargeld-Bestand"
                      right={<Icon name="chevron-forward" size={16} color={t.textFaint} />}
                      help="Abhebungen und erhaltenes Bargeld minus Bar-Ausgaben und Einzahlungen. Zählt nicht zum Kontostand. Antippen für alle Buchungen dazu."
                      style={{ marginBottom: space.sm }}
                    />
                    <Text style={[font.title, { color: cashBalanceCents < 0 ? t.warning : t.text }]}>{formatCents(cashBalanceCents)}</Text>
                    {cashBalanceCents < 0 ? (
                      <View style={[styles.warning, { backgroundColor: t.warningBg }]}>
                        <Icon name="alert-circle-outline" size={18} color={t.warning} />
                        <Text style={[font.small, { color: t.warning, flex: 1 }]}>
                          Der Bestand ist negativ. Wahrscheinlich fehlt eine Abhebung oder erhaltenes Bargeld.
                        </Text>
                      </View>
                  ) : null}
                </Card>
              </Pressable>
              ) : null}
            </>
          }
        />

        <Text style={[font.small, { color: t.textFaint, textAlign: 'center' }]}>
          Umbuchungen und Bargeld-Abhebungen sind ausgeblendet. Bar-Ausgaben zählen in ihrer Kategorie.
        </Text>
      </ScrollView>
    </SafeAreaView>
  );
}

const formatAxisLabel = (l: string) => formatCentsShort(Number(l) * 100).replace(' €', '');

function Kpi({ label, value, color, onPress }: { label: string; value: string; color?: string; onPress?: () => void }) {
  const t = useTheme();
  const content = (
    <>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 2 }}>
        <Text style={[font.small, { color: t.textMuted }]}>{label}</Text>
        {onPress ? <Icon name="chevron-forward" size={12} color={t.textFaint} /> : null}
      </View>
      <Text style={[font.h2, { color: color ?? t.text, fontVariant: ['tabular-nums'] }]}>{value}</Text>
    </>
  );
  if (!onPress) return <View style={{ flex: 1, paddingBottom: space.md }}>{content}</View>;
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`${label} anzeigen`}
      style={({ pressed }) => ({ flex: 1, paddingBottom: space.md, opacity: pressed ? 0.6 : 1 })}
    >
      {content}
    </Pressable>
  );
}

function Legend({ color, label }: { color: string; label: string }) {
  const t = useTheme();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
      <View style={[styles.dot, { backgroundColor: color }]} />
      <Text style={[font.small, { color: t.textMuted }]}>{label}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  periodRow: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  // Auf breiten Bildschirmen bleibt die Monatsauswahl kompakt in der Mitte
  header: { width: '100%', maxWidth: 480, alignSelf: 'center' },
  segment: { flexDirection: 'row', borderRadius: radius.md, padding: 3 },
  segmentItem: { flex: 1, alignItems: 'center', paddingVertical: 8, borderRadius: radius.sm },
  kpis: { flexDirection: 'row', gap: space.lg },
  catRow: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingVertical: 8 },
  catRowSelectable: { marginHorizontal: -space.sm, paddingHorizontal: space.sm, borderRadius: radius.md },
  dot: { width: 10, height: 10, borderRadius: 5 },
  legend: { flexDirection: 'row', gap: space.lg, marginTop: space.sm },
  warning: { flexDirection: 'row', gap: space.sm, alignItems: 'center', padding: space.md, borderRadius: radius.md, marginTop: space.md },
});
