/**
 * ModFeedbackScreen.js — One mod's page (opened from ModsScreen).
 *
 * Players see how many people thanked the mod, the compliments picked most
 * and up to 20 approved thank-you notes (shown as "Anonymous player"). They
 * can thank the mod, leave or edit a thank-you note (an admin approves it
 * first), send private feedback only admins read, or report a note. The mod
 * reading their own page sees their monthly summary and can dispute a note.
 * Nobody sees a score. A 💬 button next to Thank opens a private chat with
 * the mod (hidden on your own page).
 *
 * Data: Helper/modFeedback.js → supabase/065_mod_feedback.sql. One read
 * when the screen opens; nothing realtime.
 */

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  View, Text, FlatList, StyleSheet, Image, TouchableOpacity, ActivityIndicator,
  RefreshControl, Alert, Modal, TextInput, KeyboardAvoidingView, Platform,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useNavigation, useRoute } from '@react-navigation/native';
import Icon from 'react-native-vector-icons/Ionicons';
import FontAwesome from 'react-native-vector-icons/FontAwesome6';
import { useTranslation } from 'react-i18next';
import { useGlobalState } from '../GlobelStats';
import config from '../Helper/Environment';
import ScreenBottomBanner from '../Ads/ScreenBottomBanner';
import ModFeedbackComposer from './ModFeedbackComposer';
import { ROLE_META } from './ModsScreen';
import {
  PUBLIC_TAGS, FLAG_REASONS, LIMITS, listNotes, flagNote, thankMod, reasonText, tagLabel, flagLabel,
  tagEmoji, monthText,
} from '../Helper/modFeedback';

const THANK = '#EC4899';
const PURPLE = '#7C3AED';

const ago = (iso, t) => {
  const ms = Date.now() - Date.parse(iso || '');
  if (!Number.isFinite(ms)) return '';
  const min = Math.floor(ms / 60000);
  if (min < 1) return t('mod_feedback.just_now');
  if (min < 60) return t('mod_feedback.min_ago', { count: min });
  const h = Math.floor(min / 60);
  if (h < 24) return t('mod_feedback.h_ago', { count: h });
  const d = Math.floor(h / 24);
  if (d < 30) return t('mod_feedback.d_ago', { count: d });
  return new Date(Date.parse(iso)).toLocaleDateString();
};

// ─── One note ───
const NoteCard = React.memo(({ note, isSelf, colors, onFlag }) => {
  const { t } = useTranslation();
  const { card, text, sub, chip } = colors;
  return (
    <View style={[styles.note, { backgroundColor: card }]}>
      <View style={styles.noteHead}>
        <View style={[styles.anonAvatar, { backgroundColor: chip }]}>
          <FontAwesome name="user-secret" size={13} color={sub} solid />
        </View>
        <Text style={[styles.noteWho, { color: text }]}>
          {note.mine ? t('mod_feedback.your_note') : t('mod_feedback.anonymous')}
        </Text>
        <Text style={[styles.noteWhen, { color: sub }]}>· {ago(note.at, t)}</Text>
      </View>
      <View style={styles.tagRow}>
        {(note.tags || []).map((k) => (
          <View key={k} style={[styles.noteTag, { backgroundColor: '#0EA5E918' }]}>
            <Text style={[styles.noteTagText, { color: '#0EA5E9' }]}>{tagEmoji(k)} {tagLabel(t, k)}</Text>
          </View>
        ))}
      </View>
      {!!note.body && <Text style={[styles.noteBody, { color: text }]}>{note.body}</Text>}
      {!note.mine && (
        <View style={styles.noteFoot}>
          {isSelf && note.disputed ? (
            <Text style={[styles.footText, { color: PURPLE }]}>{t('mod_feedback.disputed')}</Text>
          ) : !isSelf && note.flagged ? (
            <Text style={[styles.footText, { color: sub }]}>{t('mod_feedback.flagged')}</Text>
          ) : (
            <TouchableOpacity onPress={() => onFlag(note)} hitSlop={8} style={styles.footBtn}>
              <Icon name={isSelf ? 'hand-left-outline' : 'flag-outline'} size={13} color={sub} />
              <Text style={[styles.footText, { color: sub }]}>
                {isSelf ? t('mod_feedback.dispute') : t('mod_feedback.report')}
              </Text>
            </TouchableOpacity>
          )}
        </View>
      )}
    </View>
  );
});

