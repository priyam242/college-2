import React, { useState } from 'react';
import { KPC_BRAND } from '../constants';
import { apiFetch, setTabAuth } from '../services/api';
import { validateEmailFormat, validatePasswordRule } from '../utils/validators';
import KPCLogo from './KPCLogo';
import PasswordInput from './PasswordInput';

export default function AdminLoginPage({ currentUser, companyInfo = null, customLogoUrl = null, onLoginSuccess, onBackHome, onLogout }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [fieldErrors, setFieldErrors] = useState({});
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    const nextErrors = {};
    const cleanEmail = email.trim().toLowerCase();
    const emailErr = validateEmailFormat(cleanEmail, true, 'Executive Email');
    const pwdErr = validatePasswordRule(password, 1, 'Password', true);
    if (emailErr) nextErrors.email = emailErr;
    if (pwdErr) nextErrors.password = pwdErr;
    setFieldErrors(nextErrors);
    if (emailErr || pwdErr) {
      setError(emailErr || pwdErr);
      return;
    }

    setLoading(true);
    try {
      const data = await apiFetch('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({
          email: cleanEmail,
          password,
          login_portal: 'EMPLOYEE',
        }),
      });
      if (data.user?.role_name !== 'ADMIN') {
        setError('This executive route is restricted to KPC Administrator accounts.');
        setLoading(false);
        return;
      }
      setTabAuth(data.access_token, data.user);
      onLoginSuccess(data.user, data.initial_bootstrap || null);
    } catch (err) {
      setError(err.message || 'Authentication failed');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      className="min-vh-100 d-flex align-items-center justify-content-center py-5 px-3"
      style={{ backgroundColor: '#F1F5F9' }}
    >
      <div className="card border-0 shadow-lg rounded-4 overflow-hidden" style={{ maxWidth: '460px', width: '100%' }}>
        <div className="p-4 text-white" style={{ backgroundColor: '#0B132B' }}>
          <div className="d-flex align-items-center gap-3">
            <div
              className="d-flex align-items-center justify-content-center rounded-3 flex-shrink-0"
              style={{
                padding: '6px',
                backgroundColor: 'rgba(255, 255, 255, 0.08)',
                border: '1px solid rgba(255, 255, 255, 0.14)',
              }}
            >
              <KPCLogo size={40} customLogoUrl={customLogoUrl || companyInfo?.logo_url} />
            </div>
            <div>
              <div className="font-mono text-kpc-amber" style={{ fontSize: '0.7rem', letterSpacing: '0.08em' }}>
                EXECUTIVE ADMINISTRATION
              </div>
              <h5 className="fw-bold mb-0">{companyInfo?.name || KPC_BRAND.name}</h5>
            </div>
          </div>
        </div>

        <div className="card-body p-4">
          {currentUser && currentUser.role_name !== 'ADMIN' && (
            <div className="alert alert-warning small d-flex flex-column gap-2 mb-3">
              <span>
                Signed in currently as <strong>{currentUser.full_name}</strong> ({currentUser.role_name}).
              </span>
              <button type="button" className="btn btn-sm btn-outline-dark align-self-start" onClick={onLogout}>
                Sign Out to Switch Account
              </button>
            </div>
          )}

          {error && <div className="alert alert-danger py-2 small">{error}</div>}

          <form noValidate onSubmit={handleSubmit}>
            <div className="mb-3">
              <label className="form-label small fw-semibold">Executive Email</label>
              <input
                type="email"
                className={`form-control ${fieldErrors.email ? 'is-invalid' : ''}`}
                value={email}
                onChange={(e) => {
                  setEmail(e.target.value);
                  if (fieldErrors.email) setFieldErrors((p) => ({ ...p, email: '' }));
                }}
                placeholder="Enter administrator email"
                autoComplete="username"
                required
              />
              {fieldErrors.email && <div className="invalid-feedback">{fieldErrors.email}</div>}
            </div>

            <div className="mb-4">
              <label className="form-label small fw-semibold">Password</label>
              <PasswordInput
                className={`form-control ${fieldErrors.password ? 'is-invalid' : ''}`}
                value={password}
                onChange={(e) => {
                  setPassword(e.target.value);
                  if (fieldErrors.password) setFieldErrors((p) => ({ ...p, password: '' }));
                }}
                placeholder="Enter executive password"
                autoComplete="current-password"
                required
              />
              {fieldErrors.password && <div className="text-danger small mt-1">{fieldErrors.password}</div>}
            </div>

            <button
              type="submit"
              disabled={loading}
              className="btn btn-kpc-navy w-100 fw-semibold py-2 d-flex align-items-center justify-content-center mb-3"
            >
              {loading ? (
                <>
                  <span className="spinner-border spinner-border-sm me-2" role="status" aria-hidden="true"></span>
                  <span>Authenticating...</span>
                </>
              ) : (
                <>
                  <i className="bi bi-shield-lock me-2"></i>Sign In to Operations Console
                </>
              )}
            </button>

            <button
              type="button"
              className="btn btn-sm btn-outline-secondary w-100"
              onClick={onBackHome}
            >
              &larr; Back to Public Website
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
