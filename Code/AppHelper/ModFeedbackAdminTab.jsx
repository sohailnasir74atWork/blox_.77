/**
 * ModFeedbackAdminTab — Admin Dashboard → Staff → Mod feedback.
 *
 *   Overview  every MOD/JMD: thanks (all-time and 30 d), private stars
 *             (30 d, appeal and blanket left out), private tag counts, held
 *             notes, open feedback, flags, disputes, and the monthly line
 *             the mod sees. Tap a mod to see everything about them.
 *   Reports   private feedback worth reading (≤3 stars, a criticism tag, a
 *             comment, or an appeal) → Handled
 *   Review    public thank-you notes waiting for approval, flagged by
 *             players, or disputed by the mod → Approve / Keep or Remove
 *   Done      what admins already decided
 *
 * Every item shows who wrote it, an APPEAL mark (this mod muted, struck or
 * banned the writer in the last 30 days) and a BLANKET mark (the writer sent
 * private feedback about 4+ mods within 24 h). Both are left out of the
 * mod's monthly summary. Admin-only; supabase/064_mod_feedback.sql checks.
 */

import React, { useCallback, useEffect, useState } from 'react';
import {
  View, Text, TouchableOpacity, FlatList, ActivityIndicator, Alert, RefreshControl, StyleSheet,
} from 'react-native';
import Ionicons from 'react-native-vector-icons/Ionicons';
import { adminOverview, adminQueue, adminAct, tagEmoji } from '../Helper/modFeedback';

const ACCENT = '#007AFF';
const DANGER = '#FF3B30';
const WARN = '#FF9500';
const PURPLE = '#7C3AED';
const OK = '#34C759';
const PINK = '#EC4899';

// Admin dashboard is English-only (like its other tabs).
const TAG_NAMES = {
  kind: 'Kind', fair: 'Fair', clear: 'Explains rules', helpful: 'Helpful', fast: 'Quick',
  too_strict: 'Too strict', rude: 'Rude', abuse: 'Abused powers', unfair: 'Unfair punishment',
};
const FLAG_NAMES = { untrue: 'Not true', abusive: 'Rude or abusive', personal: 'Personal info', spam: 'Spam' };
const ROLE_PILL = { srmod: ['SR MOD', '#4F46E5'], mod: ['MOD', '#3B82F6'], jmd: ['JMD', '#8B5CF6'] };

const tagName = (k) => `${tagEmoji(k)} ${TAG_NAMES[k] || k}`;
const fmt = (iso) => (iso
  ? new Date(iso).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
  : '');
const daysAgo = (iso) => Math.max(0, Math.floor((Date.now() - Date.parse(iso)) / 86400000));
const flagText = (flags) => Object.entries(flags || {}).map(([k, n]) => `${FLAG_NAMES[k] || k} ×${n}`).join(', ');
const starsText = (n) => '★'.repeat(n || 0) + '☆'.repeat(Math.max(0, 5 - (n || 0)));
const countsText = (tags) => Object.entries(tags || {}).sort((a, b) => b[1] - a[1]).map(([k, n]) => `${tagName(k)} ${n}`).join('  ·  ');
const monthLine = (m) => (m?.enough
  ? `Mod sees: ★${Number(m.avg).toFixed(1)} from ${m.count} players${m.top?.length ? ` · top: ${m.top.map((k) => TAG_NAMES[k] || k).join(', ')}` : ''}`
  : 'Mod sees: "Not enough feedback yet this month"');

