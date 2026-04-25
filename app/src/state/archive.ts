/**
 * Archive store — persistent log of flagged calls.
 * useCall.end() pushes a record here when warningTier !== 'none'.
 *
 * Today: in-memory only. Day 2.5: hydrated from Mason's GET /calls/flagged.
 */
import { create } from 'zustand';
import type { Caller, WarningTier } from './call';

export type ScoreSample = { t: number; score: number };
export type TextRiskEvent = {
  timestampMs: number;
  aiTextProb: number;
  fraudProb: number;
  ruleHits: string[];
  awardedPoints: number;
};

export type FlaggedCallEvidence = {
  callId: string;
  endedAtMs: number;
  segments: Array<{
    startMs: number;
    endMs: number;
    text: string;
    asrConfidence: number;
    tokenCount: number;
  }>;
  textRiskEvents: TextRiskEvent[];
  aiTextMaxProb: number;
  fraudMaxProb: number;
  finalTextPoints: number;
};

export type FlaggedCall = {
  id: string;
  callId?: string;
  source?: 'seed' | 'native' | 'demo';
  caller: Caller;
  date: string; // human-readable (e.g. "Today, 2:14 PM")
  durationSec: number;
  tier: Exclude<WarningTier, 'none'>;
  peakScore: number;
  timeline: ScoreSample[];
  // Seed calls contain mocked transcript. Real native calls are evidence-backed.
  transcript: string[];
  transcriptSegments?: Array<{
    startMs: number;
    endMs: number;
    text: string;
    asrConfidence: number;
  }>;
  textRiskEvents?: TextRiskEvent[];
  aiTextMaxProb?: number;
  fraudMaxProb?: number;
  finalTextPoints?: number;
};

type Store = {
  flaggedCalls: FlaggedCall[];
  addFlaggedCall: (entry: Omit<FlaggedCall, 'id' | 'date'>) => void;
  upsertEvidence: (callId: string, evidence: FlaggedCallEvidence) => void;
  clear: () => void;
  getById: (id: string) => FlaggedCall | undefined;
};

const formatDate = (d: Date) => {
  const today = new Date();
  const isToday =
    d.getFullYear() === today.getFullYear() &&
    d.getMonth() === today.getMonth() &&
    d.getDate() === today.getDate();
  const time = d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  if (isToday) return `Today, ${time}`;
  return `${d.toLocaleDateString([], { month: 'short', day: 'numeric' })}, ${time}`;
};

// Seed with a couple of historical mocks so the Archives screen has texture
// even before the user runs the demo flow.
const seed: FlaggedCall[] = [
  {
    id: 'seed-1',
    source: 'seed',
    caller: {
      handle: 'unknown',
      displayName: 'IRS Refund Dept.',
      number: '+1 (888) 555-0102',
    },
    date: 'Yesterday, 11:03 AM',
    durationSec: 78,
    tier: 'hard',
    peakScore: 87,
    timeline: [
      { t: 0, score: 5 },
      { t: 8, score: 22 },
      { t: 18, score: 51 },
      { t: 32, score: 76 },
      { t: 45, score: 87 },
    ],
    transcript: [
      "Ma'am, this is the Internal Revenue Service.",
      'There is a federal warrant for your arrest.',
      'Please confirm your social security number.',
    ],
  },
  {
    id: 'seed-2',
    source: 'seed',
    caller: {
      handle: 'unknown',
      displayName: 'Unknown',
      number: '+1 (212) 555-0190',
    },
    date: 'Apr 22, 9:47 AM',
    durationSec: 25,
    tier: 'soft',
    peakScore: 52,
    timeline: [
      { t: 0, score: 8 },
      { t: 6, score: 28 },
      { t: 12, score: 41 },
      { t: 20, score: 52 },
    ],
    transcript: [
      'Hi, this is Sarah from your bank.',
      "We've detected suspicious activity on your account.",
    ],
  },
];

function isSeedEntry(call: FlaggedCall): boolean {
  return call.source === 'seed' || call.id.startsWith('seed-');
}

function transcriptFromEvidence(evidence: FlaggedCallEvidence): string[] {
  const lines = evidence.segments
    .map((segment) => segment.text.trim())
    .filter((line) => line.length > 0);
  return Array.from(new Set(lines)).slice(0, 8);
}

function transcriptSegmentsFromEvidence(
  evidence: FlaggedCallEvidence,
): FlaggedCall['transcriptSegments'] {
  return evidence.segments
    .map((segment) => ({
      startMs: segment.startMs,
      endMs: segment.endMs,
      text: segment.text.trim(),
      asrConfidence: segment.asrConfidence,
    }))
    .filter((segment) => segment.text.length > 0)
    .slice(0, 12);
}

export const useArchive = create<Store>((set, get) => ({
  flaggedCalls: seed,
  addFlaggedCall: entry => {
    const id =
      entry.callId && entry.callId.trim().length > 0
        ? `call-${entry.callId}`
        : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
    const date = formatDate(new Date());
    set(s => ({
      flaggedCalls: [
        { ...entry, source: entry.source ?? 'native', id, date },
        ...(s.flaggedCalls.every(isSeedEntry)
          ? []
          : s.flaggedCalls.filter(c => c.id !== id)),
      ],
    }));
  },
  upsertEvidence: (callId, evidence) => {
    if (!callId) return;
    set(s => {
      const transcript = transcriptFromEvidence(evidence);
      const transcriptSegments = transcriptSegmentsFromEvidence(evidence);
      let didUpdateExisting = false;
      const updated = s.flaggedCalls.map(call => {
        if (call.callId !== callId && call.id !== `call-${callId}`) {
          return call;
        }
        didUpdateExisting = true;
        return {
          ...call,
          source: 'native' as const,
          callId,
          transcript:
            transcript.length > 0
              ? transcript
              : call.source === 'native'
                ? []
                : call.transcript,
          transcriptSegments:
            (transcriptSegments?.length ?? 0) > 0
              ? transcriptSegments
              : call.source === 'native'
                ? []
                : call.transcriptSegments,
          textRiskEvents: evidence.textRiskEvents,
          aiTextMaxProb: evidence.aiTextMaxProb,
          fraudMaxProb: evidence.fraudMaxProb,
          finalTextPoints: evidence.finalTextPoints,
        };
      });
      if (didUpdateExisting) {
        return { flaggedCalls: updated };
      }
      return {
        flaggedCalls: [
          {
            id: `call-${callId}`,
            callId,
            source: 'native' as const,
            caller: {
              handle: 'unknown',
              displayName: 'Unknown caller',
              number: '',
            },
            date: formatDate(new Date(evidence.endedAtMs)),
            durationSec: 0,
            tier: evidence.finalTextPoints >= 8 ? 'hard' : 'soft',
            peakScore: 0,
            timeline: [],
            transcript,
            transcriptSegments,
            textRiskEvents: evidence.textRiskEvents,
            aiTextMaxProb: evidence.aiTextMaxProb,
            fraudMaxProb: evidence.fraudMaxProb,
            finalTextPoints: evidence.finalTextPoints,
          },
          ...(s.flaggedCalls.every(isSeedEntry) ? [] : s.flaggedCalls),
        ],
      };
    });
  },
  clear: () => set({ flaggedCalls: [] }),
  getById: id => get().flaggedCalls.find(c => c.id === id),
}));
