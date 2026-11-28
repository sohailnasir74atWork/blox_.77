/**
 * ModsScreen.js — Senior Mod, Mod & Junior Mod roster with thanks
 *
 * Each card shows how many players thanked the mod and the two compliments
 * picked most in approved thank-you notes. One tap on ❤️ thanks a mod (once
 * per mod per 30 days, counted on the server). Tapping a card opens
 * ModFeedbackScreen (notes, a thank-you note, private feedback to admins).
 * There is no public score and no ranking by feedback: the thumbs up/down
 * and "% positive" were dropped (2026-11-28) because players used them to
 * punish mods for enforcing rules. A mod sees their own monthly average on
 * their card, nobody else does.
 *
 *   RTDB mods/{uid}                — roster, synced by cloud fn (~60 bytes per mod)
 *   Supabase mod_feedback_summary  — thanks, notes, tag counts, what I thanked,
 *                                    my own month (Helper/modFeedback.js, cached 10 min)
 *
 * Builds before this one still write RTDB mod_votes_by_user and read
 * mod_votes_tally (functions/modVoteTally.js); nothing here reads them.
 */

import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  View, Text, FlatList, StyleSheet, Image, TouchableOpacity,
  ActivityIndicator, RefreshControl, Alert,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useNavigation, useFocusEffect } from '@react-navigation/native';
import { ref, get } from '@react-native-firebase/database';
import Icon from 'react-native-vector-icons/Ionicons';
import FontAwesome from 'react-native-vector-icons/FontAwesome6';
import { useGlobalState } from '../GlobelStats';
import { useTranslation } from 'react-i18next';
import config from '../Helper/Environment';
import ProfileBottomDrawer from '../ChatScreen/GroupChat/BottomDrawer';
import ScreenBottomBanner from '../Ads/ScreenBottomBanner';
import { getRolesBatch } from '../Supabase/userBackend';
import { getSummary, thankMod, topCompliments, tagLabel, reasonText, monthText } from '../Helper/modFeedback';

export const ROLE_META = {
  srmod: { labelKey: 'engagement.mods_screen.role_srmod', color: '#4F46E5', icon: 'shield-heart' },
  mod: { labelKey: 'engagement.mods_screen.role_mod', color: '#3B82F6', icon: 'shield-halved' },
  jmod: { labelKey: 'engagement.mods_screen.role_jmod', color: '#8B5CF6', icon: 'shield' },
};

// Roster ordering: Senior Mods first, then Mods, then Junior Mods; then name.
const ROLE_ORDER = { srmod: 0, mod: 1, jmod: 2 };

const THANK = '#EC4899';

// ─── Mod Card ───
const ModCard = React.memo(({ mod, isMe, thanked, busy, selfMonth, onOpen, onThank, onChat, isDarkMode }) => {
  const { t } = useTranslation();
  const roleMeta = ROLE_META[mod.role] || ROLE_META.mod;
  const cardBg = isDarkMode ? '#1e293b' : '#ffffff';
  const textColor = isDarkMode ? '#f1f5f9' : '#1a1a2e';
  const subColor = isDarkMode ? '#94a3b8' : '#64748b';
  const chipBg = isDarkMode ? '#334155' : '#f1f5f9';
  const top = topCompliments(mod.tags, 2);

  return (
    <TouchableOpacity style={[styles.card, { backgroundColor: cardBg }]} onPress={() => onOpen(mod)} activeOpacity={0.75}>
      {/* Avatar */}
      <View style={styles.avatarWrap}>
        {mod.avatar ? (
          <Image resizeMethod="resize" source={{ uri: mod.avatar }} style={styles.avatar} />
        ) : (
          <View style={[styles.avatar, { backgroundColor: roleMeta.color + '20', alignItems: 'center', justifyContent: 'center' }]}>
            <FontAwesome name="user" size={18} color={roleMeta.color} solid />
          </View>
        )}
        <View style={[styles.roleDot, { backgroundColor: roleMeta.color }]}>
          <FontAwesome name={roleMeta.icon} size={8} color="#fff" solid />
        </View>
      </View>

      {/* Info */}
      <View style={styles.info}>
        <Text style={[styles.name, { color: textColor }]} numberOfLines={1}>
          {mod.displayName}
        </Text>
        <View style={styles.metaRow}>
          <View style={[styles.rolePill, { backgroundColor: roleMeta.color + '18' }]}>
            <Text style={[styles.roleText, { color: roleMeta.color }]}>{t(roleMeta.labelKey)}</Text>
          </View>
          <Text style={[styles.thanksText, { color: subColor }]}>
            {t('mod_feedback.thanks_count', { count: mod.thanks })}
          </Text>
        </View>
        {top.length > 0 && (
          <View style={styles.metaRow}>
            {top.map((x) => (
              <View key={x.key} style={[styles.tagChip, { backgroundColor: chipBg }]}>
                <Text style={[styles.tagChipText, { color: textColor }]} numberOfLines={1}>
                  {x.emoji} {tagLabel(t, x.key)} · {x.count}
                </Text>
              </View>
            ))}
          </View>
        )}
        {isMe && (
          <Text style={[styles.selfMonth, { color: '#7C3AED' }]} numberOfLines={2}>
            {monthText(t, selfMonth)}
          </Text>
        )}
      </View>

      {/* Chat button */}
      <TouchableOpacity onPress={() => onChat(mod)} style={styles.chatBtn} activeOpacity={0.6} hitSlop={6}>
        <FontAwesome name="comment" size={14} color={roleMeta.color} solid />
      </TouchableOpacity>

      {/* Thank button (not on your own card) */}
      {!isMe && (
        <TouchableOpacity
          onPress={() => onThank(mod)}
          disabled={busy}
          style={[styles.thankBtn, { backgroundColor: thanked ? THANK + '22' : chipBg }]}
          activeOpacity={0.6}
          hitSlop={6}
        >
          {busy ? <ActivityIndicator size="small" color={THANK} /> : (
            <>
              <FontAwesome name="heart" size={13} color={thanked ? THANK : subColor} solid={thanked} />
              <Text style={[styles.thankText, { color: thanked ? THANK : subColor }]} numberOfLines={1}>
                {thanked ? t('mod_feedback.thanked') : t('mod_feedback.thank')}
              </Text>
            </>
          )}
        </TouchableOpacity>
      )}
    </TouchableOpacity>
  );
});

