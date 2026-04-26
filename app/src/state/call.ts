/**
 * Call store — drives the entire call UX.
 * - state: idle | ringing | in_call
 * - warningTier: none | soft | hard
 * - score: 0..100 (drops in from Kenji's classifier later; mocked for now)
 * - caller: who's calling
 *
 * Hysteresis: once we hit hard, we don't downgrade. Once we hit soft,
 * we don't downgrade to none mid-call.
 *
 * Includes a scripted "demo flow" simulator so we can rehearse end-to-end
 * without a real call/audio stream.
 */
import { create } from 'zustand';
import { useArchive } from './archive';
import { startDemoAudio, stopDemoAudio } from '../services/demoAudio';

export type CallState = 'idle' | 'ringing' | 'in_call';
export type WarningTier = 'none' | 'soft' | 'hard';

export type Caller = {
  handle: string;
  displayName: string;
  number?: string;
};

export type ScoreSample = { t: number; score: number };

const clamp01 = (value: number): number => Math.max(0, Math.min(1, value));

type Store = {
  state: CallState;
  warningTier: WarningTier;
  caller: Caller | null;
  score: number;
  callStartedAt: number | null;
  textAiProb: number;
  textFraudProb: number;
  textRiskPoints: number;
  lastTranscriptSnippet: string;
  textRuleHits: string[];

  /**
   * True while a scripted demo flow is driving local state.
   * The callBridge respects this and pauses backend syncing so the demo
   * never gets clobbered by an idle CallSessionSnapshot from the service.
   */
  demoActive: boolean;

  // Captured during a call so we can persist it to the archive on end().
  scoreTimeline: ScoreSample[];

  ring: (caller: Caller) => void;
  answer: () => void;
  decline: () => void;
  end: () => void;

  // Mock helpers — pretend a score arrived from the scoring stream.
  setScore: (score: number) => void;
  triggerSoft: () => void;
  triggerHard: () => void;
  dismissWarning: () => void;

  // Run the full scripted demo flow:
  // ring -> (user accepts) -> score climbs through soft (~5s) and hard (~12s).
  startDemoFlow: () => void;
  stopDemoFlow: () => void;

  reset: () => void;
};

const SOFT_THRESHOLD = 40;
const HARD_THRESHOLD = 75;

export const THRESHOLDS = {
  soft: SOFT_THRESHOLD,
  hard: HARD_THRESHOLD,
};

const initial = {
  state: 'idle' as CallState,
  warningTier: 'none' as WarningTier,
  caller: null as Caller | null,
  score: 0,
  callStartedAt: null as number | null,
  textAiProb: 0,
  textFraudProb: 0,
  textRiskPoints: 0,
  lastTranscriptSnippet: '',
  textRuleHits: [] as string[],
  scoreTimeline: [] as ScoreSample[],
  demoActive: false,
};

// Demo simulator. Module-scoped so we can clean it up cleanly.
let simulationTimer: ReturnType<typeof setInterval> | null = null;
let simulationStart: number | null = null;
const stopSimulation = () => {
  if (simulationTimer) {
    clearInterval(simulationTimer);
    simulationTimer = null;
  }
  simulationStart = null;
};

// Hand-tuned scripted scam-call trajectory (seconds elapsed -> target score).
// Tune these to taste — they drive the demo's drama.
const SCRIPT: ScoreSample[] = [
  { t: 0, score: 4 },
  { t: 3, score: 18 },
  { t: 5, score: 32 }, // crossing toward soft
  { t: 6, score: 44 }, // SOFT fires
  { t: 9, score: 58 },
  { t: 11, score: 70 },
  { t: 12, score: 80 }, // HARD fires
  { t: 16, score: 88 },
  { t: 25, score: 92 },
];

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const sampleScript = (elapsedSec: number): number => {
  if (elapsedSec <= SCRIPT[0].t) return SCRIPT[0].score;
  for (let i = 1; i < SCRIPT.length; i++) {
    if (elapsedSec <= SCRIPT[i].t) {
      const a = SCRIPT[i - 1];
      const b = SCRIPT[i];
      const span = b.t - a.t;
      const ratio = span === 0 ? 1 : (elapsedSec - a.t) / span;
      return Math.round(lerp(a.score, b.score, ratio));
    }
  }
  return SCRIPT[SCRIPT.length - 1].score;
};