// ─── Report (players) or dispute (the mod) ───
const FlagSheet = ({ note, isSelf, isDarkMode, onClose, onDone }) => {
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => { setReason(''); setBusy(false); }, [note]);

  const sheetBg = isDarkMode ? '#0f172a' : '#ffffff';
  const text = isDarkMode ? '#f1f5f9' : '#1a1a2e';
  const sub = isDarkMode ? '#94a3b8' : '#64748b';
  const field = isDarkMode ? '#1e293b' : '#f8fafc';
  const border = isDarkMode ? '#334155' : '#e2e8f0';

  const send = async (value) => {
    setBusy(true);
    try {
      const res = await flagNote(note.id, value);
      if (!res?.ok) {
        Alert.alert(t('mod_feedback.not_sent'), reasonText(t, res));
        return;
      }
      onDone(res);
    } catch (e) {
      Alert.alert(t('mod_feedback.not_sent'), t('mod_feedback.err_network'));
    } finally {
      setBusy(false);
    }
  };

  const disputeOk = reason.trim().length >= LIMITS.disputeMin && !busy;

  return (
    <Modal visible={!!note} transparent animationType="slide" onRequestClose={onClose}>
      <KeyboardAvoidingView style={styles.backdrop} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <TouchableOpacity style={StyleSheet.absoluteFill} activeOpacity={1} onPress={onClose} />
        <View style={[styles.sheet, { backgroundColor: sheetBg, paddingBottom: insets.bottom + 12 }]}>
          <Text style={[styles.sheetTitle, { color: text }]}>
            {isSelf ? t('mod_feedback.dispute_title') : t('mod_feedback.report_title')}
          </Text>
          <Text style={[styles.sheetSub, { color: sub }]}>
            {isSelf ? t('mod_feedback.dispute_sub') : t('mod_feedback.report_sub')}
          </Text>
          {isSelf ? (
            <>
              <TextInput
                value={reason}
                onChangeText={setReason}
                placeholder={t('mod_feedback.dispute_hint')}
                placeholderTextColor={sub}
                maxLength={LIMITS.disputeMax}
                multiline
                textAlignVertical="top"
                style={[styles.disputeInput, { backgroundColor: field, color: text, borderColor: border }]}
              />
              <TouchableOpacity
                disabled={!disputeOk}
                onPress={() => send(reason.trim())}
                style={[styles.sheetBtn, { backgroundColor: PURPLE, opacity: disputeOk ? 1 : 0.45 }]}
              >
                {busy ? <ActivityIndicator color="#fff" /> : (
                  <Text style={styles.sheetBtnText}>{t('mod_feedback.send_dispute')}</Text>
                )}
              </TouchableOpacity>
            </>
          ) : (
            FLAG_REASONS.map((key) => (
              <TouchableOpacity
                key={key}
                disabled={busy}
                onPress={() => send(key)}
                style={[styles.reasonRow, { borderColor: border }]}
              >
                <Text style={[styles.reasonText, { color: text }]}>{flagLabel(t, key)}</Text>
                <Icon name="chevron-forward" size={16} color={sub} />
              </TouchableOpacity>
            ))
          )}
          <TouchableOpacity onPress={onClose} style={styles.cancelBtn}>
            <Text style={[styles.cancelText, { color: sub }]}>{t('mod_feedback.cancel')}</Text>
          </TouchableOpacity>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
};

