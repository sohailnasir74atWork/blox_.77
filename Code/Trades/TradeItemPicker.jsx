// Pick an item from a picture grid to search trades (player suggestion
// 2026-12-20). Uses the catalogue already on the phone: no downloads, no reads.
// Same component in Adopt Me, MM2 and Blox; each app passes its own
// categories (order, typeOf, labelOf), worth and picture lookup.
import React, { useMemo, useState } from 'react';
import { Modal, View, Text, TextInput, TouchableOpacity, FlatList, Image, ScrollView, Pressable, StyleSheet } from 'react-native';
import Icon from 'react-native-vector-icons/Ionicons';
import { useTranslation } from 'react-i18next';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import config from '../Helper/Environment';
import { getThemeColors } from '../Helper/themeColors';
import { matchesItemName } from '../Helper/itemSearch';
import { pickerCategories, pickerRows } from './tradePickerRows';

const COLS = 4;

const TradeItemPicker = ({ visible, items, imageUrlOf, isDarkMode, onPick, onClose, order, typeOf, worthOf, labelOf, searchHint }) => {
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const c = getThemeColors(isDarkMode);
  const s = useMemo(() => makeStyles(c, isDarkMode), [c, isDarkMode]);
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState('all');

  const categories = useMemo(() => pickerCategories(items, { order, typeOf }), [items, order, typeOf]);
  const rows = useMemo(
    () => (visible ? pickerRows(items, { category, query, typeOf, worthOf, match: (n, q) => matchesItemName(n, q) }) : []),
    [visible, items, category, query, typeOf, worthOf],
  );

  const label = (cat) => (cat === 'all'
    ? t('trade.pick_item_all', { defaultValue: 'All' })
    : (labelOf ? labelOf(cat) : cat.charAt(0).toUpperCase() + cat.slice(1)));

  const renderItem = ({ item }) => {
    const uri = imageUrlOf(item);
    return (
      <TouchableOpacity style={s.cell} activeOpacity={0.7} onPress={() => { setQuery(''); setCategory('all'); onPick(item.name); }}>
        {uri ? <Image source={{ uri }} style={s.img} resizeMethod="resize" /> : <View style={[s.img, s.noImg]}><Icon name="image-outline" size={20} color={c.textSecondary} /></View>}
        <Text style={s.name} numberOfLines={2}>{item.name}</Text>
      </TouchableOpacity>
    );
  };

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={s.overlay} onPress={onClose} />
      <View style={[s.sheet, { paddingBottom: insets.bottom + 8 }]}>
        <View style={s.header}>
          <Text style={s.title}>{t('trade.pick_item_title', { defaultValue: 'Pick an item to search' })}</Text>
          <TouchableOpacity onPress={onClose} hitSlop={10}><Icon name="close" size={24} color={c.text} /></TouchableOpacity>
        </View>
        <TextInput
          style={s.search}
          value={query}
          onChangeText={setQuery}
          placeholder={searchHint || t('trade.pick_item_search', { defaultValue: 'Search items…' })}
          placeholderTextColor={isDarkMode ? '#888' : '#666'}
        />
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={s.chipsRow} contentContainerStyle={s.chips} keyboardShouldPersistTaps="handled">
          {categories.map((cat) => (
            <TouchableOpacity key={cat} onPress={() => setCategory(cat)} style={[s.chip, category === cat && s.chipOn]}>
              <Text style={[s.chipText, category === cat && s.chipTextOn]}>{label(cat)}</Text>
            </TouchableOpacity>
          ))}
        </ScrollView>
        <FlatList
          data={rows}
          key={`grid-${COLS}`}
          numColumns={COLS}
          keyExtractor={(it) => it.id || it.name}
          renderItem={renderItem}
          initialNumToRender={24}
          maxToRenderPerBatch={24}
          windowSize={5}
          keyboardShouldPersistTaps="handled"
          ListEmptyComponent={<Text style={s.empty}>{t('trade.pick_item_none', { defaultValue: 'Nothing found' })}</Text>}
        />
      </View>
    </Modal>
  );
};

const makeStyles = (c, dark) => StyleSheet.create({
  overlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.45)' },
  sheet: { height: '78%', backgroundColor: c.bg, borderTopLeftRadius: 20, borderTopRightRadius: 20, paddingHorizontal: 12, paddingTop: 12 },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 },
  title: { fontSize: 17, fontWeight: '700', color: c.text },
  search: { height: 42, borderRadius: 10, paddingHorizontal: 12, fontSize: 15, color: c.text, backgroundColor: dark ? '#1e293b' : '#fff', borderWidth: 1, borderColor: dark ? '#475569' : '#E5E5EA' },
  chipsRow: { flexGrow: 0, flexShrink: 0, height: 40, marginVertical: 10 },
  chips: { gap: 6, paddingRight: 8, alignItems: 'center' },
  chip: { height: 34, justifyContent: 'center', paddingHorizontal: 12, borderRadius: 16, backgroundColor: dark ? '#1e293b' : '#f1f5f9', borderWidth: 1, borderColor: dark ? '#334155' : '#e2e8f0' },
  chipOn: { backgroundColor: config.colors.primary, borderColor: config.colors.primary },
  chipText: { fontSize: 13, lineHeight: 18, fontWeight: '600', color: c.text },
  chipTextOn: { color: '#fff' },
  cell: { flex: 1 / COLS, alignItems: 'center', paddingVertical: 8, paddingHorizontal: 4 },
  img: { width: 58, height: 58, borderRadius: 10 },
  noImg: { backgroundColor: dark ? '#1e293b' : '#eee', justifyContent: 'center', alignItems: 'center' },
  name: { fontSize: 11, color: c.text, textAlign: 'center', marginTop: 4 },
  empty: { textAlign: 'center', color: c.textSecondary, marginTop: 30 },
});

export default TradeItemPicker;
