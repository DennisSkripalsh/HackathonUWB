/**
 * Archive store — persistent log of flagged content across modalities.
 *
 * Modalities tracked:
 *   - Calls   (existing — populated from useCall.end + native evidence)
 *   - Videos  (mocked today; backend will feed via Scan / share extension)
 *   - Images  (mocked today; same future source)
 *   - Websites (mocked today; future: paste-URL scan + Safari extension)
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
  date: string;
  durationSec: number;
  tier: Exclude<WarningTier, 'none'>;
  peakScore: number;
  timeline: ScoreSample[];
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

// ─── New modalities ───

export type FlaggedMedia = {
  id: string;
  title: string;
  /** Where it came from — sender, channel, URL, etc. */
  source: string;
  /** Human-readable date, e.g. "Today, 3:11 PM". */
  date: string;
  /** ISO ms; used for sorting + time bucketing. */
  capturedAtMs: number;
  /** Aspect-ratio hint: 'square' for grid, 'portrait' / 'landscape'. */
  aspect?: 'square' | 'portrait' | 'landscape';
  /** Placeholder swatch color for the thumbnail (hex / rgba). */
  swatch: string;
  /** AI probability 0..1 — drives the badge color in the gallery. */
  aiProb: number;
  tier: Exclude<WarningTier, 'none'>;
  /** Optional duration for videos. */
  durationSec?: number;
  /** Mocked detection reason / summary. */
  reason: string;
};

export type FlaggedWebsite = {
  id: string;
  url: string;
  domain: string;
  date: string;
  capturedAtMs: number;
  reason: string;
  tier: Exclude<WarningTier, 'none'>;
  /** AI / phishing probability 0..1. */
  riskProb: number;
};

