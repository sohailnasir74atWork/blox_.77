/**
 * Emoji reactions in private chats (player suggestion, 2026-12-20).
 *
 * Same five emojis as group chat (❤️🔥😍💀🎯), one per player per message,
 * tap the same one again to remove it. Shared by all three apps; only where
 * the reactions are stored differs (see each app's PrivateChat.jsx).
 *
 *   DmReactionMenuRow — the emoji row at the top of the long-press menu
 *                       (react-native-popup-menu MenuOptions child).
 *   DmReactionBadges  — "❤️ 1  🔥 2" under a bubble; tapping one toggles yours.
 *   withReaction      — pure helper: the reactions map after a tap.
 */
import React from 'react';
import { View, Text, TouchableOpacity } from 'react-native';
import { MenuOption } from 'react-native-popup-menu';

export const DM_REACTIONS = ['❤️', '🔥', '😍', '💀', '🎯'];

// The reactions map after `uid` taps `emoji` (same emoji again = remove).
// Returns { next, value }: next is the new map or null when empty, value the
// emoji now stored for uid (null when removed). Never mutates `reactions`.
export const withReaction = (reactions, uid, emoji) => {
  const current = reactions && typeof reactions === 'object' ? reactions : {};
  const value = current[uid] === emoji ? null : emoji;
  const next = { ...current };
  if (value) next[uid] = value;
  else delete next[uid];
  return { next: Object.keys(next).length ? next : null, value };
};

export const DmReactionMenuRow = ({ onPick, myReaction, isDarkMode }) => (
  <View style={{
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingHorizontal: 4,
    paddingVertical: 2,
    borderBottomWidth: 1,
    borderBottomColor: isDarkMode ? '#ffffff22' : '#00000014',
  }}>
    {DM_REACTIONS.map((emoji) => (
      <MenuOption
        key={emoji}
        onSelect={() => onPick(emoji)}
        customStyles={{
          optionWrapper: {
            paddingHorizontal: 5,
            paddingVertical: 6,
            borderRadius: 999,
            backgroundColor: myReaction === emoji
              ? (isDarkMode ? '#1e3a5f' : '#dbeafe')
              : 'transparent',
          },
        }}
      >
        <Text style={{ fontSize: 22 }}>{emoji}</Text>
      </MenuOption>
    ))}
  </View>
);

export const DmReactionBadges = ({ reactions, userId, onToggle, isDarkMode, alignRight }) => {
  if (!reactions || typeof reactions !== 'object') return null;
  const counts = {};
  Object.values(reactions).forEach((emoji) => {
    if (typeof emoji === 'string' && DM_REACTIONS.includes(emoji)) counts[emoji] = (counts[emoji] || 0) + 1;
  });
  const entries = Object.entries(counts).sort((a, b) => b[1] - a[1]);
  if (entries.length === 0) return null;
  const mine = (userId && reactions[userId]) || null;
  return (
    <View style={{
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: 4,
      marginTop: -2,
      marginBottom: 4,
      marginHorizontal: 8,
      alignSelf: alignRight ? 'flex-end' : 'flex-start',
    }}>
      {entries.map(([emoji, count]) => {
        const isMine = mine === emoji;
        return (
          <TouchableOpacity
            key={emoji}
            disabled={!onToggle || !userId}
            onPress={() => onToggle && onToggle(emoji)}
            accessibilityRole="button"
            accessibilityLabel={`${emoji} ${count}`}
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              gap: 3,
              paddingHorizontal: 6,
              paddingVertical: 2,
              borderRadius: 999,
              borderWidth: 1,
              backgroundColor: isMine
                ? (isDarkMode ? '#1e3a5f' : '#dbeafe')
                : (isDarkMode ? '#1f2937' : '#ffffff'),
              borderColor: isMine
                ? (isDarkMode ? '#3b82f6' : '#60a5fa')
                : (isDarkMode ? '#374151' : '#e5e7eb'),
            }}
          >
            <Text style={{ fontSize: 12 }}>{emoji}</Text>
            {count > 1 && (
              <Text style={{
                fontSize: 10,
                fontWeight: '700',
                color: isMine ? (isDarkMode ? '#93c5fd' : '#2563eb') : (isDarkMode ? '#9ca3af' : '#6b7280'),
              }}>{count}</Text>
            )}
          </TouchableOpacity>
        );
      })}
    </View>
  );
};
