/**
 * ModFeedbackComposer.js — Bottom sheet for feedback about a mod.
 *
 *   kind 'public'  — a thank-you note: 1-3 positive tags + optional text
 *                    (10-200 chars). An admin approves it before anyone sees
 *                    it; it shows as "Anonymous player". `initial` edits it.
 *   kind 'private' — 1-5 stars + optional tags + optional comment (<= 500).
 *                    Only admins read it. `initial` is the player's feedback
 *                    from the last 30 days, which sending again replaces.
 *                    `actedOnMe`: this mod muted / struck / banned the
 *                    player recently, so the form says it is an appeal.
 *
 * The server (supabase/064_mod_feedback.sql) has the final word on every
 * rule; the checks here only save a round trip.
 */

import React, { useEffect, useState } from 'react';
import {
  View, Text, TextInput, TouchableOpacity, Modal, StyleSheet, ActivityIndicator,
  KeyboardAvoidingView, Platform, ScrollView, Alert,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Icon from 'react-native-vector-icons/Ionicons';
import FontAwesome from 'react-native-vector-icons/FontAwesome6';
import { useTranslation } from 'react-i18next';
import {
  PUBLIC_TAGS, PRIVATE_TAGS, LIMITS, submitNote, submitPrivate, reasonText, tagLabel, privateTagLabel,
} from '../Helper/modFeedback';
import { validateContent } from '../Helper/ContentModeration';

const ACCENT = { public: '#0EA5E9', private: '#7C3AED' };
const STAR = '#F59E0B';
const WARN = '#F97316';

const ModFeedbackComposer = ({ visible, kind, mod, initial, actedOnMe, isDarkMode, onClose, onSent }) => {
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const [tags, setTags] = useState([]);
  const [stars, setStars] = useState(0);
  const [body, setBody] = useState('');
  const [sending, setSending] = useState(false);

  useEffect(() => {
    if (!visible) return;
    setTags(initial?.tags || []);
    setStars(initial?.stars || 0);
    setBody(initial?.body || '');
    setSending(false);
  }, [visible, initial]);

  const isPublic = kind === 'public';
  const accent = ACCENT[kind] || ACCENT.public;
  const options = isPublic ? PUBLIC_TAGS : PRIVATE_TAGS;
  const max = isPublic ? LIMITS.publicMax : LIMITS.privateMax;
  const trimmed = body.trim();
  const tooShort = isPublic && trimmed.length > 0 && trimmed.length < LIMITS.publicMin;
  const canSend = !sending && !tooShort && (isPublic ? tags.length > 0 : stars > 0);

  const sheetBg = isDarkMode ? '#0f172a' : '#ffffff';
  const textColor = isDarkMode ? '#f1f5f9' : '#1a1a2e';
  const subColor = isDarkMode ? '#94a3b8' : '#64748b';
  const fieldBg = isDarkMode ? '#1e293b' : '#f8fafc';
  const border = isDarkMode ? '#334155' : '#e2e8f0';

  const toggle = (key) => {
    setTags((prev) => {
      if (prev.includes(key)) return prev.filter((k) => k !== key);
      if (prev.length >= LIMITS.maxTags) return prev;
      return [...prev, key];
    });
  };

  const send = async () => {
    if (!canSend) return;
    // Public notes go in front of everyone: same word and link filter as chat.
    if (isPublic && trimmed) {
      const check = validateContent(trimmed);
      if (!check.isValid) {
        Alert.alert(t('mod_feedback.not_sent'), check.reason);
        return;
      }
    }
    setSending(true);
    try {
      const res = isPublic
        ? await submitNote(mod.uid, tags, trimmed)
        : await submitPrivate(mod.uid, stars, tags, trimmed);
      if (!res?.ok) {
        Alert.alert(t('mod_feedback.not_sent'), reasonText(t, res));
        return;
      }
      onSent?.(res);
    } catch (e) {
      Alert.alert(t('mod_feedback.not_sent'), t('mod_feedback.err_network'));
    } finally {
      setSending(false);
    }
  };

  const title = isPublic
    ? (initial ? t('mod_feedback.edit_title') : t('mod_feedback.write_title'))
    : t('mod_feedback.private_title');
  const privacy = isPublic ? t('mod_feedback.public_privacy') : t('mod_feedback.private_privacy');

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <KeyboardAvoidingView style={styles.backdrop} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <TouchableOpacity style={StyleSheet.absoluteFill} activeOpacity={1} onPress={onClose} />
        <View style={[styles.sheet, { backgroundColor: sheetBg, paddingBottom: insets.bottom + 12 }]}>
          <View style={[styles.grabber, { backgroundColor: border }]} />
          <View style={styles.head}>
            <Text style={[styles.title, { color: textColor }]} numberOfLines={1}>{title}</Text>
            <TouchableOpacity onPress={onClose} hitSlop={10}>
              <Icon name="close" size={22} color={subColor} />
            </TouchableOpacity>
          </View>
          <Text style={[styles.about, { color: subColor }]} numberOfLines={1}>
            {t('mod_feedback.about_mod', { name: mod?.displayName || '' })}
          </Text>

          <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingBottom: 4 }}>
            {!isPublic && actedOnMe && (
              <View style={[styles.privacy, { backgroundColor: WARN + '18', marginTop: 4 }]}>
                <Icon name="alert-circle-outline" size={15} color={WARN} />
                <View style={{ flex: 1 }}>
                  <Text style={[styles.appealTitle, { color: textColor }]}>{t('mod_feedback.appeal_title')}</Text>
                  <Text style={[styles.privacyText, { color: subColor }]}>{t('mod_feedback.appeal_sub')}</Text>
                </View>
              </View>
            )}

            {!isPublic && (
              <>
                <Text style={[styles.label, { color: textColor }]}>{t('mod_feedback.stars_label')}</Text>
                <View style={styles.starsRow}>
                  {[1, 2, 3, 4, 5].map((n) => (
                    <TouchableOpacity key={n} onPress={() => setStars(n)} hitSlop={4} style={styles.starBtn}>
                      <FontAwesome name="star" size={28} color={n <= stars ? STAR : border} solid={n <= stars} />
                    </TouchableOpacity>
                  ))}
                </View>
              </>
            )}

            <Text style={[styles.label, { color: textColor }]}>
              {isPublic
                ? t('mod_feedback.pick_tags', { count: LIMITS.maxTags })
                : t('mod_feedback.pick_private_tags', { count: LIMITS.maxTags })}
            </Text>
            <View style={styles.chips}>
              {options.map((o) => {
                const on = tags.includes(o.key);
                const tone = !isPublic && o.positive === false ? WARN : accent;
                return (
                  <TouchableOpacity
                    key={o.key}
                    onPress={() => toggle(o.key)}
                    activeOpacity={0.7}
                    style={[styles.chip, { borderColor: on ? tone : border, backgroundColor: on ? tone + '1A' : fieldBg }]}
                  >
                    <Text style={[styles.chipText, { color: on ? tone : textColor }]}>
                      {o.emoji} {isPublic ? tagLabel(t, o.key) : privateTagLabel(t, o.key)}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>

            <Text style={[styles.label, { color: textColor }]}>
              {isPublic ? t('mod_feedback.body_label') : t('mod_feedback.private_body_label')}
            </Text>
            <TextInput
              value={body}
              onChangeText={setBody}
              placeholder={isPublic ? t('mod_feedback.body_hint') : t('mod_feedback.private_hint')}
              placeholderTextColor={subColor}
              maxLength={max}
              multiline
              textAlignVertical="top"
              style={[styles.input, { backgroundColor: fieldBg, color: textColor, borderColor: border }]}
            />
            <View style={styles.counterRow}>
              <Text style={[styles.counter, { color: tooShort ? '#EF4444' : subColor }]}>
                {tooShort
                  ? t('mod_feedback.min_chars', { count: LIMITS.publicMin - trimmed.length })
                  : `${body.length}/${max}`}
              </Text>
            </View>

            <View style={[styles.privacy, { backgroundColor: accent + '12' }]}>
              <Icon name={isPublic ? 'eye-off-outline' : 'lock-closed-outline'} size={15} color={accent} />
              <Text style={[styles.privacyText, { color: subColor }]}>{privacy}</Text>
            </View>
          </ScrollView>

          <TouchableOpacity
            onPress={send}
            disabled={!canSend}
            activeOpacity={0.85}
            style={[styles.sendBtn, { backgroundColor: accent, opacity: canSend ? 1 : 0.45 }]}
          >
            {sending ? <ActivityIndicator color="#fff" /> : (
              <Text style={styles.sendText}>
                {isPublic
                  ? (initial ? t('mod_feedback.save') : t('mod_feedback.post'))
                  : t('mod_feedback.send_private')}
              </Text>
            )}
          </TouchableOpacity>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
};

const styles = StyleSheet.create({
  backdrop: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.45)' },
  sheet: { borderTopLeftRadius: 20, borderTopRightRadius: 20, paddingHorizontal: 16, paddingTop: 8, maxHeight: '90%' },
  grabber: { alignSelf: 'center', width: 40, height: 4, borderRadius: 2, marginBottom: 10 },
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  title: { flex: 1, fontSize: 18, fontWeight: '800' },
  about: { fontSize: 12, marginTop: 2, marginBottom: 8 },
  label: { fontSize: 13, fontWeight: '700', marginTop: 12, marginBottom: 8 },
  starsRow: { flexDirection: 'row', gap: 10 },
  starBtn: { padding: 2 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { paddingHorizontal: 11, paddingVertical: 7, borderRadius: 16, borderWidth: 1 },
  chipText: { fontSize: 13, fontWeight: '600' },
  input: { minHeight: 100, maxHeight: 170, borderWidth: 1, borderRadius: 12, padding: 12, fontSize: 14, lineHeight: 20 },
  counterRow: { alignItems: 'flex-end', marginTop: 4 },
  counter: { fontSize: 11 },
  privacy: { flexDirection: 'row', gap: 8, alignItems: 'flex-start', padding: 10, borderRadius: 10, marginTop: 10 },
  privacyText: { flex: 1, fontSize: 12, lineHeight: 17 },
  appealTitle: { fontSize: 13, fontWeight: '800', marginBottom: 2 },
  sendBtn: { height: 48, borderRadius: 14, alignItems: 'center', justifyContent: 'center', marginTop: 12 },
  sendText: { color: '#fff', fontSize: 15, fontWeight: '800' },
});

export default React.memo(ModFeedbackComposer);
