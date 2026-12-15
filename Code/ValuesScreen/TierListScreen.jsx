/**
 * TierListScreen.jsx (2026-12-15)
 * "Blox Fruits tier list": every fruit ranked S / A / B / C / D / F, with type
 * chips (Natural, Beast, Logia, Gamepass, Limited).
 *
 * Why: "tier list" is one of the best-clicking searches on bloxfruitscalc.com
 * in every country (GSC 2026-11-15..12-13), but the app had no tier list, so
 * the Play listing could not mention one (Ops/traffic/LOG.md 2026-12-15).
 *
 * Same rule as the website's tier list (Code/Helper/tierList.js). Data:
 * localState.data, the value feed already on the phone; no new reads.
 */
import React, { useMemo, useState } from 'react';
import { View, Text, ScrollView, TouchableOpacity, StyleSheet, Image } from 'react-native';
import { useTranslation } from 'react-i18next';
import { useGlobalState } from '../GlobelStats';
import { useLocalState } from '../LocalGlobelStats';
import { useHaptic } from '../Helper/HepticFeedBack';
import config from '../Helper/Environment';
import { TIER_TYPES, buildFruitTiers, parseFeed } from '../Helper/tierList';
import FruitDetailModal from './FruitDetailModal';

// Same art URL as the Values list (ValueScreen.jsx).
const formatName = (name) => String(name || '').replace(/^\+/, '').replace(/\s+/g, '-');
const imageFor = (f) => `https://bloxfruitscalc.com/wp-content/uploads/2024/09/${formatName(f.name)}_Icon.webp`;

const TierListScreen = () => {
  const { t } = useTranslation();
  const { theme } = useGlobalState();
  const { localState } = useLocalState();
  const { triggerHapticFeedback } = useHaptic();
  const dark = theme === 'dark';
  const [type, setType] = useState('all');
  const [detail, setDetail] = useState(null);

  const feed = useMemo(() => parseFeed(localState.data), [localState.data]);
  const { rows, count } = useMemo(() => buildFruitTiers(feed, type), [feed, type]);

  const c = dark
    ? { text: '#e8ecf1', sub: '#8a95a5', chip: 'rgba(255,255,255,0.08)', card: 'rgba(255,255,255,0.05)' }
    : { text: '#1c1e21', sub: '#65707e', chip: '#eceef3', card: '#ffffff' };
  const typeLabel = (k) => (k === 'all' ? t('tier_list.all') : k);

  return (
    <View style={s.flex1}>
      <ScrollView contentContainerStyle={s.content} showsVerticalScrollIndicator={false}>
        <Text style={[s.sub, { color: c.sub }]}>{t('tier_list.subtitle')}</Text>

        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.chips}>
          {TIER_TYPES.map((k) => {
            const active = k === type;
            return (
              <TouchableOpacity
                key={k}
                onPress={() => { triggerHapticFeedback('impactLight'); setType(k); }}
                style={[s.chip, { backgroundColor: active ? config.colors.primary : c.chip }]}
                accessibilityRole="button"
                accessibilityState={{ selected: active }}
              >
                <Text style={[s.chipText, { color: active ? '#fff' : c.text }]}>{typeLabel(k)}</Text>
              </TouchableOpacity>
            );
          })}
        </ScrollView>

        {count === 0 ? (
          <Text style={[s.empty, { color: c.sub }]}>{t('tier_list.empty')}</Text>
        ) : rows.filter((r) => r.items.length).map((row) => (
          <View key={row.tier} style={[s.row, { backgroundColor: c.card }]}>
            <View style={[s.badge, { backgroundColor: row.color }]}>
              <Text style={s.badgeText}>{row.tier}</Text>
              <Text style={s.badgeCount}>{row.items.length}</Text>
            </View>
            <View style={s.items}>
              {row.items.map((f) => (
                <TouchableOpacity
                  key={f.id || f.name}
                  style={s.item}
                  onPress={() => { triggerHapticFeedback('impactLight'); setDetail(f); }}
                  accessibilityRole="button"
                  accessibilityLabel={`${f.name}, ${row.tier}`}
                >
                  <Image resizeMethod="resize" source={{ uri: imageFor(f) }} style={s.img} resizeMode="contain" />
                  <Text style={[s.itemName, { color: c.text }]} numberOfLines={1}>{f.name}</Text>
                </TouchableOpacity>
              ))}
            </View>
          </View>
        ))}

        {count > 0 && <Text style={[s.note, { color: c.sub }]}>{t('tier_list.note')}</Text>}
      </ScrollView>

      <FruitDetailModal
        visible={!!detail}
        item={detail}
        imageUrl={detail ? imageFor(detail) : ''}
        isDarkMode={dark}
        onClose={() => setDetail(null)}
      />
    </View>
  );
};

const s = StyleSheet.create({
  flex1: { flex: 1 },
  content: { paddingHorizontal: 4, paddingTop: 8, paddingBottom: 120 },
  sub: { fontFamily: 'Lato-Regular', fontSize: 13, lineHeight: 18, marginBottom: 10 },
  chips: { gap: 8, paddingBottom: 12 },
  chip: { paddingHorizontal: 14, paddingVertical: 8, borderRadius: 16 },
  chipText: { fontFamily: 'Lato-Bold', fontSize: 13 },
  row: { flexDirection: 'row', borderRadius: 12, marginBottom: 8, overflow: 'hidden' },
  badge: { width: 46, alignItems: 'center', justifyContent: 'center', paddingVertical: 8 },
  badgeText: { fontFamily: 'Lato-Bold', fontSize: 22, color: '#1c1e21' },
  badgeCount: { fontFamily: 'Lato-Regular', fontSize: 10, color: 'rgba(0,0,0,0.6)' },
  items: { flex: 1, flexDirection: 'row', flexWrap: 'wrap', padding: 6 },
  item: { width: 58, alignItems: 'center', margin: 3 },
  img: { width: 44, height: 44 },
  itemName: { fontFamily: 'Lato-Regular', fontSize: 9, marginTop: 2, maxWidth: 56 },
  empty: { fontFamily: 'Lato-Regular', fontSize: 14, textAlign: 'center', marginTop: 40 },
  note: { fontFamily: 'Lato-Regular', fontSize: 11, lineHeight: 16, marginTop: 6 },
});

export default TierListScreen;
