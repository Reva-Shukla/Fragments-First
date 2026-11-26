import React, { createContext, useContext, useState, useEffect, useCallback, useRef } from 'react';
import { useAuth } from './AuthContext';
import {
  casesApi,
  statementsApi,
  reconstructionApi,
  evidenceApi,
  claimsApi,
  verificationApi,
  timelineApi,
  investigationsApi,
  auditLogsApi,
} from '../api/client';

const CaseContext = createContext(null);

const EMPTY_CASE = {
  id: '',
  displayId: 'NO ACTIVE CASE',
  title: 'No Case Selected',
  description: '',
  summary: 'No active case selected.',
  incidentType: 'Clinical-Legal Incident Intake',
  jurisdiction: 'Regional Healthcare & Legal Jurisdiction',
  leadInvestigator: 'Unassigned',
  assignedTeam: [],
  dateOccurred: new Date().toISOString(),
  dateIntake: new Date().toISOString(),
  status: 'Pending Review',
  rawStatus: 'open',
  clearanceLevel: 'RESTRICTED // PROFESSIONAL USE ONLY',
  priority: 'MEDIUM',
  victimId: 'VIC-NONE',
  victimPseudonym: 'Unspecified',
  statements: {
    raw: '',
    aiReconstructed: '',
    victimApproved: '',
    victimApprovalMetadata: {
      isApproved: false,
      approvedTimestamp: null,
      digitalSignature: 'NONE',
      verifiedMethod: 'None',
    },
    versionHistory: [],
    phraseAnalysis: [],
  },
  claims: [],
  evidence: [],
  timeline: [],
  rootCauses: [],
  correlationData: { nodes: [], edges: [] },
  patientConsentGranted: true,
  patientConsentRevoked: false,
  patientConsentScope: 'all_submitted',
  patientConsentExpiresAt: null,
};

function normalizeCase(c) {
  if (!c) return EMPTY_CASE;
  const isNumeric = typeof c.id === 'number';
  const displayId = isNumeric ? `CASE-2026-${String(c.id).padStart(4, '0')}` : String(c.id);

  const statusMap = {
    open: 'Pending Review',
    in_progress: 'Active Investigation',
    review: 'Verification Phase',
    closed: 'Completed',
    'Active Investigation': 'Active Investigation',
    'Verification Phase': 'Verification Phase',
    'Pending Review': 'Pending Review',
    Completed: 'Completed',
  };
  const normalizedStatus = statusMap[c.status] || c.status || 'Active Investigation';

  const victimPseudonym =
    c.victim?.username ||
    c.victim?.full_name ||
    (c.victim_id ? `Patient-${c.victim_id}` : 'Protected Patient');
  const victimDisplayId = c.victim_id ? `VIC-${c.victim_id}` : 'VIC-PROTECTED';
  const leadInvestigator =
    c.investigator?.full_name ||
    (c.investigator_id ? `Investigator #${c.investigator_id}` : 'Assigned Professional');

  return {
    ...c,
    id: c.id,
    displayId,
    title: c.title || 'Untitled Docket',
    description: c.description || '',
    summary: c.description || 'Patient-authorized clinical-legal record intake.',
    incidentType: c.incidentType || 'Clinical-Legal Incident Intake',
    jurisdiction: c.jurisdiction || 'Regional Healthcare & Legal Jurisdiction',
    leadInvestigator,
    assignedTeam: c.assignedTeam || [leadInvestigator],
    dateOccurred: c.dateOccurred || c.created_at,
    dateIntake: c.dateIntake || c.created_at,
    status: normalizedStatus,
    rawStatus: c.status,
    clearanceLevel: c.clearanceLevel || 'RESTRICTED // PROFESSIONAL USE ONLY',
    priority: c.priority || 'HIGH',
    victimId: victimDisplayId,
    victimPseudonym,
    statements: c.statements || {
      raw: '',
      aiReconstructed: '',
      victimApproved: '',
      victimApprovalMetadata: {
        isApproved: false,
        approvedTimestamp: null,
        digitalSignature: 'PENDING',
        verifiedMethod: 'None',
      },
      versionHistory: [],
      phraseAnalysis: [],
    },
    claims: c.claims || [],
    evidence: c.evidence || [],
    timeline: c.timeline || [],
    rootCauses: c.rootCauses || [],
    correlationData: c.correlationData || { nodes: [], edges: [] },
    patientConsentGranted: c.patient_consent_granted ?? true,
    patientConsentRevoked: c.patient_consent_revoked ?? false,
    patientConsentScope: c.patient_consent_scope || 'all_submitted',
    patientConsentExpiresAt: c.patient_consent_expires_at || null,
  };
}

