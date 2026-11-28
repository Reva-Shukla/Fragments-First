import React, { lazy, Suspense } from 'react';
import { BrowserRouter, Routes, Route, Navigate, Outlet } from 'react-router-dom';
import { AuthProvider, useAuth } from './context/AuthContext';
import { CaseProvider } from './context/CaseContext';
import { AppLayout } from './components/layout/AppLayout';
import { ErrorBoundary } from './components/common/ErrorBoundary';
import { ProtectedRoute } from './components/ProtectedRoute';
import { ToastProvider } from './components/victim/Toast';

const Login = lazy(() => import('./pages/Login').then((module) => ({ default: module.Login })));
const Dashboard = lazy(() => import('./pages/Dashboard').then((module) => ({ default: module.Dashboard })));
const CaseManagement = lazy(() => import('./pages/CaseManagement').then((module) => ({ default: module.CaseManagement })));
const StatementReview = lazy(() => import('./pages/StatementReview').then((module) => ({ default: module.StatementReview })));
const EvidenceExplorer = lazy(() => import('./pages/EvidenceExplorer').then((module) => ({ default: module.EvidenceExplorer })));
const ClaimVerification = lazy(() => import('./pages/ClaimVerification').then((module) => ({ default: module.ClaimVerification })));
const TimelineAnalysis = lazy(() => import('./pages/TimelineAnalysis').then((module) => ({ default: module.TimelineAnalysis })));
const ServiceCorrelation = lazy(() => import('./pages/ServiceCorrelation').then((module) => ({ default: module.ServiceCorrelation })));
const RootCauseAnalysis = lazy(() => import('./pages/RootCauseAnalysis').then((module) => ({ default: module.RootCauseAnalysis })));
const InvestigationReports = lazy(() => import('./pages/InvestigationReports').then((module) => ({ default: module.InvestigationReports })));
const AuditLogs = lazy(() => import('./pages/AuditLogs').then((module) => ({ default: module.AuditLogs })));
const LandingPage = lazy(() => import('./pages/LandingPage'));
const AiTransparency = lazy(() => import('./pages/AiTransparency'));
const VictimRegister = lazy(() => import('./pages/victim/VictimRegister'));
const VictimLogin = lazy(() => import('./pages/victim/VictimLogin'));
const VictimDashboard = lazy(() => import('./pages/victim/VictimDashboard'));
const MyStatement = lazy(() => import('./pages/victim/MyStatement'));
const MySubmissions = lazy(() => import('./pages/victim/MySubmissions'));
const RedactionStudio = lazy(() => import('./pages/victim/RedactionStudio'));
const ConsentReceipts = lazy(() => import('./pages/victim/ConsentReceipts'));
const PrivacyIdentity = lazy(() => import('./pages/victim/PrivacyIdentity'));
const HelpGuidance = lazy(() => import('./pages/victim/HelpGuidance'));

function PageRoute({ component: Page }) {
  return (
    <Suspense
      fallback={
        <div
          className="flex min-h-[40vh] items-center justify-center gap-3 text-xs text-[#5E7A91]"
          role="status"
          aria-live="polite"
        >
          <span className="h-5 w-5 rounded-full border-2 border-[#C5A77B]/40 border-t-[#294D6B] motion-reduce:animate-none animate-spin" aria-hidden="true" />
          Loading page...
        </div>
      }
    >
      <Page />
    </Suspense>
  );
}

/**
 * Scoped Layout Wrapper for Public Landing & Victim Portal Pages.
 * Ensures victim styles, fonts, and Toast notifications are encapsulated
 * within .victim-theme without leaking to the Navy + Beige Authority Portal.
 */
function VictimSpaceLayout() {
  return (
    <ToastProvider>
      <div className="victim-theme min-h-screen">
        <Outlet />
      </div>
    </ToastProvider>
  );
}

function SessionCaseProvider({ children }) {
  const { currentUser } = useAuth();
  return <CaseProvider key={currentUser?.id ?? 'signed-out'}>{children}</CaseProvider>;
}

