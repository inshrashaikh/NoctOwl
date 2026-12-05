import {
  getCityRiskAssessment,
  lookupRiskZone,
  type CityRiskAssessmentApiResponse,
  type RiskZoneLookupApiResponse,
} from '../api/risk';
import type { MapLocationPoint, SafeZoneItem } from '../store/tripStore';

export const MISSING_DATA_EPISTEMIC_NOTICE =
  'Important: Missing or sparse data does not mean an area is safe or dangerous.';

export type RiskIntelligenceResult =
  | {
      ok: true;
      summaryText: string;
      confidenceLabel: string;
      freshnessIso: string;
      status: CityRiskAssessmentApiResponse['status'];
      dataCoverageLabel: string;
      whyRecommended: string;
      verifiedFacts: string[];
      inferredInsights: string[];
      unknowns: string[];
      sources: string[];
      epistemicNotice: string;
    }
  | {
      ok: false;
      reason: 'offline' | 'fetch-failed';
      message: string;
      verifiedFacts: string[];
      unknowns: string[];
      epistemicNotice: string;
    };

/**
 * Fetches explainable, evidence-aware risk intelligence from NoctOwl's City Risk Engine.
 * Clearly distinguishes verified facts, inferred guidance, unknowns, and freshness.
 * Never fabricates risk scores or equates missing data with safety or danger.
 */
