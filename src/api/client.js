import axios from 'axios';

const API_BASE = (import.meta.env.VITE_API_URL || '/api').replace(/\/+$/, '');

const client = axios.create({
  baseURL: API_BASE,
  headers: {
    'Content-Type': 'application/json',
  },
  timeout: 30000,
});

// Attach JWT token to every authenticated request
client.interceptors.request.use(
  (config) => {
    const token = localStorage.getItem('ff_token');
    if (token) {
      config.headers.Authorization = `Bearer ${token}`;
    }
    return config;
  },
  (error) => Promise.reject(error)
);

// Global error handling — role-aware 401 redirection
client.interceptors.response.use(
  (response) => response,
  (error) => {
    if (error.response?.status === 401) {
      const requestUrl = error.config?.url || '';
      // Do not auto-redirect during login/register calls so form components can show invalid credential feedback
      const isAuthAttempt =
        requestUrl.includes('/auth/login') ||
        requestUrl.includes('/auth/register') ||
        requestUrl.includes('/auth/demo-session');

      const activeToken = localStorage.getItem('ff_token');
      const requestToken = error.config?.headers?.Authorization;
      if (!isAuthAttempt && activeToken && requestToken === `Bearer ${activeToken}`) {
        localStorage.removeItem('ff_token');
        localStorage.removeItem('ff_user');
        localStorage.removeItem('ff_demo_session');

        const pathname = window.location.pathname;
        if (pathname.startsWith('/victim') || pathname.startsWith('/patient')) {
          window.location.href = pathname.startsWith('/patient') ? '/patient/login' : '/victim/login';
        } else {
          window.location.href = pathname.startsWith('/professional') ? '/professional/login' : '/authority/login';
        }
      }
    }
    return Promise.reject(error);
  }
);

// ── Auth Endpoints ────────────────────────────────────────────────
export const authApi = {
  register: (data) => client.post('/auth/register', data),
  login: (data) => client.post('/auth/login', data),
  me: () => client.get('/auth/me'),
  logout: () => client.post('/auth/logout'),
  checkUsername: (username) => client.get('/auth/check-username', { params: { username } }),
  demoSession: (role, key) => client.post('/auth/demo-session', { role }, {
    headers: { 'Idempotency-Key': key },
  }),
  switchDemoRole: (role) => client.post('/auth/demo-switch', { role }),
  getDemoStatus: () => client.get('/auth/demo-status'),
};

// ── Cases Endpoints ───────────────────────────────────────────────
export const casesApi = {
  list: () => client.get('/cases'),
  create: (data) => client.post('/cases', data),
  get: (id) => client.get(`/cases/${id}`),
  update: (id, data) => client.put(`/cases/${id}`, data),
  assign: (id, investigatorId) => client.put(`/cases/${id}/assign`, { investigator_id: investigatorId }),
  activity: (id) => client.get(`/cases/${id}/activity`),
  getDashboardStats: () => client.get('/cases/dashboard/stats'),
  updateConsent: (id, data) => client.put(`/cases/${id}/consent`, data),
  getConsent: (id) => client.get(`/cases/${id}/consent`),
  consentReceipts: (id) => client.get(`/cases/${id}/consent/receipts`),
};

// ── Statements Endpoints ──────────────────────────────────────────
export const statementsApi = {
  submit: (data) => client.post('/statements', data),
  getByCase: (caseId) => client.get(`/statements/case/${caseId}`),
  getOne: (id) => client.get(`/statements/${id}`),
  update: (id, data) => client.put(`/statements/${id}`, data),
};

// ── Reconstruction Endpoints ──────────────────────────────────────
export const reconstructionApi = {
  submit: (statementId) =>
    client.post('/reconstruction/submit', { statement_id: statementId }, { timeout: 65000 }),
  getForStatement: (statementId) => client.get(`/reconstruction/statement/${statementId}`),
  getOne: (id) => client.get(`/reconstruction/${id}`),
  approve: (id, data) => client.post(`/reconstruction/${id}/approve`, data),
  correct: (id, notes) =>
    client.post(`/reconstruction/${id}/correct`, { correction_notes: notes }, { timeout: 65000 }),
};

