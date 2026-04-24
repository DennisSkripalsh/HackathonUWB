import React, { createContext, useContext, useReducer, useCallback } from 'react';

export type CallStatus = 'idle' | 'ringing' | 'connected' | 'ended';

export interface CallRecord {
  id: string;
  callerName: string;
  startTime: number;
  endTime?: number;
  finalScore: number;
  aiDetected: boolean;
}

export interface ScoreBreakdown {
  spectral: number;
  prosodic: number;
  silence: number;
}

interface CallState {
  status: CallStatus;
  currentCallId: string | null;
  callerName: string;
  score: number;
  breakdown: ScoreBreakdown;
  aiDetected: boolean;
  threshold: number;
  callHistory: CallRecord[];
}

type CallAction =
  | { type: 'INCOMING_CALL'; callId: string; callerName: string }
  | { type: 'CALL_CONNECTED' }
  | { type: 'CALL_ENDED' }
  | { type: 'SCORE_UPDATE'; score: number; breakdown: ScoreBreakdown }
  | { type: 'AI_DETECTED' }
  | { type: 'SET_THRESHOLD'; threshold: number }
  | { type: 'RESET' };

const initialState: CallState = {
  status: 'idle',
  currentCallId: null,
  callerName: '',
  score: 0,
  breakdown: { spectral: 0, prosodic: 0, silence: 0 },
  aiDetected: false,
  threshold: 15,
  callHistory: [],
};

function callReducer(state: CallState, action: CallAction): CallState {
  switch (action.type) {
    case 'INCOMING_CALL':
      return {
        ...state,
        status: 'ringing',
        currentCallId: action.callId,
        callerName: action.callerName,
        score: 0,
        breakdown: { spectral: 0, prosodic: 0, silence: 0 },
        aiDetected: false,
      };
    case 'CALL_CONNECTED':
      return { ...state, status: 'connected' };
    case 'CALL_ENDED': {
      const record: CallRecord | null = state.currentCallId
        ? {
            id: state.currentCallId,
            callerName: state.callerName,
            startTime: Date.now(),
            endTime: Date.now(),
            finalScore: state.score,
            aiDetected: state.aiDetected,
          }
        : null;
      return {
        ...state,
        status: 'ended',
        currentCallId: null,
        callHistory: record
          ? [record, ...state.callHistory]
          : state.callHistory,
      };
    }
    case 'SCORE_UPDATE':
      return {
        ...state,
        score: action.score,
        breakdown: action.breakdown,
      };
    case 'AI_DETECTED':
      return { ...state, aiDetected: true };
    case 'SET_THRESHOLD':
      return { ...state, threshold: action.threshold };
    case 'RESET':
      return { ...state, status: 'idle', score: 0, aiDetected: false };
    default:
      return state;
  }
}

interface CallContextValue extends CallState {
  dispatch: React.Dispatch<CallAction>;
}

const CallContext = createContext<CallContextValue | null>(null);

export function CallProvider({ children }: { children: React.ReactNode }) {
  const [state, dispatch] = useReducer(callReducer, initialState);
  return (
    <CallContext.Provider value={{ ...state, dispatch }}>
      {children}
    </CallContext.Provider>
  );
}

export function useCall(): CallContextValue {
  const ctx = useContext(CallContext);
  if (!ctx) {
    throw new Error('useCall must be used within CallProvider');
  }
  return ctx;
}