export async function fetchExplainableRiskIntelligence(
  location: MapLocationPoint | null,
  isOnline: boolean,
  isHinglish: boolean,
  options?: { safeZones?: SafeZoneItem[]; escapePlacesCount?: number },
): Promise<RiskIntelligenceResult> {
  const safeZones = options?.safeZones ?? [];
  const activeZones = safeZones.filter((z) => z.active);

  if (!isOnline) {
    return {
      ok: false,
      reason: 'offline',
      verifiedFacts:
        activeZones.length > 0
          ? [`${activeZones.length} local Safe Zone polygon(s) loaded in offline store.`]
          : ['Device is offline; local SOS dialer (112) and SMS templates remain available.'],
      unknowns: [
        'Live City Risk Engine feed is unreachable while offline.',
        'Spatial risk zone scores cannot be fetched without network access.',
      ],
      epistemicNotice: MISSING_DATA_EPISTEMIC_NOTICE,
      message: isHinglish
        ? `Aap abhi offline hain, isliye server se City Risk Engine ka data fetch nahi ho sakta. Main fake risk score nahi dikhaunga. ${MISSING_DATA_EPISTEMIC_NOTICE}`
        : `You are currently offline, so the City Risk Engine cannot be queried. I will not fabricate a risk score. ${MISSING_DATA_EPISTEMIC_NOTICE}`,
    };
  }

  try {
    const assessment = await getCityRiskAssessment(
      location ? { lat: location.lat, lon: location.lon } : undefined,
    );

    let zoneLookup: RiskZoneLookupApiResponse | null = null;
    if (location) {
      zoneLookup = await lookupRiskZone(location.lat, location.lon).catch(
        () => null,
      );
    }

    const verifiedFacts: string[] = [];
    const inferredInsights: string[] = [];
    const unknowns: string[] = [];
    const sources: string[] = [`City Risk Engine (${assessment.engine.version})`];

    if (zoneLookup?.matched && zoneLookup.zone) {
      sources.push('Spatial RiskZone Lookup');
      const topScore = zoneLookup.scores[0];
      if (topScore) {
        verifiedFacts.push(
          `Matched zone "${zoneLookup.zone.name}" (${zoneLookup.city?.name ?? 'City'}): published ${topScore.category} baseline ${topScore.riskScore.toFixed(1)} (${Math.round(topScore.confidence * 100)}% zone confidence).`,
        );
      } else {
        verifiedFacts.push(
          `Matched spatial zone "${zoneLookup.zone.name}", with zero scored incident rows for this time bucket.`,
        );
        unknowns.push('No scored incident rows exist for this zone & time bucket.');
      }
    } else if (location) {
      verifiedFacts.push(
        `Coordinates (${location.lat.toFixed(4)}, ${location.lon.toFixed(4)}) checked against RiskZone spatial index: no matching published zone.`,
      );
      unknowns.push('Exact GPS point falls outside indexed risk zones.');
    } else {
      unknowns.push('No GPS coordinates available for zone-level lookup.');
    }

    for (const indicator of assessment.contextualIndicators) {
      if (indicator.status === 'CONTEXTUAL' && indicator.value !== null) {
        verifiedFacts.push(
          `${indicator.label}: ${indicator.value}${indicator.unit ? ` ${indicator.unit}` : ''} (contextual city datum)`,
        );
      }
    }

    if (activeZones.length > 0) {
      sources.push('Local SafeZone Geofences');
      verifiedFacts.push(`${activeZones.length} user Safe Zone(s) active.`);
    }

    if (typeof options?.escapePlacesCount === 'number' && options.escapePlacesCount > 0) {
      sources.push('OpenStreetMap Overpass');
      verifiedFacts.push(
        `${options.escapePlacesCount} verified safe-haven facility/facilities found within 3.5 km.`,
      );
    }

    for (const miss of assessment.missingInformation.slice(0, 2)) {
      unknowns.push(`${miss.description}: ${miss.impact}`);
    }
    for (const lim of assessment.limitations.slice(0, 1)) {
      unknowns.push(lim);
    }

    if (!assessment.calculatedRisk.available) {
      unknowns.push(assessment.calculatedRisk.reason);
    }

    inferredInsights.push(
      assessment.status === 'INSUFFICIENT_DATA'
        ? 'Inference: Prioritize main arterial roads and pre-share your route because automated spatial scoring is unavailable.'
        : 'Inference: Keep Silent Guardian armed and verify well-lit staffed stops along the route.',
    );

    const dataCoverageLabel =
      zoneLookup?.matched && zoneLookup.scores.length > 0
        ? 'ZONE MATCHED'
        : assessment.contextualIndicators.some((i) => i.status === 'CONTEXTUAL')
          ? 'CITY CONTEXT ONLY'
          : 'MINIMAL COVERAGE';

    const whyRecommended = isHinglish
      ? `Verified facts (${verifiedFacts.length}), unknowns (${unknowns.length}). Main route recommendations verified geography aur safe-haven proximity par deta hoon—missing data ko safe nahi maanta.`
      : `Grounded in ${verifiedFacts.length} verified datum/data and ${unknowns.length} flagged uncertainty item(s). ${MISSING_DATA_EPISTEMIC_NOTICE}`;

    const summaryParts: string[] = [];
    if (verifiedFacts.length > 0) {
      summaryParts.push(`Verified: ${verifiedFacts.slice(0, 2).join(' ')}`);
    }
    summaryParts.push(
      `Status: ${assessment.status} (${assessment.dataConfidence.overall} confidence, coverage: ${dataCoverageLabel}).`,
    );
    if (unknowns.length > 0) {
      summaryParts.push(`Unknowns: ${unknowns[0]}`);
    }
    summaryParts.push(MISSING_DATA_EPISTEMIC_NOTICE);

    return {
      ok: true,
      summaryText: summaryParts.join(' '),
      confidenceLabel: assessment.dataConfidence.overall,
      freshnessIso: assessment.generatedAt,
      status: assessment.status,
      dataCoverageLabel,
      whyRecommended,
      verifiedFacts,
      inferredInsights,
      unknowns,
      sources,
      epistemicNotice: MISSING_DATA_EPISTEMIC_NOTICE,
    };
  } catch {
    return {
      ok: false,
      reason: 'fetch-failed',
      verifiedFacts: [],
      unknowns: ['City Risk Engine server request failed or timed out.'],
      epistemicNotice: MISSING_DATA_EPISTEMIC_NOTICE,
      message: isHinglish
        ? `City Risk Engine abhi reachable nahi hai. Bina verified data ke main koi risk score guess nahi kar sakta. ${MISSING_DATA_EPISTEMIC_NOTICE}`
        : `Could not reach the City Risk Engine right now. Without verified data, I cannot provide a risk score. ${MISSING_DATA_EPISTEMIC_NOTICE}`,
    };
  }
}