export default function ModFeedbackAdminTab({ isDark, bottomInset = 0 }) {
  const C = isDark
    ? { surface: '#1C1C1E', alt: '#2C2C2E', border: '#2C2C2E', text: '#FFF', textMuted: '#AAA', textFaint: '#666' }
    : { surface: '#FFF', alt: '#F2F2F7', border: '#E5E5EA', text: '#000', textMuted: '#666', textFaint: '#999' };

  const [view, setView] = useState('overview');
  const [overview, setOverview] = useState(null);
  const [modFilter, setModFilter] = useState(null); // { uid, name }
  const [items, setItems] = useState([]);
  const [next, setNext] = useState(null);
  const [loading, setLoading] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [busyId, setBusyId] = useState(null);

  const loadOverview = useCallback(async () => {
    try {
      setOverview(await adminOverview());
    } catch (e) {
      Alert.alert('Could not load Mod feedback', e?.message || 'Try again.');
    }
  }, []);

  const loadQueue = useCallback(async (before = null) => {
    if (view === 'overview') return;
    setLoading(true);
    try {
      const page = await adminQueue(view, { mod: modFilter?.uid || null, before });
      setItems((prev) => (before ? [...prev, ...(page.items || [])] : (page.items || [])));
      setNext(page.next || null);
    } catch (e) {
      Alert.alert('Could not load', e?.message || 'Try again.');
    } finally {
      setLoading(false);
    }
  }, [view, modFilter]);

  useEffect(() => { loadOverview(); }, [loadOverview]);
  useEffect(() => { setItems([]); setNext(null); loadQueue(); }, [loadQueue]);

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    await Promise.all([loadOverview(), loadQueue()]);
    setRefreshing(false);
  }, [loadOverview, loadQueue]);

  const act = useCallback(async (item, action) => {
    setBusyId(item.id);
    try {
      const res = await adminAct(item.id, action);
      if (!res?.ok) {
        Alert.alert('Not done', res?.reason || 'Try again.');
        return;
      }
      // 'all' keeps the item (now decided); the queues drop it.
      if (view === 'all') loadQueue();
      else setItems((prev) => prev.filter((x) => x.id !== item.id));
      loadOverview();
    } catch (e) {
      Alert.alert('Not done', e?.message || 'Try again.');
    } finally {
      setBusyId(null);
    }
  }, [view, loadQueue, loadOverview]);

  const confirmRemove = (item) => {
    Alert.alert(
      'Remove this note?',
      'It disappears for everyone, and the writer can’t post another note about this mod.',
      [{ text: 'Cancel', style: 'cancel' }, { text: 'Remove', style: 'destructive', onPress: () => act(item, 'remove') }],
    );
  };

  const openMod = (m) => {
    setModFilter({ uid: m.uid, name: m.name || m.uid });
    setView('all');
  };

  const tabs = [
    { key: 'overview', label: 'Overview' },
    { key: 'reports', label: 'Reports', count: overview?.reports },
    { key: 'review', label: 'Review', count: overview?.review },
    { key: 'done', label: 'Done' },
  ];

  const pill = (text, color) => (
    <View style={[styles.pill, { backgroundColor: `${color}1F` }]}>
      <Text style={[styles.pillText, { color }]}>{text}</Text>
    </View>
  );

  const renderMod = ({ item: m }) => {
    const [roleText, roleColor] = ROLE_PILL[m.role] || ROLE_PILL.mod;
    return (
      <TouchableOpacity onPress={() => openMod(m)} style={[styles.card, { backgroundColor: C.surface, borderColor: C.border }]}>
        <View style={styles.rowBetween}>
          <Text style={[styles.title, { color: C.text }]} numberOfLines={1}>{m.name || m.uid}</Text>
          {pill(roleText, roleColor)}
        </View>
        <View style={styles.statRow}>
          <Text style={[styles.stat, { color: PINK }]}>❤️ {m.thanks} thanks ({m.thanks30} / 30d)</Text>
          <Text style={[styles.stat, { color: C.textMuted }]}>💬 {m.notes} notes</Text>
          {m.held > 0 && <Text style={[styles.stat, { color: WARN }]}>⏸ {m.held} waiting</Text>}
        </View>
        <View style={styles.statRow}>
          <Text style={[styles.stat, { color: m.avg30 != null && m.avg30 < 3 ? DANGER : C.text }]}>
            {m.rated30 > 0 ? `★${Number(m.avg30).toFixed(1)} from ${m.rated30}` : 'No fair ratings'} / 30d
          </Text>
          {m.appeals30 > 0 && <Text style={[styles.stat, { color: WARN }]}>{m.appeals30} appeal</Text>}
          {m.blanket30 > 0 && <Text style={[styles.stat, { color: C.textMuted }]}>{m.blanket30} blanket</Text>}
          <Text style={[styles.stat, { color: m.openReports > 0 ? DANGER : C.textMuted }]}>🔒 {m.openReports} open</Text>
          {m.flags30 > 0 && <Text style={[styles.stat, { color: C.textMuted }]}>🚩 {m.flags30} flags</Text>}
          {m.disputes > 0 && <Text style={[styles.stat, { color: PURPLE }]}>✋ {m.disputes} disputed</Text>}
        </View>
        {Object.keys(m.privateTags30 || {}).length > 0 && (
          <Text style={[styles.small, { color: C.textMuted }]} numberOfLines={2}>Private (30d): {countsText(m.privateTags30)}</Text>
        )}
        {Object.keys(m.tags || {}).length > 0 && (
          <Text style={[styles.small, { color: C.textFaint }]} numberOfLines={2}>Public: {countsText(m.tags)}</Text>
        )}
        <Text style={[styles.small, { color: C.textFaint }]}>{monthLine(m.month)}</Text>
      </TouchableOpacity>
    );
  };

  const renderItem = ({ item }) => {
    const isPublic = item.kind === 'public';
    const busy = busyId === item.id;
    const statusColor = { visible: OK, held: WARN, removed: DANGER, open: PURPLE, closed: C.textMuted }[item.status] || C.textMuted;
    const statusText = isPublic && item.status === 'held' ? 'waiting' : item.status;
    return (
      <View style={[styles.card, { backgroundColor: C.surface, borderColor: item.appeal || item.sanction ? WARN : C.border }]}>
        <View style={styles.rowBetween}>
          <View style={styles.rowGap}>
            {pill(isPublic ? 'Public note' : 'Private', isPublic ? ACCENT : PURPLE)}
            {pill(statusText, statusColor)}
            {item.appeal && pill('Appeal', WARN)}
            {item.blanket && pill('Blanket', C.textMuted)}
          </View>
          <Text style={[styles.small, { color: C.textFaint }]}>{fmt(item.at)}</Text>
        </View>

        <Text style={[styles.small, { color: C.textMuted }]}>
          About <Text style={{ color: C.text, fontWeight: '700' }}>{item.modName || item.modUid}</Text>
          {'  ·  '}From <Text style={{ color: C.text, fontWeight: '700' }}>{item.authorName || 'Unknown'}</Text>
          <Text style={{ color: C.textFaint }}> ({item.authorUid})</Text>
        </Text>

        {!isPublic && <Text style={[styles.stars, { color: '#F59E0B' }]}>{starsText(item.stars)}</Text>}

        {item.sanction && (
          <View style={[styles.warnBox, { backgroundColor: `${WARN}1A` }]}>
            <Ionicons name="warning-outline" size={14} color={WARN} />
            <Text style={[styles.warnText, { color: C.text }]}>
              This mod gave the writer a {item.sanction.action} {daysAgo(item.sanction.at)}d ago
              {item.sanction.reason ? `: “${item.sanction.reason}”` : ''}.
              {item.appeal ? ' Treated as an appeal, left out of the mod’s summary.' : ''}
            </Text>
          </View>
        )}
        {item.blanket && (
          <Text style={[styles.small, { color: C.textMuted }]}>
            Blanket: this player rated 4+ mods within 24 h. Left out of the mod’s summary.
          </Text>
        )}

        {(item.tags || []).length > 0 && (
          <View style={styles.rowGap}>
            {item.tags.map((k) => (
              <Text key={k} style={[styles.tag, { color: C.text, backgroundColor: C.alt }]}>{tagName(k)}</Text>
            ))}
          </View>
        )}
        {!!item.body && <Text style={[styles.body, { color: C.text }]}>{item.body}</Text>}
        {item.editedAt && <Text style={[styles.small, { color: C.textFaint }]}>Edited {fmt(item.editedAt)}</Text>}

        {item.holdReason === 'flags' && (
          <Text style={[styles.small, { color: WARN }]}>Hidden: 3 players reported it.</Text>
        )}
        {Object.keys(item.flags || {}).length > 0 && (
          <Text style={[styles.small, { color: C.textMuted }]}>
            Reports: {flagText(item.flags)}{item.staffFlags > 0 ? ` (${item.staffFlags} from staff, not counted)` : ''}
          </Text>
        )}
        {item.dispute && (
          <View style={[styles.warnBox, { backgroundColor: `${PURPLE}14` }]}>
            <Ionicons name="hand-left-outline" size={14} color={PURPLE} />
            <Text style={[styles.warnText, { color: C.text }]}>The mod disputes it: “{item.dispute.reason}”</Text>
          </View>
        )}
        {item.reviewedAt && (
          <Text style={[styles.small, { color: C.textFaint }]}>
            Decided {fmt(item.reviewedAt)}{item.reviewNote ? ` · ${item.reviewNote}` : ''}
          </Text>
        )}

        <View style={styles.actions}>
          {busy ? <ActivityIndicator color={ACCENT} /> : isPublic ? (
            <>
              {(item.needsReview || item.status !== 'visible') && (
                <TouchableOpacity onPress={() => act(item, 'approve')} style={[styles.btn, { backgroundColor: OK }]}>
                  <Text style={styles.btnText}>{item.status === 'visible' ? 'Keep' : item.status === 'removed' ? 'Put back' : 'Approve'}</Text>
                </TouchableOpacity>
              )}
              {item.status !== 'removed' && (
                <TouchableOpacity onPress={() => confirmRemove(item)} style={[styles.btn, { backgroundColor: DANGER }]}>
                  <Text style={styles.btnText}>Remove</Text>
                </TouchableOpacity>
              )}
            </>
          ) : item.status === 'open' ? (
            <TouchableOpacity onPress={() => act(item, 'close')} style={[styles.btn, { backgroundColor: PURPLE }]}>
              <Text style={styles.btnText}>Mark handled</Text>
            </TouchableOpacity>
          ) : null}
        </View>
      </View>
    );
  };

  const emptyText = {
    overview: 'No MODs or JMDs yet.',
    reports: 'No private feedback waiting.',
    review: 'No notes waiting for review.',
    done: 'Nothing decided yet.',
    all: 'No feedback about this mod yet.',
  }[view];

  return (
    <View style={{ flex: 1 }}>
      <View style={styles.tabs}>
        {tabs.map((tb) => {
          const on = view === tb.key && !(modFilter && view === 'all');
          return (
            <TouchableOpacity
              key={tb.key}
              onPress={() => { setModFilter(null); setView(tb.key); }}
              style={[styles.tab, { backgroundColor: on ? ACCENT : C.surface, borderColor: on ? ACCENT : C.border }]}
            >
              <Text style={[styles.tabText, { color: on ? '#FFF' : C.textMuted }]}>
                {tb.label}{tb.count > 0 ? ` (${tb.count})` : ''}
              </Text>
            </TouchableOpacity>
          );
        })}
      </View>

      {modFilter && (
        <TouchableOpacity onPress={() => { setModFilter(null); setView('overview'); }} style={[styles.filter, { backgroundColor: `${ACCENT}1A` }]}>
          <Text style={[styles.filterText, { color: ACCENT }]}>Everything about {modFilter.name}</Text>
          <Ionicons name="close" size={16} color={ACCENT} />
        </TouchableOpacity>
      )}

      <FlatList
        data={view === 'overview' ? (overview?.mods || []) : items}
        keyExtractor={(x) => (view === 'overview' ? x.uid : String(x.id))}
        renderItem={view === 'overview' ? renderMod : renderItem}
        contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: bottomInset + 24 }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
        ListHeaderComponent={view === 'overview' ? (
          <Text style={[styles.small, { color: C.textMuted, marginBottom: 8 }]}>
            Only admins see star ratings and private feedback. Players see thanks and approved thank-you notes; a mod sees only their own monthly line.
          </Text>
        ) : null}
        ListEmptyComponent={
          (view === 'overview' ? !overview : loading)
            ? <ActivityIndicator style={{ marginTop: 32 }} color={ACCENT} />
            : <Text style={[styles.empty, { color: C.textMuted }]}>{emptyText}</Text>
        }
        ListFooterComponent={view !== 'overview' && next ? (
          <TouchableOpacity onPress={() => loadQueue(next)} disabled={loading} style={styles.more}>
            {loading ? <ActivityIndicator color={ACCENT} /> : <Text style={{ color: ACCENT, fontWeight: '700' }}>Load more</Text>}
          </TouchableOpacity>
        ) : null}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  tabs: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, paddingHorizontal: 16, paddingVertical: 10 },
  tab: { paddingHorizontal: 12, paddingVertical: 7, borderRadius: 999, borderWidth: 1 },
  tabText: { fontSize: 13, fontWeight: '700' },
  filter: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginHorizontal: 16, marginBottom: 8, paddingHorizontal: 12, paddingVertical: 8, borderRadius: 10 },
  filterText: { fontSize: 13, fontWeight: '700' },
  card: { borderWidth: 1, borderRadius: 14, padding: 12, marginBottom: 10, gap: 8 },
  rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  rowGap: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, alignItems: 'center', flexShrink: 1 },
  title: { flex: 1, fontSize: 15, fontWeight: '800' },
  statRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
  stat: { fontSize: 12, fontWeight: '700' },
  stars: { fontSize: 16, letterSpacing: 2 },
  pill: { paddingHorizontal: 8, paddingVertical: 2, borderRadius: 999 },
  pillText: { fontSize: 11, fontWeight: '800', textTransform: 'capitalize' },
  small: { fontSize: 12, lineHeight: 17 },
  tag: { fontSize: 11, fontWeight: '700', paddingHorizontal: 7, paddingVertical: 3, borderRadius: 7, overflow: 'hidden' },
  body: { fontSize: 14, lineHeight: 20 },
  warnBox: { flexDirection: 'row', gap: 6, alignItems: 'flex-start', padding: 8, borderRadius: 8 },
  warnText: { flex: 1, fontSize: 12, lineHeight: 17 },
  actions: { flexDirection: 'row', justifyContent: 'flex-end', gap: 8, minHeight: 34, alignItems: 'center' },
  btn: { paddingHorizontal: 14, paddingVertical: 8, borderRadius: 10 },
  btnText: { color: '#FFF', fontSize: 13, fontWeight: '800' },
  empty: { textAlign: 'center', marginTop: 32, fontSize: 14 },
  more: { alignItems: 'center', paddingVertical: 14 },
});