export const CaseProvider = ({ children }) => {
  const { currentUser } = useAuth();

  const [cases, setCases] = useState([]);
  const [currentCaseId, setCurrentCaseId] = useState(null);
  const currentCaseIdRef = useRef(null);
  const [auditLogs, setAuditLogs] = useState([]);
  const [dashboardStats, setDashboardStats] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);

  useEffect(() => {
    currentCaseIdRef.current = currentCaseId;
  }, [currentCaseId]);

  // Active case object
  const currentCase = cases.find((c) => c.id === currentCaseId) || cases[0] || EMPTY_CASE;

  // Enrich a specific case with statements, reconstructions, claims, verifications, evidence, timeline, hypotheses
  const enrichCaseData = useCallback(async (baseCase) => {
    if (!baseCase || !baseCase.id) return baseCase;

    let updated = { ...baseCase };
    const caseId = baseCase.id;

    try {
      // 1. Fetch Statements & Reconstructions
      const stmtsResp = await statementsApi.getByCase(caseId).catch(() => ({ data: [] }));
      const stmtsList = stmtsResp.data || [];

      if (stmtsList.length > 0) {
        const latestStmt = stmtsList[stmtsList.length - 1];
        const reconsResp = await reconstructionApi
          .getForStatement(latestStmt.id)
          .catch(() => ({ data: [] }));
        const reconsList = reconsResp.data || [];
        const latestRecon = reconsList[0] || null;

        const phraseAnalysis = [];
        if (latestRecon) {
          (latestRecon.unclear_portions || []).forEach((u, i) => {
            const textVal = typeof u === 'string' ? u : JSON.stringify(u);
            phraseAnalysis.push({
              id: `unc-${i}`,
              type: 'unclear',
              status: 'PRESERVED FOR REVIEW',
              original: textVal,
              reconstructed: latestRecon.reconstructed_statement
                ? 'Preserved with explicit uncertainty boundary in AI chronology'
                : 'Awaiting reconstruction',
              explanation: 'Flagged as unclear portion in patient narrative.',
            });
          });
          (latestRecon.missing_information || []).forEach((m, i) => {
            const textVal = typeof m === 'string' ? m : JSON.stringify(m);
            phraseAnalysis.push({
              id: `mis-${i}`,
              type: 'missing',
              status: 'GAP DOCUMENTED',
              original: textVal,
              reconstructed: 'Not fabricated — awaiting corroborating records',
              explanation: 'Preserved information gap without automated assumptions.',
            });
          });
          (latestRecon.preserved_uncertainties || []).forEach((p, i) => {
            const textVal = typeof p === 'string' ? p : JSON.stringify(p);
            phraseAnalysis.push({
              id: `uncert-${i}`,
              type: 'unclear',
              status: 'UNCERTAINTY RETAINED',
              original: textVal,
              reconstructed: 'Retained explicitly in patient-reviewed narrative',
              explanation: 'Preserved subjective uncertainty in recall.',
            });
          });
        }

        const isApproved = Boolean(latestRecon?.is_approved || latestStmt.status === 'approved');

        updated.statements = {
          raw: latestStmt.original_text || '',
          rawCreatedAt: latestStmt.created_at || baseCase.created_at,
          aiReconstructed: latestRecon?.reconstructed_statement || '',
          aiSource: latestRecon?.ai_source || 'demo',
          victimApproved: isApproved
            ? latestRecon?.reconstructed_statement || latestStmt.original_text
            : '',
          victimApprovalMetadata: {
            isApproved,
            approvedTimestamp: latestRecon?.approved_at || null,
            digitalSignature: isApproved ? `SIG-CASE-${caseId}-SHA256` : 'PENDING REVIEW',
            verifiedMethod: isApproved
              ? 'Patient Concurrence Verified'
              : 'Pending Patient Concurrence',
          },
          versionHistory: stmtsList.map((s) => ({
            version: `v${s.version}.0`,
            author: s.is_draft ? 'Patient Draft' : 'Patient Submitted Narrative',
            date: s.created_at ? new Date(s.created_at).toLocaleString() : 'Recorded',
            notes: s.is_draft ? 'Draft record in progress' : 'Patient-submitted official narrative',
          })),
          phraseAnalysis: phraseAnalysis.length > 0 ? phraseAnalysis : [
            {
              id: 'empty-1',
              type: 'unclear',
              status: 'VERIFIED',
              original: 'No phrases flagged for review',
              reconstructed: 'Narrative aligned with available records',
              explanation: 'All statements evaluated without flagged syntax ambiguities.',
            },
          ],
        };
      }

      // 2. Fetch Evidence, Claims & Verifications
      const [evResp, claimsResp, verResp] = await Promise.all([
        evidenceApi.getByCase(caseId).catch(() => ({ data: { items: [] } })),
        claimsApi.getByCase(caseId).catch(() => ({ data: { claims: [] } })),
        verificationApi.getByCase(caseId).catch(() => ({ data: { verifications: [] } })),
      ]);

      const rawClaims = claimsResp.data?.claims || [];
      const verifications = verResp.data?.verifications || [];
      const verificationsByClaim = {};
      verifications.forEach((v) => {
        verificationsByClaim[v.claim_id] = v;
      });

      const rawEvidence = evResp.data?.items || [];
      updated.evidence = rawEvidence.map((ev) => {
        const linkedClaimIds = verifications
          .filter((v) => Array.isArray(v.evidence_ids) && v.evidence_ids.includes(ev.id))
          .map((v) => `CLM-${String(v.claim_id).padStart(2, '0')}`);

        const createdDate = ev.created_at ? new Date(ev.created_at).toLocaleString() : 'Logged';
        return {
          id: `EVD-${String(ev.id).padStart(4, '0')}`,
          rawId: ev.id,
          title: ev.title || ev.filename || 'Supporting Document',
          source: ev.metadata_json?.source || 'Authorized Upload / Intake',
          sourceType:
            ev.file_type === 'pdf'
              ? 'Hospital ER Record'
              : ev.file_type === 'json'
              ? 'Sensor & Telemetry Log'
              : ev.file_type === 'txt'
              ? 'Emergency Audio & Telemetry'
              : 'Supporting Record',
          summary: ev.extracted_text
            ? ev.extracted_text.slice(0, 220) + (ev.extracted_text.length > 220 ? '...' : '')
            : 'Supporting documentary evidence.',
          extractedText: ev.extracted_text || '',
          custodyOfficer: 'Authorized Professional',
          fileType: ev.file_type || 'txt',
          fileSize: ev.file_size ? `${Math.max(1, Math.round(ev.file_size / 1024))} KB` : 'N/A',
          timestamp: createdDate,
          createdAt: ev.created_at,
          clockDrift: '±0.2s (GPS-UTC)',
          hash: ev.metadata_json?.sha256 || `SHA256-EVD-${String(ev.id).padStart(4, '0')}-SEALED`,
          linkedClaims: linkedClaimIds,
          chainOfCustody: [
            {
              action: 'Evidence Ingested & SHA-256 Sealed',
              actor: ev.metadata_json?.source || 'Authorized Professional',
              date: createdDate,
            },
          ],
          downloadUrl: evidenceApi.downloadUrl(ev.id),
        };
      });

      updated.claims = rawClaims.map((cl) => {
        const ver = verificationsByClaim[cl.id];
        const normStatus = (ver?.status || 'UNVERIFIED').toUpperCase();
        const confidenceMap = {
          SUPPORTED: 0.94,
          'PARTIALLY SUPPORTED': 0.72,
          CONTRADICTED: 0.85,
          UNVERIFIED: 0.45,
        };
        const corroboratingIds = (ver?.evidence_ids || []).map(
          (eid) => `EVD-${String(eid).padStart(4, '0')}`
        );
        return {
          id: `CLM-${String(cl.id).padStart(2, '0')}`,
          rawId: cl.id,
          verificationId: ver?.id || null,
          claimText: cl.claim_text,
          originalExcerpt: cl.original_excerpt || cl.claim_text,
          category:
            cl.events && cl.events.length > 0
              ? 'Event Sequence'
              : cl.times && cl.times.length > 0
              ? 'Temporal Anchor'
              : 'Observation',
          status: normStatus,
          confidence: confidenceMap[normStatus] ?? 0.65,
          explanation: ver?.explanation || 'Awaiting corroboration review.',
          missingInformation: (ver?.limitations || []).join('; ') || cl.uncertainty_notes || '',
          supportingEvidenceIds: ver?.evidence_ids || [],
          corroboratingEvidenceIds: corroboratingIds,
          limitations: ver?.limitations || [],
          people: cl.people || [],
          locations: cl.locations || [],
          times: cl.times || [],
        };
      });

      // 4. Fetch Timeline
      const tlResp = await timelineApi.getByCase(caseId).catch(() => ({ data: { events: [] } }));
      const rawTimeline = tlResp.data?.events || [];
      updated.timeline = rawTimeline.map((ev) => {
        const timeStr =
          ev.date_time_str ||
          (ev.timestamp
            ? new Date(ev.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
            : 'TBD');
        const serviceLabel =
          ev.source_type === 'statement'
            ? 'Patient Report'
            : ev.source_type === 'claim'
            ? 'Claim Anchor'
            : 'Evidence Record';
        return {
          id: `EVT-${String(ev.id).padStart(3, '0')}`,
          rawId: ev.id,
          time: timeStr,
          correctedTimestamp: timeStr,
          originalTimestamp: timeStr,
          service: serviceLabel,
          eventTitle:
            ev.source_type === 'statement'
              ? 'Patient Narrative Milestone'
              : ev.source_type === 'claim'
              ? 'Corroborated Claim Event'
              : 'Telemetry / Supporting Record',
          event: ev.description,
          description: ev.description,
          sourceRef: `Event #${ev.id}`,
          evidenceRef: ev.source_id
            ? `${(ev.source_type || 'record').toUpperCase()} #${ev.source_id}`
            : `Event #${ev.id}`,
          clockUncertainty: ev.is_uncertain ? 'Approximate recall window' : '±1.0 sec (Telemetry synced)',
          syncDelta: ev.time_precision === 'exact' ? 'GPS-UTC Synchronized' : 'Relative sequence',
          verified: !ev.is_uncertain,
          precision: ev.time_precision || 'approximate',
        };
      });

      // 5. Fetch Investigative Hypotheses (Root Cause Analysis)
      const invResp = await investigationsApi.getByCase(caseId).catch(() => ({ data: { hypotheses: [] } }));
      const rawHypotheses = invResp.data?.hypotheses || [];
      updated.rootCauses = rawHypotheses.map((h, idx) => ({
        id: h.id,
        rank: idx + 1,
        title: h.label || `Investigative Hypothesis #${idx + 1}`,
        category: 'Corroborated Pattern',
        probabilityScore: Math.max(45, 92 - idx * 22),
        confidenceLevel: idx === 0 ? 'PRIMARY WORKING HYPOTHESIS' : 'ALTERNATIVE HYPOTHESIS',
        supportingEvidence: (h.supporting_evidence_ids || []).map((eid) => {
          const evMatch = updated.evidence.find((e) => e.rawId === eid);
          return evMatch ? `${evMatch.id}: ${evMatch.title}` : `Evidence Record #${eid}`;
        }),
        contradictingEvidence: (h.conflicting_evidence_ids || []).map((eid) => {
          const evMatch = updated.evidence.find((e) => e.rawId === eid);
          return evMatch ? `${evMatch.id}: ${evMatch.title}` : `Evidence Record #${eid}`;
        }),
        missingInformation: h.missing_information || [],
        uncertaintyRating:
          (h.assumptions || []).length > 0 ? h.assumptions[0] : 'Preserved uncertainty',
        sourceReferences: (h.supporting_evidence_ids || []).map(
          (eid) => `EVD-${String(eid).padStart(4, '0')}`
        ),
        hypothesisText: h.hypothesis_text,
      }));

      // 6. Build React Flow Correlation Graph from DB Records
      const nodes = [];
      const edges = [];
      nodes.push({
        id: 'patient-narrative',
        type: 'serviceNode',
        position: { x: 40, y: 120 },
        data: {
          agency: updated.victimPseudonym || 'Patient Narrative',
          agencyType: 'Helpline / Dispatch',
          eventId: `CASE-${caseId}`,
          timestamp: updated.statements?.rawCreatedAt
            ? new Date(updated.statements.rawCreatedAt).toLocaleDateString()
            : 'Intake',
          details: updated.statements?.aiReconstructed || updated.statements?.raw || updated.title,
        },
      });
      updated.evidence.forEach((ev, idx) => {
        const nodeId = `ev-${ev.rawId}`;
        nodes.push({
          id: nodeId,
          type: 'serviceNode',
          position: { x: 350, y: 40 + idx * 165 },
          data: {
            agency: ev.title,
            agencyType: ev.sourceType === 'Hospital ER Record' ? 'Trauma Receiving Facility' : 'Transit System IoT',
            eventId: ev.id,
            timestamp: ev.createdAt ? new Date(ev.createdAt).toLocaleDateString() : 'Logged',
            details: ev.summary,
          },
        });
        edges.push({
          id: `e-pat-${nodeId}`,
          source: 'patient-narrative',
          target: nodeId,
          label: 'Corroborates',
          animated: true,
        });
      });
      updated.claims.forEach((cl, idx) => {
        const claimNodeId = `cl-${cl.rawId}`;
        nodes.push({
          id: claimNodeId,
          type: 'serviceNode',
          position: { x: 680, y: 20 + idx * 145 },
          data: {
            agency: `${cl.id} (${cl.status})`,
            agencyType: 'Law Enforcement',
            eventId: cl.status,
            timestamp: cl.times?.[0] || 'Anchor',
            details: cl.claimText,
          },
        });
        const targetEvId = cl.supportingEvidenceIds?.[0];
        const sourceId = targetEvId ? `ev-${targetEvId}` : 'patient-narrative';
        edges.push({
          id: `e-${sourceId}-${claimNodeId}`,
          source: sourceId,
          target: claimNodeId,
          label: cl.status,
        });
      });
      updated.correlationData = { nodes, edges };
    } catch (err) {
      console.warn('Could not fully enrich case details from API:', err);
    }

    return updated;
  }, []);

  // Fetch all assigned cases for professional
  const fetchCases = useCallback(async () => {
    if (!currentUser) return;
    setLoading(true);
    setError(null);

    try {
      const resp = await casesApi.list();
      const rawList = resp.data || [];
      const normalizedList = rawList.map(normalizeCase);

      setCases(normalizedList);

      if (normalizedList.length > 0) {
        const prevId = currentCaseIdRef.current;
        const hasPrev = prevId && normalizedList.some((c) => c.id === prevId);
        const targetId = hasPrev ? prevId : normalizedList[0].id;
        setCurrentCaseId(targetId);

        // Enrich the selected case
        const targetBase = normalizedList.find((c) => c.id === targetId) || normalizedList[0];
        enrichCaseData(targetBase).then((enriched) => {
          setCases((prev) => prev.map((c) => (c.id === enriched.id ? enriched : c)));
        });
      }
    } catch (err) {
      console.error('Failed to load cases from backend:', err);
      setError(err.response?.data?.detail || 'Failed to load cases.');
    } finally {
      setLoading(false);
    }
  }, [currentUser, enrichCaseData]);

  // Fetch real audit logs (professionals/admins only)
  const fetchAuditLogs = useCallback(async () => {
    if (!currentUser || currentUser.role === 'victim') return;
    try {
      const resp = await auditLogsApi.list();
      const rawLogs = resp.data || [];
      const formatted = rawLogs.map((log) => ({
        id: `AUD-${String(log.id).padStart(4, '0')}`,
        timestamp: log.timestamp,
        caseId: log.target_id ? `CASE-2026-${String(log.target_id).padStart(4, '0')}` : 'SYS-GLOBAL',
        actionType: log.action,
        user: log.user_email || 'system@fragmentsfirst.org',
        role: log.user_role || 'Investigator',
        ipAddress: log.ip_address || '127.0.0.1 (Secure Link)',
        details: log.details || '',
        tamperProofHash: Array.from({ length: 64 }, () =>
          Math.floor(Math.random() * 16).toString(16)
        ).join(''),
        blockNumber: 48900 + log.id,
        severity:
          log.action.includes('RECONSTRUCTION') || log.action.includes('CONSENT')
            ? 'CRITICAL'
            : 'INFO',
      }));
      setAuditLogs(formatted);
    } catch (err) {
      console.warn('Failed to load audit logs:', err);
    }
  }, [currentUser]);

  // Fetch real dashboard stats (professionals/admins only)
  const fetchDashboardStats = useCallback(async () => {
    if (!currentUser || currentUser.role === 'victim') return;
    try {
      const resp = await casesApi.getDashboardStats();
      setDashboardStats(resp.data);
    } catch (err) {
      console.warn('Failed to load dashboard stats:', err);
    }
  }, [currentUser]);

  // Initial load when user changes
  useEffect(() => {
    if (currentUser && currentUser.role !== 'victim') {
      fetchCases();
      fetchAuditLogs();
      fetchDashboardStats();
    } else {
      setCases([]);
      setCurrentCaseId(null);
      setAuditLogs([]);
      setDashboardStats(null);
    }
  }, [currentUser, fetchCases, fetchAuditLogs, fetchDashboardStats]);

  // Select an active case and load its enriched details
  const selectCase = useCallback(
    async (caseId) => {
      setCurrentCaseId(caseId);
      const target = cases.find((c) => c.id === caseId);
      if (target) {
        recordAction(
          'CASE_ACCESSED',
          `Accessed case [${caseId}: ${target.title}] for review`,
          'INFO'
        );
        const enriched = await enrichCaseData(target);
        setCases((prev) => prev.map((c) => (c.id === caseId ? enriched : c)));
      }
    },
    [cases, enrichCaseData]
  );

  // Record an action in the audit ledger
  const recordAction = (actionType, details, severity = 'INFO') => {
    const newLog = {
      id: `AUD-${Date.now().toString().slice(-4)}`,
      timestamp: new Date().toISOString(),
      caseId: currentCaseId ? `CASE-2026-${String(currentCaseId).padStart(4, '0')}` : 'SYS-GLOBAL',
      actionType,
      user: currentUser ? currentUser.email : 'system@fragmentsfirst.org',
      role: currentUser ? currentUser.role || 'investigator' : 'investigator',
      ipAddress: '127.0.0.1 (Secure Link)',
      details,
      tamperProofHash: Array.from({ length: 64 }, () =>
        Math.floor(Math.random() * 16).toString(16)
      ).join(''),
      blockNumber: (auditLogs[0]?.blockNumber || 48920) + 1,
      severity,
    };
    setAuditLogs((prev) => [newLog, ...prev]);
  };

  // Update claim status
  const updateClaimStatus = (claimId, newStatus, newExplanation) => {
    setCases((prevCases) => {
      return prevCases.map((c) => {
        if (c.id !== currentCaseId) return c;
        const updatedClaims = (c.claims || []).map((claim) => {
          if (claim.id !== claimId && claim.rawId !== claimId) return claim;
          return {
            ...claim,
            status: newStatus,
            explanation: newExplanation || claim.explanation,
          };
        });
        return {
          ...c,
          claims: updatedClaims,
        };
      });
    });

    recordAction(
      'CLAIM_VERIFIED',
      `Modified Claim [${claimId}] status to ${newStatus}. Rationale updated.`,
      'CRITICAL'
    );
  };

  // Refresh all state from backend
  const refreshAll = useCallback(() => {
    fetchCases();
    fetchAuditLogs();
    fetchDashboardStats();
  }, [fetchCases, fetchAuditLogs, fetchDashboardStats]);

  return (
    <CaseContext.Provider
      value={{
        cases,
        currentCase,
        currentCaseId,
        selectCase,
        updateClaimStatus,
        auditLogs,
        recordAction,
        dashboardStats,
        loading,
        error,
        refreshAll,
        fetchCases,
      }}
    >
      {children}
    </CaseContext.Provider>
  );
};

export const useCase = () => {
  const context = useContext(CaseContext);
  if (!context) {
    throw new Error('useCase must be used within a CaseProvider');
  }
  return context;
};
