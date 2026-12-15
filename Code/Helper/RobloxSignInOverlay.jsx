/**
 * App-wide spinner while a Roblox sign-in finishes (2026-12-15). After the
 * Roblox page the app needs a few seconds to swap the code for a sign-in; the
 * sign-in sheet's button spins too, but the sheet may be closed by then
 * (onboarding step changed, app brought back from the background), so this
 * covers the screen until it is done. No text, so nothing to translate.
 */
import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Modal, StyleSheet, View } from 'react-native';
import { isRobloxSignInBusy, onRobloxSignInBusy } from './robloxLink';

export default function RobloxSignInOverlay() {
  const [busy, setBusy] = useState(isRobloxSignInBusy());
  useEffect(() => onRobloxSignInBusy(setBusy), []);
  if (!busy) return null;
  return (
    <Modal transparent visible animationType="fade" statusBarTranslucent onRequestClose={() => {}}>
      <View style={styles.backdrop}>
        <View style={styles.box}>
          <ActivityIndicator size="large" color="#fff" />
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.35)', alignItems: 'center', justifyContent: 'center' },
  box: { width: 88, height: 88, borderRadius: 20, backgroundColor: 'rgba(0,0,0,0.6)', alignItems: 'center', justifyContent: 'center' },
});