type Store = {
  flaggedCalls: FlaggedCall[];
  flaggedVideos: FlaggedMedia[];
  flaggedImages: FlaggedMedia[];
  flaggedWebsites: FlaggedWebsite[];
  addFlaggedCall: (entry: Omit<FlaggedCall, 'id' | 'date'>) => void;
  upsertEvidence: (callId: string, evidence: FlaggedCallEvidence) => void;
  clear: () => void;
  getById: (id: string) => FlaggedCall | undefined;
  getMediaById: (id: string) => FlaggedMedia | undefined;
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

// ─── Seed: calls ───
const seedCalls: FlaggedCall[] = [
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

// ─── Seed: videos ───
const seedVideos: FlaggedMedia[] = [
  {
    id: 'vid-1',
    title: 'CEO video message',
    source: 'WhatsApp · Mom',
    date: 'Today, 2:14 PM',
    capturedAtMs: Date.now() - 1000 * 60 * 32,
    aspect: 'portrait',
    swatch: '#1F2A56',
    aiProb: 0.92,
    tier: 'hard',
    reason: 'Synthetic face detected · lip-sync drift',
  },
  {
    id: 'vid-2',
    title: 'Family video',
    source: 'Forwarded · uncle@gmail',
    date: 'Today, 11:08 AM',
    capturedAtMs: Date.now() - 1000 * 60 * 60 * 5,
    aspect: 'square',
    swatch: '#2A3F5C',
    aiProb: 0.41,
    tier: 'soft',
    reason: 'Possible re-encoding artifacts',
  },
  {
    id: 'vid-3',
    title: 'Crypto promo',
    source: 'Telegram · channel',
    date: 'Yesterday, 8:22 PM',
    capturedAtMs: Date.now() - 1000 * 60 * 60 * 18,
    aspect: 'landscape',
    swatch: '#3B2D5E',
    aiProb: 0.97,
    tier: 'hard',
    reason: 'Likely Sora generation · public-figure impersonation',
  },
  {
    id: 'vid-4',
    title: 'Concert clip',
    source: 'iMessage · Alex',
    date: 'Apr 23, 6:12 PM',
    capturedAtMs: Date.now() - 1000 * 60 * 60 * 24 * 2,
    aspect: 'portrait',
    swatch: '#244C3B',
    aiProb: 0.18,
    tier: 'soft',
    reason: 'Low-confidence flag — review',
  },
  {
    id: 'vid-5',
    title: 'Doctor explainer',
    source: 'Facebook · forwarded',
    date: 'Apr 22, 4:00 PM',
    capturedAtMs: Date.now() - 1000 * 60 * 60 * 24 * 3,
    aspect: 'square',
    swatch: '#5E2D2D',
    aiProb: 0.84,
    tier: 'hard',
    reason: 'Synthetic narration · medical-misinfo pattern',
  },
  {
    id: 'vid-6',
    title: 'Dance challenge',
    source: 'TikTok DM · Tara',
    date: 'Apr 21, 9:44 AM',
    capturedAtMs: Date.now() - 1000 * 60 * 60 * 24 * 4,
    aspect: 'portrait',
    swatch: '#5E4A2D',
    aiProb: 0.36,
    tier: 'soft',
    reason: 'Voice mismatch with profile history',
  },
];

// ─── Seed: images ───
const seedImages: FlaggedMedia[] = [
  {
    id: 'img-1',
    title: 'Receipt screenshot',
    source: 'iMessage · Mom',
    date: 'Today, 12:48 PM',
    capturedAtMs: Date.now() - 1000 * 60 * 60 * 4,
    aspect: 'portrait',
    swatch: '#4A3F2D',
    aiProb: 0.71,
    tier: 'hard',
    reason: 'Likely doctored — text consistency anomalies',
  },
  {
    id: 'img-2',
    title: 'Property listing',
    source: 'Email · craigslist@…',
    date: 'Yesterday, 6:33 PM',
    capturedAtMs: Date.now() - 1000 * 60 * 60 * 22,
    aspect: 'landscape',
    swatch: '#2D5A4A',
    aiProb: 0.88,
    tier: 'hard',
    reason: 'Diffusion artifacts in window reflections',
  },
  {
    id: 'img-3',
    title: 'Selfie',
    source: 'Instagram DM',
    date: 'Yesterday, 1:14 PM',
    capturedAtMs: Date.now() - 1000 * 60 * 60 * 27,
    aspect: 'square',
    swatch: '#3F2D5C',
    aiProb: 0.34,
    tier: 'soft',
    reason: 'Low-confidence — possible face-swap traces',
  },
  {
    id: 'img-4',
    title: 'News meme',
    source: 'Facebook · forwarded',
    date: 'Apr 23, 9:12 AM',
    capturedAtMs: Date.now() - 1000 * 60 * 60 * 24 * 2,
    aspect: 'square',
    swatch: '#2D3F5A',
    aiProb: 0.62,
    tier: 'soft',
    reason: 'Composited — sources inconsistent',
  },
  {
    id: 'img-5',
    title: 'Charity poster',
    source: 'WhatsApp group',
    date: 'Apr 22, 10:01 AM',
    capturedAtMs: Date.now() - 1000 * 60 * 60 * 24 * 3,
    aspect: 'portrait',
    swatch: '#5C2D3F',
    aiProb: 0.95,
    tier: 'hard',
    reason: 'Stable Diffusion signature · phishing CTA',
  },
  {
    id: 'img-6',
    title: 'Concert pic',
    source: 'iMessage · Alex',
    date: 'Apr 21, 11:30 PM',
    capturedAtMs: Date.now() - 1000 * 60 * 60 * 24 * 4,
    aspect: 'landscape',
    swatch: '#5C4F2D',
    aiProb: 0.12,
    tier: 'soft',
    reason: 'Re-saved — provenance unverified',
  },
];

// ─── Seed: websites ───
const seedWebsites: FlaggedWebsite[] = [
  {
    id: 'site-1',
    url: 'https://chase-account-alert.io/secure',
    domain: 'chase-account-alert.io',
    date: 'Today, 1:05 PM',
    capturedAtMs: Date.now() - 1000 * 60 * 60 * 3,
    reason: 'Domain mimics Chase · cert age 4 days · login form harvests',
    tier: 'hard',
    riskProb: 0.96,
  },
  {
    id: 'site-2',
    url: 'https://prize-claim-247.win/?utm=fb',
    domain: 'prize-claim-247.win',
    date: 'Yesterday, 7:48 PM',
    capturedAtMs: Date.now() - 1000 * 60 * 60 * 23,
    reason: 'Sweepstakes scam · payment page upfront',
    tier: 'hard',
    riskProb: 0.91,
  },
  {
    id: 'site-3',
    url: 'https://news-pulse-daily.co/article/123',
    domain: 'news-pulse-daily.co',
    date: 'Apr 23, 2:18 PM',
    capturedAtMs: Date.now() - 1000 * 60 * 60 * 24 * 2,
    reason: 'AI-generated content farm · no editorial trail',
    tier: 'soft',
    riskProb: 0.58,
  },
  {
    id: 'site-4',
    url: 'https://medicare-eligibility.help/check',
    domain: 'medicare-eligibility.help',
    date: 'Apr 22, 11:44 AM',
    capturedAtMs: Date.now() - 1000 * 60 * 60 * 24 * 3,
    reason: 'Brand impersonation · collects DOB + SSN',
    tier: 'hard',
    riskProb: 0.93,
  },
  {
    id: 'site-5',
    url: 'https://wallet-restore-tools.app/seed',
    domain: 'wallet-restore-tools.app',
    date: 'Apr 21, 4:09 PM',
    capturedAtMs: Date.now() - 1000 * 60 * 60 * 24 * 4,
    reason: 'Crypto-drainer template · seed-phrase form',
    tier: 'hard',
    riskProb: 0.99,
  },
];

function isSeedEntry(call: FlaggedCall): boolean {
  return call.source === 'seed' || call.id.startsWith('seed-');
}

function transcriptFromEvidence(evidence: FlaggedCallEvidence): string[] {
  const lines = evidence.segments
    .map(segment => segment.text.trim())
    .filter(line => line.length > 0);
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
  flaggedCalls: seedCalls,
  flaggedVideos: seedVideos,
  flaggedImages: seedImages,
  flaggedWebsites: seedWebsites,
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
  getMediaById: id => {
    const s = get();
    return (
      s.flaggedVideos.find(m => m.id === id) ??
      s.flaggedImages.find(m => m.id === id)
    );
  },
}));
