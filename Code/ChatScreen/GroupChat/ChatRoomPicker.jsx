/**
 * ChatRoomPicker — the chat-room switch as one small button (cleaner chat,
 * 2026-11-27, ported from Adopt Me). Replaces the scrolling row of room
 * chips; it sits at the start of the slim pinned-message line. Blox has topic
 * rooms (English / Raids / Help / Playing, Font Awesome icons) and language
 * rooms (flag in the label), so the button shows the room's icon or flag and
 * its short name. Tapping opens the list of rooms.
 */
import React, { useState } from 'react';
import { View, Text, TouchableOpacity, Modal, StyleSheet, ScrollView } from 'react-native';
import Icon from 'react-native-vector-icons/Ionicons';
import FontAwesome from 'react-native-vector-icons/FontAwesome6';
import config from '../../Helper/Environment';

// "🇪🇸 Español" → { flag: '🇪🇸', name: 'Español' }; topic rooms have no flag.
const splitFlag = (label = '') => {
  const m = String(label).match(/^((?:\uD83C[\uDDE6-\uDDFF]){2})\s*(.*)$/);
  return m ? { flag: m[1], name: m[2] } : { flag: null, name: String(label) };
};

const RoomMark = ({ channel, color, size = 12 }) => {
  const { flag } = splitFlag(channel?.text);
  if (flag) return <Text style={{ fontSize: size + 3 }}>{flag}</Text>;
  return <FontAwesome name={channel?.icon || 'globe'} size={size} color={color} solid />;
};

const ChatRoomPicker = ({ channels, active, onPick, isDarkMode, title }) => {
  const [open, setOpen] = useState(false);
  const bg = isDarkMode ? '#1e293b' : '#FFFFFF';
  const text = isDarkMode ? '#f1f5f9' : '#0f172a';
  const sub = isDarkMode ? '#94a3b8' : '#64748b';
  const border = isDarkMode ? '#334155' : '#E5E7EB';
  const activeName = splitFlag(active?.text).name;

  return (
    <>
      <TouchableOpacity
        onPress={() => setOpen(true)}
        activeOpacity={0.75}
        style={[styles.btn, { borderColor: border, backgroundColor: bg }]}
        accessibilityRole="button"
        accessibilityLabel={active?.text}
      >
        <RoomMark channel={active} color={config.colors.primary} />
        <Text style={[styles.btnText, { color: text }]} numberOfLines={1}>{activeName}</Text>
        <Icon name="chevron-down" size={12} color={sub} />
      </TouchableOpacity>

      <Modal visible={open} transparent animationType="fade" onRequestClose={() => setOpen(false)}>
        <TouchableOpacity style={styles.backdrop} activeOpacity={1} onPress={() => setOpen(false)}>
          <View style={[styles.sheet, { backgroundColor: bg }]}>
            {!!title && <Text style={[styles.title, { color: text }]}>{title}</Text>}
            <ScrollView>
              {channels.map((ch) => {
                const on = ch.id === active?.id;
                return (
                  <TouchableOpacity
                    key={ch.id}
                    style={[styles.row, on && { backgroundColor: isDarkMode ? '#8B5CF620' : '#F5F3FF' }]}
                    onPress={() => { setOpen(false); if (!on) onPick(ch); }}
                    activeOpacity={0.7}
                  >
                    <View style={styles.rowMark}><RoomMark channel={ch} color={on ? config.colors.primary : sub} size={15} /></View>
                    <Text style={[styles.rowLabel, { color: text }, on && styles.rowLabelOn]}>{splitFlag(ch.text).name}</Text>
                    {on && <Icon name="checkmark" size={18} color={config.colors.primary} />}
                  </TouchableOpacity>
                );
              })}
            </ScrollView>
          </View>
        </TouchableOpacity>
      </Modal>
    </>
  );
};

const styles = StyleSheet.create({
  btn: { flexDirection: 'row', alignItems: 'center', gap: 5, borderWidth: 1, borderRadius: 999, paddingHorizontal: 9, paddingVertical: 4, maxWidth: 140 },
  btnText: { fontSize: 12.5, fontWeight: '700', flexShrink: 1 },
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', justifyContent: 'center', padding: 28 },
  sheet: { borderRadius: 18, paddingVertical: 10, maxHeight: '70%' },
  title: { fontSize: 16, fontWeight: '800', textAlign: 'center', marginBottom: 6 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 11, paddingHorizontal: 18 },
  rowMark: { width: 24, alignItems: 'center' },
  rowLabel: { flex: 1, fontSize: 15, fontWeight: '500' },
  rowLabelOn: { fontWeight: '800' },
});

export default ChatRoomPicker;
