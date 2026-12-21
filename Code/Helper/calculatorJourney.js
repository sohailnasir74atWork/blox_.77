// One board starts with the first populated slot, including shared boards.
// Only a full reset or remount permits another completion.
export function measureBoard(board, give, get, valid, emit, now = Date.now()) {
  if (!give && !get) {
    board.start = undefined;
    board.done = false;
    return;
  }
  if (board.start === undefined) {
    board.start = now;
    emit('calculator_start');
  }
  if (give && get && valid && !board.done) {
    board.done = true;
    emit('calculator_complete', {
      elapsed_sec: Math.min(86400, Math.max(0, Math.floor((now - board.start) / 1000))),
    });
  }
}
