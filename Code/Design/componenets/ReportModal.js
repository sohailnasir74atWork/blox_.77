import React, { useState, useMemo } from 'react';
import {
  Modal, View, Text, TextInput, TouchableOpacity, StyleSheet,
  Keyboard, TouchableWithoutFeedback,
} from 'react-native';
import { showMessage } from 'react-native-flash-message';
import { doc, collection, runTransaction } from '@react-native-firebase/firestore';
import { useLocalState } from '../../LocalGlobelStats';
import { useGlobalState, modGateText } from '../../GlobelStats';
import { setServerBlock } from '../../ChatScreen/PrivateChat/blockSync';
import { submitUserReport, REPORT_TEXT_MAX } from '../../Helper/userReports';
import { useTranslation } from 'react-i18next';
import { useThemeColors } from '../../Helper/themeColors';

// kind 'status' (2026-10-18): a status from the Home status viewer. It files a
// user_reports row of type 'status' (staff Reports queue) and, since
// 2026-10-19, adds the reporter to the status's reportedBy (once) and bumps its
// reportCount; StatusFeed hides it at 5 (Design/statusReports.js). The
// designPosts_upgrade count and the local hide are for feed posts.
// onReported(statusId, { reportedBy, reportCount }) fires after that bump.

// Once per reporter: a repeat report still reaches the queue but doesn't count.
const bumpStatusReport = (db, statusId, uid) => runTransaction(db, async (tx) => {
  const statusRef = doc(db, 'statuses', statusId);
  const snap = await tx.get(statusRef);
  if (!snap.exists()) return null;
  const reportedBy = Array.isArray(snap.get('reportedBy')) ? snap.get('reportedBy') : [];
  if (reportedBy.includes(uid)) return null;
  const next = { reportedBy: [...reportedBy, uid], reportCount: (snap.get('reportCount') || 0) + 1 };
  tx.update(statusRef, next);
  return next;
});

// kind 'comment' (2026-11-29, App Store 1.2): a Feed comment. user_reports
// only accepts the types trade / post / status / scam / user (firestore.rules),
// so it files a type 'user' report against the commenter, and the text carries
// the reason, the comment itself and its path so staff can find and remove it.
// No count, no auto-hide. item = { ...comment, postId }.
const commentReportText = (reason, item) => {
  const quote = String(item.text || '').slice(0, 300);
  const tag = `\n\n[Feed comment designPosts_upgrade/${item.postId || '?'}/comments/${item.id} · by ${item.displayName || '?'}]\n"${quote}"`;
  return `${reason.slice(0, Math.max(0, REPORT_TEXT_MAX - tag.length))}${tag}`;
};

