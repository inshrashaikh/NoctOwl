import { apiClient } from './client';

export type ConfidenceLevel = 'LOW' | 'MEDIUM' | 'HIGH' | 'NOT_APPLICABLE';

export interface CityRiskContextualIndicator {
  id: string;
  domain: string;
  label: string;
  status: 'CONTEXTUAL' | 'EXCLUDED' | 'UNAVAILABLE';
  value: string | number | null;
  unit?: string;
  confidence: ConfidenceLevel;
  explanation: string;
  limitations: string[];
}

export interface CityRiskAssessmentApiResponse {
  engine: {
    name: string;
    version: string;
    scope: 'CSMC';
    methodology: 'RULE_BASED_EXPLAINABLE_BASELINE';
  };
  requested: {
    lat?: number;
    lon?: number;
    scope: 'city' | 'location';
  };
  status: 'OK' | 'INSUFFICIENT_DATA' | 'PARTIAL';
  calculatedRisk: {
    available: false;
    status: 'INSUFFICIENT_DATA';
    score: null;
    level: null;
    reason: string;
  };
  contextualIndicators: CityRiskContextualIndicator[];
  missingInformation: Array<{
    id: string;
    description: string;
    impact: string;
  }>;
  dataConfidence: {
    overall: ConfidenceLevel;
    rationale: string;
  };
  explanation: string[];
  limitations: string[];
  generatedAt: string;
}

export interface RiskZoneLookupApiResponse {
  matched: boolean;
  city: { id: string; name: string; timezone: string } | null;
  zone: {
    id: string;
    name: string;
    zoneType: string;
    centroidLat: number;
    centroidLon: number;
  } | null;
  scores: Array<{
    id: string;
    category: string;
    timeBucket: string;
    dayType: string;
    riskScore: number;
    confidence: number;
    effectiveFrom: string;
  }>;
}

export async function getCityRiskAssessment(params?: {
  lat?: number;
  lon?: number;
}): Promise<CityRiskAssessmentApiResponse> {
  const query =
    params?.lat !== undefined && params?.lon !== undefined
      ? `?lat=${encodeURIComponent(params.lat)}&lon=${encodeURIComponent(params.lon)}`
      : '';
  const res = await apiClient.get<CityRiskAssessmentApiResponse>(
    `/risk/city-assessment${query}`,
  );
  return res.data;
}

export async function lookupRiskZone(
  lat: number,
  lon: number,
): Promise<RiskZoneLookupApiResponse> {
  const res = await apiClient.get<RiskZoneLookupApiResponse>(
    `/risk/zones/lookup?lat=${encodeURIComponent(lat)}&lon=${encodeURIComponent(lon)}`,
  );
  return res.data;
}
