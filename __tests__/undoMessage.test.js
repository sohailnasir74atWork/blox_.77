// Calculator undo: restores only when nothing changed since the remove/clear.
jest.mock('react-native-flash-message', () => ({ showMessage: jest.fn(), hideMessage: jest.fn() }));

const flash = require('react-native-flash-message');
const { makeUndo, showUndoMessage, UNDO_MS } = require('../Code/Helper/undoMessage');

describe('makeUndo', () => {
  const before = { has: ['Seer', null], wants: [null, null], step: 0 };
  const after = { has: [null, null], wants: before.wants, step: 0 };

  it('restores the snapshot when the calculator is unchanged', () => {
    const restore = jest.fn();
    const undo = makeUndo(before, after, () => after, restore);
    expect(undo()).toBe(true);
    expect(restore).toHaveBeenCalledWith(before);
  });

  it('does nothing once the player picked something else', () => {
    const restore = jest.fn();
    const undo = makeUndo(before, after, () => ({ ...after, has: ['Icewing', null] }), restore);
    expect(undo()).toBe(false);
    expect(restore).not.toHaveBeenCalled();
  });

  it('works only once', () => {
    const restore = jest.fn();
    const undo = makeUndo(before, after, () => after, restore);
    undo();
    expect(undo()).toBe(false);
    expect(restore).toHaveBeenCalledTimes(1);
  });
});

describe('showUndoMessage', () => {
  it('shows a 5 s top message and runs onUndo on tap', () => {
    const onUndo = jest.fn();
    showUndoMessage({ message: 'Seer removed', tapText: 'Tap to undo', onUndo });
    const opts = flash.showMessage.mock.calls[0][0];
    expect(opts.duration).toBe(UNDO_MS);
    expect(opts.message).toBe('Seer removed');
    opts.onPress();
    expect(flash.hideMessage).toHaveBeenCalled();
    expect(onUndo).toHaveBeenCalled();
  });
});