// ── Evidence Endpoints ────────────────────────────────────────────
export const evidenceApi = {
  getByCase: (caseId) => client.get(`/evidence/case/${caseId}`),
  getOne: (id) => client.get(`/evidence/${id}`),
  upload: (caseId, file, title) => {
    const formData = new FormData();
    formData.append('case_id', String(caseId));
    formData.append('file', file);
    if (title) formData.append('title', title);
    return client.post('/evidence/upload', formData, {
      headers: { 'Content-Type': 'multipart/form-data' },
    });
  },
  delete: (id) => client.delete(`/evidence/${id}`),
  downloadUrl: (id) => `${API_BASE}/evidence/${id}/download`,
};

// ── Claims Endpoints ──────────────────────────────────────────────
export const claimsApi = {
  extract: (statementId) => client.post('/claims/extract', { statement_id: statementId }),
  getByCase: (caseId) => client.get(`/claims/case/${caseId}`),
  getOne: (id) => client.get(`/claims/${id}`),
};

// ── Verification Endpoints ────────────────────────────────────────
export const verificationApi = {
  run: (caseId) => client.post('/verification/run', { case_id: caseId }),
  getByCase: (caseId) => client.get(`/verification/case/${caseId}`),
  review: (verificationId, data) => client.put(`/verification/${verificationId}/review`, data),
};

// ── Contradictions Endpoints ──────────────────────────────────────
export const contradictionsApi = {
  detect: (caseId) => client.post(`/contradictions/detect/${caseId}`),
  getByCase: (caseId) => client.get(`/contradictions/case/${caseId}`),
};

// ── Timeline Endpoints ────────────────────────────────────────────
export const timelineApi = {
  generate: (caseId) => client.post(`/timeline/generate/${caseId}`),
  getByCase: (caseId) => client.get(`/timeline/case/${caseId}`),
  addEvent: (data) => client.post('/timeline/event', data),
};

// ── Investigations Endpoints ──────────────────────────────────────
export const investigationsApi = {
  generateHypotheses: (caseId, focusTopic) =>
    client.post('/investigations/hypotheses', { case_id: caseId, focus_topic: focusTopic }),
  counterfactual: (caseId, premise) =>
    client.post('/investigations/counterfactual', {
      case_id: caseId,
      counterfactual_premise: premise,
    }),
  getByCase: (caseId) => client.get(`/investigations/case/${caseId}`),
};

// ── Reports Endpoints ─────────────────────────────────────────────
export const reportsApi = {
  generate: (caseId, reportType = 'full_investigation') =>
    client.post('/reports/generate', { case_id: caseId, report_type: reportType }),
  getByCase: (caseId) => client.get(`/reports/case/${caseId}`),
  getOne: (id) => client.get(`/reports/${id}`),
  download: (id) => client.get(`/reports/${id}/download`, { responseType: 'blob' }),
};

// ── Audit Logs Endpoints ──────────────────────────────────────────
export const auditLogsApi = {
  list: (params = {}) => client.get('/audit-logs', { params }),
};

// ── Voice Transcription Endpoints ─────────────────────────────────
export const transcriptionApi = {
  status: () => client.get('/transcription/status'),
  transcribe: (
    audioBlob,
    { filename = 'voice-recording.webm', consentGranted = false, durationSeconds = null } = {},
  ) => {
    const formData = new FormData();
    formData.append('audio', audioBlob, filename);
    formData.append('consent_granted', String(Boolean(consentGranted)));
    if (durationSeconds !== null && durationSeconds !== undefined) {
      formData.append('duration_seconds', String(Math.round(durationSeconds * 10) / 10));
    }
    return client.post('/transcription/transcribe', formData, {
      headers: { 'Content-Type': 'multipart/form-data' },
      timeout: 70000,
    });
  },
};

// ── Users Endpoints ───────────────────────────────────────────────
export const usersApi = {
  getInvestigators: () => client.get('/users/investigators'),
  getOne: (id) => client.get(`/users/${id}`),
};

export default client;
