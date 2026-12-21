jest.mock('../Code/Helper/growthAnalytics', () => ({trackGrowthEvent: jest.fn()}));
import React from 'react';
import {act, create} from 'react-test-renderer';
import {useChatJourney} from '../Code/Helper/useChatJourney';
import {trackGrowthEvent} from '../Code/Helper/growthAnalytics';

test('repeated keystrokes and submits do not inflate the composer journey', () => {
  let note;
  function Composer() {
    note = useChatJourney('community');
    return null;
  }
  let tree;
  act(() => { tree = create(<Composer />); });
  note('chat_compose');
  note('chat_compose');
  act(() => tree.update(<Composer />));
  note('chat_compose');
  note('chat_send_attempt');
  note('chat_send_attempt');
  expect(trackGrowthEvent.mock.calls).toEqual([
    ['chat_compose', {room: 'community'}],
    ['chat_send_attempt', {room: 'community'}],
  ]);
  act(() => tree.unmount());
});
