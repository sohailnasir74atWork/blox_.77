import React, { useEffect, useMemo, useState, useCallback } from 'react';
import { View, Text, Image, StyleSheet, TouchableOpacity, Alert } from 'react-native';
import Icon from 'react-native-vector-icons/Ionicons';
import config from '../../Helper/Environment';
import AutoTranslateToggle from '../translation/AutoTranslateToggle';
import { useLocalState } from '../../LocalGlobelStats';
import { useTranslation } from 'react-i18next';
import { useOnlineStatus } from '../utils';
import { showSuccessMessage } from '../../Helper/MessageHelper';
import Clipboard from '@react-native-clipboard/clipboard';
import { useHaptic } from '../../Helper/HepticFeedBack';
import { useGlobalState } from '../../GlobelStats';
import { ref, get, set, remove } from '@react-native-firebase/database';
import { softDeleteAllInChat as sbSoftDeleteAllInChat } from '../../Supabase/privateMessagesBackend';
import { getThemeColors } from '../../Helper/themeColors';
import FramedAvatar from '../GroupChat/FramedAvatar';
import { getActiveCosmetics } from '../../Engagement/shopUtils';
import RoleBadges from '../../Design/componenets/RoleBadges';
import { getCachedProfile, warmProfileCache } from '../../Helper/profileCache';
import { getRoblox, getRoles, getCosmetics } from '../../Supabase/userBackend';
import { SUPABASE_USERS_ENABLED } from '../../Supabase/featureFlags';

// Partner roles / Pro / Roblox link and active cosmetics, per uid, for this
// app session. These change rarely; 10 minutes keeps a change visible within
// one sitting. Reopening a DM no longer re-reads them in front of the message
// load. (Ported from adoptme-jan7.)
const HEADER_CACHE_TTL_MS = 10 * 60 * 1000;
const headerUserCache = new Map(); // uid -> { data, at }
const headerCosmeticsCache = new Map(); // uid -> { data, at }
const freshHit = (cache, uid) => {
  const hit = cache.get(uid);
  return hit && Date.now() - hit.at < HEADER_CACHE_TTL_MS ? hit : null;
};

