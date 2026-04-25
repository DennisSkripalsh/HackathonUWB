import { callEvidencePayloadFromBridge } from '../src/types/callSession';

describe('call evidence schema gating compatibility', () => {
  it('parses schema v1 payload', () => {
    const payload = callEvidencePayloadFromBridge({
      schemaVersion: 1,
      callId: 'c1',
      endedAtMs: Date.now(),
      segments: [],
      textRiskEvents: [],
      aiTextMaxProb: 0.2,
      fraudMaxProb: 0.1,
      finalTextPoints: 0,
    });
    expect(payload.schemaVersion).toBe(1);
  });

  it('parses schema v2 payload with new fields', () => {
    const payload = callEvidencePayloadFromBridge({
      schemaVersion: 2,
      callId: 'c2',
      endedAtMs: Date.now(),
      segments: [],
      textRiskEvents: [
        {
          timestampMs: 10,
          aiTextProb: 0.1,
          fraudProb: 0.2,
          ruleHits: ['urgency'],
          reasonText: 'Possible scam urgency language.',
          confidence: 0.6,
          modelId: 'gemma2b_it',
          modelLatencyMs: 1234,
          awardedPoints: 1,
        },
      ],
      aiTextMaxProb: 0.4,
      fraudMaxProb: 0.7,
      textModelId: 'gemma2b_it',
      textModelLatencyMsP95Hint: 2100,
      finalTextPoints: 3,
    });
    expect(payload.schemaVersion).toBe(2);
    expect(payload.textModelId).toBe('gemma2b_it');
    expect(payload.textRiskEvents[0].modelLatencyMs).toBe(1234);
  });
});

