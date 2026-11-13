// Pure state machine: two consecutive non-matching recognitions offer touch choices (Req 14.4).
export type Outcome = 'match' | 'nomatch' | 'failure';

export interface SupervisorState { consecutiveMisses: number; offerTouchChoices: boolean }

export const initialSupervisor: SupervisorState = { consecutiveMisses: 0, offerTouchChoices: false };

export function feed(state: SupervisorState, outcome: Outcome): SupervisorState {
  if (outcome === 'match') return { consecutiveMisses: 0, offerTouchChoices: false };
  const consecutiveMisses = state.consecutiveMisses + 1;
  return { consecutiveMisses, offerTouchChoices: consecutiveMisses >= 2 };
}