// ─── Screen ───
const ModFeedbackScreen = () => {
  const { theme, user } = useGlobalState();
  const { t } = useTranslation();
  const navigation = useNavigation();
  const route = useRoute();
  const insets = useSafeAreaInsets();
  const isDarkMode = theme === 'dark';
  const mod = route?.params?.mod || {};
  const roleMeta = ROLE_META[mod.role] || ROLE_META.mod;

  const [page, setPage] = useState(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [failed, setFailed] = useState(false);
  const [composer, setComposer] = useState(null); // 'public' | 'private'
  const [flagging, setFlagging] = useState(null);
  const [thanking, setThanking] = useState(false);

  const colors = useMemo(() => ({
    bg: isDarkMode ? '#0f172a' : '#f8fafc',
    card: isDarkMode ? '#1e293b' : '#ffffff',
    text: isDarkMode ? '#f1f5f9' : '#1a1a2e',
    sub: isDarkMode ? '#94a3b8' : '#64748b',
    chip: isDarkMode ? '#334155' : '#f1f5f9',
    border: isDarkMode ? '#1e293b' : '#e2e8f0',
  }), [isDarkMode]);

  const load = useCallback(async () => {
    if (!mod.uid) return;
    try {
      setPage(await listNotes(mod.uid));
      setFailed(false);
    } catch (e) {
      setFailed(true);
    }
  }, [mod.uid]);

  useEffect(() => {
    load().finally(() => setLoading(false));
  }, [load]);

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    await load();
    setRefreshing(false);
  }, [load]);

  const items = page?.items || [];
  const stats = page?.stats || { notes: 0, thanks: 0, tags: {} };
  const isSelf = !!page?.isSelf;
  const mine = page?.mine || null;
  const thanked = !!page?.thankedAt;

  const needSignIn = useCallback(() => {
    if (user?.id) return false;
    Alert.alert(t('engagement.mods_screen.sign_in_title'), t('mod_feedback.sign_in'));
    return true;
  }, [user?.id, t]);

  // Same route + params as the Mods list's chat (ModsScreen
  // handleStartChatFromDrawer). Signed out: the list's sign-in prompt.
  const onChat = useCallback(() => {
    if (!user?.id) {
      Alert.alert(t('engagement.mods_screen.sign_in_title'), t('engagement.mods_screen.sign_in_profile'));
      return;
    }
    try {
      navigation.navigate('PrivateChatRoot', {
        selectedUser: {
          senderId: mod.uid,
          sender: mod.displayName,
          avatar: mod.avatar,
        },
      });
    } catch (e) {
      console.warn('[ModFeedbackScreen] Chat navigation failed:', e?.message);
    }
  }, [user?.id, t, navigation, mod.uid, mod.displayName, mod.avatar]);

  const onThank = useCallback(async () => {
    if (needSignIn() || thanked || thanking) return;
    setThanking(true);
    try {
      const res = await thankMod(mod.uid, user.id);
      if (!res?.ok) {
        Alert.alert(t('mod_feedback.not_sent'), reasonText(t, res));
        return;
      }
      setPage((p) => {
        const st = p?.stats || { notes: 0, thanks: 0, tags: {} };
        return {
          ...(p || {}),
          thankedAt: new Date().toISOString(),
          stats: { ...st, thanks: Number.isFinite(res.thanks) ? res.thanks : st.thanks },
        };
      });
    } catch (e) {
      Alert.alert(t('mod_feedback.not_sent'), t('mod_feedback.err_network'));
    } finally {
      setThanking(false);
    }
  }, [needSignIn, thanked, thanking, mod.uid, user?.id, t]);

  const openComposer = useCallback((kind) => {
    if (needSignIn()) return;
    if (kind === 'public' && mine?.status === 'removed') {
      Alert.alert(t('mod_feedback.not_sent'), reasonText(t, { reason: 'removed' }));
      return;
    }
    setComposer(kind);
  }, [needSignIn, mine?.status, t]);

  const onSent = useCallback(() => {
    const kind = composer;
    setComposer(null);
    Alert.alert(
      kind === 'private' ? t('mod_feedback.sent_private_title') : t('mod_feedback.thanks_title'),
      kind === 'private' ? t('mod_feedback.sent_private') : t('mod_feedback.sent_held'),
    );
    load();
  }, [composer, load, t]);

  const onFlag = useCallback((note) => {
    if (needSignIn()) return;
    setFlagging(note);
  }, [needSignIn]);

  const onFlagged = useCallback((res) => {
    const id = flagging?.id;
    setFlagging(null);
    setPage((p) => ({
      ...p,
      items: (p?.items || []).map((n) => (n.id === id
        ? { ...n, flagged: !res.disputed || n.flagged, disputed: !!res.disputed || n.disputed }
        : n)),
    }));
    Alert.alert(
      t('mod_feedback.thanks_title'),
      res.disputed ? t('mod_feedback.disputed_sent') : t('mod_feedback.flag_sent'),
    );
  }, [flagging?.id, t]);

  const compliments = PUBLIC_TAGS.filter((x) => stats.tags?.[x.key] > 0)
    .map((x) => ({ ...x, count: stats.tags[x.key] }))
    .sort((a, b) => b.count - a.count);

  const mineStatus = mine?.status === 'held'
    ? { text: t('mod_feedback.status_held'), color: '#F59E0B' }
    : mine?.status === 'removed'
      ? { text: t('mod_feedback.status_removed'), color: '#EF4444' }
      : { text: t('mod_feedback.status_live'), color: '#10B981' };

  const header = (
    <View>
      {/* Mod */}
      <View style={[styles.hero, { backgroundColor: colors.card }]}>
        {mod.avatar ? (
          <Image resizeMethod="resize" source={{ uri: mod.avatar }} style={styles.heroAvatar} />
        ) : (
          <View style={[styles.heroAvatar, { backgroundColor: roleMeta.color + '20', alignItems: 'center', justifyContent: 'center' }]}>
            <FontAwesome name="user" size={24} color={roleMeta.color} solid />
          </View>
        )}
        <View style={{ flex: 1, gap: 4 }}>
          <Text style={[styles.heroName, { color: colors.text }]} numberOfLines={1}>{mod.displayName}</Text>
          <View style={styles.tagRow}>
            <View style={[styles.rolePill, { backgroundColor: roleMeta.color + '18' }]}>
              <FontAwesome name={roleMeta.icon} size={9} color={roleMeta.color} solid />
              <Text style={[styles.roleText, { color: roleMeta.color }]}>{t(roleMeta.labelKey)}</Text>
            </View>
            <Text style={[styles.heroCount, { color: colors.sub }]}>
              {t('mod_feedback.thanks_count', { count: stats.thanks || 0 })}
            </Text>
          </View>
        </View>
        {!isSelf && !(user?.id && user.id === mod.uid) && (
          <TouchableOpacity
            onPress={onChat}
            style={styles.chatBtn}
            activeOpacity={0.6}
            hitSlop={6}
            accessibilityRole="button"
            accessibilityLabel={t('chat.start_chat')}
          >
            <FontAwesome name="comment" size={14} color={roleMeta.color} solid />
          </TouchableOpacity>
        )}
        {!isSelf && (
          <TouchableOpacity
            onPress={onThank}
            disabled={thanking || loading}
            style={[styles.thankBtn, { backgroundColor: thanked ? THANK + '22' : THANK }]}
            activeOpacity={0.8}
          >
            {thanking ? <ActivityIndicator size="small" color={thanked ? THANK : '#fff'} /> : (
              <>
                <FontAwesome name="heart" size={14} color={thanked ? THANK : '#fff'} solid />
                <Text style={[styles.thankText, { color: thanked ? THANK : '#fff' }]}>
                  {thanked ? t('mod_feedback.thanked') : t('mod_feedback.thank')}
                </Text>
              </>
            )}
          </TouchableOpacity>
        )}
      </View>

      {/* What players picked */}
      {compliments.length > 0 && (
        <View style={[styles.section, { backgroundColor: colors.card }]}>
          <Text style={[styles.sectionTitle, { color: colors.text }]}>{t('mod_feedback.players_say')}</Text>
          <View style={styles.tagRow}>
            {compliments.map((x) => (
              <View key={x.key} style={[styles.statChip, { backgroundColor: '#0EA5E914' }]}>
                <Text style={[styles.statChipText, { color: '#0EA5E9' }]}>{x.emoji} {tagLabel(t, x.key)}</Text>
                <Text style={[styles.statChipCount, { color: '#0EA5E9' }]}>{x.count}</Text>
              </View>
            ))}
          </View>
        </View>
      )}

      {/* Actions */}
      {isSelf ? (
        <View style={[styles.selfBanner, { backgroundColor: 'rgba(124,58,237,0.10)' }]}>
          <Icon name="stats-chart-outline" size={18} color={PURPLE} />
          <View style={{ flex: 1, gap: 4 }}>
            <Text style={[styles.selfMonth, { color: colors.text }]}>{monthText(t, page?.month)}</Text>
            <Text style={[styles.selfText, { color: colors.sub }]}>{t('mod_feedback.self_hint')}</Text>
          </View>
        </View>
      ) : (
        <View style={styles.actions}>
          <TouchableOpacity style={[styles.primaryBtn, { backgroundColor: '#0EA5E9' }]} onPress={() => openComposer('public')} activeOpacity={0.85}>
            <Icon name={mine ? 'create-outline' : 'chatbubble-ellipses-outline'} size={17} color="#fff" />
            <Text style={styles.primaryText} numberOfLines={1}>
              {mine ? t('mod_feedback.edit_btn') : t('mod_feedback.write_btn')}
            </Text>
          </TouchableOpacity>
          <TouchableOpacity style={[styles.secondaryBtn, { borderColor: PURPLE }]} onPress={() => openComposer('private')} activeOpacity={0.85}>
            <Icon name="lock-closed-outline" size={15} color={PURPLE} />
            <Text style={[styles.secondaryText, { color: PURPLE }]} numberOfLines={1}>
              {page?.myPrivate ? t('mod_feedback.private_edit_btn') : t('mod_feedback.private_btn')}
            </Text>
          </TouchableOpacity>
        </View>
      )}

      {/* The player's own note when it isn't in the public list */}
      {mine && mine.status !== 'visible' && (
        <View style={[styles.section, { backgroundColor: colors.card }]}>
          <View style={styles.mineHead}>
            <Text style={[styles.sectionTitle, { color: colors.text, marginBottom: 0 }]}>{t('mod_feedback.your_note')}</Text>
            <Text style={[styles.mineStatus, { color: mineStatus.color }]}>● {mineStatus.text}</Text>
          </View>
          <View style={styles.tagRow}>
            {(mine.tags || []).map((k) => (
              <Text key={k} style={[styles.noteTagText, { color: colors.sub }]}>{tagEmoji(k)} {tagLabel(t, k)}</Text>
            ))}
          </View>
          {!!mine.body && <Text style={[styles.noteBody, { color: colors.sub, marginTop: 6 }]}>{mine.body}</Text>}
        </View>
      )}

      <Text style={[styles.listTitle, { color: colors.sub }]}>{t('mod_feedback.recent')}</Text>
    </View>
  );

  return (
    <View style={[styles.container, { backgroundColor: colors.bg, paddingTop: insets.top }]}>
      <View style={[styles.header, { borderBottomColor: colors.border }]}>
        <TouchableOpacity onPress={() => navigation.goBack()} style={styles.backBtn}>
          <Icon name="arrow-back" size={22} color={colors.text} />
        </TouchableOpacity>
        <Text style={[styles.headerTitle, { color: colors.text }]}>{t('mod_feedback.title')}</Text>
        <View style={{ width: 36 }} />
      </View>

      {loading ? (
        <View style={{ flex: 1 }}><ActivityIndicator size="large" color={config.colors.primary} style={{ marginTop: 40 }} /></View>
      ) : (
        <FlatList
          data={items}
          keyExtractor={(n) => String(n.id)}
          renderItem={({ item }) => <NoteCard note={item} isSelf={isSelf} colors={colors} onFlag={onFlag} />}
          ListHeaderComponent={header}
          contentContainerStyle={{ padding: 12, paddingBottom: 24 }}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={config.colors.primary} />}
          ListEmptyComponent={
            <View style={styles.empty}>
              <Text style={styles.emptyEmoji}>{failed ? '📡' : '💛'}</Text>
              <Text style={[styles.emptyText, { color: colors.sub }]}>
                {failed ? t('mod_feedback.load_failed') : t('mod_feedback.empty')}
              </Text>
            </View>
          }
        />
      )}
      <ScreenBottomBanner background={colors.bg} />

      <ModFeedbackComposer
        visible={!!composer}
        kind={composer || 'public'}
        mod={mod}
        initial={composer === 'public' ? (mine && mine.status !== 'removed' ? mine : null) : (page?.myPrivate || null)}
        actedOnMe={!!page?.actedOnMe}
        isDarkMode={isDarkMode}
        onClose={() => setComposer(null)}
        onSent={onSent}
      />
      <FlagSheet
        note={flagging}
        isSelf={isSelf}
        isDarkMode={isDarkMode}
        onClose={() => setFlagging(null)}
        onDone={onFlagged}
      />
    </View>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1 },
  header: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingHorizontal: 12, paddingVertical: 12, borderBottomWidth: 1,
  },
  backBtn: { width: 36, height: 36, alignItems: 'center', justifyContent: 'center' },
  headerTitle: { fontSize: 17, fontWeight: '700' },

  hero: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, borderRadius: 16, marginBottom: 10 },
  heroAvatar: { width: 58, height: 58, borderRadius: 29 },
  heroName: { fontSize: 18, fontWeight: '800' },
  heroCount: { fontSize: 12, fontWeight: '600' },
  rolePill: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 8, paddingVertical: 3, borderRadius: 7 },
  roleText: { fontSize: 11, fontWeight: '700' },
  thankBtn: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 12, height: 38, borderRadius: 12, minWidth: 80, justifyContent: 'center' },
  thankText: { fontSize: 13, fontWeight: '800' },
  // Same as ModsScreen chatBtn.
  chatBtn: { width: 32, height: 32, borderRadius: 10, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(59,130,246,0.08)', marginRight: -4 },

  section: { padding: 14, borderRadius: 16, marginBottom: 10 },
  sectionTitle: { fontSize: 14, fontWeight: '800', marginBottom: 10 },
  statChip: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 10, paddingVertical: 6, borderRadius: 14 },
  statChipText: { fontSize: 12, fontWeight: '700' },
  statChipCount: { fontSize: 12, fontWeight: '900' },

  actions: { flexDirection: 'row', gap: 10, marginBottom: 10 },
  primaryBtn: { flex: 1.3, flexDirection: 'row', gap: 7, height: 46, borderRadius: 14, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 8 },
  primaryText: { color: '#fff', fontSize: 14, fontWeight: '800', flexShrink: 1 },
  secondaryBtn: { flex: 1, flexDirection: 'row', gap: 6, height: 46, borderRadius: 14, borderWidth: 1.5, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 8 },
  secondaryText: { fontSize: 13, fontWeight: '800', flexShrink: 1 },
  selfBanner: { flexDirection: 'row', gap: 8, alignItems: 'flex-start', padding: 12, borderRadius: 14, marginBottom: 10 },
  selfMonth: { fontSize: 13, fontWeight: '800', lineHeight: 18 },
  selfText: { fontSize: 12, lineHeight: 17 },
  mineHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 },
  mineStatus: { fontSize: 12, fontWeight: '700' },
  listTitle: { fontSize: 12, fontWeight: '800', textTransform: 'uppercase', letterSpacing: 0.6, marginTop: 6, marginBottom: 8, marginLeft: 4 },

  note: { padding: 12, borderRadius: 14, marginBottom: 8, gap: 8 },
  noteHead: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  anonAvatar: { width: 26, height: 26, borderRadius: 13, alignItems: 'center', justifyContent: 'center' },
  noteWho: { fontSize: 13, fontWeight: '700' },
  noteWhen: { fontSize: 12 },
  tagRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, alignItems: 'center' },
  noteTag: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: 8 },
  noteTagText: { fontSize: 11, fontWeight: '700' },
  noteBody: { fontSize: 14, lineHeight: 20 },
  noteFoot: { flexDirection: 'row', justifyContent: 'flex-end' },
  footBtn: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  footText: { fontSize: 12, fontWeight: '600' },

  empty: { alignItems: 'center', paddingVertical: 36, paddingHorizontal: 24, gap: 8 },
  emptyEmoji: { fontSize: 34 },
  emptyText: { fontSize: 14, textAlign: 'center', lineHeight: 20 },

  backdrop: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.45)' },
  sheet: { borderTopLeftRadius: 20, borderTopRightRadius: 20, paddingHorizontal: 16, paddingTop: 16 },
  sheetTitle: { fontSize: 17, fontWeight: '800' },
  sheetSub: { fontSize: 12, lineHeight: 17, marginTop: 4, marginBottom: 12 },
  reasonRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: 14, borderBottomWidth: 1 },
  reasonText: { fontSize: 15, fontWeight: '600' },
  disputeInput: { minHeight: 100, borderWidth: 1, borderRadius: 12, padding: 12, fontSize: 14 },
  sheetBtn: { height: 46, borderRadius: 14, alignItems: 'center', justifyContent: 'center', marginTop: 12 },
  sheetBtnText: { color: '#fff', fontSize: 15, fontWeight: '800' },
  cancelBtn: { alignItems: 'center', paddingVertical: 14 },
  cancelText: { fontSize: 15, fontWeight: '600' },
});

export default React.memo(ModFeedbackScreen);
