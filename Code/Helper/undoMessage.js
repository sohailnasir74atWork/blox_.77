// undoMessage.js — "Kitsune removed · Tap to undo" for the calculator
// (2026-11-29, features LOG "Calculator undo"). Shared file: identical in
// MM2 and Blox (Adopt Me waits for the owner's yes on UI changes).
//
// Uses the app's existing top flash message, so it never sits over the bottom
// banner ad and never moves the calculator layout.
//
// makeUndo() is the safety part: Undo restores the snapshot ONLY if the
// calculator still looks exactly like it did right after the remove / clear.
// If the player has picked something since, Undo does nothing — it can never
// throw away newer picks.
import { showMessage, hideMessage } from 'react-native-flash-message';

export const UNDO_MS = 5000;

/**
 * @param {object} snap     what to restore, e.g. { has, wants, step }
 * @param {object} after    the state right after the action, same shape (arrays compared by identity)
 * @param {Function} getNow returns the current state, same shape
 * @param {Function} restore called with snap when undo is still safe
 * @returns {Function} undo — true when it restored, false when it was stale
 */
export const makeUndo = (snap, after, getNow, restore) => {
  let used = false;
  return () => {
    if (used) return false;
    const now = getNow() || {};
    const same = Object.keys(after).every((k) => now[k] === after[k]);
    if (!same) return false;
    used = true;
    restore(snap);
    return true;
  };
};

/** Show the message; tapping it runs onUndo. */
export const showUndoMessage = ({ message, tapText, onUndo }) => {
  showMessage({
    message,
    description: tapText,
    type: 'info',
    icon: 'none',
    duration: UNDO_MS,
    hideOnPress: true,
    onPress: () => {
      hideMessage();
      onUndo?.();
    },
  });
};
