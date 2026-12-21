import {useChatJourney} from '../../Helper/useChatJourney';
import React, { useState, useCallback } from 'react';
import {
  View,
  TextInput,
  TouchableOpacity,
  Text,
  Alert,
  Modal,
  SectionList,
} from 'react-native';
import Icon from 'react-native-vector-icons/Ionicons';
import { getStyles } from '../Style';
import config from '../../Helper/Environment';
import { useGlobalState } from '../../GlobelStats';
import { useTranslation } from 'react-i18next';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { launchImageLibrary } from 'react-native-image-picker';
import { safeCompressImage } from '../../Helper/safeCompressImage';
import { usePhotoEditor, EditableThumb } from '../../Helper/PhotoEditor';
import { uploadImage, UPLOAD_KIND } from '../../Helper/imageUpload';
import { validateContent } from '../../Helper/ContentModeration';
import StickerPicker, { useStickersSupported } from '../Stickers/StickerPicker';
import { MAX_MESSAGE_LENGTH } from '../ChatHelper';
import {
  SAFE_TEMPLATES,
  TEMPLATE_CATEGORIES,
  GAME_ID_TEMPLATE_ID,
  isValidGameId,
} from '../safeTemplates';
import { verifiedRobloxName } from '../../Helper/robloxIdentity';

// Quick messages come from the vetted catalogue in ChatScreen/safeTemplates.js
// — the same list the server checks safe-chat messages against. The 20 trade
// phrases keep their old keys (chat.private_message_input.quick_N). A drawer
// send carries the template id (`tpl`) plus the canonical English, so each
// reader sees it in their own language (PrivateMessageList).

// Input icons are ~26 x 32 pt with ~3 pt between them; this makes each about
// 32 x 44 pt to tap without overlapping its neighbour or changing the look.
const ICON_HIT_SLOP = { top: 6, bottom: 6, left: 3, right: 3 };