const ReportModal = ({ visible, onClose, item, kind = 'post', onReported }) => {
  const isStatus = kind === 'status';
  const isComment = kind === 'comment';
  const c = useThemeColors();
  const styles = useMemo(() => getStyles(c), [c]);
  const [reportText, setReportText] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const { updateLocalState, localState } = useLocalState()
  const { user, firestoreDB, getModGate, appdatabase } = useGlobalState();
  const { t } = useTranslation();

  // const handleBanToggle = async () => {
  //   const action = isBlock ? t("chat.unblock") : t("chat.block");

  //   Alert.alert(
  //     `${action}`,
  //     `${t("chat.are_you_sure")} ${action.toLowerCase()} ${userName}?`,
  //     [
  //       { text: t("chat.cancel"), style: 'cancel' },
  //       {
  //         text: action,
  //         style: 'destructive',
  //         onPress: async () => {
  //           try {
  //             let updatedBannedUsers;

  //             if (isBlock) {
  //               // ✅ Remove from bannedUsers (Unban)
  //               updatedBannedUsers = bannedUsers.filter(id => id !== selectedUser?.senderId);
  //             } else {
  //               // ✅ Add to bannedUsers (Ban)
  //               updatedBannedUsers = [...bannedUsers, selectedUser?.senderId];
  //             }

  //             // ✅ Update local storage & state
  //             await updateLocalState('bannedUsers', updatedBannedUsers);

  //             // ✅ Wait a bit before showing the confirmation (Fix MMKV Delay)
  //             setTimeout(() => {
  //               showSuccessMessage(
  //                 t("home.alert.success"),
  //                 isBlock ? `${userName} ${t("chat.user_unblocked")}` : `${userName} ${t("chat.user_blocked")}`
  //               );
  //             }, 100); // Small delay to ensure UI updates correctly
  //           } catch (error) {
  //             console.error('❌ Error toggling ban status:', error);
  //           }
  //         },
  //       },
  //     ]
  //   );
  // };

  const REPORT_THRESHOLD = 10; // run ban when count >= 10

  const handleSubmit = async () => {
    if (submitting) return;

    if (!item || !item.id) {
      showMessage({ message: t('feed.report_modal.invalid_post'), type: 'danger' });
      return;
    }
    if (!reportText.trim()) {
      showMessage({ message: t('feed.report_modal.enter_reason'), type: 'warning' });
      return;
    }
    if (!user?.id) {
      showMessage({ message: t('feed.report_modal.sign_in'), type: 'warning' });
      return;
    }
    // Banned users can't file reports (admins exempt; a mute is chat-only).
    const modGate = getModGate('content');
    if (modGate) {
      const { title, message } = modGateText(modGate, 'report');
      showMessage({ message: title, description: message, type: 'danger', duration: 5000 });
      return;
    }

    setSubmitting(true);
    if (isComment) {
      try {
        if (!item.userId) throw new Error('comment has no userId');
        await submitUserReport(firestoreDB, {
          type: 'user',
          targetId: item.userId,
          targetUid: item.userId,
          reporterUid: user.id,
          reason: 'Comment',
          text: commentReportText(reportText.trim(), item),
        });
        showMessage({ message: t('reports.sent_title'), description: t('reports.sent_body'), type: 'success' });
        setReportText('');
        onClose();
      } catch (e) {
        console.error('Comment report error:', e);
        showMessage({ message: t('feed.report_modal.submit_failed'), type: 'danger' });
      } finally {
        setSubmitting(false);
      }
      return;
    }
    if (isStatus) {
      // Best-effort and first, so the auto-hide count doesn't depend on the queue row.
      try {
        const next = await bumpStatusReport(firestoreDB, item.id, user.id);
        if (next) onReported?.(item.id, next);
      } catch (countErr) {
        console.warn('status reportCount write failed:', countErr?.message || countErr);
      }
      try {
        await submitUserReport(firestoreDB, {
          type: 'status',
          targetId: item.id,
          targetUid: item.userId || null,
          reporterUid: user.id,
          reason: reportText,
          text: reportText,
        });
        showMessage({ message: t('reports.sent_title'), description: t('reports.sent_body'), type: 'success' });
        setReportText('');
        onClose();
      } catch (e) {
        console.error('Status report error:', e);
        showMessage({ message: t('feed.report_modal.submit_failed'), type: 'danger' });
      } finally {
        setSubmitting(false);
      }
      return;
    }
    const postRef = doc(firestoreDB, 'designPosts_upgrade', item.id);

    try {
      // PURE transaction: only Firestore reads/writes, no awaits to external code
      const txResult = await runTransaction(firestoreDB, async (tx) => {
        const snap = await tx.get(postRef);
        if (!snap.exists()) {
          return { status: 'missing' };
        }

        const currentCount = snap.get('reportCount') || 0;
        const nextCount = currentCount + 1;

        // Keep legacy boolean 'report' if your UI needs it
        const updates = {
          reportCount: nextCount,
          report: true,
        };

        // prevent double-ban by storing a flag
        const alreadyBanned = !!snap.get('banned');
        const shouldBan = !alreadyBanned && nextCount >= REPORT_THRESHOLD;

        if (shouldBan) {
          updates.banned = true; // mark so future transactions don't re-ban
        }

        tx.update(postRef, updates);

        return {
          status: 'ok',
          shouldBan,
          email: snap.get('email') || null,
          userId: snap.get('userId') || null,
        };
      });

      if (txResult.status === 'missing') {
        showMessage({ message: t('feed.report_modal.not_found'), type: 'danger' });
        return;
      }

      // Auto-ban on report threshold was removed — bans are now manual
      // (admin/mod only). The transaction still flips `banned: true` on the
      // post so the feed hides it; only the user-account ban is gone.

      // Send the report (with the reporter's text) to user_reports so staff
      // see it in the Admin Dashboard. Best-effort: the count above already
      // landed, and the post is hidden for this user either way.
      try {
        await submitUserReport(firestoreDB, {
          type: 'post',
          targetId: item.id,
          targetUid: txResult.userId || item.userId || null,
          reporterUid: user.id,
          reason: reportText,
          text: reportText,
        });
      } catch (reportErr) {
        console.warn('user_reports write failed:', reportErr?.message || reportErr);
      }

      // local state/UI updates
      await updateLocalState('bannedUsers', [...(localState.bannedUsers || []), item.userId]);
      setServerBlock(appdatabase, user?.id, item.userId, true);
      setReportText('');
      onClose();
    } catch (e) {
      console.error('Report submit error:', e);
      showMessage({ message: t('feed.report_modal.submit_failed'), type: 'danger' });
    } finally {
      setSubmitting(false);
    }
  };


  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <TouchableWithoutFeedback onPress={Keyboard.dismiss}>
        <View style={styles.overlay}>
          <View style={styles.modal}>
            <Text style={styles.title}>{t(isComment ? 'feed.report_modal.comment_title' : isStatus ? 'feed.report_modal.status_title' : 'feed.report_modal.title')}</Text>
            <TextInput
              style={styles.input}
              placeholder={t(isComment ? 'feed.report_modal.comment_placeholder' : isStatus ? 'feed.report_modal.status_placeholder' : 'feed.report_modal.placeholder')}
              placeholderTextColor={c.placeholder}
              value={reportText}
              onChangeText={setReportText}
              editable={!submitting}
              multiline
              maxLength={250}
            />
            <Text style={styles.charCount}>{reportText.length}/250</Text>
            <View className="buttonsRow" style={styles.buttonsRow}>
              <TouchableOpacity
                onPress={handleSubmit}
                style={[styles.submitButton, submitting && { opacity: 0.8 }]}
                disabled={submitting}
              >
                <Text style={styles.buttonText}>{submitting ? t('feed.report_modal.submitting') : t('chat.submit')}</Text>
              </TouchableOpacity>
              <TouchableOpacity onPress={onClose} style={styles.cancelButton} disabled={submitting}>
                <Text style={styles.cancelText}>{t('common.cancel')}</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </TouchableWithoutFeedback>
    </Modal>
  );
};

