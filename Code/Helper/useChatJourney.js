import {useCallback, useRef} from 'react';
import {trackGrowthEvent} from './growthAnalytics';

// Distinct composing and send-intent milestones per mounted composer.
// No content, recipient, room ID or profile goes into analytics.
export function useChatJourney(room) {
  const seen = useRef(new Set());
  return useCallback(event => {
    if (seen.current.has(event)) return;
    seen.current.add(event);
    trackGrowthEvent(event, {room});
  }, [room]);
}
