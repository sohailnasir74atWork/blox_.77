import React, { useCallback, useMemo, useState, useEffect, useRef } from 'react';
import {
  FlatList,
  View,
  Text,
  TouchableOpacity,
  RefreshControl,
  Image,
  Alert,
  Keyboard,
  StyleSheet,
  Animated,
} from 'react-native';
import { getStyles } from './../Style';
import { bannerAware, FLOATING_BUTTON_ICON_SIZE, aboveChatInputAndBanner } from '../../Helper/floatingButtonLayout';
import { useBannerHeight } from '../../Ads/bannerHeight';
import ReportPopup from './../ReportPopUp';
import MessageActionDrawer from './MessageActionDrawer';
import { supabaseMessageId } from '../../Supabase/chatBackend';
import { CHAT_REACTIONS_ENABLED } from '../../Supabase/featureFlags';
import { parseMessageText, capMessageText } from '../ChatHelper';
import { useHaptic } from '../../Helper/HepticFeedBack';
import Icon from 'react-native-vector-icons/Ionicons';
import config from '../../Helper/Environment';
import { useTranslation } from 'react-i18next';
import { useGlobalState } from '../../GlobelStats';
import Clipboard from '@react-native-clipboard/clipboard';
import { showSuccessMessage } from '../../Helper/MessageHelper';
import { useLocalState } from '../../LocalGlobelStats';
import { getDeviceLanguage } from '../../../i18n';
import StyledUsernamePreview from '../../SettingScreen/Store/StyledName';
import { outranksUser, isCurrentUserOwner } from '../utils';
import { logModAction } from '../../Helper/modSanction';
import RoleBadges from '../../Design/componenets/RoleBadges';
import { isBotUid } from '../../Helper/chatBot';
import { resolveProfile, seedFromMessage, warmProfileCache, getCachedProfile } from '../../Helper/profileCache';
import { getSafeTextColor, RainbowText, isMultiColorText, getMultiColorPalette } from '../../Helper/contrastHelper';
import FramedAvatar from './FramedAvatar';
import { BirthdayCake } from '../../Birthdays/BirthdayBits';
import { hideTranslateTip } from '../TranslateTip';
import TranslatableText from '../translation/TranslatableText';



const iconMap = {
  camping: require('../../../assets/Icons/camping.png'),
  dinamite: require('../../../assets/Icons/dinamite.png'),
  fire: require('../../../assets/Icons/fire.png'),
  grenade: require('../../../assets/Icons/grenade.png'),
  'handheld-game': require('../../../assets/Icons/handheld-game.png'),
  'paw-print': require('../../../assets/Icons/paw-print.png'),
  play: require('../../../assets/Icons/play.png'),
  'shooting-star': require('../../../assets/Icons/shooting-star.png'),
  smile: require('../../../assets/Icons/smile.png'),
  symbol: require('../../../assets/Icons/symbol.png'),
  'treasure-map': require('../../../assets/Icons/treasure-map.png'),
};


// Messages with this many fruits or more show a picture strip + total first;
// tapping it opens the full list (cleaner chat, 2026-11-27).
const FRUIT_STRIP_MIN = 3;
const FRUIT_STRIP_SHOW = 6;
const fruitIconUrl = (fruit) => {
  const name = String(fruit?.name || fruit?.Name || '').replace(/^\+/, '').replace(/\s+/g, '-');
  return `https://bloxfruitscalc.com/wp-content/uploads/2024/${fruit?.type === 'n' ? '09' : '08'}/${name}_Icon.webp`;
};

