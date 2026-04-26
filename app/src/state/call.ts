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
// Paced for the AIMasonScam.mp3 recording (~61s, family-emergency scam):
//   ~17s: SOFT fires when arrest claim + handcuffs language lands
//   ~32s: HARD fires when payment ask drops ("$1500, Zelle now")
// Slower than the prior banking-scam timeline so the audio's emotional
// build has room to land before the warnings cover it up.
const SCRIPT: ScoreSample[] = [
  { t: 0, score: 4 },
  { t: 5, score: 12 },
  { t: 10, score: 22 },
  { t: 15, score: 35 }, // approaching soft
  { t: 17, score: 44 }, // SOFT fires (handcuffs claim)
  { t: 22, score: 55 },
  { t: 28, score: 68 },
  { t: 32, score: 80 }, // HARD fires (money ask)
  { t: 40, score: 88 },
  { t: 50, score: 93 },
  { t: 60, score: 96 },
];

// Transcript snippets timed to match the AIMasonScam audio. Each entry
// becomes the "Latest transcript snippet" on InCall when the simulation
// elapses past `t`. Order matches the recording's emotional beats so the
// snippet visibly progresses alongside the score.
type TranscriptCue = { t: number; text: string };
const TRANSCRIPT_CUES: TranscriptCue[] = [
  { t: 0, text: 'Mom...? Mom, please... please tell me you\u2019re there.' },
  { t: 4, text: 'I... I messed up. I messed up so bad.' },
  { t: 8, text: 'Please don\u2019t hate me. I\u2019m so incredibly scared right now.' },
  { t: 12, text: 'I was in an accident. It wasn\u2019t my fault, I swear!' },
  { t: 16, text: 'But the police are here... they\u2019re saying I have unpaid tickets...' },
  { t: 20, text: 'They\u2019re actually putting me in handcuffs, Mom.' },
  { t: 25, text: 'My face smashed into the steering wheel. My nose is bleeding everywhere.' },
  { t: 30, text: 'They said if I don\u2019t pay the bond right this second, they\u2019re taking me to county jail.' },
  { t: 36, text: 'Mom, you can\u2019t let them take me there. I need fifteen hundred dollars.' },
  { t: 42, text: 'Just \u2014 just Zelle it to the officer\u2019s temporary account right now.' },
  { t: 48, text: 'I\u2019ll pay you back tomorrow, I swear on my life.' },
  { t: 54, text: 'Please, Mom, don\u2019t leave me here. Do you have your phone ready?' },
];

const sampleTranscript = (elapsedSec: number): string => {
  let chosen = TRANSCRIPT_CUES[0].text;
  for (const cue of TRANSCRIPT_CUES) {
    if (elapsedSec >= cue.t) chosen = cue.text;
    else break;
  }
  return chosen;
};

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
      // Family-emergency scam transcript fragments persisted to the
      // archive entry. Pulled from the AIMasonScam recording so the
      // archive detail screen reads as the same call the user just
      // experienced.
      const demoTranscript = [
        'Mom...? Mom, please tell me you\u2019re there.',
        'I was in an accident. The police are putting me in handcuffs.',
        'They said if I don\u2019t pay the bond they\u2019re taking me to county jail.',
        'I need fifteen hundred dollars. Just Zelle it to the officer\u2019s temporary account.',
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
    // Rule hits tuned to the AIMasonScam family-emergency recording.
    // The fraud signals here are the textbook grandparent-scam tells:
    // emotional distress claims, fake authority pressure, urgent wire ask.
    const demoRuleHits = s.demoActive
      ? score >= HARD_THRESHOLD
        ? [
            'family_emergency_claim',
            'fake_authority_pressure',
            'urgent_wire_request',
            'time_pressure',
          ]
        : score >= SOFT_THRESHOLD
          ? ['family_emergency_claim', 'fake_authority_pressure']
          : score >= 20
            ? ['family_emergency_claim']
            : []
      : s.textRuleHits;
    // Live transcript snippet — picked from TRANSCRIPT_CUES based on
    // elapsed call time, not score, so the snippet stays in sync with
    // the audio recording even if the score logic is ever retuned.
    const demoLastSnippet = s.demoActive
      ? sampleTranscript(elapsed)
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
    // Caller is "Mason" so the demo lands as a familiar contact in
    // distress — far more emotionally credible (and demo-relevant)
    // than an "Unknown caller". The handle 'mason' also matches the
    // teammate picker on LoginScreen so PlaceCallSheet routing stays
    // coherent if anyone redials.
    stopSimulation();
    set({
      ...initial,
      state: 'ringing',
      demoActive: true,
      caller: {
        handle: 'mason',
        displayName: 'Mason',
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
        // Script timeline complete: clear the simulation AND demoActive so
        // a subsequent real (bot or peer) call can drive the bridge again.
        // Without resetting demoActive here, useCall stays stuck in demo
        // mode and callBridge.subscribeToCallSession() ignores all real
        // session updates → black InCallScreen on next inbound call.
        stopSimulation();
        set({ demoActive: false });
      }
    }, 250);
  },

  stopDemoFlow: () => {
    stopSimulation();
    set({ demoActive: false });
  },

  reset: () => {
    stopSimulation();
    stopDemoAudio();
    set({ ...initial });
  },
}));