const PrivateChatHeader = React.memo(({ selectedUser, selectedTheme, bannedUsers, isDrawerVisible, setIsDrawerVisible }) => {
  const { updateLocalState } = useLocalState();
  const { t } = useTranslation();
  const { triggerHapticFeedback } = useHaptic();
  const { appdatabase, user, theme, isAdmin: globalIsAdmin } = useGlobalState();
  const isDarkMode = theme === 'dark';
  const c = getThemeColors(isDarkMode);

  const selectedUserId = selectedUser?.senderId || selectedUser?.id || null;

  // State for fetched user data
  const [userData, setUserData] = useState(null);
  // Bumped when this user's profile lands in the profile cache (role badges).
  const [profileVersion, setProfileVersion] = useState(0);
  const [activeCosmetics, setActiveCosmetics] = useState(null);

  // Memoize copyToClipboard
  const copyToClipboard = useCallback((code) => {
    if (!code || typeof code !== 'string') return;
    triggerHapticFeedback('impactLight');
    Clipboard.setString(code);
    showSuccessMessage(t("value.copy"), t("chat.copied_to_clipboard"));
  }, [triggerHapticFeedback, t]);

  // Fetch user data from Firebase if roblox data is missing
  useEffect(() => {
    if (!selectedUserId || !appdatabase) return;

    // Only fetch if robloxUsername is not already in selectedUser
    if (selectedUser?.robloxUsername || selectedUser?.robloxUserId) {
      setUserData(null);
      // Role badges come only from server data, not from selectedUser: make
      // sure this profile is cached (cache-first, usually no request).
      const cached = getCachedProfile(selectedUserId);
      if (cached && !cached._seeded) return undefined;
      let alive = true;
      warmProfileCache(appdatabase, [selectedUserId])
        .then(() => { if (alive) setProfileVersion((v) => v + 1); })
        .catch(() => {});
      return () => { alive = false; };
    }

    let isMounted = true;

    const cachedUser = freshHit(headerUserCache, selectedUserId);
    const cachedCosmetics = freshHit(headerCosmeticsCache, selectedUserId);
    if (cachedUser) setUserData(cachedUser.data);
    if (cachedCosmetics) setActiveCosmetics(cachedCosmetics.data);
    if (cachedUser && cachedCosmetics) {
      return () => { isMounted = false; };
    }

    const fetchUserData = async () => {
      if (cachedUser) return;
      try {
        // Try Supabase first for the migrated fields (roblox, roles, isPro).
        // lastGameWinAt + profileFrame still live on RTDB this phase.
        if (SUPABASE_USERS_ENABLED) {
          const [roblox, roles, cosmetics, lastGameWinAtSnap, profileFrameSnap] = await Promise.all([
            getRoblox(selectedUserId),
            getRoles(selectedUserId),
            getCosmetics(selectedUserId),
            get(ref(appdatabase, `users/${selectedUserId}/lastGameWinAt`)).catch(() => null),
            get(ref(appdatabase, `users/${selectedUserId}/profileFrame`)).catch(() => null),
          ]);

          // Need at least one of the migrated lookups to consider this a hit.
          // If all three are null (user not yet mirrored), fall through to RTDB.
          if (roblox || roles || cosmetics) {
            if (!isMounted) return;
            setAndCacheUserData({
              robloxUsername: roblox?.robloxUsername ?? null,
              robloxUserId: roblox?.robloxUserId ?? null,
              robloxUsernameVerified: !!roblox?.robloxUsernameVerified,
              isPro: !!cosmetics?.isPro,
              lastGameWinAt: lastGameWinAtSnap?.exists() ? lastGameWinAtSnap.val() : null,
              isAdmin: !!roles?.isAdmin,
              isSeniorMod: !!roles?.isSeniorMod,
              isModerator: !!roles?.isModerator,
              isTrusted: !!roles?.isTrusted,
              isGrinder: !!roles?.isGrinder,
              isRaider: !!roles?.isRaider,
              isHelper: !!roles?.isHelper,
              customTitle: roles?.customTitle ?? null,
              profileFrame: profileFrameSnap?.exists() ? profileFrameSnap.val() : null,
            });
            return;
          }
        }

        // Fallback: original 12-field RTDB fan-out.
        const [robloxUsernameSnap, robloxUserIdSnap, robloxUsernameVerifiedSnap,
          isProSnap, lastGameWinAtSnap, isAdminSnap, isSeniorModSnap, isModeratorSnap, isTrustedSnap, isGrinderSnap, isRaiderSnap, profileFrameSnap,
          isHelperSnap, customTitleSnap] = await Promise.all([
            get(ref(appdatabase, `users/${selectedUserId}/robloxUsername`)).catch(() => null),
            get(ref(appdatabase, `users/${selectedUserId}/robloxUserId`)).catch(() => null),
            get(ref(appdatabase, `users/${selectedUserId}/robloxUsernameVerified`)).catch(() => null),
            get(ref(appdatabase, `users/${selectedUserId}/isPro`)).catch(() => null),
            get(ref(appdatabase, `users/${selectedUserId}/lastGameWinAt`)).catch(() => null),
            get(ref(appdatabase, `users/${selectedUserId}/isAdmin`)).catch(() => null),
            get(ref(appdatabase, `users/${selectedUserId}/isSeniorMod`)).catch(() => null),
            get(ref(appdatabase, `users/${selectedUserId}/isModerator`)).catch(() => null),
            get(ref(appdatabase, `users/${selectedUserId}/isTrusted`)).catch(() => null),
            get(ref(appdatabase, `users/${selectedUserId}/isGrinder`)).catch(() => null),
            get(ref(appdatabase, `users/${selectedUserId}/isRaider`)).catch(() => null),
            get(ref(appdatabase, `users/${selectedUserId}/profileFrame`)).catch(() => null),
            get(ref(appdatabase, `users/${selectedUserId}/isHelper`)).catch(() => null),
            get(ref(appdatabase, `users/${selectedUserId}/customTitle`)).catch(() => null),
          ]);

        if (!isMounted) return;

        setAndCacheUserData({
          robloxUsername: robloxUsernameSnap?.exists() ? robloxUsernameSnap.val() : null,
          robloxUserId: robloxUserIdSnap?.exists() ? robloxUserIdSnap.val() : null,
          robloxUsernameVerified: robloxUsernameVerifiedSnap?.exists() ? robloxUsernameVerifiedSnap.val() : false,
          isPro: isProSnap?.exists() ? isProSnap.val() : false,
          lastGameWinAt: lastGameWinAtSnap?.exists() ? lastGameWinAtSnap.val() : null,
          isAdmin: isAdminSnap?.exists() ? isAdminSnap.val() : false,
          isSeniorMod: !!(isSeniorModSnap?.exists() && isSeniorModSnap.val()),
          isModerator: isModeratorSnap?.exists() ? isModeratorSnap.val() : false,
          isTrusted: isTrustedSnap?.exists() ? isTrustedSnap.val() : false,
          isGrinder: isGrinderSnap?.exists() ? isGrinderSnap.val() : false,
          isRaider: isRaiderSnap?.exists() ? isRaiderSnap.val() : false,
          isHelper: !!(isHelperSnap?.exists() && isHelperSnap.val()),
          customTitle: customTitleSnap?.exists() && typeof customTitleSnap.val() === 'string' ? customTitleSnap.val() : null,
          profileFrame: profileFrameSnap?.exists() ? profileFrameSnap.val() : null,
        });
      } catch (error) {
        console.error('Error fetching user data in PrivateChatHeader:', error);
        if (isMounted) setUserData(null);
      }
    };

    // Defined before the call below (const in the effect body).
    function setAndCacheUserData(data) {
      headerUserCache.set(selectedUserId, { data, at: Date.now() });
      if (!isMounted) return; // a reply for a player we already left
      setUserData(data);
    }

    fetchUserData();

    // Fetch active cosmetics (full frame object with borderColors etc.)
    const fetchCosmetics = async () => {
      if (cachedCosmetics) return;
      try {
        const cosmetics = await getActiveCosmetics(appdatabase, selectedUserId);
        headerCosmeticsCache.set(selectedUserId, { data: cosmetics, at: Date.now() });
        if (isMounted) setActiveCosmetics(cosmetics);
      } catch { /* graceful fallback */ }
    };
    fetchCosmetics();

    return () => {
      isMounted = false;
    };
  }, [selectedUser?.senderId, selectedUser?.id, selectedUser?.robloxUsername, selectedUser?.robloxUserId, appdatabase]);

  // Merge selectedUser with fetched userData
  const mergedUser = useMemo(() => {
    if (!userData) return selectedUser;
    return {
      ...selectedUser,
      robloxUsername: selectedUser?.robloxUsername || userData.robloxUsername,
      robloxUserId: selectedUser?.robloxUserId || userData.robloxUserId,
      robloxUsernameVerified: selectedUser?.robloxUsernameVerified !== undefined
        ? selectedUser.robloxUsernameVerified
        : userData.robloxUsernameVerified,
      isPro: selectedUser?.isPro !== undefined ? selectedUser.isPro : userData.isPro,
      lastGameWinAt: selectedUser?.lastGameWinAt !== undefined
        ? selectedUser.lastGameWinAt
        : userData.lastGameWinAt,
      isAdmin: selectedUser?.isAdmin !== undefined ? selectedUser.isAdmin : userData.isAdmin,
      isSeniorMod: selectedUser?.isSeniorMod !== undefined ? selectedUser.isSeniorMod : userData.isSeniorMod,
      isModerator: selectedUser?.isModerator !== undefined ? selectedUser.isModerator : userData.isModerator,
      isTrusted: userData.isTrusted ?? selectedUser?.isTrusted ?? false,
      isGrinder: userData.isGrinder ?? selectedUser?.isGrinder ?? false,
      isRaider: userData.isRaider ?? selectedUser?.isRaider ?? false,
      profileFrame: selectedUser?.profileFrame || userData.profileFrame || null,
    };
  }, [selectedUser, userData]);

  // ✅ Resolve from message → profileCache → default (supports slim messages)
  const cachedProfile = getCachedProfile(selectedUserId);

  const avatarUri = useMemo(() =>
    mergedUser?.avatar || cachedProfile?.avatar || 'https://bloxfruitscalc.com/wp-content/uploads/2025/display-pic.png',
    [mergedUser?.avatar, cachedProfile?.avatar]
  );

  const userName = useMemo(() =>
    mergedUser?.sender || cachedProfile?.displayName || t('chat.private_chat_header.user_fallback'),
    [mergedUser?.sender, cachedProfile?.displayName, t]
  );

  const isOnline = useOnlineStatus(selectedUserId);

  const hasRecentWin = useMemo(() =>
    !!mergedUser?.hasRecentGameWin ||
    (typeof mergedUser?.lastGameWinAt === 'number' &&
      Date.now() - mergedUser.lastGameWinAt <= 24 * 60 * 60 * 1000),
    [mergedUser?.hasRecentGameWin, mergedUser?.lastGameWinAt]
  );

  // Check if user is banned
  const isBanned = useMemo(() => {
    if (!selectedUserId) return false;
    const banned = Array.isArray(bannedUsers) ? bannedUsers : [];
    return banned.includes(selectedUserId);
  }, [bannedUsers, selectedUserId]);

  // Memoize handleBanToggle
  const handleBanToggle = useCallback(async () => {
    if (!selectedUserId) return;

    const action = !isBanned ? t('chat.private_chat_header.block') : t('chat.private_chat_header.unblock');
    Alert.alert(
      `${action}`,
      !isBanned ? t('chat.private_chat_header.block_confirm', { name: userName }) : t('chat.private_chat_header.unblock_confirm', { name: userName }),
      [
        { text: t("chat.cancel"), style: 'cancel' },
        {
          text: action,
          style: 'destructive',
          onPress: async () => {
            try {
              const currentBanned = Array.isArray(bannedUsers) ? bannedUsers : [];
              let updatedBannedUsers;

              if (isBanned) {
                updatedBannedUsers = currentBanned.filter(id => id !== selectedUserId);
              } else {
                updatedBannedUsers = [...currentBanned, selectedUserId];
              }

              await updateLocalState('bannedUsers', updatedBannedUsers);

              if (user?.id && appdatabase) {
                const blockedRef = ref(appdatabase, `users/${user.id}/blocked_users/${selectedUserId}`);
                if (isBanned) {
                  await set(blockedRef, null);
                } else {
                  await set(blockedRef, true);
                }
              }
            } catch (error) {
              console.error('Error toggling ban status:', error);
            }
          },
        },
      ]
    );
  }, [isBanned, bannedUsers, selectedUserId, userName, t, updateLocalState, user?.id, appdatabase]);

  // Memoize drawer open handler
  const handleOpenDrawer = useCallback(() => {
    if (setIsDrawerVisible && typeof setIsDrawerVisible === 'function') {
      setIsDrawerVisible(true);
    }
  }, [setIsDrawerVisible]);

  // Admin: delete all messages in this chat
  const chatKey = useMemo(() => {
    if (!user?.id || !selectedUserId) return null;
    return [user.id, selectedUserId].sort().join('_');
  }, [user?.id, selectedUserId]);

  const handleDeleteAllChat = useCallback(() => {
    if (!chatKey || !appdatabase || !globalIsAdmin) return;
    Alert.alert(
      'Delete All Messages',
      'Are you sure you want to delete ALL messages in this chat? This cannot be undone.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete All',
          style: 'destructive',
          onPress: async () => {
            try {
              await sbSoftDeleteAllInChat(chatKey, user?.id ?? null);
              Alert.alert('Done', 'All messages deleted.');
            } catch (e) {
              Alert.alert('Error', 'Failed to delete messages.');
            }
          },
        },
      ]
    );
  }, [chatKey, appdatabase, globalIsAdmin]);

  return (
    <View style={styles.container}>
      {/* Avatar with online indicator */}
      <TouchableOpacity onPress={handleOpenDrawer} activeOpacity={0.7}>
        <FramedAvatar
          avatarUri={avatarUri}
          frame={activeCosmetics?.profileFrame || null}
          isDarkMode={isDarkMode}
          avatarSize={32}
          isOnline={isOnline}
        />
      </TouchableOpacity>

      {/* Name + badges + status */}
      <TouchableOpacity style={styles.infoContainer} onPress={handleOpenDrawer} activeOpacity={0.7}>
        {/* Top row: name + inline icons */}
        <View style={styles.nameRow}>
          <Text style={[styles.userName, { color: c.text }]} numberOfLines={1}>
            {userName}
          </Text>
          {/* Pro first and the authority chip last, as Adopt Me's badge rail */}
          {(mergedUser?.isPro || cachedProfile?.isPro) && (
            <Image resizeMethod="resize" source={require('../../../assets/pro.png')} style={styles.inlineIcon} />
          )}
          {(mergedUser?.robloxUsernameVerified || cachedProfile?.robloxUsernameVerified) && (
            <Image resizeMethod="resize" source={require('../../../assets/verification.png')} style={styles.inlineIcon} />
          )}
          {hasRecentWin && (
            <Image resizeMethod="resize" source={require('../../../assets/trophy.webp')} style={styles.inlineIcon} />
          )}
          {/* Roles only from the fetched userData or the cache, never selectedUser */}
          <RoleBadges userItem={mergedUser} serverRoles={userData} cacheVersion={profileVersion} compact size={13} />

          <TouchableOpacity
            onPress={() => copyToClipboard(userName)}
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
            style={styles.copyBtn}
          >
            <Icon name="copy-outline" size={13} color={c.textSecondary} />
          </TouchableOpacity>
        </View>

        {/* Bottom row: status + role badges */}
        <View style={styles.metaRow}>
          <Text style={[styles.statusText, { color: isOnline ? '#22c55e' : c.textMuted }]}>
            {isOnline ? t('chat.private_chat_header.online') : t('chat.private_chat_header.offline')}
          </Text>
        </View>
      </TouchableOpacity>

      {/* Admin: Delete All Chat button */}
      {globalIsAdmin && (
        <TouchableOpacity
          onPress={handleDeleteAllChat}
          activeOpacity={0.6}
          style={[styles.actionBtn, { backgroundColor: 'rgba(239,68,68,0.08)' }]}
          hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
        >
          <Icon name="trash-outline" size={18} color="#ef4444" />
        </TouchableOpacity>
      )}

      {/* 🌐 Auto-translate: Pro switch, free sees the Pro offer (2026-11-27). */}
      <AutoTranslateToggle size={20} color={config.colors.primary} style={[styles.actionBtn, { padding: 0 }]} />

      {/* Block/Unblock button */}
      <TouchableOpacity
        onPress={handleBanToggle}
        activeOpacity={0.6}
        style={[
          styles.actionBtn,
          { backgroundColor: isBanned ? 'rgba(34,197,94,0.1)' : 'rgba(239,68,68,0.08)' },
        ]}
        hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
      >
        <Icon
          name={isBanned ? 'shield-checkmark-outline' : 'ban-outline'}
          size={18}
          color={isBanned ? '#22c55e' : '#ef4444'}
        />
      </TouchableOpacity>
    </View>
  );
});

const styles = StyleSheet.create({
  container: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 2,
    gap: 8,
  },
  infoContainer: {
    flex: 1,
    justifyContent: 'center',
    gap: 1,
  },
  nameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
  },
  userName: {
    fontSize: 15,
    fontWeight: '700',
    flexShrink: 1,
    letterSpacing: -0.2,
  },
  inlineIcon: {
    width: 13,
    height: 13,
  },
  copyBtn: {
    padding: 2,
    marginLeft: 1,
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    flexWrap: 'wrap',
  },
  statusText: {
    fontSize: 11,
    fontWeight: '500',
  },
  actionBtn: {
    width: 28,
    height: 28,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
});

export default PrivateChatHeader;
