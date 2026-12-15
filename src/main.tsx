import React from 'react';
import ReactDOM from 'react-dom/client';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { LoginPage } from './pages/Login';
import { ChangePasswordPage } from './pages/ChangePassword';
import { OAuthConsentPage } from './pages/OAuthConsent';
import { ProtectedLayout } from './components/Layout';
import { DashboardPage } from './pages/Dashboard';
import { PropertiesPage } from './pages/Properties';
import { TenantsPage } from './pages/Tenants';
import { ContractsPage } from './pages/Contracts';
import { PaymentsPage } from './pages/Payments';
import { CostStatementsPage } from './pages/CostStatements';
import { SettingsPage } from './pages/Settings';
import { AgentSetupPage } from './pages/AgentSetup';
import { ContractDetailPage } from './pages/ContractDetail';
import { ReconciliationDetailPage } from './pages/ReconciliationDetail';
import { PropertyDetailPage } from './pages/PropertyDetail';
import { ApiError } from './lib/api';
import './index.css';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      // Retry transient failures only. A 4xx will never succeed on a repeat —
      // retrying a 401/403 just delays the redirect and hammers the API — so
      // only network errors and 5xx get a second and third chance. Anything
      // that survives this surfaces as <TableError> with a manual retry.
      retry: (failureCount, error) => {
        if (error instanceof ApiError && error.status >= 400 && error.status < 500) return false;
        return failureCount < 2;
      },
    },
  },
});

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <Routes>
          <Route path="/login" element={<LoginPage />} />
          <Route path="/change-password" element={<ChangePasswordPage />} />
          <Route path="/oauth/consent" element={<OAuthConsentPage />} />
          <Route element={<ProtectedLayout />}>
            <Route path="/" element={<DashboardPage />} />
            <Route path="/properties" element={<PropertiesPage />} />
            <Route path="/tenants" element={<TenantsPage />} />
            <Route path="/contracts" element={<ContractsPage />} />
            <Route path="/payments" element={<PaymentsPage />} />
            <Route path="/cost-statements" element={<CostStatementsPage />} />
            <Route path="/agent" element={<AgentSetupPage />} />
            <Route path="/settings" element={<SettingsPage />} />
            {/* Old bookmarks and any external link keep working. */}
            <Route path="/settings/api-tokens" element={<Navigate to="/settings?tab=api-tokens" replace />} />
            <Route path="/contracts/:id" element={<ContractDetailPage />} />
            <Route path="/reconciliations/:id" element={<ReconciliationDetailPage />} />
            <Route path="/properties/:id" element={<PropertyDetailPage />} />
          </Route>
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </BrowserRouter>
    </QueryClientProvider>
  </React.StrictMode>,
);
