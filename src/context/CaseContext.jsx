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

function getApiErrorMessage(error) {
  const detail = error.response?.data?.detail;
  return typeof detail === 'string' ? detail : error.message || 'Request failed.';
}

const EMPTY_CASE = {
  id: '',
  displayId: 'NO ACTIVE CASE',
  title: 'No Case Selected',
  description: '',
  summary: 'No active case selected.',
  incidentType: 'Not provided',
  jurisdiction: 'Not provided',
  leadInvestigator: 'Unassigned',
  assignedTeam: [],
  dateOccurred: null,
  dateIntake: null,
  status: 'Not provided',
  rawStatus: null,
  clearanceLevel: 'Not specified',
  priority: 'Not provided',
  victimId: 'Not provided',
  victimPseudonym: 'Not provided',
  statements: {
    raw: '',
    aiReconstructed: '',
    victimApproved: '',
    victimApprovalMetadata: {
      isApproved: false,
      approvedTimestamp: null,
      approvedReconstructionId: null,
      hasApprovedVersion: false,
    },
    latestReconstruction: null,
    reconstructionHistory: [],
    versionHistory: [],
  },
  claims: [],
  evidence: [],
  timeline: [],
  rootCauses: [],
  correlationData: { nodes: [], edges: [] },
  patientConsentGranted: null,
  patientConsentRevoked: null,
  patientConsentScope: null,
  patientConsentExpiresAt: null,
  dataErrors: {},
};

function normalizeCase(c) {
  if (!c) return EMPTY_CASE;
  const displayId = String(c.id);

  const statusMap = {
    open: 'Open',
    in_progress: 'In progress',
    review: 'Under review',
    closed: 'Closed',
  };
  const normalizedStatus = statusMap[c.status] || c.status || 'Not provided';

  const victimPseudonym = c.victim?.username || 'Not provided';
  const leadInvestigator =
    c.investigator?.full_name ||
    (c.investigator_id ? `Investigator #${c.investigator_id}` : 'Unassigned');

  return {
    ...c,
    id: c.id,
    displayId,
    title: c.title || 'Untitled Docket',
    description: c.description || '',
    summary: c.description || 'No description provided.',
    incidentType: c.incidentType || 'Not provided',
    jurisdiction: c.jurisdiction || 'Not provided',
    leadInvestigator,
    assignedTeam: c.assignedTeam || [leadInvestigator],
    dateOccurred: c.dateOccurred || c.created_at || null,
    dateIntake: c.dateIntake || c.created_at || null,
    status: normalizedStatus,
    rawStatus: c.status,
    clearanceLevel: c.clearanceLevel || 'Not specified',
    priority: c.priority || 'Not provided',
    victimId: victimPseudonym,
    victimPseudonym,
    statements: c.statements || {
      raw: '',
      aiReconstructed: '',
      victimApproved: '',
      victimApprovalMetadata: {
        isApproved: false,
        approvedTimestamp: null,
        approvedReconstructionId: null,
        hasApprovedVersion: false,
      },
      latestReconstruction: null,
      reconstructionHistory: [],
      versionHistory: [],
    },
    claims: c.claims || [],
    evidence: c.evidence || [],
    timeline: c.timeline || [],
    rootCauses: c.rootCauses || [],
    correlationData: c.correlationData || { nodes: [], edges: [] },
    patientConsentGranted: c.patient_consent_granted ?? null,
    patientConsentRevoked: c.patient_consent_revoked ?? null,
    patientConsentScope: c.patient_consent_scope || null,
    patientConsentExpiresAt: c.patient_consent_expires_at || null,
    dataErrors: c.dataErrors || {},
  };
}

