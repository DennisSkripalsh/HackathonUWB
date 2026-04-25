/**
 * Archive store — persistent log of flagged calls.
 * useCall.end() pushes a record here when warningTier !== 'none'.
 *
 * Today: in-memory only. Day 2.5: hydrated from Mason's GET /calls/flagged.
 */
import { create } from 'zustand';
import type { Caller, WarningTier } from './call';

export type ScoreSample = { t: number; score: number };

export type FlaggedCall = {
  id: string;
  caller: Caller;
  date: string; // human-readable (e.g. "Today, 2:14 PM")
  durationSec: number;
  tier: Exclude<WarningTier, 'none'>;
  peakScore: number;
  timeline: ScoreSample[];
  // Mocked transcript snippets — replaced by real STT later.
  transcript: string[];
};

type Store = {
  flaggedCalls: FlaggedCall[];
  addFlaggedCall: (entry: Omit<FlaggedCall, 'id' | 'date'>) => void;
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

export const useArchive = create<Store>((set, get) => ({
  flaggedCalls: seed,
  addFlaggedCall: entry => {
    const id = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
    const date = formatDate(new Date());
    set(s => ({
      flaggedCalls: [{ ...entry, id, date }, ...s.flaggedCalls],
    }));
  },
  clear: () => set({ flaggedCalls: [] }),
  getById: id => get().flaggedCalls.find(c => c.id === id),
}));
