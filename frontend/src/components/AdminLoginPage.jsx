import React, { useRef, useState } from 'react';
import { KPC_BRAND } from '../constants';
import { apiFetch, setTabAuth } from '../services/api';
import { findFirstFieldError, validateEmailFormat, validatePasswordRule } from '../utils/validators';
import KPCLogo from './KPCLogo';
import PasswordInput from './PasswordInput';
import FieldErrorBubble from './FieldErrorBubble';

export default function AdminLoginPage({ currentUser, companyInfo = null, customLogoUrl = null, onLoginSuccess, onBackHome, onLogout }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [fieldErrors, setFieldErrors] = useState({});
  const [loading, setLoading] = useState(false);
  const formRef = useRef(null);

  const focusField = (field) => {
    const el = formRef.current?.querySelector?.(`[data-field="${field}"]`);
    if (el && typeof el.focus === 'function') el.focus();
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    const cleanEmail = email.trim().toLowerCase();
    const firstErr = findFirstFieldError(
      [
        { field: 'email', error: validateEmailFormat(cleanEmail, true, 'Executive Email') },
        { field: 'password', error: validatePasswordRule(password, 1, 'Password', true) },
      ],
      formRef
    );
    if (firstErr) {
      setFieldErrors({ [firstErr.field]: firstErr.message });
      return;
    }
    setFieldErrors({});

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
        setFieldErrors({ email: 'This executive route is restricted to KPC Administrator accounts.' });
        focusField('email');
        setLoading(false);
        return;
      }
      setTabAuth(data.access_token, data.user);
      onLoginSuccess(data.user, data.initial_bootstrap || null);
    } catch (err) {
      const msg = String(err?.message || 'Authentication failed');
      const target = msg.toLowerCase().includes('customer') || msg.toLowerCase().includes('inactive') ? 'email' : 'password';
      setFieldErrors({ [target]: msg });
      focusField(target);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      className="min-vh-100 d-flex align-items-center justify-content-center py-5 px-3"
      style={{ backgroundColor: '#F1F5F9' }}
    >
      <div className="card border-0 shadow-lg rounded-4" style={{ maxWidth: '460px', width: '100%' }}>
        <div className="p-4 text-white rounded-top-4" style={{ backgroundColor: '#0B132B' }}>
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

          <form ref={formRef} noValidate onSubmit={handleSubmit}>
            <div className="mb-3 kpc-field-wrap">
              <label className="form-label small fw-semibold">Executive Email</label>
              <input
                data-field="email"
                type="email"
                className={`form-control ${fieldErrors.email ? 'is-invalid' : ''}`}
                value={email}
                onChange={(e) => {
                  setEmail(e.target.value);
                  if (fieldErrors.email) setFieldErrors({});
                }}
                placeholder="Enter administrator email"
                autoComplete="username"
                required
              />
              <FieldErrorBubble message={fieldErrors.email} />
            </div>

            <div className="mb-4">
              <label className="form-label small fw-semibold">Password</label>
              <PasswordInput
                dataField="password"
                className={`form-control ${fieldErrors.password ? 'is-invalid' : ''}`}
                value={password}
                onChange={(e) => {
                  setPassword(e.target.value);
                  if (fieldErrors.password) setFieldErrors({});
                }}
                placeholder="Enter executive password"
                autoComplete="current-password"
                error={fieldErrors.password || ''}
                required
              />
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