export const CaseProvider = ({ children }) => {
  const { currentUser } = useAuth();

  const [cases, setCases] = useState([]);
  const [currentCaseId, setCurrentCaseId] = useState(null);
  const currentCaseIdRef = useRef(null);
  const [auditLogs, setAuditLogs] = useState([]);
  const [auditLogsError, setAuditLogsError] = useState(null);
  const [dashboardStats, setDashboardStats] = useState(null);
  const [dashboardStatsError, setDashboardStatsError] = useState(null);
  const [loading, setLoading] = useState(false);
  const [caseDetailsLoading, setCaseDetailsLoading] = useState(false);
  const detailLoadRequestRef = useRef(0);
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
    const dataErrors = {};

    try {
      // 1. Fetch Statements & Reconstructions
      const stmtsResp = await statementsApi.getByCase(caseId).catch((error) => {
        dataErrors.statements = getApiErrorMessage(error);
        return { data: [] };
      });
      if (!Array.isArray(stmtsResp.data)) {
        dataErrors.statements = 'The narrative response was not in the expected format.';
      }
      const stmtsList = (Array.isArray(stmtsResp.data) ? stmtsResp.data : []).filter(
        (statement) => !statement.is_draft && statement.status !== 'draft'
      );

      if (stmtsList.length > 0) {
        const latestStmt = stmtsList[stmtsList.length - 1];
        const reconsResp = await reconstructionApi
          .getForStatement(latestStmt.id)
          .catch((error) => {
            dataErrors.reconstructions = getApiErrorMessage(error);
            return { data: [] };
          });
        if (!Array.isArray(reconsResp.data)) {
          dataErrors.reconstructions = 'The reconstruction response was not in the expected format.';
        }
        const reconsList = Array.isArray(reconsResp.data) ? reconsResp.data : [];
        const latestRecon = reconsList[0] || null;
        const approvedRecon = reconsList.find((reconstruction) => reconstruction.is_approved === true) || null;

        updated.statements = {
          raw: latestStmt.original_text || '',
          rawCreatedAt: latestStmt.created_at || baseCase.created_at,
          aiReconstructed: latestRecon?.reconstructed_statement || '',
          aiSource: latestRecon?.ai_source || null,
          victimApproved: approvedRecon?.reconstructed_statement || '',
          victimApprovalMetadata: {
            isApproved: latestRecon?.is_approved === true,
            approvedTimestamp: approvedRecon?.approved_at || null,
            approvedReconstructionId: approvedRecon?.id || null,
            hasApprovedVersion: Boolean(approvedRecon),
          },
          latestReconstruction: latestRecon,
          reconstructionHistory: reconsList,
          versionHistory: stmtsList.map((s) => ({
            version: `v${s.version}.0`,
            author: s.is_draft ? 'Patient Draft' : 'Patient Submitted Narrative',
            date: s.created_at ? new Date(s.created_at).toLocaleString() : 'Not provided',
            notes: s.is_draft ? 'Draft record in progress' : 'Patient-submitted official narrative',
          })),
        };
      } else if (!dataErrors.statements) {
        updated.statements = {
          raw: '',
          rawCreatedAt: null,
          aiReconstructed: '',
          aiSource: null,
          victimApproved: '',
          victimApprovalMetadata: {
            isApproved: false,
            approvedTimestamp: null,
            approvedReconstructionId: null,
            hasApprovedVersion: false,
          },
          latestReconstruction: null,
          reconstructionHistory: [],
          versionHistory: [],
        };
      }

      // 2. Fetch Evidence, Claims & Verifications
      const [evResp, claimsResp, verResp] = await Promise.all([
        evidenceApi.getByCase(caseId).catch((error) => {
          dataErrors.evidence = getApiErrorMessage(error);
          return { data: { items: [] } };
        }),
        claimsApi.getByCase(caseId).catch((error) => {
          dataErrors.claims = getApiErrorMessage(error);
          return { data: { claims: [] } };
        }),
        verificationApi.getByCase(caseId).catch((error) => {
          dataErrors.verifications = getApiErrorMessage(error);
          return { data: { verifications: [] } };
        }),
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

        const createdDate = ev.created_at ? new Date(ev.created_at).toLocaleString() : 'Not provided';
        return {
          id: `EVD-${String(ev.id).padStart(4, '0')}`,
          rawId: ev.id,
          title: ev.title || ev.filename || 'Supporting Document',
          source: ev.metadata_json?.source || 'Not provided',
          sourceType: ev.metadata_json?.source_type || ev.file_type || 'Not provided',
          summary: ev.extracted_text
            ? ev.extracted_text.slice(0, 220) + (ev.extracted_text.length > 220 ? '...' : '')
            : 'No extracted text available.',
          extractedText: ev.extracted_text || '',
          fileType: ev.file_type || 'Not provided',
          fileSize: ev.file_size ? `${Math.max(1, Math.round(ev.file_size / 1024))} KB` : 'Not provided',
          timestamp: createdDate,
          createdAt: ev.created_at,
          linkedClaims: linkedClaimIds,
          downloadUrl: evidenceApi.downloadUrl(ev.id),
        };
      });

      updated.claims = rawClaims.map((cl) => {
        const ver = verificationsByClaim[cl.id];
        const normStatus = ver?.status ? ver.status.toUpperCase() : 'NOT_EVALUATED';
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
          explanation: ver?.explanation || null,
          reviewerNotes: ver?.reviewer_notes || null,
          isReviewed: ver?.is_reviewed ?? null,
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
      const tlResp = await timelineApi.getByCase(caseId).catch((error) => {
        dataErrors.timeline = getApiErrorMessage(error);
        return { data: { events: [] } };
      });
      const rawTimeline = tlResp.data?.events || [];
      updated.timeline = rawTimeline.map((ev) => {
        const timeStr =
          ev.date_time_str ||
          (ev.timestamp
            ? new Date(ev.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
            : 'Not provided');
        const serviceLabel = ev.source_type || 'Not provided';
        return {
          id: `EVT-${String(ev.id).padStart(3, '0')}`,
          rawId: ev.id,
          time: timeStr,
          correctedTimestamp: null,
          originalTimestamp: timeStr,
          service: serviceLabel,
          eventTitle: 'Timeline entry',
          event: ev.description,
          description: ev.description,
          sourceRef: `Event #${ev.id}`,
          evidenceRef: ev.source_id
            ? `${(ev.source_type || 'record').toUpperCase()} #${ev.source_id}`
            : `Event #${ev.id}`,
          clockUncertainty: ev.is_uncertain ? 'Approximate' : 'Not provided',
          syncDelta: null,
          precision: ev.time_precision || 'Not provided',
        };
      });

      // 5. Fetch Investigative Hypotheses (Root Cause Analysis)
      const invResp = await investigationsApi.getByCase(caseId).catch((error) => {
        dataErrors.investigations = getApiErrorMessage(error);
        return { data: { hypotheses: [] } };
      });
      const rawHypotheses = invResp.data?.hypotheses || [];
      updated.rootCauses = rawHypotheses.map((h) => ({
        id: h.id,
        title: h.label || h.hypothesis_text || 'Untitled hypothesis',
        category: h.category || 'Not provided',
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
          (h.assumptions || []).length > 0 ? h.assumptions[0] : 'Not provided',
        sourceReferences: (h.supporting_evidence_ids || []).map(
          (eid) => `EVD-${String(eid).padStart(4, '0')}`
        ),
        hypothesisText: h.hypothesis_text,
      }));

      // 6. Build React Flow graph from explicitly linked records
      const nodes = [];
      const edges = [];
      if (updated.statements?.raw || updated.statements?.aiReconstructed) {
        nodes.push({
          id: 'patient-narrative',
          type: 'serviceNode',
          position: { x: 40, y: 120 },
          data: {
            agency: 'Patient Statement',
            agencyType: 'Supporting Record',
            eventId: updated.statements.rawCreatedAt || 'Not provided',
            timestamp: updated.statements.rawCreatedAt
              ? new Date(updated.statements.rawCreatedAt).toLocaleDateString()
              : 'Not provided',
            details: updated.statements.aiReconstructed || updated.statements.raw,
          },
        });
      }
      updated.evidence.forEach((ev, idx) => {
        const nodeId = `ev-${ev.rawId}`;
        nodes.push({
          id: nodeId,
          type: 'serviceNode',
          position: { x: 350, y: 40 + idx * 165 },
          data: {
            agency: ev.title,
            agencyType: 'Supporting Record',
            eventId: ev.id,
            timestamp: ev.createdAt ? new Date(ev.createdAt).toLocaleDateString() : 'Not provided',
            details: ev.summary,
          },
        });
      });
      updated.claims.forEach((cl, idx) => {
        const claimNodeId = `cl-${cl.rawId}`;
        nodes.push({
          id: claimNodeId,
          type: 'serviceNode',
          position: { x: 680, y: 20 + idx * 145 },
          data: {
            agency: cl.id,
            agencyType: 'Claim',
            eventId: cl.id,
            timestamp: cl.times?.[0] || 'Not provided',
            details: cl.claimText,
          },
        });
        const verification = verificationsByClaim[cl.rawId];
        (verification?.evidence_ids || []).forEach((evidenceId) => {
          if (!updated.evidence.some((ev) => ev.rawId === evidenceId)) return;
          edges.push({
            id: `e-ev-${evidenceId}-${claimNodeId}`,
            source: `ev-${evidenceId}`,
            target: claimNodeId,
            label: verification.status || 'Linked',
            data: {
              correlationReason: verification.explanation || null,
            },
          });
        });
      });
      updated.correlationData = { nodes, edges };
    } catch (err) {
      dataErrors.details = getApiErrorMessage(err);
      console.warn('Could not fully enrich case details from API:', err);
    }

    updated.dataErrors = dataErrors;
    return updated;
  }, []);

  const loadCaseDetails = useCallback(async (targetCase) => {
    const requestId = detailLoadRequestRef.current + 1;
    detailLoadRequestRef.current = requestId;
    setCaseDetailsLoading(true);
    try {
      const enriched = await enrichCaseData(targetCase);
      if (requestId === detailLoadRequestRef.current) {
        setCases((prev) => prev.map((c) => (c.id === enriched.id ? enriched : c)));
      }
    } finally {
      if (requestId === detailLoadRequestRef.current) {
        setCaseDetailsLoading(false);
      }
    }
  }, [enrichCaseData]);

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
        void loadCaseDetails(targetBase);
      } else {
        detailLoadRequestRef.current += 1;
        setCaseDetailsLoading(false);
      }
    } catch (err) {
      detailLoadRequestRef.current += 1;
      setCaseDetailsLoading(false);
      setCases([]);
      setCurrentCaseId(null);
      const detail = err.response?.data?.detail;
      setError(typeof detail === 'string' ? detail : 'Failed to load cases.');
    } finally {
      setLoading(false);
    }
  }, [currentUser, loadCaseDetails]);

  // Fetch real audit logs (professionals/admins only)
  const fetchAuditLogs = useCallback(async () => {
    if (!currentUser || currentUser.role === 'victim') return;
    setAuditLogsError(null);
    try {
      const resp = await auditLogsApi.list();
      if (!Array.isArray(resp.data)) {
        throw new Error('The audit log response was not in the expected format.');
      }
      const rawLogs = resp.data;
      const formatted = rawLogs.map((log) => ({
        id: `AUD-${String(log.id).padStart(4, '0')}`,
        timestamp: log.timestamp,
        caseId: log.target_id ? `${log.target_type} #${log.target_id}` : log.target_type || 'Not provided',
        actionType: log.action || 'Not provided',
        user: log.user_email || 'Not provided',
        role: log.user_role || 'Not provided',
        ipAddress: log.ip_address || null,
        details: log.details || 'Not provided',
      }));
      setAuditLogs(formatted);
    } catch (err) {
      setAuditLogs([]);
      setAuditLogsError(err.response?.data?.detail || err.message || 'Could not load audit records.');
    }
  }, [currentUser]);

  // Fetch real dashboard stats (professionals/admins only)
  const fetchDashboardStats = useCallback(async () => {
    if (!currentUser || currentUser.role === 'victim') return;
    setDashboardStatsError(null);
    try {
      const resp = await casesApi.getDashboardStats();
      setDashboardStats(resp.data);
    } catch (err) {
      setDashboardStats(null);
      setDashboardStatsError(err.response?.data?.detail || err.message || 'Could not load dashboard statistics.');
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
      setAuditLogsError(null);
      setDashboardStats(null);
      setDashboardStatsError(null);
      detailLoadRequestRef.current += 1;
      setCaseDetailsLoading(false);
    }
  }, [currentUser, fetchCases, fetchAuditLogs, fetchDashboardStats]);

  // Select an active case and load its enriched details
  const selectCase = useCallback(
    async (caseId) => {
      setCurrentCaseId(caseId);
      const target = cases.find((c) => c.id === caseId);
      if (target) {
        await loadCaseDetails(target);
      }
    },
    [cases, loadCaseDetails]
  );

  const updateClaimStatus = useCallback(async (claimId, newStatus, newExplanation) => {
    const claim = (currentCase.claims || []).find(
      (item) => item.id === claimId || item.rawId === claimId
    );
    if (!claim?.verificationId) {
      throw new Error('This claim has no saved assessment to review.');
    }

    const apiStatus = {
      SUPPORTED: 'Supported',
      'PARTIALLY SUPPORTED': 'Partially Supported',
      CONTRADICTED: 'Contradicted',
      UNVERIFIED: 'Unverified',
    }[newStatus];
    if (!apiStatus) {
      throw new Error('Select a supported review status.');
    }

    const { data } = await verificationApi.review(claim.verificationId, {
      status: apiStatus,
      reviewer_notes: newExplanation,
      is_reviewed: true,
    });
    if (!data?.id) {
      throw new Error('The server did not confirm the review update.');
    }

    const status = data.status.toUpperCase();
    setCases((prevCases) => {
      return prevCases.map((c) => {
        if (c.id !== currentCaseId) return c;
        const updatedClaims = (c.claims || []).map((claim) => {
          if (claim.id !== claimId && claim.rawId !== claimId) return claim;
          return {
            ...claim,
            status,
            reviewerNotes: data.reviewer_notes || null,
            isReviewed: data.is_reviewed,
          };
        });
        return {
          ...c,
          claims: updatedClaims,
        };
      });
    });
    return data;
  }, [currentCase, currentCaseId]);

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
        auditLogsError,
        dashboardStats,
        dashboardStatsError,
        loading,
        caseDetailsLoading,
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