const MessagesList = ({
  messages,
  isAtBottom, setIsAtBottom,
  handleLoadMore,
  user,
  isDarkMode,
  onPinMessage,
  onDeleteMessage,
  onReply,
  // isAdmin,
  refreshing,
  flatListRef,
  onRefresh,
  banUser,
  makeadmin,
  removeAdmin,
  unbanUser,
  // isOwner,
  toggleDrawer,
  onDeleteAllMessage,
  chatPath,
  setMessages,
  pendingCount = 0,
  onReaction, // (message, emoji) — toggles the current user's reaction
}) => {
  // Floating buttons clear the real banner height (Ads/bannerHeight.js).
  const bannerHeight = useBannerHeight();
  const styles = getStyles(isDarkMode);
  const [selectedMessage, setSelectedMessage] = useState(null);
  const [showReportPopup, setShowReportPopup] = useState(false);
  const [actionDrawerVisible, setActionDrawerVisible] = useState(false);
  const [highlightedMessageId, setHighlightedMessageId] = useState(null); // 👈 NEW
  // Message ids whose fruit strip was tapped open to the full list.
  const [expandedFruits, setExpandedFruits] = useState(() => new Set());
  const toggleFruits = useCallback((id) => {
    setExpandedFruits((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  }, []);
  const [profileCacheVersion, setProfileCacheVersion] = useState(0);
  const { triggerHapticFeedback } = useHaptic();
  const scrollButtonOpacity = useMemo(() => new Animated.Value(0), []);
  // const [isAtBottom, setIsAtBottom] = useState(true);
  const { t } = useTranslation();
  // const { language, changeLanguage } = useLanguage();
  const { isAdmin, isSeniorMod, isModerator, isBabyMod, api, freeTranslation, proGranted, appdatabase } = useGlobalState()
  // Senior Mod is a separate flag from isModerator — a Sr Mod who was never
  // also flagged as a plain Mod had no pin/delete menu at all.
  const isStaff = isAdmin || isSeniorMod || isModerator
  // JMDs may delete single messages (rank-checked, logged) but not pin or
  // "delete all" (owner decision 2026-10-19). Supabase allows it: the
  // messages trigger treats is_mod_staff() (JMD and up) as staff.
  const canStaffDelete = isStaff || !!isBabyMod

  // Staff message actions. Deleting someone else's message needs the same
  // strict rank as any other moderation (a mod can't remove a message from
  // someone who outranks them), checked against fresh RTDB roles, and is
  // written to the audit log. Delete-all is logged by its owner (Trader.jsx).
  // Kept in a ref so the memoised renderItem always calls the latest version.
  const staffActionsRef = useRef(null);
  const staffCallerRoles = { isAdmin, isSeniorMod, isModerator, isBabyMod, isOwner: isCurrentUserOwner() };
  const mayActOnSender = async (item) => {
    if (!item?.senderId || item.senderId === user?.id) return true;
    const ok = await outranksUser(item.senderId, staffCallerRoles, resolveProfile(item));
    if (!ok) Alert.alert('Not allowed', 'You cannot remove messages from staff at or above your rank.');
    return ok;
  };
  staffActionsRef.current = {
    pin: async (item) => {
      await onPinMessage?.(item);
      logModAction('pin', item?.senderId || null, { messageId: item?.id || null, room: chatPath || null });
    },
    // onDeleteMessage (Trader.confirmDeleteMessage) asks first and writes the
    // message_delete audit row itself once the delete succeeded — logging
    // here too double-counted it, and logged a delete the mod then cancelled.
    remove: async (item) => {
      if (!(await mayActOnSender(item))) return;
      await onDeleteMessage?.(item.id);
    },
    removeAll: async (item) => {
      if (!(await mayActOnSender(item))) return;
      await onDeleteAllMessage?.(item?.senderId);
    },
  };
  const { localState, updateLocalState } = useLocalState();
  const deviceLanguage = useMemo(() => getDeviceLanguage(), []);

  const handleCopy = (message) => {
    Clipboard.setString(message?.text);
    triggerHapticFeedback('impactLight');
    showSuccessMessage(t('chat.message_common.success'), t('chat.message_common.message_copied'));
  };

  const scrollToMessage = useCallback(
    (targetId) => {
      if (!flatListRef?.current || !targetId) return;

      const index = messages.findIndex((m) => m.id === targetId);
      if (index === -1) return;

      try {
        flatListRef.current.scrollToIndex({
          index,
          animated: true,
          viewPosition: 0.5,
        });

        // highlight only the scrolled-to message
        setHighlightedMessageId(targetId);

        setTimeout(() => {
          setHighlightedMessageId((current) =>
            current === targetId ? null : current,
          );
        }, 1500);
      } catch (e) {
        // console.log('scrollToIndex error:', e);
      }
    },
    [flatListRef, messages],
  );





  const fruitColors = useMemo(
    () => ({
      wrapperBg: isDarkMode ? '#0f172a55' : '#e5e7eb55',
      name: isDarkMode ? '#f9fafb' : '#111827',
      valueColor: isDarkMode ? '#e5e7eb' : '#4b5563', // renamed from 'value' to avoid Reanimated false positive on .value
      divider: isDarkMode ? '#ffffff22' : '#00000011',
      totalLabel: isDarkMode ? '#e5e7eb' : '#4b5563',
      totalValue: isDarkMode ? '#f97373' : '#b91c1c',
    }),
    [isDarkMode],
  );

  // console.log(messages)

  // Translation: 🌐 under each bubble / Pro auto-translate (ChatScreen/translation,
  // 2026-11-27); the Translate row left the long-press sheet.

  // Long-press opens the action sheet (reactions, copy, reply, translate,
  // report, staff actions) — same flow as adoptme-jan7.
  const handleLongPress = (item) => {
    if (!user?.id || !item) return;
    triggerHapticFeedback('impactMedium');
    setSelectedMessage(item);
    setActionDrawerVisible(true);
  };

  // Reactions need the message's Supabase uuid (RTDB-fallback rows have none).
  const canReact = (item) => CHAT_REACTIONS_ENABLED && !!onReaction && !!user?.id && !!supabaseMessageId(item);

  // renderMessage is memoised; it reads the latest handlers through this ref.
  const rowActionsRef = useRef(null);
  rowActionsRef.current = { handleLongPress, onReaction, canReact };

  const handleReport = (message) => {
    triggerHapticFeedback('impactLight');
    setSelectedMessage(message);
    setShowReportPopup(true);
  };

  const handleReportSuccess = (reportedMessageId) => {
    triggerHapticFeedback('impactLight');
    setMessages(prevMessages => {
      const updated = prevMessages.map(msg =>
        msg?.id === reportedMessageId
          ? { ...msg, isReportedByUser: true }
          : msg
      );
      return updated;
    });
  };
  const getReplyPreview = (replyTo) => {
    if (!replyTo) return t('chat.message_common.reply_deleted');

    if (replyTo.text && replyTo.text.trim().length > 0) {
      return capMessageText(replyTo.text);
    }

    if (replyTo.gif) {
      return t('chat.message_common.reply_emoji');
    }

    if (replyTo.hasFruits) {
      const count = replyTo.fruitsCount || 0;
      return count > 0
        ? t('chat.message_common.reply_pets_count', { count })
        : t('chat.message_common.reply_pets');
    }

    return t('chat.message_common.reply_deleted');
  };


  const handleProfileClick = (item) => {
    // console.log(item)
    if (isBotUid(item?.senderId)) return; // scheduled-messages bot: no profile
    if (user.id) { toggleDrawer(item); triggerHapticFeedback('impactLight'); }
    else return

  };

  // ✅ Scroll to bottom handler
  const handleScrollToBottom = useCallback(() => {
    if (!flatListRef?.current) return;

    triggerHapticFeedback('impactLight');

    try {
      // Since FlatList is inverted, index 0 is the bottom (newest message)
      flatListRef.current.scrollToIndex({
        index: 0,
        animated: true,
        viewPosition: 0,
      });
      setIsAtBottom(true);
    } catch (error) {
      // Fallback: scroll to offset 0
      flatListRef.current.scrollToOffset({ offset: 0, animated: true });
      setIsAtBottom(true);
    }
  }, [flatListRef, triggerHapticFeedback, setIsAtBottom]);

  // ✅ Warm profile cache for any senders not yet cached (fixes missing
  // avatar/username on cold start when messages are slim).
  useEffect(() => {
    if (!appdatabase || !Array.isArray(messages) || messages.length === 0) return;
    const uidsNeeded = [];
    for (const m of messages) {
      const uid = m?.senderId;
      if (!uid) continue;
      // Skip if message already carries avatar+sender (old format) or cache hit
      if ((m.avatar && m.sender) || getCachedProfile(uid)) continue;
      uidsNeeded.push(uid);
    }
    if (uidsNeeded.length === 0) return;
    let cancelled = false;
    warmProfileCache(appdatabase, uidsNeeded).then(() => {
      if (!cancelled) setProfileCacheVersion(v => v + 1);
    });
    return () => { cancelled = true; };
  }, [messages, appdatabase]);

  // ✅ Animate scroll button visibility
  useEffect(() => {
    Animated.timing(scrollButtonOpacity, {
      toValue: isAtBottom ? 0 : 1,
      duration: 200,
      useNativeDriver: true,
    }).start();
  }, [isAtBottom, scrollButtonOpacity]);
  // ── Render data prep ─────────────────────────────────────────────
  // Pre-compute the deduped item list and a header-flag map keyed by id.
  // Doing this in one pass means: (a) FlatList sees a stable `data`
  // reference when `messages` is unchanged, (b) renderItem can decide
  // whether to draw a date separator without a per-row index lookup
  // into `messages`. The latter is what previously forced renderItem to
  // depend on `messages`, which on every new message tore down and
  // rebuilt every visible row — the dominant ANR source per Play
  // Console (`ReactTextView.<init>` / `ReactClippingViewManager.removeViewAt`).
  const { dataItems, dateHeaderById } = useMemo(() => {
    if (!Array.isArray(messages) || messages.length === 0) {
      return { dataItems: [], dateHeaderById: {} };
    }
    const items = [];
    const seen = new Set();
    for (const m of messages) {
      if (!m?.id || seen.has(m.id)) continue;
      seen.add(m.id);
      items.push(m);
    }
    const headers = {};
    for (let i = 0; i < items.length; i++) {
      const cur = items[i];
      const prev = items[i + 1]; // inverted list — older messages at higher index
      const curDate = new Date(cur.timestamp).toDateString();
      const prevDate = prev ? new Date(prev.timestamp).toDateString() : null;
      if (curDate !== prevDate) headers[cur.id] = curDate;
    }
    return { dataItems: items, dateHeaderById: headers };
  }, [messages]);

  const renderMessage = useCallback(({ item }) => {
    const dateHeader = dateHeaderById[item.id];
    const shouldShowDateHeader = !!dateHeader;
    const currentDate = dateHeader || '';

    const fruits = Array.isArray(item.fruits) ? item.fruits : [];
    // console.log( item.fruits)

    const hasFruits = fruits.length > 0;
    const totalFruitValue = hasFruits
      ? fruits.reduce((sum, f) => sum + (Number(f.value) || 0), 0)
      : 0;

    // ✅ Resolve profile: message fields → cache → defaults (backwards compatible)
    const profile = resolveProfile(item);
    seedFromMessage(item); // Free cache population from old-format messages


    // ✅ Trophy badge (recent win within 24 hours)
    const hasRecentWin = profile.hasRecentGameWin;

    // console.log(user.id)

    return (
      <View>
        {/* Display the date header if it's a new day */}
        {shouldShowDateHeader && (
          <View>
            <Text style={styles.dateSeparator}>{currentDate}</Text>
          </View>
        )}

        {/* Render the message */}
        {!item.isReportedByUser && <View
          style={[
            item.senderId === user?.id ? styles.mymessageBubble : styles.othermessageBubble,
            (item.senderId === user?.id || item.isAdmin) ? styles.myMessage : styles.otherMessage, item.isReportedByUser && styles.reportedMessage,
            item.id === highlightedMessageId && styles.highlightedMessage, // 👈 NEW
          ]}
        >
          <View
            style={[
              styles.senderName,
            ]}
          >

            <TouchableOpacity onPress={() => handleProfileClick(item)}>
              <FramedAvatar
                avatarUri={profile.avatar || 'https://bloxfruitscalc.com/wp-content/uploads/2025/display-pic.png'}
                frame={profile.profileFrame}
                isDarkMode={isDarkMode}
                avatarSize={28}
              />
            </TouchableOpacity>

          </View>

          <View style={styles.messageTextBox}>
            {item.replyTo && (
              <TouchableOpacity
                style={styles.replyContainer}
                activeOpacity={0.7}
                onPress={() => scrollToMessage(item.replyTo.id)}
              >
                <Text style={styles.replyText} numberOfLines={2}>
                  {t('chat.replying_to')} {'\n'}
                  {getReplyPreview(item.replyTo)}
                </Text>
              </TouchableOpacity>
            )}



            <TouchableOpacity
              activeOpacity={0.85}
              delayLongPress={300}
              onLongPress={() => rowActionsRef.current?.handleLongPress(item)}
            >
                <View style={[
                  item.senderId === user?.id ? styles.myMessageText : styles.otherMessageText,
                  isAdmin && item.strikeCount === 1 ? { backgroundColor: 'pink' }
                    : isAdmin && item.strikeCount >= 2 ? { backgroundColor: 'red' }
                    : profile.chatBubbleBg
                      ? { backgroundColor: isDarkMode ? profile.chatBubbleBg.darkColor : profile.chatBubbleBg.color }
                      : null,
                ]}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap' }}>
                    {item?.style ? (
                      <StyledUsernamePreview
                        text={profile.displayName || item.sender || t('chat.anonymous')}
                        variant={item.style.variant}
                        options={item.style}
                        fontSize={14}
                        lineHeight={18}
                        marginVertical={0}
                      />
                    ) : (
                      <Text style={[
                        styles.userName,
                      ]}>{profile.displayName || item.sender || t('chat.anonymous')}</Text>
                    )}
                    <BirthdayCake uid={item.senderId} />
                    {(profile.isPro || item?.isPro) && (
                      <Image resizeMethod="resize"
                        source={require('../../../assets/pro.png')}
                        style={styles.icon}
                      />
                    )}
                    {item?.proGranted && (
                      <Image resizeMethod="resize"
                        source={require('../../../assets/progranted.png')}
                        style={{ width: 16, height: 16, marginLeft: 2 }}
                      />
                    )}
                    {/* Badge icons capped at 2 + "+N" so a name keeps one line (cleaner chat 2026-11-27). */}
                    {Array.isArray(item.icons) && item.icons.slice(0, 2).map(iconKey => (
                      <Image resizeMethod="resize"
                        key={iconKey}
                        source={iconMap[iconKey]}
                        style={{ width: 16, height: 16, marginLeft: 2, resizeMode: 'contain' }}
                      />
                    ))}
                    {Array.isArray(item.icons) && item.icons.length > 2 && (
                      <Text style={[rowStyles.moreBadges, { color: isDarkMode ? '#94a3b8' : '#64748b' }]}>+{item.icons.length - 2}</Text>
                    )}
                    {(profile.robloxUsernameVerified || item?.robloxUsernameVerified) && (
                      <Image resizeMethod="resize"
                        source={require('../../../assets/verification.png')}
                        style={styles.icon}
                      />
                    )}
                    {hasRecentWin && (
                      <Image resizeMethod="resize"
                        source={require('../../../assets/trophy.webp')}
                        style={{ width: 10, height: 10, marginLeft: 4 }}
                      />
                    )}
                    <Text>{''}</Text>
                    <RoleBadges userItem={item} cacheVersion={profileCacheVersion} compact size={13} />

                    {/* Android / iOS badge: Admins and Senior Mods only */}
                    {(isAdmin || isSeniorMod) && item.OS && (
                      <View
                        style={[
                          styles.platformBadge,
                        ]}
                      >
                        <Icon
                          name={item.OS === 'ios' ? 'logo-apple' : 'logo-android'}
                          size={14}
                          color={item.OS === 'ios' ? '#007AFF' : '#34C759'}
                        />
                      </View>
                    )}
                    {/* Time on the name line (cleaner chat 2026-11-27; was a column beside the bubble). */}
                    <Text style={[rowStyles.inlineTime, { color: item.senderId === user?.id ? (isDarkMode ? '#ffffffaa' : '#00000066') : (isDarkMode ? '#ffffff77' : '#00000055') }]}>
                      {item.timestamp ? new Date(item.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : ''}
                    </Text>

                  </View>



                  {/* {'\n'} */}

                  {item.gif && <View><Image resizeMethod="resize" src={item.gif} style={{ height: 88, width: 88, resizeMode: 'contain' }} /></View>}
                  {item?.text && (
                    // 🌐 flip / Pro auto-translate in place (ChatScreen/translation).
                    <TranslatableText source="community_chat" inlineGlobe
                      text={item.text}
                      isMine={item.senderId === user?.id}
                      isDarkMode={isDarkMode}
                      renderText={(str) => (isMultiColorText(profile.chatTextColor)
                        ? <RainbowText
                            colors={getMultiColorPalette(profile.chatTextColor)}
                            style={[item.senderId === user?.id ? styles.myMessageTextOnly : styles.otherMessageTextOnly]}
                          >{parseMessageText(str)}</RainbowText>
                        : <Text style={[
                            item.senderId === user?.id ? styles.myMessageTextOnly : styles.otherMessageTextOnly,
                            profile.chatTextColor
                              ? { color: getSafeTextColor(profile.chatTextColor, profile.chatBubbleBg ? (isDarkMode ? profile.chatBubbleBg.darkColor : profile.chatBubbleBg.color) : null) }
                              : null,
                          ]}>{parseMessageText(str)}</Text>)}
                    />
                  )}

                  {/* ✅ Fruits: 3+ show as a picture strip + total first; tap for the
                      full list (cleaner chat 2026-11-27, as Adopt Me). */}
                  {hasFruits && fruits.length >= FRUIT_STRIP_MIN && !expandedFruits.has(item.id) ? (
                    <TouchableOpacity
                      activeOpacity={0.8}
                      onPress={() => toggleFruits(item.id)}
                      onLongPress={() => rowActionsRef.current?.handleLongPress(item)}
                      style={[fruitStyles.strip, { backgroundColor: fruitColors.wrapperBg }]}
                    >
                      {fruits.slice(0, FRUIT_STRIP_SHOW).map((fruit, index) => (
                        <Image resizeMethod="resize" key={`${fruit.id || fruit.name}-${index}`} source={{ uri: fruitIconUrl(fruit) }} style={fruitStyles.stripImage} />
                      ))}
                      {fruits.length > FRUIT_STRIP_SHOW && (
                        <Text style={[fruitStyles.stripMore, { color: fruitColors.totalLabel }]}>+{fruits.length - FRUIT_STRIP_SHOW}</Text>
                      )}
                      <View style={fruitStyles.stripTotal}>
                        <Text style={[fruitStyles.totalValue, { color: fruitColors.totalValue }]}>{totalFruitValue.toLocaleString()}</Text>
                        <Icon name="chevron-down" size={14} color={fruitColors.totalLabel} />
                      </View>
                    </TouchableOpacity>
                  ) : hasFruits && (
                    <View
                      style={[
                        fruitStyles.fruitsWrapper,
                        { backgroundColor: fruitColors.wrapperBg },
                      ]}
                    >
                      {fruits.map((fruit, index) => {
                        const formatName = (name) => name.replace(/^\+/, '').replace(/\s+/g, '-');

                        return (
                          <View
                            key={`${fruit.id || fruit.name}-${index}`}
                            style={fruitStyles.fruitCard}
                          >
                            <Image resizeMethod="resize"
                              source={{ uri: `https://bloxfruitscalc.com/wp-content/uploads/2024/${fruit.type === 'n' ? '09' : '08'}/${formatName(fruit.name)}_Icon.webp` }}
                              style={fruitStyles.fruitImage}
                            />

                            <View style={fruitStyles.fruitInfo}>
                              <Text
                                style={[
                                  fruitStyles.fruitName,
                                  { color: fruitColors.name },
                                ]}
                                numberOfLines={1}
                              >
                                {`${fruit.name || fruit.Name} ${fruit.type === 'n' ? '' : '(P)'} `}
                              </Text>

                              <Text
                                style={[
                                  fruitStyles.fruitValue,
                                  { color: fruitColors.valueColor },
                                ]}
                              >
                                {t('chat.message_common.fruit_value', { value: Number(fruit.value || 0).toLocaleString() })}
                              </Text>
                            </View>
                          </View>
                        );
                      })}

                      {/* ✅ Total row – only if more than one fruit */}
                      {fruits.length > 1 && (
                        <View
                          style={[
                            fruitStyles.totalRow,
                            { borderTopColor: fruitColors.divider },
                          ]}
                        >
                          <Text
                            style={[
                              fruitStyles.totalLabel,
                              { color: fruitColors.totalLabel },
                            ]}
                          >
                            {t('chat.message_common.total')}
                          </Text>
                          <Text
                            style={[
                              fruitStyles.totalValue,
                              { color: fruitColors.totalValue },
                            ]}
                          >
                            {totalFruitValue.toLocaleString()}
                          </Text>
                        </View>
                      )}
                    </View>
                  )}

                </View>
            </TouchableOpacity>

            {/* Reaction pills — tap one to add/remove the same reaction */}
            {item.reactions && Object.keys(item.reactions).length > 0 && (() => {
              const counts = {};
              Object.values(item.reactions).forEach((emoji) => { counts[emoji] = (counts[emoji] || 0) + 1; });
              const mine = item.reactions[user?.id] || null;
              const interactive = rowActionsRef.current?.canReact(item);
              return (
                <View style={reactionStyles.row}>
                  {Object.entries(counts).sort((a, b) => b[1] - a[1]).map(([emoji, count]) => (
                    <TouchableOpacity
                      key={emoji}
                      disabled={!interactive}
                      onPress={() => rowActionsRef.current?.onReaction?.(item, emoji)}
                      style={[
                        reactionStyles.pill,
                        { backgroundColor: isDarkMode ? '#1e293b' : '#f1f5f9', borderColor: isDarkMode ? '#334155' : '#e2e8f0' },
                        mine === emoji && { backgroundColor: isDarkMode ? '#1e3a5f' : '#dbeafe', borderColor: isDarkMode ? '#3b82f6' : '#60a5fa' },
                      ]}
                    >
                      <Text style={reactionStyles.emoji}>{emoji}</Text>
                      <Text style={[
                        reactionStyles.count,
                        { color: mine === emoji ? (isDarkMode ? '#93c5fd' : '#2563eb') : (isDarkMode ? '#94a3b8' : '#64748b') },
                      ]}>{count}</Text>
                    </TouchableOpacity>
                  ))}
                </View>
              );
            })()}

            {/* {(item.reportCount > 0 || item.isReportedByUser) && (
              <Text style={styles.reportIcon}>Reported</Text>
            )} */}


          </View>






        </View>}

      </View>
    );
  }, [dateHeaderById, highlightedMessageId, user?.id, profileCacheVersion, isDarkMode, t, isAdmin, isSeniorMod, expandedFruits, toggleFruits]);

  return (
    <>
      <FlatList
        data={dataItems}
        keyExtractor={(item) => item.id}
        renderItem={renderMessage}
        contentContainerStyle={styles.chatList}
        inverted
        removeClippedSubviews={false}
        extraData={`${highlightedMessageId}-${profileCacheVersion}-${isDarkMode}-${expandedFruits.size}`}
        ref={flatListRef}
        scrollEventThrottle={16}
        onScroll={({ nativeEvent }) => {
          const { contentOffset } = nativeEvent;
          const atBottom = contentOffset.y <= 60;
          // console.log("✅ isAtBottom (detected):", atBottom);
          setIsAtBottom(atBottom);
        }}
        onEndReachedThreshold={0.1}
        onEndReached={handleLoadMore}
        initialNumToRender={15} // Render 15 messages initially to reduce text view overload
        maxToRenderPerBatch={8} // Smaller batches to reduce per-frame view creation pressure
        windowSize={5} // Adjust the window size for rendering nearby items
        updateCellsBatchingPeriod={100} // Spread rendering across more frames
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={onRefresh}
            tintColor={isDarkMode ? '#FFF' : '#000'}
          />
        }
        // onScroll={() => Keyboard.dismiss()}
        onTouchStart={() => Keyboard.dismiss()}
        keyboardShouldPersistTaps="handled" // Ensures taps o
      />
      {/* ✅ Scroll to Bottom Button */}
      {!isAtBottom && (
        <Animated.View
          style={[
            styles.scrollToBottomButton,
            // hasComposer: group chat has a message input bar beneath this,
            // which Trades and the Feed do not.
            { bottom: bannerAware(aboveChatInputAndBanner(bannerHeight), !!localState?.isPro, bannerHeight) },
            {
              opacity: scrollButtonOpacity,
              transform: [
                {
                  scale: scrollButtonOpacity.interpolate({
                    inputRange: [0, 1],
                    outputRange: [0.8, 1],
                  }),
                },
              ],
            },
          ]}
        >
          <TouchableOpacity
            onPress={handleScrollToBottom}
            activeOpacity={0.8}
            style={styles.scrollToBottomTouchable}
          >
            <Icon
              name="chevron-down-circle"
              size={48}
              color={config.colors.primary}
            />
            {pendingCount > 0 && (
              <View style={pendingBadgeStyles.badge} pointerEvents="none">
                <Text style={pendingBadgeStyles.text} numberOfLines={1}>
                  {pendingCount > 99 ? '99+' : pendingCount}
                </Text>
              </View>
            )}
          </TouchableOpacity>
        </Animated.View>
      )}
      <ReportPopup
        visible={showReportPopup}
        message={selectedMessage}
        chatPath={chatPath}
        onClose={(success) => {
          if (success) {
            handleReportSuccess(selectedMessage.id);
          }
          setSelectedMessage(null);
          setShowReportPopup(false);
        }}
      />
      <MessageActionDrawer
        visible={actionDrawerVisible}
        message={selectedMessage}
        onClose={() => {
          setActionDrawerVisible(false);
          // Report re-selects the message itself when it opens its popup.
          if (!showReportPopup) setSelectedMessage(null);
        }}
        onReaction={selectedMessage && canReact(selectedMessage) ? onReaction : null}
        onCopy={handleCopy}
        onReply={onReply ? (msg) => onReply(msg) : null}
        onReport={handleReport}
        // Staff go through staffActionsRef (rank check + audit log); a
        // regular user can only ever reach onDelete for their own message.
        onDelete={canStaffDelete
          ? (msg) => staffActionsRef.current?.remove(msg)
          : (onDeleteMessage ? (msg) => onDeleteMessage(msg.id) : null)}
        onDeleteAll={isStaff && onDeleteAllMessage ? (msg) => staffActionsRef.current?.removeAll(msg) : null}
        onPinMessage={isStaff && onPinMessage ? (msg) => staffActionsRef.current?.pin(msg) : null}
        isStaff={canStaffDelete}
        userId={user?.id}
        isDarkMode={isDarkMode}
      />
    </>
  );
};
const reactionStyles = StyleSheet.create({
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: 4, marginTop: 3, marginLeft: 4 },
  pill: { flexDirection: 'row', alignItems: 'center', gap: 3, paddingHorizontal: 6, paddingVertical: 2, borderRadius: 999, borderWidth: 1 },
  emoji: { fontSize: 12 },
  count: { fontSize: 10, fontWeight: '600' },
});
const pendingBadgeStyles = StyleSheet.create({
  badge: {
    position: 'absolute',
    top: -2,
    right: -2,
    minWidth: 20,
    height: 20,
    borderRadius: 10,
    paddingHorizontal: 5,
    backgroundColor: '#EF4444',
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 2,
    borderColor: '#fff',
  },
  text: {
    color: '#fff',
    fontSize: 10,
    fontWeight: '700',
  },
});

const rowStyles = StyleSheet.create({
  // Same 9 pt-ish as the old side timestamp; pushed to the end of the name row.
  inlineTime: { fontSize: 11, marginLeft: 'auto', paddingLeft: 8 }, // was 9
  moreBadges: { fontSize: 10, fontWeight: '800', marginLeft: 2 },
});

export const fruitStyles = StyleSheet.create({
  // Fruit picture strip (cleaner chat 2026-11-27).
  strip: { flexDirection: 'row', alignItems: 'center', gap: 4, borderRadius: 10, paddingVertical: 5, paddingHorizontal: 6, marginTop: 4 },
  stripImage: { width: 24, height: 24, borderRadius: 5, backgroundColor: '#0001' },
  stripMore: { fontSize: 11, fontWeight: '800', paddingHorizontal: 2 },
  stripTotal: { marginLeft: 'auto', flexDirection: 'row', alignItems: 'center', gap: 2, paddingLeft: 6 },
  fruitsWrapper: {
    marginTop: 1,
    // gap: 1,
    backgroundColor: '#1E293B15', // subtle blue-ish bg
    padding: 4,
    borderRadius: 8,

  },
  fruitCard: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'flex-start',

    flex: 1,

  },
  fruitImage: {
    width: 20,
    height: 20,
    borderRadius: 2,
    marginRight: 2,
    backgroundColor: '#0002',
  },
  fruitInfo: {
    // flex: 1,
    flexDirection: 'row',
    justifyContent: 'flex-start',
    // backgroundColor:'red',
    alignItems: 'center'
  },
  fruitName: {
    fontSize: 12,
    fontWeight: '500',
    // color: '#fff',
  },
  fruitValue: {
    fontSize: 11,
    // color: '#e5e5e5',
    marginTop: 2,
  },
  badgeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
    // marginTop: 4,
  },
  badge: {
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 8,
    // minWidth: 16,
    // justifyContent: 'center',
    alignItems: 'center',
  },
  badgeText: {
    fontSize: 10, // was 9
    fontWeight: '600',
    color: '#fff',
  },
  badgeDefault: {
    backgroundColor: '#FF6666', // D
  },
  badgeNeon: {
    backgroundColor: '#2ecc71', // N
  },
  badgeMega: {
    backgroundColor: '#9b59b6', // M
  },
  badgeFly: {
    backgroundColor: '#3498db', // F
  },
  badgeRide: {
    backgroundColor: '#e74c3c', // R
  },
  totalRow: {
    flexDirection: 'row',
    // justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 4,
    paddingTop: 4,
    borderTopWidth: 1,
    borderTopColor: '#ffffff22',
  },
  totalLabel: {
    fontSize: 11,
    fontWeight: '600',
    color: '#888',
  },
  totalValue: {
    fontSize: 11,
    fontWeight: '700',
    color: '#FF6666',
  },
});
export default MessagesList;