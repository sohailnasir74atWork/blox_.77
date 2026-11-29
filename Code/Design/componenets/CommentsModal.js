import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import {
  View,
  Text,
  Modal,
  TextInput,
  TouchableOpacity,
  FlatList,
  ActivityIndicator,
  StyleSheet,
  Image,
  Alert,
  Pressable,
} from 'react-native';
import ConditionalKeyboardWrapper from '../../Helper/keyboardAvoidingContainer';
import {
  collection,
  doc,
  query,
  orderBy,
  limit,
  startAfter,
  getDocs,
  addDoc,
  updateDoc,
  serverTimestamp,
  increment,
} from '@react-native-firebase/firestore';
import { useGlobalState, modGateText } from '../../GlobelStats';
import { useLocalState } from '../../LocalGlobelStats';
import { useNavigation } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import InterstitialAdManager from '../../Ads/IntAd';
import dayjs from 'dayjs';
import relativeTime from 'dayjs/plugin/relativeTime';
import { validateContent } from '../../Helper/ContentModeration';
import RoleBadges from './RoleBadges';
import i18next from 'i18next';
import { useTranslation } from 'react-i18next';
import TranslatableText from '../../ChatScreen/translation/TranslatableText';
import { trackGrowthEvent } from '../../Helper/growthAnalytics';
import Icon from 'react-native-vector-icons/Ionicons';
import ReportModal from './ReportModal';

// The report flag is a 12 pt icon; this grows its tap area to ~44 pt without
// moving anything (the row has 8 pt gaps and the flag sits at the end).
const FLAG_HIT_SLOP = { top: 14, bottom: 14, left: 8, right: 14 };

dayjs.extend(relativeTime);

const COMMENTS_PAGE_SIZE = 15;