export default function App() {
  return (
    <ErrorBoundary>
      <BrowserRouter>
        <AuthProvider>
          <SessionCaseProvider>
            <Routes>
              {/* ────────────────────────────────────────────────────────────
                  PUBLIC LANDING & PATIENT / VICTIM PORTAL SPACE (Scoped victim-theme)
                  ──────────────────────────────────────────────────────────── */}
              <Route element={<VictimSpaceLayout />}>
                {/* Landing Page */}
                <Route path="/" element={<PageRoute component={LandingPage} />} />

                {/* Patient / Victim Authentication */}
                <Route path="/victim/register" element={<PageRoute component={VictimRegister} />} />
                <Route path="/victim/login" element={<PageRoute component={VictimLogin} />} />
                <Route path="/patient/register" element={<PageRoute component={VictimRegister} />} />
                <Route path="/patient/login" element={<PageRoute component={VictimLogin} />} />

                {/* Protected Victim Routes (Role: victim only) */}
                <Route
                  path="/victim"
                  element={
                    <ProtectedRoute allowedRoles={['victim']}>
                      <Outlet />
                    </ProtectedRoute>
                  }
                >
                  <Route index element={<Navigate to="/victim/dashboard" replace />} />
                  <Route path="dashboard" element={<PageRoute component={VictimDashboard} />} />
                  <Route path="statement" element={<PageRoute component={MyStatement} />} />
                  <Route path="submissions" element={<PageRoute component={MySubmissions} />} />
                  <Route path="redaction" element={<PageRoute component={RedactionStudio} />} />
                  <Route path="receipts" element={<PageRoute component={ConsentReceipts} />} />
                  <Route path="privacy" element={<PageRoute component={PrivacyIdentity} />} />
                  <Route path="help" element={<PageRoute component={HelpGuidance} />} />
                </Route>

                {/* Protected Patient Route Aliases (Role: victim only) */}
                <Route
                  path="/patient"
                  element={
                    <ProtectedRoute allowedRoles={['victim']}>
                      <Outlet />
                    </ProtectedRoute>
                  }
                >
                  <Route index element={<Navigate to="/patient/dashboard" replace />} />
                  <Route path="dashboard" element={<PageRoute component={VictimDashboard} />} />
                  <Route path="statement" element={<PageRoute component={MyStatement} />} />
                  <Route path="submissions" element={<PageRoute component={MySubmissions} />} />
                  <Route path="redaction" element={<PageRoute component={RedactionStudio} />} />
                  <Route path="receipts" element={<PageRoute component={ConsentReceipts} />} />
                  <Route path="privacy" element={<PageRoute component={PrivacyIdentity} />} />
                  <Route path="help" element={<PageRoute component={HelpGuidance} />} />
                </Route>
              </Route>

              {/* Public AI transparency and evaluation status */}
              <Route path="/ai-transparency" element={<PageRoute component={AiTransparency} />} />

              {/* ────────────────────────────────────────────────────────────
                  PROFESSIONAL / AUTHORITY PORTAL SPACE (Preserved Navy + Beige)
                  ──────────────────────────────────────────────────────────── */}
              {/* Professional / Authority Authentication */}
              <Route path="/authority/login" element={<PageRoute component={Login} />} />
              <Route path="/professional/login" element={<PageRoute component={Login} />} />
              <Route path="/login" element={<Navigate to="/authority/login" replace />} />

              {/* Protected Authority Platform Shell (Roles: investigator, admin) */}
              <Route
                path="/authority"
                element={
                  <ProtectedRoute allowedRoles={['investigator', 'admin']}>
                    <AppLayout />
                  </ProtectedRoute>
                }
              >
                <Route index element={<Navigate to="/authority/dashboard" replace />} />
                <Route path="dashboard" element={<PageRoute component={Dashboard} />} />
                <Route path="cases" element={<PageRoute component={CaseManagement} />} />
                <Route path="statement-review" element={<PageRoute component={StatementReview} />} />
                <Route path="evidence" element={<PageRoute component={EvidenceExplorer} />} />
                <Route path="claim-verification" element={<PageRoute component={ClaimVerification} />} />
                <Route path="timeline" element={<PageRoute component={TimelineAnalysis} />} />
                <Route path="correlation" element={<PageRoute component={ServiceCorrelation} />} />
                <Route path="root-cause" element={<PageRoute component={RootCauseAnalysis} />} />
                <Route path="reports" element={<PageRoute component={InvestigationReports} />} />
                <Route path="audit-logs" element={<PageRoute component={AuditLogs} />} />
              </Route>

              {/* Protected Professional Platform Shell Aliases (Roles: investigator, admin) */}
              <Route
                path="/professional"
                element={
                  <ProtectedRoute allowedRoles={['investigator', 'admin']}>
                    <AppLayout />
                  </ProtectedRoute>
                }
              >
                <Route index element={<Navigate to="/professional/dashboard" replace />} />
                <Route path="dashboard" element={<PageRoute component={Dashboard} />} />
                <Route path="cases" element={<PageRoute component={CaseManagement} />} />
                <Route path="statement-review" element={<PageRoute component={StatementReview} />} />
                <Route path="evidence" element={<PageRoute component={EvidenceExplorer} />} />
                <Route path="claim-verification" element={<PageRoute component={ClaimVerification} />} />
                <Route path="timeline" element={<PageRoute component={TimelineAnalysis} />} />
                <Route path="correlation" element={<PageRoute component={ServiceCorrelation} />} />
                <Route path="root-cause" element={<PageRoute component={RootCauseAnalysis} />} />
                <Route path="reports" element={<PageRoute component={InvestigationReports} />} />
                <Route path="audit-logs" element={<PageRoute component={AuditLogs} />} />
              </Route>

              {/* ────────────────────────────────────────────────────────────
                  BACKWARD-COMPATIBLE REDIRECTS FOR LEGACY DIRECT ROUTES
                  ──────────────────────────────────────────────────────────── */}
              <Route path="/dashboard" element={<Navigate to="/authority/dashboard" replace />} />
              <Route path="/cases" element={<Navigate to="/authority/cases" replace />} />
              <Route path="/statement-review" element={<Navigate to="/authority/statement-review" replace />} />
              <Route path="/evidence" element={<Navigate to="/authority/evidence" replace />} />
              <Route path="/claim-verification" element={<Navigate to="/authority/claim-verification" replace />} />
              <Route path="/timeline" element={<Navigate to="/authority/timeline" replace />} />
              <Route path="/correlation" element={<Navigate to="/authority/correlation" replace />} />
              <Route path="/root-cause" element={<Navigate to="/authority/root-cause" replace />} />
              <Route path="/reports" element={<Navigate to="/authority/reports" replace />} />
              <Route path="/audit-logs" element={<Navigate to="/authority/audit-logs" replace />} />

              {/* ────────────────────────────────────────────────────────────
                  FALLBACK CATCH-ALL
                  ──────────────────────────────────────────────────────────── */}
              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
          </SessionCaseProvider>
        </AuthProvider>
      </BrowserRouter>
    </ErrorBoundary>
  );
}