export const useCall = create<Store>((set, get) => ({
  ...initial,

  ring: caller => {
    stopSimulation();
    set({ ...initial, state: 'ringing', caller });
  },

  answer: () => {
    set({ state: 'in_call', callStartedAt: Date.now() });
    // If we're in the middle of a scripted demo, restart its clock from now
    // and kick off the canned scam-call audio so the demo is audible.
    if (simulationStart !== null) {
      simulationStart = Date.now();
      void startDemoAudio();
    }
  },

  decline: () => {
    stopSimulation();
    stopDemoAudio();
    set({ ...initial });
  },

  end: () => {
    const s = get();
    // Cut audio first so the user hears the hang-up land instantly even
    // if archive persistence below takes a frame.
    stopDemoAudio();
    // Persist the call to the archive if it was ever flagged.
    if (s.warningTier !== 'none' && s.caller) {
      const durationSec = s.callStartedAt
        ? Math.floor((Date.now() - s.callStartedAt) / 1000)
        : 0;
      const demoTranscript = [
        'Hello, this is your bank calling.',
        'We need to verify some recent activity on your account.',
        'Could you confirm your card number for me?',
      ];
      const snippet = s.lastTranscriptSnippet.trim();
      const transcript = s.demoActive
        ? (snippet ? [snippet, ...demoTranscript] : demoTranscript)
        : (snippet ? [snippet] : []);
      useArchive.getState().addFlaggedCall({
        source: s.demoActive ? 'demo' : 'native',
        caller: s.caller,
        durationSec,
        tier: s.warningTier as 'soft' | 'hard',
        peakScore: s.score,
        timeline:
          s.scoreTimeline.length > 0
            ? s.scoreTimeline
            : [{ t: 0, score: s.score }],
        transcript: Array.from(new Set(transcript)).slice(0, 8),
        aiTextMaxProb: s.textAiProb,
        fraudMaxProb: s.textFraudProb,
        finalTextPoints: s.textRiskPoints,
      });
    }
    stopSimulation();
    set({ ...initial });
  },

  setScore: score => {
    const s = get();
    let nextTier: WarningTier = s.warningTier;
    if (score >= HARD_THRESHOLD) nextTier = 'hard';
    else if (score >= SOFT_THRESHOLD && s.warningTier === 'none')
      nextTier = 'soft';
    const elapsed = s.callStartedAt
      ? Math.floor((Date.now() - s.callStartedAt) / 1000)
      : 0;

    // Demo-only text lane so RN screens can show live evidence without native events.
    const demoTextAiProb = s.demoActive ? clamp01(0.15 + score / 110) : s.textAiProb;
    const demoFraudProb = s.demoActive
      ? clamp01(0.1 + score / 120 + (score >= SOFT_THRESHOLD ? 0.08 : 0))
      : s.textFraudProb;
    const demoRuleHits = s.demoActive
      ? score >= HARD_THRESHOLD
        ? ['urgent_banking_verification', 'credential_request', 'payment_pressure']
        : score >= SOFT_THRESHOLD
          ? ['urgent_banking_verification', 'credential_request']
          : score >= 20
            ? ['urgent_banking_verification']
            : []
      : s.textRuleHits;
    const demoLastSnippet = s.demoActive
      ? score >= HARD_THRESHOLD
        ? 'Please verify your full card number so we can stop this charge.'
        : score >= SOFT_THRESHOLD
          ? 'We noticed unusual activity and need your account details now.'
          : 'This is your bank, we are reviewing your account.'
      : s.lastTranscriptSnippet;

    set({
      score,
      warningTier: nextTier,
      textAiProb: demoTextAiProb,
      textFraudProb: demoFraudProb,
      textRiskPoints: s.demoActive ? Math.max(0, Math.round(score / 8)) : s.textRiskPoints,
      textRuleHits: demoRuleHits,
      lastTranscriptSnippet: demoLastSnippet,
      scoreTimeline: [...s.scoreTimeline, { t: elapsed, score }],
    });
  },

  triggerSoft: () => {
    if (get().warningTier === 'none') {
      set({ warningTier: 'soft' });
    }
  },
  triggerHard: () => set({ warningTier: 'hard' }),
  dismissWarning: () => {
    /* soft is sticky — UI handles dismissal locally */
  },

  startDemoFlow: () => {
    // Kick off a ringing call — user must hit Accept to continue.
    stopSimulation();
    set({
      ...initial,
      state: 'ringing',
      demoActive: true,
      caller: {
        handle: 'unknown',
        displayName: 'Unknown caller',
        number: '+1 (415) 555-0114',
      },
    });
    // Mark the simulation start; the actual score climb begins on answer().
    simulationStart = Date.now();
    simulationTimer = setInterval(() => {
      const s = get();
      if (s.state !== 'in_call' || simulationStart == null) return;
      const elapsedSec = (Date.now() - simulationStart) / 1000;
      const target = sampleScript(elapsedSec);
      get().setScore(target);
      if (elapsedSec > SCRIPT[SCRIPT.length - 1].t + 5) {
        stopSimulation();
      }
    }, 250);
  },

  stopDemoFlow: () => {
    stopSimulation();
  },

  reset: () => {
    stopSimulation();
    stopDemoAudio();
    set({ ...initial });
  },
}));
