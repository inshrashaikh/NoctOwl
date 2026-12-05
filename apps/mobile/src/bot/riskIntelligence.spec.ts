import { getCityRiskAssessment, lookupRiskZone } from '../api/risk';
import { fetchExplainableRiskIntelligence } from './riskIntelligence';

jest.mock('../api/risk', () => ({
  getCityRiskAssessment: jest.fn(),
  lookupRiskZone: jest.fn(),
}));

describe('riskIntelligence', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('refuses to fabricate risk scores offline', async () => {
    const res = await fetchExplainableRiskIntelligence(null, false, false);
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.reason).toBe('offline');
    }
    expect(getCityRiskAssessment).not.toHaveBeenCalled();
  });

  it('reports real evidence, confidence, and INSUFFICIENT_DATA limitations honestly', async () => {
    (getCityRiskAssessment as jest.Mock).mockResolvedValueOnce({
      engine: {
        name: 'NoctOwl',
        version: '1.0',
        scope: 'CSMC',
        methodology: 'RULE_BASED_EXPLAINABLE_BASELINE',
      },
      requested: { lat: 19.88, lon: 75.34, scope: 'location' },
      status: 'INSUFFICIENT_DATA',
      calculatedRisk: {
        available: false,
        status: 'INSUFFICIENT_DATA',
        score: null,
        level: null,
        reason: 'No crime coordinate rows in dataset',
      },
      contextualIndicators: [
        {
          id: 'ind-1',
          domain: 'amenities',
          label: 'Streetlights Working',
          status: 'CONTEXTUAL',
          value: 82,
          unit: '%',
          confidence: 'MEDIUM',
          explanation: 'Citywide baseline',
          limitations: [],
        },
      ],
      missingInformation: [],
      dataConfidence: { overall: 'LOW', rationale: 'City aggregate only' },
      explanation: [],
      limitations: ['Static 2023 civic dataset'],
      generatedAt: '2026-12-05T17:00:00.000Z',
    });
    (lookupRiskZone as jest.Mock).mockResolvedValueOnce({
      matched: false,
      city: null,
      zone: null,
      scores: [],
    });

    const res = await fetchExplainableRiskIntelligence(
      { lat: 19.88, lon: 75.34, timestamp: '2026-12-05T17:00:00Z' },
      true,
      false,
      {
        safeZones: [
          {
            id: 'sz-1',
            name: 'Home Zone',
            geometry: { type: 'Polygon', coordinates: [] },
            radius: 300,
            centerLat: 19.88,
            centerLon: 75.34,
            color: '#22C55E',
            active: true,
          },
        ],
      },
    );

    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.status).toBe('INSUFFICIENT_DATA');
      expect(res.confidenceLabel).toBe('LOW');
      expect(res.dataCoverageLabel).toBe('CITY CONTEXT ONLY');
      expect(res.verifiedFacts.some((f) => f.includes('Streetlights Working: 82 %'))).toBe(true);
      expect(res.verifiedFacts.some((f) => f.includes('1 user Safe Zone'))).toBe(true);
      expect(res.inferredInsights.length).toBeGreaterThan(0);
      expect(res.unknowns.some((u) => u.includes('Static 2023 civic dataset'))).toBe(true);
      expect(res.epistemicNotice).toContain('does not mean an area is safe or dangerous');
    }
  });
});
