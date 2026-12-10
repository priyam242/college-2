import React, { useEffect, useRef, useState } from 'react';
import { apiFetch, setTabAuth } from '../services/api';
import { realtimeBus } from '../services/realtime';
import { KPC_BRAND } from '../constants';
import {
  findFirstFieldError,
  sanitizeMobileDigits,
  validateEmailFormat,
  validateGSTINFormat,
  validateIndianPhone,
  validateMinLength,
  validatePasswordRule,
} from '../utils/validators';
import KPCLogo from './KPCLogo';
import PasswordInput from './PasswordInput';
import FieldErrorBubble from './FieldErrorBubble';

export default function AuthModal({ show, companyInfo = null, customLogoUrl = null, onClose, onLoginSuccess, initialRole = 'CUSTOMER', authNotice = '' }) {
  const [loginRole, setLoginRole] = useState(initialRole || 'CUSTOMER');
  const [mode, setMode] = useState('login'); // 'login' | 'register'
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [regData, setRegData] = useState({
    full_name: '',
    email: '',
    phone: '',
    password: '',
    company_name: '',
    gstin: '',
    billing_address: '',
    city: 'Ahmedabad',
  });
  const [loading, setLoading] = useState(false);
  const [loginErrors, setLoginErrors] = useState({});
  const [regErrors, setRegErrors] = useState({});
  const loginFormRef = useRef(null);
  const regFormRef = useRef(null);

  useEffect(() => {
    if (show) {
      setLoginRole(initialRole || 'CUSTOMER');
      setMode('login');
      setLoginErrors({});
      setRegErrors({});
      // Silently pre-warm serverless API while user types credentials
      fetch('/api/health', { cache: 'no-store' }).catch(() => {});
    }
  }, [show, initialRole]);

  if (!show) return null;

  const selectRole = (role) => {
    setLoginRole(role);
    if (role !== 'CUSTOMER') {
      setMode('login');
    }
    setLoginErrors({});
    setRegErrors({});
  };

  const focusField = (formRef, field) => {
    const el = formRef?.current?.querySelector?.(`[data-field="${field}"]`);
    if (el && typeof el.focus === 'function') {
      el.focus({ preventScroll: false });
    }
  };

  const performLogin = async (loginEmail, loginPassword) => {
    const cleanEmail = String(loginEmail || '').trim().toLowerCase();
    const firstErr = findFirstFieldError(
      [
        {
          field: 'email',
          error: validateEmailFormat(
            cleanEmail,
            true,
            loginRole === 'EMPLOYEE' ? 'Workshop Staff Email' : 'Customer Email'
          ),
        },
        {
          field: 'password',
          error: validatePasswordRule(loginPassword, 1, 'Password', true),
        },
      ],
      loginFormRef
    );
    if (firstErr) {
      setLoginErrors({ [firstErr.field]: firstErr.message });
      return;
    }
    setLoginErrors({});

    setLoading(true);
    try {
      const data = await apiFetch('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({
          email: cleanEmail,
          password: loginPassword,
          login_portal: loginRole,
        }),
      });
      setTabAuth(data.access_token, data.user);
      realtimeBus.publishLocal('USER_CREATED', data.user);
      onLoginSuccess(data.user, data.initial_bootstrap || null);
      onClose();
    } catch (err) {
      const msg = String(err?.message || 'Sign in failed.');
      const lower = msg.toLowerCase();
      const targetField =
        lower.includes('customer') || lower.includes('portal') || lower.includes('inactive') || lower.includes('staff tab')
          ? 'email'
          : 'password';
      setLoginErrors({ [targetField]: msg });
      focusField(loginFormRef, targetField);
    } finally {
      setLoading(false);
    }
  };

  const handleRegister = async (e) => {
    e.preventDefault();
    const confirmErr = !confirmPassword
      ? 'Please confirm your password.'
      : regData.password !== confirmPassword
      ? 'Password and Confirm Password do not match.'
      : null;

    const firstErr = findFirstFieldError(
      [
        { field: 'full_name', error: validateMinLength(regData.full_name, 2, 'Full Name') },
        { field: 'email', error: validateEmailFormat(regData.email, true, 'Work Email') },
        { field: 'company_name', error: validateMinLength(regData.company_name, 2, 'Company / Foundry Name') },
        { field: 'gstin', error: validateGSTINFormat(regData.gstin, false) },
        { field: 'phone', error: validateIndianPhone(regData.phone, true, 'Mobile Phone') },
        { field: 'password', error: validatePasswordRule(regData.password, 6, 'Password', false) },
        { field: 'confirmPassword', error: confirmErr },
      ],
      regFormRef
    );

    if (firstErr) {
      setRegErrors({ [firstErr.field]: firstErr.message });
      return;
    }
    setRegErrors({});

    setLoading(true);
    try {
      const cleanPayload = {
        ...regData,
        full_name: regData.full_name.trim(),
        email: regData.email.trim().toLowerCase(),
        company_name: regData.company_name.trim(),
        gstin: regData.gstin.trim().toUpperCase(),
        phone: sanitizeMobileDigits(regData.phone),
        billing_address: regData.billing_address.trim(),
      };
      const data = await apiFetch('/api/auth/register', {
        method: 'POST',
        body: JSON.stringify(cleanPayload),
      });
      setTabAuth(data.access_token, data.user);
      realtimeBus.publishLocal('USER_CREATED', data.user);
      onLoginSuccess(data.user, data.initial_bootstrap || null);
      onClose();
    } catch (err) {
      const msg = String(err?.message || 'Registration failed.');
      const lower = msg.toLowerCase();
      const targetField = lower.includes('phone') || lower.includes('mobile')
        ? 'phone'
        : lower.includes('gstin')
        ? 'gstin'
        : lower.includes('password')
        ? 'password'
        : 'email';
      setRegErrors({ [targetField]: msg });
      focusField(regFormRef, targetField);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="modal d-block" style={{ backgroundColor: 'rgba(11, 19, 43, 0.72)', backdropFilter: 'blur(3px)', zIndex: 1060 }}>
      <div className="modal-dialog modal-lg modal-dialog-centered">
        <div className="modal-content border-0 shadow-lg rounded-4">
          <div
            className="modal-header text-white border-0 px-4 py-3 rounded-top-4"
            style={{ backgroundColor: '#0B132B' }}
          >
            <div className="d-flex align-items-center gap-3">
              <div
                className="d-flex align-items-center justify-content-center rounded-3 flex-shrink-0"
                style={{
                  padding: '6px',
                  backgroundColor: 'rgba(255, 255, 255, 0.08)',
                  border: '1px solid rgba(255, 255, 255, 0.14)',
                }}
              >
                <KPCLogo size={38} customLogoUrl={customLogoUrl || companyInfo?.logo_url} />
              </div>
              <div>
                <h5 className="modal-title mb-0 fw-bold">{companyInfo?.name || KPC_BRAND.name}</h5>
                <small style={{ color: '#94A3B8', fontSize: '0.78rem' }}>
                  {companyInfo?.tagline || 'Foundry Pattern Ordering, Custom CAD RFQs & Workshop ERP'}
                </small>
              </div>
            </div>
            <button type="button" className="btn-close btn-close-white" onClick={onClose}></button>
          </div>

          <div className="modal-body p-4">
            {authNotice && (
              <div className="alert alert-info py-2 small mb-3 d-flex align-items-center gap-2">
                <i className="bi bi-info-circle-fill"></i>
                <span>{authNotice}</span>
              </div>
            )}

            {/* Equal 2-Column Public Segmented Role Switcher (Customer | Workshop Staff ONLY) */}
            <div
              className="mb-3"
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(2, 1fr)',
                gap: '6px',
                padding: '6px',
                backgroundColor: '#F1F5F9',
                borderRadius: '12px',
              }}
            >
              {[
                { key: 'CUSTOMER', label: 'Customer', icon: 'bi-person-badge' },
                { key: 'EMPLOYEE', label: 'Workshop Staff', icon: 'bi-wrench-adjustable' },
              ].map((role) => {
                const active = loginRole === role.key;
                return (
                  <button
                    key={role.key}
                    type="button"
                    data-testid={`role-tab-${role.key}`}
                    onClick={() => selectRole(role.key)}
                    className="btn border-0 rounded-3 py-2 px-2 d-flex flex-column align-items-center justify-content-center"
                    style={{
                      backgroundColor: active ? '#FFFFFF' : 'transparent',
                      color: active ? '#0B132B' : '#475569',
                      boxShadow: active ? '0 2px 8px rgba(15, 23, 42, 0.08)' : 'none',
                      fontWeight: active ? 700 : 500,
                      fontSize: '0.84rem',
                      transition: 'all 0.15s ease',
                    }}
                  >
                    <i
                      className={`bi ${role.icon} mb-1`}
                      style={{
                        fontSize: '1.05rem',
                        color: active ? '#2563EB' : '#64748B',
                      }}
                    ></i>
                    <span>{role.label}</span>
                  </button>
                );
              })}
            </div>

            {loginRole === 'CUSTOMER' ? (
              <div className="mb-3">
                <div
                  className="d-grid mb-2"
                  style={{
                    gridTemplateColumns: '1fr 1fr',
                    gap: '4px',
                    padding: '4px',
                    backgroundColor: '#F8FAFC',
                    borderRadius: '10px',
                    border: '1px solid #E2E8F0',
                  }}
                >
                  <button
                    type="button"
                    onClick={() => {
                      setMode('login');
                      setLoginErrors({});
                      setRegErrors({});
                    }}
                    className="btn btn-sm border-0 rounded-2 fw-semibold py-1"
                    style={{
                      backgroundColor: mode === 'login' ? '#0B132B' : 'transparent',
                      color: mode === 'login' ? '#FFFFFF' : '#475569',
                    }}
                  >
                    Sign In
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setMode('register');
                      setLoginErrors({});
                      setRegErrors({});
                    }}
                    className="btn btn-sm border-0 rounded-2 fw-semibold py-1"
                    style={{
                      backgroundColor: mode === 'register' ? '#0B132B' : 'transparent',
                      color: mode === 'register' ? '#FFFFFF' : '#475569',
                    }}
                  >
                    Create New Account
                  </button>
                </div>
                <p className="text-muted small mb-0">
                  {mode === 'login'
                    ? 'Order patterns, upload custom CAD drawings, and track live fabrication.'
                    : 'Register your foundry or OEM buyer account to request custom quotes.'}
                </p>
              </div>
            ) : (
              <p className="text-muted small mb-3">
                Workshop &amp; CNC staff portal — credentials are issued by KPC plant operations.
              </p>
            )}

            {mode === 'login' ? (
              <form
                ref={loginFormRef}
                noValidate
                onSubmit={(e) => {
                  e.preventDefault();
                  performLogin(email, password);
                }}
              >
                <div className="mb-3 kpc-field-wrap">
                  <label className="form-label small fw-semibold">
                    {loginRole === 'EMPLOYEE' ? 'Workshop Staff Email' : 'Customer Email'}
                  </label>
                  <input
                    data-field="email"
                    type="email"
                    className={`form-control ${loginErrors.email ? 'is-invalid' : ''}`}
                    value={email}
                    onChange={(e) => {
                      setEmail(e.target.value);
                      if (loginErrors.email) setLoginErrors({});
                    }}
                    placeholder={
                      loginRole === 'EMPLOYEE'
                        ? 'staff@company.com'
                        : 'customer@company.com'
                    }
                    required
                  />
                  <FieldErrorBubble message={loginErrors.email} />
                </div>
                <div className="mb-3">
                  <label className="form-label small fw-semibold">Password</label>
                  <PasswordInput
                    dataField="password"
                    className={`form-control ${loginErrors.password ? 'is-invalid' : ''}`}
                    value={password}
                    onChange={(e) => {
                      setPassword(e.target.value);
                      if (loginErrors.password) setLoginErrors({});
                    }}
                    placeholder="Enter password"
                    autoComplete="current-password"
                    error={loginErrors.password || ''}
                    required
                  />
                </div>
                <button
                  type="submit"
                  disabled={loading}
                  className="btn btn-kpc-navy w-100 fw-semibold py-2 d-flex align-items-center justify-content-center"
                >
                  {loading ? (
                    <>
                      <span className="spinner-border spinner-border-sm me-2" role="status" aria-hidden="true"></span>
                      <span>Signing in...</span>
                    </>
                  ) : (
                    `Sign In as ${loginRole === 'EMPLOYEE' ? 'Workshop Staff' : 'Customer'}`
                  )}
                </button>
              </form>
            ) : (
              <form ref={regFormRef} noValidate onSubmit={handleRegister}>
                <div className="row g-2">
                  <div className="col-md-6 kpc-field-wrap">
                    <label className="form-label small fw-semibold">Full Name *</label>
                    <input
                      data-field="full_name"
                      type="text"
                      className={`form-control ${regErrors.full_name ? 'is-invalid' : ''}`}
                      value={regData.full_name}
                      onChange={(e) => {
                        setRegData({ ...regData, full_name: e.target.value });
                        if (regErrors.full_name) setRegErrors({});
                      }}
                      required
                    />
                    <FieldErrorBubble message={regErrors.full_name} />
                  </div>
                  <div className="col-md-6 kpc-field-wrap">
                    <label className="form-label small fw-semibold">Work Email *</label>
                    <input
                      data-field="email"
                      type="email"
                      className={`form-control ${regErrors.email ? 'is-invalid' : ''}`}
                      value={regData.email}
                      onChange={(e) => {
                        setRegData({ ...regData, email: e.target.value });
                        if (regErrors.email) setRegErrors({});
                      }}
                      required
                    />
                    <FieldErrorBubble message={regErrors.email} />
                  </div>
                  <div className="col-md-6 kpc-field-wrap">
                    <label className="form-label small fw-semibold">Company / Foundry Name *</label>
                    <input
                      data-field="company_name"
                      type="text"
                      className={`form-control ${regErrors.company_name ? 'is-invalid' : ''}`}
                      value={regData.company_name}
                      onChange={(e) => {
                        setRegData({ ...regData, company_name: e.target.value });
                        if (regErrors.company_name) setRegErrors({});
                      }}
                      required
                    />
                    <FieldErrorBubble message={regErrors.company_name} />
                  </div>
                  <div className="col-md-6 kpc-field-wrap">
                    <label className="form-label small fw-semibold">GSTIN (Optional)</label>
                    <input
                      data-field="gstin"
                      type="text"
                      maxLength={15}
                      className={`form-control font-mono ${regErrors.gstin ? 'is-invalid' : ''}`}
                      value={regData.gstin}
                      onChange={(e) => {
                        setRegData({ ...regData, gstin: e.target.value.toUpperCase() });
                        if (regErrors.gstin) setRegErrors({});
                      }}
                      placeholder="24AAAAA0000A1Z5"
                    />
                    <FieldErrorBubble message={regErrors.gstin} />
                  </div>
                  <div className="col-md-6 kpc-field-wrap">
                    <label className="form-label small fw-semibold">Mobile Phone (10-digit India) *</label>
                    <input
                      data-field="phone"
                      type="tel"
                      inputMode="numeric"
                      className={`form-control ${regErrors.phone ? 'is-invalid' : ''}`}
                      placeholder="e.g. 8128884549"
                      value={regData.phone}
                      onChange={(e) => {
                        setRegData({ ...regData, phone: sanitizeMobileDigits(e.target.value) });
                        if (regErrors.phone) setRegErrors({});
                      }}
                      required
                    />
                    <FieldErrorBubble message={regErrors.phone} />
                  </div>
                  <div className="col-md-6">
                    <label className="form-label small fw-semibold">Password (min 6 chars) *</label>
                    <PasswordInput
                      dataField="password"
                      className={`form-control ${regErrors.password ? 'is-invalid' : ''}`}
                      value={regData.password}
                      onChange={(e) => {
                        setRegData({ ...regData, password: e.target.value });
                        if (regErrors.password) setRegErrors({});
                      }}
                      placeholder="Create password"
                      autoComplete="new-password"
                      error={regErrors.password || ''}
                      required
                      minLength={6}
                    />
                  </div>
                  <div className="col-md-6">
                    <label className="form-label small fw-semibold">Confirm Password *</label>
                    <PasswordInput
                      dataField="confirmPassword"
                      className={`form-control ${regErrors.confirmPassword ? 'is-invalid' : ''}`}
                      value={confirmPassword}
                      onChange={(e) => {
                        setConfirmPassword(e.target.value);
                        if (regErrors.confirmPassword) setRegErrors({});
                      }}
                      placeholder="Confirm password"
                      autoComplete="new-password"
                      error={regErrors.confirmPassword || ''}
                      required
                      minLength={6}
                    />
                  </div>
                  <div className="col-md-6">
                    <label className="form-label small fw-semibold">Shipping / Factory Address</label>
                    <input
                      type="text"
                      className="form-control"
                      value={regData.billing_address}
                      onChange={(e) => setRegData({ ...regData, billing_address: e.target.value })}
                      placeholder="GIDC / Industrial Estate Address"
                    />
                  </div>
                </div>
                <button type="submit" disabled={loading} className="btn btn-kpc-cobalt w-100 mt-3 fw-semibold py-2">
                  {loading ? 'Creating Account...' : 'Create Customer Account & Continue'}
                </button>
              </form>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