// Follows the app theme (light / dark): card bgAlt, input bg, so placeholder
// (4.5:1+) and the counter (4.8:1+) read in both modes. Submit keeps its red (white on
// #FF3B30 is 3.55:1, semibold); Cancel was white on #aaa (2.32:1) and is now
// the theme's tag grey with primary text (>= 7:1 in both modes).
const getStyles = (c) => StyleSheet.create({
  overlay: { flex: 1, backgroundColor: '#000000aa', justifyContent: 'center', alignItems: 'center' },
  modal: { backgroundColor: c.bgAlt, width: '85%', padding: 20, borderRadius: 12, elevation: 6 },
  title: { fontSize: 18, fontWeight: '700', marginBottom: 10, color: c.text },
  input: { borderWidth: 1, borderColor: c.inputBorder, backgroundColor: c.bg, padding: 12, borderRadius: 8, height: 100, textAlignVertical: 'top', fontSize: 14, color: c.inputText },
  charCount: { alignSelf: 'flex-end', fontSize: 12, color: c.textSecondary, marginTop: 4 },
  buttonsRow: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 15 },
  submitButton: { backgroundColor: '#FF3B30', paddingVertical: 10, paddingHorizontal: 20, borderRadius: 8, flex: 1, marginRight: 5 },
  cancelButton: { backgroundColor: c.tagBg, paddingVertical: 10, paddingHorizontal: 20, borderRadius: 8, flex: 1, marginLeft: 5 },
  buttonText: { color: '#fff', textAlign: 'center', fontWeight: '600' },
  cancelText: { color: c.text, textAlign: 'center', fontWeight: '600' },
});

export default ReportModal;