const PrivateMessageInput = ({ onSend, replyTo, onCancelReply, isBanned, setPetModalVisible,
  selectedFruits,
  setSelectedFruits,
  // Safe chat ('me' | 'them' | 'both' | null): set when the server says either
  // participant is under 9 (Helper/ageGate.js). Hides the keyboard, photos and
  // free text; the drawer + "share my Roblox name" are the only text sends.
  // Enforced for real by the trigger in supabase/062_safe_chat_under_9.sql.
  safeChatMode = null,
}) => {
  const [input, setInput] = useState('');
  const [isSending, setIsSending] = useState(false);
  const noteChat = useChatJourney('private');
  const [imageUri, setImageUri] = useState(null); // single image only
  const { openEditor, editorElement } = usePhotoEditor();
  const [showTemplates, setShowTemplates] = useState(false);
  const [showStickers, setShowStickers] = useState(false);
  const stickersOn = useStickersSupported('private_messages');



  const { theme, user, isAdmin } = useGlobalState();
  // Admins and full (non-baby) moderators bypass moderation so they can post
  // links, warnings, and quoted content the filter would otherwise block.
  const canBypassModeration = !!isAdmin || !!user?.isSeniorMod || (!!user?.isModerator && !user?.isBabyMod);
  const isDark = theme === 'dark';
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();


  const styles = getStyles(isDark);

  const isSafeChat = !!safeChatMode;
  // The one non-fixed string safe chat allows: the VERIFIED Roblox name saved
  // on this user's own profile (Settings checks it with the Roblox API).
  const myGameId = verifiedRobloxName(user);
  const canShareGameId = isValidGameId(myGameId);

  const templateSections = React.useMemo(() => TEMPLATE_CATEGORIES.map((category) => ({
    category,
    title: t(`chat.safe_chat.section_${category}`, {
      defaultValue: category === 'trade' ? 'Trade' : category === 'friendly' ? 'Chat' : 'Stay safe',
    }),
    data: SAFE_TEMPLATES.filter((tpl) => tpl.category === category),
  })), [t]);




  const handlePickImage = () => {
    if (isBanned || isSafeChat) return;

    launchImageLibrary(
      {
        mediaType: 'photo',
        selectionLimit: 1,
      },
      response => {
        if (!response) return;
        if (response.didCancel) return;

        if (response.errorCode) {
          console.warn(
            'ImagePicker Error:',
            response.errorCode,
            response.errorMessage,
          );

          if (response.errorCode !== 'activity') {
            Alert.alert(t('chat.error'), t('chat.private_message_input.gallery_error'));
          }
          return;
        }

        const asset = response.assets && response.assets[0];
        if (asset?.uri) {
          // Compress before holding in state — large/text-heavy images crash on upload
          safeCompressImage(asset.uri, {
            maxWidth: 1024,
            quality: 0.7,
            returnableOutputType: 'uri',
          })
            .then(({ uri }) => setImageUri(uri || asset.uri))
            .catch(() => setImageUri(asset.uri));
        }
      },
    );
  };

  // 🐰 Upload ONE image (server-side, Helper/imageUpload.js → uploads/<uid>/)
  const uploadToBunny = useCallback(
    async uri => {
      if (!uri) return null;

      try {
        return await uploadImage(uri, UPLOAD_KIND.dm);
      } catch (e) {
        console.warn('[Bunny ERROR]', e?.message || e);
        Alert.alert(t('chat.error'), t('chat.private_message_input.upload_failed'));
        return null;
      }
    },
    [t],
  );



  const handleSend = async () => {
    const trimmedInput = (input || '').trim();
    const hasImage = !!imageUri;
    const hasFruits = Array.isArray(selectedFruits) && selectedFruits.length > 0;

    // nothing to send
    if (!trimmedInput && !hasImage && !hasFruits) return;
    if (isSending) return;

    // Safe chat sends text only through the drawer / game-ID row. The box is
    // hidden, so this only catches text or a photo left over from before the
    // thread turned safe.
    if (isSafeChat && (trimmedInput || hasImage)) {
      Alert.alert(
        t('chat.safe_chat.title', { defaultValue: 'Safe Chat' }),
        t('chat.safe_chat.blocked', { defaultValue: 'In this chat you can only send ready-made messages. Tap the messages button to pick one.' })
      );
      setInput('');
      setImageUri(null);
      return;
    }

    // ✅ Comprehensive content moderation check
    if (trimmedInput) {
      const validation = validateContent(trimmedInput, { skipAll: canBypassModeration });
      if (!validation.isValid) {
        Alert.alert(t('chat.error'), validation.reason || t('chat.message_common.inappropriate'));
        return;
      }
    }

    setIsSending(true);
    const textToSend = trimmedInput;
    const imageToSend = imageUri;
    const fruitsToSend = Array.isArray(selectedFruits) ? [...selectedFruits] : [];

    // clear UI
    setInput('');
    setImageUri(null);
    setSelectedFruits([]);

    // No ads on this screen. AdMob's "Ads in private communications" policy
    // prohibits ad serving on screens whose primary focus is a direct
    // message, so the per-message interstitial that used to fire here is
    // gone. Do not reintroduce it — it put the app under restricted ad
    // serving. setIsSending is reset in the finally block below.

    try {

      let imageUrl = null;

      if (imageToSend) {
        imageUrl = await uploadToBunny(imageToSend);
      }

      // 🔺 onSend: text, imageUrl, fruits, replyTo
      noteChat('chat_send_attempt');
      await onSend(textToSend, imageUrl, fruitsToSend, replyTo);
      if (onCancelReply) onCancelReply(); // Clear reply context if any
    } catch (error) {
      console.error('Error sending message:', error);
    } finally {
      setIsSending(false); // Reset sending state
    }
  };
  // A sticker goes out on its own; whatever is typed stays in the box.
  const handleSendSticker = async (url) => {
    setShowStickers(false);
    if (isSending || isBanned) return;
    setIsSending(true);
    try {
      noteChat('chat_send_attempt');
      await onSend('', null, [], replyTo, url);
      if (onCancelReply) onCancelReply();
    } catch (error) {
      console.error('Error sending sticker:', error);
    } finally {
      setIsSending(false);
    }
  };

  // A drawer phrase: canonical English + template id (8th onSend arg).
  const handleTemplateSelect = async (tpl) => {
    setShowTemplates(false);
    if (!tpl || isSending || isBanned) return;
    setIsSending(true);
    try {
      noteChat('chat_send_attempt');
      await onSend(tpl.en, null, [], replyTo, null, null, null, tpl.id);
      if (onCancelReply) onCancelReply();
    } catch (error) {
      console.error('Error sending template message:', error);
    } finally {
      setIsSending(false);
    }
  };

  // Share the verified Roblox name — never free-typed.
  const handleSendGameId = async () => {
    setShowTemplates(false);
    if (isSending || isBanned) return;
    if (!canShareGameId) {
      Alert.alert(
        t('chat.safe_chat.game_id_missing_title', { defaultValue: 'No verified Roblox name' }),
        t('chat.safe_chat.game_id_missing_body', { defaultValue: 'Verify your Roblox username in Settings first, then you can share it here with one tap.' })
      );
      return;
    }
    setIsSending(true);
    try {
      noteChat('chat_send_attempt');
      await onSend(myGameId, null, [], replyTo, null, null, null, GAME_ID_TEMPLATE_ID);
      if (onCancelReply) onCancelReply();
    } catch (error) {
      console.error('Error sending game id:', error);
    } finally {
      setIsSending(false);
    }
  };

  const hasFruits =
    Array.isArray(selectedFruits) && selectedFruits.length > 0;

  const hasContent =
    (input || '').trim().length > 0 || !!imageUri || hasFruits;

  return (
    <View style={styles.inputWrapper}>
      {/* Reply Context */}
      {replyTo && (
        <View style={styles.replyContainer}>
          <Text style={styles.replyText} numberOfLines={1}>
            {t('chat.replying_to')} {
              replyTo.text && replyTo.text.trim().length > 0
                ? replyTo.text
                : replyTo.imageUrl
                  ? t('chat.message_common.reply_image')
                  : replyTo.gif
                    ? t('chat.stickers.reply_preview')
                  : (Array.isArray(replyTo.fruits) && replyTo.fruits.length > 0)
                    ? t('chat.private_message_input.reply_pets', { count: replyTo.fruits.length })
                    : t('chat.private_message_input.reply_message')
            }
          </Text>
          <TouchableOpacity onPress={onCancelReply} style={styles.cancelReplyButton} hitSlop={10}>
            <Icon name="close-circle" size={24} color="#e74c3c" />
          </TouchableOpacity>
        </View>
      )}

      {/* Safe chat notice: why the keyboard is gone, without naming who is
          under age. */}
      {isSafeChat && (
        <View
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            paddingHorizontal: 12,
            paddingVertical: 8,
            backgroundColor: isDark ? '#1e3a5f' : '#e0efff',
            borderTopWidth: 1,
            borderTopColor: isDark ? '#2c5282' : '#bcd9fb',
          }}
        >
          <Icon name="shield-checkmark" size={16} color={isDark ? '#93c5fd' : '#1d4ed8'} style={{ marginRight: 8 }} />
          <Text style={{ flex: 1, fontSize: 12.5, lineHeight: 17, fontWeight: '600', color: isDark ? '#bfdbfe' : '#1e40af' }}>
            {t('chat.safe_chat.notice', { defaultValue: 'Safe Chat is on. Pick a ready-made message to send.' })}
          </Text>
        </View>
      )}

      {/* Input Container */}
      <View style={styles.inputContainer}>
        <TouchableOpacity
          style={[styles.sendButton, { marginRight: 3, paddingHorizontal: 3 }]}
          hitSlop={ICON_HIT_SLOP}
          onPress={() => setPetModalVisible(true)}
          disabled={isSending || isBanned}
        >
          <Icon
            name="logo-octocat"
            size={20}
            color={isDark ? '#FFF' : '#000'}
          />
        </TouchableOpacity>

        {/* Quick Message Templates */}
        <TouchableOpacity
          style={[styles.sendButton, { marginRight: 3, paddingHorizontal: 3 }]}
          hitSlop={ICON_HIT_SLOP}
          onPress={() => setShowTemplates(true)}
          disabled={isSending || isBanned}
        >
          <Icon
            name="flash"
            size={20}
            color={isDark ? '#FFF' : '#000'}
          />
        </TouchableOpacity>

        {/* Attach image — hidden in safe chat */}
        {!isSafeChat && (
          <TouchableOpacity
            style={[styles.sendButton, { marginRight: 3, paddingHorizontal: 3 }]}
            hitSlop={ICON_HIT_SLOP}
            onPress={handlePickImage}
            disabled={isSending || isBanned}
          >
            <Icon
              name="attach"
              size={20}
              color={isDark ? '#FFF' : '#000'}
            />
          </TouchableOpacity>
        )}

        {/* Stickers (hidden while the database has no sticker column) */}
        {stickersOn && (
          <TouchableOpacity
            style={[styles.sendButton, { marginRight: 3, paddingHorizontal: 3 }]}
            hitSlop={ICON_HIT_SLOP}
            onPress={() => setShowStickers(true)}
            disabled={isSending || isBanned}
            accessibilityLabel={t('chat.stickers.title')}
          >
            <Icon
              name="happy-outline"
              size={20}
              color={isDark ? '#FFF' : '#000'}
            />
          </TouchableOpacity>
        )}

        {isSafeChat ? (
          // No keyboard in safe chat: the box opens the message picker.
          <TouchableOpacity
            style={[styles.input, { justifyContent: 'center' }]}
            onPress={() => setShowTemplates(true)}
            disabled={isSending || isBanned}
            accessibilityRole="button"
          >
            <Text style={{ color: '#888' }} numberOfLines={1}>
              {isBanned
                ? t('chat.private_message_input.blocked_user')
                : t('chat.safe_chat.placeholder', { defaultValue: 'Tap to pick a message' })}
            </Text>
          </TouchableOpacity>
        ) : (
          <TextInput
            style={[styles.input, { color: isDark ? '#FFF' : '#000' }]}
            placeholder={isBanned ? t('chat.private_message_input.blocked_user') : t("chat.type_message")}
            placeholderTextColor="#888"
            value={input}
            onChangeText={value => { if (value.trim()) noteChat('chat_compose'); setInput(value); }}
            multiline
            maxLength={MAX_MESSAGE_LENGTH}
            editable={!isBanned} // Disable input if user is banned
          />
        )}
        <TouchableOpacity
          style={[
            styles.sendButton,
            {
              backgroundColor:
                hasContent && !isSending ? '#1E88E5' : config.colors.primary,
            },
          ]}
          onPress={handleSend}
          disabled={!hasContent || isSending || isBanned}
        >
          <Text style={styles.sendButtonText}>
            {isSending ? t("chat.sending") : t("chat.send")}
          </Text>
        </TouchableOpacity>
      </View>
      {imageUri && (
        <View
          style={{
            paddingHorizontal: 10,
            paddingTop: 4,
            flexDirection: 'row',
            alignItems: 'center',
          }}
        >
          <Text style={{ color: isDark ? '#ccc' : '#555', fontSize: 12 }}>
            {t('chat.message_common.image_attached')}
          </Text>

          <EditableThumb uri={imageUri} isDark={isDark} onEdit={() => openEditor(imageUri, (edited) => setImageUri((cur) => (cur === imageUri ? edited : cur)))} onRemove={() => setImageUri(null)} />
        </View>
      )}

      {/* Selected fruits indicator */}
      {hasFruits && (
        <View
          style={{
            paddingHorizontal: 10,
            paddingTop: 4,
            flexDirection: 'row',
            alignItems: 'center',
          }}
        >
          <Text style={{ color: isDark ? '#ccc' : '#555', fontSize: 12 }}>
            {t('chat.message_common.pets_selected', { count: selectedFruits.length })}
          </Text>

          <TouchableOpacity
            onPress={() => setSelectedFruits([])}
            style={{ marginLeft: 8 }}
          >
            <Icon
              name="close-circle"
              size={18}
              color={isDark ? '#ccc' : '#555'}
            />
          </TouchableOpacity>
        </View>
      )}

      {/* Quick Message Templates Modal */}
      <Modal
        visible={showTemplates}
        transparent={true}
        animationType="slide"
        onRequestClose={() => setShowTemplates(false)}
      >
        <TouchableOpacity
          style={{
            flex: 1,
            backgroundColor: 'rgba(0, 0, 0, 0.5)',
            justifyContent: 'flex-end',
          }}
          activeOpacity={1}
          onPress={() => setShowTemplates(false)}
        >
          <TouchableOpacity
            activeOpacity={1}
            style={{
              backgroundColor: isDark ? '#2C2C2C' : '#FFF',
              borderTopLeftRadius: 20,
              borderTopRightRadius: 20,
              maxHeight: isSafeChat ? '80%' : '60%',
              paddingTop: 20,
              paddingBottom: Math.max(insets.bottom, 16),
            }}
            onPress={(e) => e.stopPropagation()}
          >
            <View
              style={{
                flexDirection: 'row',
                justifyContent: 'space-between',
                alignItems: 'center',
                paddingHorizontal: 20,
                paddingBottom: 15,
                borderBottomWidth: 1,
                borderBottomColor: isDark ? '#444' : '#E0E0E0',
              }}
            >
              <Text
                style={{
                  fontSize: 18,
                  fontWeight: 'bold',
                  color: isDark ? '#FFF' : '#000',
                }}
              >
                {t('chat.private_message_input.quick_title')}
              </Text>
              <TouchableOpacity onPress={() => setShowTemplates(false)}>
                <Icon name="close" size={24} color={isDark ? '#FFF' : '#000'} />
              </TouchableOpacity>
            </View>
            {/* Share my Roblox name — only with a verified name, or (in safe
                chat) a hint saying how to get one. */}
            {(canShareGameId || isSafeChat) && (
              <TouchableOpacity
                onPress={handleSendGameId}
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  marginHorizontal: 15,
                  marginTop: 12,
                  padding: 12,
                  borderRadius: 10,
                  borderWidth: 1,
                  backgroundColor: canShareGameId ? (isDark ? '#1e3a5f' : '#eff6ff') : (isDark ? '#333' : '#f3f4f6'),
                  borderColor: canShareGameId ? (isDark ? '#2c5282' : '#bfdbfe') : (isDark ? '#444' : '#e5e7eb'),
                }}
              >
                <Icon name="game-controller" size={18} color={canShareGameId ? (isDark ? '#BFDBFE' : '#1D4ED8') : '#9CA3AF'} style={{ marginRight: 8 }} />
                <Text style={{ flex: 1, fontSize: 14, fontWeight: '600', color: canShareGameId ? (isDark ? '#BFDBFE' : '#1D4ED8') : '#9CA3AF' }}>
                  {canShareGameId
                    ? t('chat.safe_chat.share_game_id', { name: myGameId, defaultValue: 'Share my Roblox name: {{name}}' })
                    : t('chat.safe_chat.share_game_id_empty', { defaultValue: 'Verify your Roblox username in Settings to share it' })}
                </Text>
              </TouchableOpacity>
            )}
            <SectionList
              sections={templateSections}
              keyExtractor={(item) => item.id}
              stickySectionHeadersEnabled={false}
              renderSectionHeader={({ section }) => (
                <Text
                  style={{
                    paddingHorizontal: 15,
                    paddingTop: 14,
                    paddingBottom: 4,
                    fontSize: 12,
                    fontWeight: '700',
                    textTransform: 'uppercase',
                    color: isDark ? '#aaa' : '#666',
                  }}
                >
                  {section.title}
                </Text>
              )}
              renderItem={({ item }) => (
                <TouchableOpacity
                  style={{
                    padding: 15,
                    borderBottomWidth: 1,
                    borderBottomColor: isDark ? '#444' : '#E0E0E0',
                  }}
                  onPress={() => handleTemplateSelect(item)}
                >
                  <Text
                    style={{
                      fontSize: 15,
                      color: isDark ? '#FFF' : '#000',
                    }}
                  >
                    {t(item.key, { defaultValue: item.en })}
                  </Text>
                </TouchableOpacity>
              )}
              style={{ maxHeight: 400 }}
            />
          </TouchableOpacity>
        </TouchableOpacity>
      </Modal>

      <StickerPicker
        visible={showStickers && stickersOn}
        onClose={() => setShowStickers(false)}
        onSelect={handleSendSticker}
        isDark={isDark}
      />
      {editorElement}
    </View>
  );
};

export default PrivateMessageInput;