// ─── Main Screen ───
const ModsScreen = () => {
  const { theme, appdatabase, user } = useGlobalState();
  const { t } = useTranslation();
  const navigation = useNavigation();
  const insets = useSafeAreaInsets();
  const isDarkMode = theme === 'dark';

  const [roster, setRoster] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [summary, setSummary] = useState({ mods: {}, thanked: [], self: null });
  const [busyUid, setBusyUid] = useState(null);

  const bgColor = isDarkMode ? '#0f172a' : '#f8fafc';
  const textColor = isDarkMode ? '#f1f5f9' : '#1a1a2e';
  const subColor = isDarkMode ? '#94a3b8' : '#64748b';

  // One small Supabase call, cached 10 min in modFeedback.js, so re-reading
  // on every focus is free.
  const fetchSummary = useCallback(async (force = false) => {
    setSummary(await getSummary({ uid: user?.id || null, force }));
  }, [user?.id]);

  const fetchMods = useCallback(async (isRefresh = false) => {
    if (!appdatabase) return;
    if (isRefresh) setRefreshing(true);

    try {
      if (isRefresh) fetchSummary(true);
      const modsSnap = await get(ref(appdatabase, 'mods'));
      if (!modsSnap.exists()) {
        setRoster([]);
        return;
      }
      const list = Object.entries(modsSnap.val()).map(([uid, data]) => ({
        uid,
        displayName: data.displayName || 'Unknown',
        avatar: data.avatar || '',
        role: data.role || 'mod',
      }));

      // The RTDB roster only ever stores 'mod'/'jmod'; Senior Mod lives in
      // Supabase user_roles.is_cmsr (same source the profile drawer reads).
      try {
        const roles = await getRolesBatch(list.map((m) => m.uid));
        list.forEach((m) => {
          if (roles.get(m.uid)?.isSeniorMod) m.role = 'srmod';
        });
      } catch (_) {}

      setRoster(list);
    } catch (e) {
      console.warn('[ModsScreen] fetch error:', e?.message);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [appdatabase, fetchSummary]);

  useEffect(() => {
    fetchMods();
  }, [fetchMods]);

  useFocusEffect(useCallback(() => {
    fetchSummary();
  }, [fetchSummary]));

  // Senior Mods, then Mods, then Junior Mods, then by name. No ranking by
  // feedback: thanks are a kindness, not a leaderboard.
  const mods = useMemo(() => {
    const list = roster.map((m) => {
      const s = summary.mods?.[m.uid] || {};
      return { ...m, thanks: s.thanks > 0 ? s.thanks : 0, notes: s.notes > 0 ? s.notes : 0, tags: s.tags || {} };
    });
    list.sort((a, b) => {
      const ra = ROLE_ORDER[a.role] ?? 99;
      const rb = ROLE_ORDER[b.role] ?? 99;
      if (ra !== rb) return ra - rb;
      return (a.displayName || '').localeCompare(b.displayName || '');
    });
    return list;
  }, [roster, summary]);

  const thankedSet = useMemo(() => new Set(summary.thanked || []), [summary.thanked]);

  const handleOpen = useCallback((mod) => {
    navigation.navigate('ModFeedback', {
      mod: { uid: mod.uid, displayName: mod.displayName, avatar: mod.avatar, role: mod.role },
    });
  }, [navigation]);

  // One thank per mod per 30 days; the server counts it. A second tap in
  // the window does nothing.
  const handleThank = useCallback(async (mod) => {
    if (!user?.id) {
      Alert.alert(t('engagement.mods_screen.sign_in_title'), t('mod_feedback.sign_in'));
      return;
    }
    if (thankedSet.has(mod.uid) || busyUid) return;
    setBusyUid(mod.uid);
    try {
      const res = await thankMod(mod.uid, user.id);
      if (!res?.ok) {
        Alert.alert(t('mod_feedback.not_sent'), reasonText(t, res));
        return;
      }
      setSummary((prev) => {
        const thanked = prev.thanked.includes(mod.uid) ? prev.thanked : [...prev.thanked, mod.uid];
        if (res.already || !Number.isFinite(res.thanks)) return { ...prev, thanked };
        const cur = prev.mods[mod.uid] || { notes: 0, tags: {} };
        return { ...prev, thanked, mods: { ...prev.mods, [mod.uid]: { ...cur, thanks: res.thanks } } };
      });
    } catch (e) {
      Alert.alert(t('mod_feedback.not_sent'), t('mod_feedback.err_network'));
    } finally {
      setBusyUid(null);
    }
  }, [user?.id, thankedSet, busyUid, t]);

  // Bottom drawer state
  const [drawerUser, setDrawerUser] = useState(null);
  const [isDrawerVisible, setIsDrawerVisible] = useState(false);

  // Tap mod → open profile drawer
  const handleModPress = useCallback((mod) => {
    if (!user?.id) {
      Alert.alert(t('engagement.mods_screen.sign_in_title'), t('engagement.mods_screen.sign_in_profile'));
      return;
    }
    setDrawerUser({
      senderId: mod.uid,
      sender: mod.displayName,
      avatar: mod.avatar,
    });
    setIsDrawerVisible(true);
  }, [user?.id, t]);

  // Chat from drawer — close drawer first, then navigate (iOS modal fix)
  const handleStartChatFromDrawer = useCallback(() => {
    if (!drawerUser) return;
    setIsDrawerVisible(false);
    setTimeout(() => {
      try {
        navigation.navigate('PrivateChatRoot', {
          selectedUser: {
            senderId: drawerUser.senderId,
            sender: drawerUser.sender,
            avatar: drawerUser.avatar,
          },
        });
      } catch (e) {
        console.warn('[ModsScreen] Chat navigation failed:', e?.message);
      }
    }, 300);
  }, [drawerUser, navigation]);

  // Stats
  const stats = useMemo(() => {
    const srCount = mods.filter(m => m.role === 'srmod').length;
    const modCount = mods.filter(m => m.role === 'mod').length;
    const jmodCount = mods.filter(m => m.role === 'jmod').length;
    return { srCount, modCount, jmodCount };
  }, [mods]);

  const renderItem = useCallback(({ item }) => (
    <ModCard
      mod={item}
      isMe={!!user?.id && item.uid === user.id}
      thanked={thankedSet.has(item.uid)}
      busy={busyUid === item.uid}
      selfMonth={summary.self}
      onOpen={handleOpen}
      onThank={handleThank}
      onChat={handleModPress}
      isDarkMode={isDarkMode}
    />
  ), [isDarkMode, handleOpen, handleThank, handleModPress, thankedSet, busyUid, summary.self, user?.id]);

  return (
    <View style={[styles.container, { backgroundColor: bgColor, paddingTop: insets.top }]}>
      {/* Header */}
      <View style={[styles.header, { borderBottomColor: isDarkMode ? '#1e293b' : '#e2e8f0' }]}>
        <TouchableOpacity onPress={() => navigation.goBack()} style={styles.backBtn}>
          <Icon name="arrow-back" size={22} color={textColor} />
        </TouchableOpacity>
        <Text style={[styles.headerTitle, { color: textColor }]}>
          {t('mods.title', { defaultValue: 'Moderators' })}
        </Text>
        <View style={{ width: 36 }} />
      </View>

      {/* Stats bar */}
      <View style={[styles.statsBar, { borderBottomColor: isDarkMode ? '#1e293b' : '#e2e8f0' }]}>
        {stats.srCount > 0 && (
          <>
            <View style={styles.statItem}>
              <FontAwesome name="shield-heart" size={12} color="#4F46E5" solid />
              <Text style={[styles.statNum, { color: textColor }]}>{stats.srCount}</Text>
              <Text style={[styles.statLabel, { color: subColor }]}>{t('engagement.mods_screen.stat_srmods')}</Text>
            </View>
            <View style={[styles.statDivider, { backgroundColor: isDarkMode ? '#334155' : '#e2e8f0' }]} />
          </>
        )}
        <View style={styles.statItem}>
          <FontAwesome name="shield-halved" size={12} color="#3B82F6" solid />
          <Text style={[styles.statNum, { color: textColor }]}>{stats.modCount}</Text>
          <Text style={[styles.statLabel, { color: subColor }]}>{t('engagement.mods_screen.stat_mods')}</Text>
        </View>
        <View style={[styles.statDivider, { backgroundColor: isDarkMode ? '#334155' : '#e2e8f0' }]} />
        <View style={styles.statItem}>
          <FontAwesome name="shield" size={12} color="#8B5CF6" solid />
          <Text style={[styles.statNum, { color: textColor }]}>{stats.jmodCount}</Text>
          <Text style={[styles.statLabel, { color: subColor }]}>{t('engagement.mods_screen.stat_jmods')}</Text>
        </View>
      </View>

      {loading ? (
        <View style={{ flex: 1 }}><ActivityIndicator size="large" color={config.colors.primary} style={{ marginTop: 40 }} /></View>
      ) : (
        <FlatList
          data={mods}
          keyExtractor={item => item.uid}
          renderItem={renderItem}
          contentContainerStyle={{ padding: 12, paddingBottom: 30 }}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={() => fetchMods(true)}
              tintColor={config.colors.primary}
            />
          }
          ListEmptyComponent={
            <View style={styles.emptyWrap}>
              <Text style={{ fontSize: 40 }}>🛡️</Text>
              <Text style={[styles.emptyTitle, { color: textColor }]}>
                {t('mods.empty', { defaultValue: 'No moderators yet' })}
              </Text>
            </View>
          }
        />
      )}
      <ScreenBottomBanner background={bgColor} />

      {/* Profile BottomDrawer */}
      <ProfileBottomDrawer
        isVisible={isDrawerVisible}
        toggleModal={() => setIsDrawerVisible(false)}
        startChat={handleStartChatFromDrawer}
        selectedUser={drawerUser}
        bannedUsers={[]}
      />
    </View>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 12,
    paddingVertical: 12,
    borderBottomWidth: 1,
  },
  backBtn: { width: 36, height: 36, alignItems: 'center', justifyContent: 'center' },
  headerTitle: { fontSize: 17, fontWeight: '700' },

  statsBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 12,
    paddingHorizontal: 16,
    borderBottomWidth: 1,
    gap: 16,
  },
  statItem: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  statNum: { fontSize: 14, fontWeight: '700' },
  statLabel: { fontSize: 11, fontWeight: '500' },
  statDivider: { width: 1, height: 16 },

  card: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 12,
    borderRadius: 14,
    marginBottom: 8,
    gap: 12,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.06,
    shadowRadius: 3,
    elevation: 1,
  },
  avatarWrap: { position: 'relative' },
  avatar: { width: 44, height: 44, borderRadius: 22 },
  roleDot: {
    position: 'absolute',
    bottom: -2,
    right: -2,
    width: 18,
    height: 18,
    borderRadius: 9,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
    borderColor: '#fff',
  },
  info: { flex: 1, gap: 3 },
  name: { fontSize: 14, fontWeight: '700' },
  metaRow: { flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' },
  rolePill: { paddingHorizontal: 7, paddingVertical: 2, borderRadius: 6 },
  roleText: { fontSize: 10, fontWeight: '700' },
  thanksText: { fontSize: 11, fontWeight: '600' },
  tagChip: { paddingHorizontal: 7, paddingVertical: 2, borderRadius: 6, maxWidth: '100%' },
  tagChipText: { fontSize: 10, fontWeight: '600' },
  selfMonth: { fontSize: 11, fontWeight: '700', marginTop: 1 },

  chatBtn: {
    width: 32,
    height: 32,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(59,130,246,0.08)',
  },
  thankBtn: {
    minWidth: 62,
    height: 32,
    borderRadius: 10,
    paddingHorizontal: 8,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
  },
  thankText: { fontSize: 11, fontWeight: '700' },

  emptyWrap: { alignItems: 'center', justifyContent: 'center', paddingTop: 60, gap: 8 },
  emptyTitle: { fontSize: 16, fontWeight: '700' },
});

export default React.memo(ModsScreen);