const CommentModal = ({ visible, onClose, postId }) => {
  const [commentText, setCommentText] = useState('');
  const [comments, setComments] = useState([]);
  const [hasMore, setHasMore] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const lastDocRef = useRef(null);
  const inputRef = useRef(null);
  // Rapid taps used to post the same comment several times: the button stayed
  // enabled until both awaits finished. The ref blocks taps that land before
  // React re-renders; the state greys the button out.
  const submittingRef = useRef(false);
  const [submitting, setSubmitting] = useState(false);
  const [reportTarget, setReportTarget] = useState(null); // comment being reported
  const { user, theme, firestoreDB, getModGate } = useGlobalState();
  const { localState } = useLocalState();
  const navigation = useNavigation();
  const insets = useSafeAreaInsets();
  const isDarkMode = theme === 'dark';
  const { t } = useTranslation();

  // Load comments only while the modal is open (CommentModal is mounted by
  // every PostCard). One page of COMMENTS_PAGE_SIZE per read instead of a live
  // listener on 100 — same as Adopt Me; the user's own new comment is added
  // locally, and "load more" pages on scroll.
  const fetchPage = useCallback(async (more) => {
    if (!postId || !firestoreDB) return;
    if (more && (!lastDocRef.current || loadingMore)) return;
    if (more) setLoadingMore(true);
    try {
      const commentsRef = collection(firestoreDB, 'designPosts_upgrade', postId, 'comments');
      const q = more
        ? query(commentsRef, orderBy('createdAt', 'desc'), startAfter(lastDocRef.current), limit(COMMENTS_PAGE_SIZE))
        : query(commentsRef, orderBy('createdAt', 'desc'), limit(COMMENTS_PAGE_SIZE));
      const snapshot = await getDocs(q);
      const page = snapshot.docs.map(d => ({ id: d.id, ...d.data() }));
      lastDocRef.current = snapshot.docs[snapshot.docs.length - 1] || lastDocRef.current;
      setHasMore(snapshot.docs.length === COMMENTS_PAGE_SIZE);
      setComments(prev => {
        if (!more) return page;
        const seen = new Set(prev.map(c => c.id));
        return [...prev, ...page.filter(c => !seen.has(c.id))];
      });
    } catch (err) {
      console.warn('[Comments] fetch error:', err?.message);
    } finally {
      if (more) setLoadingMore(false);
    }
  }, [postId, firestoreDB, loadingMore]);

  useEffect(() => {
    if (!visible || !postId || !firestoreDB) return;
    lastDocRef.current = null;
    fetchPage(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, postId, firestoreDB]);

  const handleChatNavigation = useCallback((comment) => {
    const callback = () => {
      if (!user?.id) {
        Alert.alert(i18next.t('feed.comments_modal.sign_in_required'), i18next.t('feed.comments_modal.sign_in_to_message'));
        return;
      }

      navigation.navigate('PrivateChatDesign', {
        selectedUser: {
          senderId: comment.userId,
          sender: comment.displayName,
          avatar: comment.avatar,
        },
      });
    };

    try {
      callback();
    } catch (error) {
      console.error('Navigation Error:', error);
      Alert.alert(i18next.t('home.alert.error'), i18next.t('feed.comments_modal.nav_failed'));
    }
  }, [user?.id, navigation, localState?.isPro]);

  const handleAddComment = useCallback(async () => {
    const text = commentText.trim();
    if (!text || !firestoreDB || !user?.id || submittingRef.current) return;

    // Block banned users from commenting (admins exempt; comments are
    // content, so a mute doesn't apply). getModGate is stable and reads live,
    // server-time-validated state, so this callback can't act on a stale flag.
    const modGate = getModGate('content');
    if (modGate) {
      const { title, message } = modGateText(modGate, 'comment');
      Alert.alert(title, message);
      return;
    }

    // ✅ Content moderation: Check comment for inappropriate content
    const contentValidation = validateContent(text);
    if (!contentValidation.isValid) {
      Alert.alert(i18next.t('feed.comments_modal.content_not_allowed'), contentValidation.reason || i18next.t('feed.comments_modal.inappropriate'));
      return;
    }

    submittingRef.current = true;
    setSubmitting(true);
    setCommentText('');

    const comment = {
      userId: user.id,
      displayName: user.displayName || 'Guest User',
      avatar: user.avatar,
      text,
      createdAt: serverTimestamp(),
    };

    try {
      const commentsRef = collection(firestoreDB, 'designPosts_upgrade', postId, 'comments');
      const postRef = doc(firestoreDB, 'designPosts_upgrade', postId);

      const added = await addDoc(commentsRef, comment);
      trackGrowthEvent('feed_action', { action: 'comment' }); // analytics 2026-11-27
      // No live listener any more: show the new comment straight away.
      setComments(prev => [{ ...comment, id: added.id, createdAt: { seconds: Math.floor(Date.now() / 1000) } }, ...prev]);
      // The comment is already posted; a failed counter bump must not put the
      // text back in the box (a retry would post it twice).
      updateDoc(postRef, {
        commentCount: increment(1),
      }).catch((e) => console.warn('commentCount update failed:', e?.message));

      inputRef.current?.focus();
    } catch (error) {
      setCommentText(text);
      console.error('Add Comment Error:', error);
      Alert.alert(i18next.t('home.alert.error'), i18next.t('feed.comments_modal.post_failed'));
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  }, [commentText, user, postId, firestoreDB, getModGate]);

  const renderItem = useCallback(({ item }) => (
    <TouchableOpacity
      onPress={() => handleChatNavigation(item)}
      style={[styles.comment, isDarkMode && styles.commentDark]}
      activeOpacity={0.7}
    >
      <Image resizeMethod="resize"
        source={{ uri: item.avatar || 'https://bloxfruitscalc.com/wp-content/uploads/2025/display-pic.png' }}
        style={styles.avatar}
      />
      <View style={styles.commentContent}>
        <View style={styles.commentHeader}>
          <Text style={[styles.name, isDarkMode && styles.textDark]} numberOfLines={1}>
            {item.displayName || t('chat.anonymous')}
          </Text>
          <RoleBadges userItem={item} />
          {item.createdAt?.seconds && (
            <Text style={[styles.timestamp, isDarkMode && styles.timestampDark]}>
              {dayjs(item.createdAt.seconds * 1000).fromNow()}
            </Text>
          )}
          {/* Report other players' comments (App Store 1.2) */}
          {!!user?.id && !!item.userId && item.userId !== user.id && (
            <TouchableOpacity
              onPress={() => setReportTarget({ ...item, postId })}
              hitSlop={FLAG_HIT_SLOP}
              accessibilityRole="button"
              accessibilityLabel={t('feed.report_modal.comment_title')}
            >
              <Icon name="flag-outline" size={12} color={isDarkMode ? '#9CA3AF' : '#6B7280'} />
            </TouchableOpacity>
          )}
        </View>
        {/* 🌐 translate a comment (2026-11-27). */}
        <TranslatableText source="comments" inlineGlobe
          text={item.text}
          isMine={!!user?.id && item.userId === user.id}
          isDarkMode={isDarkMode}
          renderText={(str) => <Text style={[styles.text, isDarkMode && styles.textDark]}>{str}</Text>}
        />
      </View>
    </TouchableOpacity>
  ), [isDarkMode, handleChatNavigation, t, user?.id, postId]);

  const ListEmptyComponent = useMemo(() => (
    <View style={styles.emptyContainer}>
      <Text style={[styles.emptyText, isDarkMode && styles.textDark]}>
        {t('feed.comments_modal.empty')}
      </Text>
    </View>
  ), [isDarkMode, t]);

  return (
    <Modal
      animationType="slide"
      transparent={true}
      visible={visible}
      onRequestClose={onClose}
    >
      <Pressable
        style={styles.overlay}
        onPress={onClose}
      />
      <ConditionalKeyboardWrapper style={{ backgroundColor: 'rgba(0, 0, 0, 0.5)', justifyContent: 'flex-end' }}>

        <View style={[styles.drawer, isDarkMode && styles.drawerDark, { paddingBottom: Math.max(insets.bottom, 16) }]}>
          {/* Handle Bar */}
          <View style={styles.handleContainer}>
            <View style={[styles.handleBar, isDarkMode && styles.handleBarDark]} />
          </View>

          {/* Header */}
          <View style={[styles.header, isDarkMode && styles.headerDark]}>
            <Text style={[styles.headerTitle, isDarkMode && styles.textDark]}>
              {t('feed.comments_modal.header', { n: comments.length })}
            </Text>
            <TouchableOpacity
              onPress={onClose}
              style={[styles.closeIconButton, isDarkMode && styles.closeIconButtonDark]}
              hitSlop={6}
              accessibilityRole="button"
              accessibilityLabel={t('fruit_cards.close')}
            >
              <Text style={[styles.closeIcon, isDarkMode && styles.textDark]}>✕</Text>
            </TouchableOpacity>
          </View>

          {/* Comments List */}
          <FlatList
            data={comments}
            keyExtractor={(item) => item.id}
            renderItem={renderItem}
            keyboardShouldPersistTaps="always"
            keyboardDismissMode="none"
            contentContainerStyle={styles.listContent}
            ListEmptyComponent={ListEmptyComponent}
            showsVerticalScrollIndicator={false}
            onEndReached={() => { if (hasMore) fetchPage(true); }}
            onEndReachedThreshold={0.4}
            ListFooterComponent={loadingMore ? <ActivityIndicator style={{ marginVertical: 12 }} /> : null}
          />

          {/* Input Row */}
          <View style={[styles.inputContainer, isDarkMode && styles.inputContainerDark]}>
            <TextInput
              ref={inputRef}
              placeholder={t('feed.comments_modal.placeholder')}
              placeholderTextColor={isDarkMode ? '#9CA3AF' : '#6B7280'}
              value={commentText}
              onChangeText={setCommentText}
              style={[styles.input, isDarkMode && styles.inputDark]}
              returnKeyType="send"
              onSubmitEditing={handleAddComment}
              multiline
              maxLength={500}
              blurOnSubmit={false}
            />
            <TouchableOpacity
              onPress={(e) => {
                e.preventDefault();
                e.stopPropagation();
                handleAddComment();
              }}
              style={[
                styles.sendBtn,
                (submitting || !commentText.trim() || !user?.id) && styles.sendBtnDisabled
              ]}
              disabled={submitting || !commentText.trim() || !user?.id}
              activeOpacity={0.7}
            >
              <Text style={styles.sendText}>{t('chat.send')}</Text>
            </TouchableOpacity>
          </View>
        </View>
      </ConditionalKeyboardWrapper>
      <ReportModal
        visible={!!reportTarget}
        item={reportTarget}
        kind="comment"
        onClose={() => setReportTarget(null)}
      />
    </Modal>
  );
};

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.5)',
  },
  drawer: {
    backgroundColor: '#fff',
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    padding: 16,
    minHeight: 400,
    maxHeight: '85%',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: -4 },
    shadowOpacity: 0.25,
    shadowRadius: 12,
    elevation: 20,

  },
  drawerDark: {
    backgroundColor: '#1F2937',
  },
  handleContainer: {
    alignItems: 'center',
    paddingTop: 12,
    paddingBottom: 8,
  },
  handleBar: {
    width: 40,
    height: 4,
    borderRadius: 2,
    backgroundColor: '#D1D5DB',
  },
  handleBarDark: {
    backgroundColor: '#4B5563',
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingBottom: 16,
    borderBottomWidth: 1,
    borderBottomColor: '#E5E7EB',
    marginBottom: 12,
  },
  headerDark: {
    borderBottomColor: '#374151',
  },
  headerTitle: {
    fontSize: 20,
    fontWeight: 'bold',
    color: '#111827',
  },
  closeIconButton: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: '#F3F4F6',
    alignItems: 'center',
    justifyContent: 'center',
  },
  closeIconButtonDark: {
    backgroundColor: '#374151',
  },
  closeIcon: {
    fontSize: 18,
    color: '#6B7280',
    fontWeight: 'bold',
  },
  listContent: {
    paddingBottom: 16,
    flexGrow: 1,
  },
  comment: {
    flexDirection: 'row',
    marginBottom: 16,
    paddingBottom: 16,
    borderBottomWidth: 1,
    borderBottomColor: '#F3F4F6',
  },
  commentDark: {
    borderBottomColor: '#374151',
  },
  avatar: {
    width: 40,
    height: 40,
    borderRadius: 20,
    marginRight: 12,
    backgroundColor: '#E5E7EB',
  },
  commentContent: {
    flex: 1,
  },
  commentHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 4,
    gap: 8,
  },
  name: {
    fontWeight: 'bold',
    fontSize: 15,
    color: '#111827',
    flex: 1,
  },
  text: {

    fontSize: 14,
    color: '#374151',
    lineHeight: 20,
    marginTop: 4,
  },
  timestamp: {
    fontSize: 11,
    color: '#6B7280', // 4.83:1 on white (was #9CA3AF, 2.54:1)

  },
  timestampDark: {
    color: '#9CA3AF', // 5.78:1 on #1F2937 (was #6B7280, 3.04:1)
  },
  inputContainer: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: '#E5E7EB',
    backgroundColor: '#F9FAFB',
    gap: 12,
    marginTop: 8,
  },
  inputContainerDark: {
    borderTopColor: '#374151',
    backgroundColor: '#1F2937',
  },
  input: {
    flex: 1,
    borderWidth: 1,
    borderColor: '#D1D5DB',
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderRadius: 20,
    color: '#111827',

    fontSize: 14,
    maxHeight: 100,
    backgroundColor: '#fff',
  },
  inputDark: {
    borderColor: '#4B5563',
    color: '#F9FAFB',
    backgroundColor: '#374151',
  },
  sendBtn: {
    backgroundColor: '#8B5CF6',
    paddingHorizontal: 20,
    paddingVertical: 12,
    borderRadius: 20,
    minWidth: 70,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sendBtnDisabled: {
    backgroundColor: '#9CA3AF',
    opacity: 0.6,
  },
  sendText: {
    color: '#fff',
    fontWeight: 'bold',
    fontSize: 14,
  },
  emptyContainer: {
    paddingVertical: 40,
    alignItems: 'center',
  },
  emptyText: {
    fontSize: 14,

    color: '#9CA3AF',
    textAlign: 'center',
  },
  textDark: {
    color: '#F9FAFB',
  },
});

export default CommentModal;
