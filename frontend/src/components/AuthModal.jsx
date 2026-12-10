import React, { useEffect, useState } from 'react';
import { apiFetch, setTabAuth } from '../services/api';
import { KPC_BRAND } from '../constants';
import {
  validateEmailFormat,
  validateGSTINFormat,
  validateIndianPhone,
  validateMinLength,
  validatePasswordRule,
} from '../utils/validators';
import KPCLogo from './KPCLogo';
import PasswordInput from './PasswordInput';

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
  const [error, setError] = useState('');
  const [loginErrors, setLoginErrors] = useState({});
  const [regErrors, setRegErrors] = useState({});

  useEffect(() => {
    if (show) {
      setLoginRole(initialRole || 'CUSTOMER');
      setMode('login');
      setError('');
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
    setError('');
    setLoginErrors({});
    setRegErrors({});
  };

  const performLogin = async (loginEmail, loginPassword) => {
    setError('');
    const nextErrors = {};
    const cleanEmail = String(loginEmail || '').trim().toLowerCase();
    const emailErr = validateEmailFormat(cleanEmail, true, loginRole === 'EMPLOYEE' ? 'Workshop Staff Email' : 'Customer Email');
    const pwdErr = validatePasswordRule(loginPassword, 1, 'Password', true);
    if (emailErr) nextErrors.email = emailErr;
    if (pwdErr) nextErrors.password = pwdErr;
    setLoginErrors(nextErrors);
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
          password: loginPassword,
          login_portal: loginRole,
        }),
      });
      setTabAuth(data.access_token, data.user);
      onLoginSuccess(data.user, data.initial_bootstrap || null);
      onClose();
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  const handleRegister = async (e) => {
    e.preventDefault();
    setError('');
    const nextErrors = {};
    const nameErr = validateMinLength(regData.full_name, 2, 'Full Name');
    const emailErr = validateEmailFormat(regData.email, true, 'Work Email');
    const compErr = validateMinLength(regData.company_name, 2, 'Company / Foundry Name');
    const gstinErr = validateGSTINFormat(regData.gstin, false);
    const phoneErr = validateIndianPhone(regData.phone, true, 'Mobile Phone');
    const pwdErr = validatePasswordRule(regData.password, 6, 'Password', false);
    const confirmErr = !confirmPassword
      ? 'Please confirm your password.'
      : regData.password !== confirmPassword
      ? 'Password and Confirm Password do not match.'
      : null;

    if (nameErr) nextErrors.full_name = nameErr;
    if (emailErr) nextErrors.email = emailErr;
    if (compErr) nextErrors.company_name = compErr;
    if (gstinErr) nextErrors.gstin = gstinErr;
    if (phoneErr) nextErrors.phone = phoneErr;
    if (pwdErr) nextErrors.password = pwdErr;
    if (confirmErr) nextErrors.confirmPassword = confirmErr;

    setRegErrors(nextErrors);
    const firstErr = nameErr || emailErr || compErr || gstinErr || phoneErr || pwdErr || confirmErr;
    if (firstErr) {
      setError(firstErr);
      return;
    }

    setLoading(true);
    try {
      const cleanPayload = {
        ...regData,
        full_name: regData.full_name.trim(),
        email: regData.email.trim().toLowerCase(),
        company_name: regData.company_name.trim(),
        gstin: regData.gstin.trim().toUpperCase(),
        phone: regData.phone.trim(),
        billing_address: regData.billing_address.trim(),
      };
      const data = await apiFetch('/api/auth/register', {
        method: 'POST',
        body: JSON.stringify(cleanPayload),
      });
      setTabAuth(data.access_token, data.user);
      onLoginSuccess(data.user, data.initial_bootstrap || null);
      onClose();
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="modal d-block" style={{ backgroundColor: 'rgba(11, 19, 43, 0.72)', backdropFilter: 'blur(3px)', zIndex: 1060 }}>
      <div className="modal-dialog modal-lg modal-dialog-centered">
        <div className="modal-content border-0 shadow-lg overflow-hidden rounded-4">
          <div
            className="modal-header text-white border-0 px-4 py-3"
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
                      setError('');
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
                      setError('');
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

            {error && <div className="alert alert-danger py-2 small">{error}</div>}

            {mode === 'login' ? (
              <form
                noValidate
                onSubmit={(e) => {
                  e.preventDefault();
                  performLogin(email, password);
                }}
              >
                <div className="mb-3">
                  <label className="form-label small fw-semibold">
                    {loginRole === 'EMPLOYEE' ? 'Workshop Staff Email' : 'Customer Email'}
                  </label>
                  <input
                    type="email"
                    className={`form-control ${loginErrors.email ? 'is-invalid' : ''}`}
                    value={email}
                    onChange={(e) => {
                      setEmail(e.target.value);
                      if (loginErrors.email) setLoginErrors((p) => ({ ...p, email: '' }));
                    }}
                    placeholder={
                      loginRole === 'EMPLOYEE'
                        ? 'staff@company.com'
                        : 'customer@company.com'
                    }
                    required
                  />
                  {loginErrors.email && <div className="invalid-feedback">{loginErrors.email}</div>}
                </div>
                <div className="mb-3">
                  <label className="form-label small fw-semibold">Password</label>
                  <PasswordInput
                    className={`form-control ${loginErrors.password ? 'is-invalid' : ''}`}
                    value={password}
                    onChange={(e) => {
                      setPassword(e.target.value);
                      if (loginErrors.password) setLoginErrors((p) => ({ ...p, password: '' }));
                    }}
                    placeholder="Enter password"
                    autoComplete="current-password"
                    required
                  />
                  {loginErrors.password && <div className="text-danger small mt-1">{loginErrors.password}</div>}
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
              <form noValidate onSubmit={handleRegister}>
                <div className="row g-2">
                  <div className="col-md-6">
                    <label className="form-label small fw-semibold">Full Name *</label>
                    <input
                      type="text"
                      className={`form-control ${regErrors.full_name ? 'is-invalid' : ''}`}
                      value={regData.full_name}
                      onChange={(e) => {
                        setRegData({ ...regData, full_name: e.target.value });
                        if (regErrors.full_name) setRegErrors((p) => ({ ...p, full_name: '' }));
                      }}
                      required
                    />
                    {regErrors.full_name && <div className="invalid-feedback">{regErrors.full_name}</div>}
                  </div>
                  <div className="col-md-6">
                    <label className="form-label small fw-semibold">Work Email *</label>
                    <input
                      type="email"
                      className={`form-control ${regErrors.email ? 'is-invalid' : ''}`}
                      value={regData.email}
                      onChange={(e) => {
                        setRegData({ ...regData, email: e.target.value });
                        if (regErrors.email) setRegErrors((p) => ({ ...p, email: '' }));
                      }}
                      required
                    />
                    {regErrors.email && <div className="invalid-feedback">{regErrors.email}</div>}
                  </div>
                  <div className="col-md-6">
                    <label className="form-label small fw-semibold">Company / Foundry Name *</label>
                    <input
                      type="text"
                      className={`form-control ${regErrors.company_name ? 'is-invalid' : ''}`}
                      value={regData.company_name}
                      onChange={(e) => {
                        setRegData({ ...regData, company_name: e.target.value });
                        if (regErrors.company_name) setRegErrors((p) => ({ ...p, company_name: '' }));
                      }}
                      required
                    />
                    {regErrors.company_name && <div className="invalid-feedback">{regErrors.company_name}</div>}
                  </div>
                  <div className="col-md-6">
                    <label className="form-label small fw-semibold">GSTIN (Optional)</label>
                    <input
                      type="text"
                      maxLength={15}
                      className={`form-control font-mono ${regErrors.gstin || (regData.gstin && validateGSTINFormat(regData.gstin, false)) ? 'is-invalid' : ''}`}
                      value={regData.gstin}
                      onChange={(e) => {
                        setRegData({ ...regData, gstin: e.target.value.toUpperCase() });
                        if (regErrors.gstin) setRegErrors((p) => ({ ...p, gstin: '' }));
                      }}
                      placeholder="24AAAAA0000A1Z5"
                    />
                    {(regErrors.gstin || (regData.gstin && validateGSTINFormat(regData.gstin, false))) && (
                      <div className="invalid-feedback">
                        {regErrors.gstin || validateGSTINFormat(regData.gstin, false)}
                      </div>
                    )}
                  </div>
                  <div className="col-md-6">
                    <label className="form-label small fw-semibold">Mobile Phone (10-digit India) *</label>
                    <input
                      type="tel"
                      className={`form-control ${regErrors.phone ? 'is-invalid' : ''}`}
                      placeholder="9876543210 or +91 9876543210"
                      value={regData.phone}
                      onChange={(e) => {
                        setRegData({ ...regData, phone: e.target.value });
                        if (regErrors.phone) setRegErrors((p) => ({ ...p, phone: '' }));
                      }}
                      required
                    />
                    {regErrors.phone && <div className="invalid-feedback">{regErrors.phone}</div>}
                  </div>
                  <div className="col-md-6">
                    <label className="form-label small fw-semibold">Password (min 6 chars) *</label>
                    <PasswordInput
                      className={`form-control ${regErrors.password ? 'is-invalid' : ''}`}
                      value={regData.password}
                      onChange={(e) => {
                        setRegData({ ...regData, password: e.target.value });
                        if (regErrors.password) setRegErrors((p) => ({ ...p, password: '' }));
                      }}
                      placeholder="Create password"
                      autoComplete="new-password"
                      required
                      minLength={6}
                    />
                    {regErrors.password && <div className="text-danger small mt-1">{regErrors.password}</div>}
                  </div>
                  <div className="col-md-6">
                    <label className="form-label small fw-semibold">Confirm Password *</label>
                    <PasswordInput
                      className={`form-control ${
                        regErrors.confirmPassword || (confirmPassword && regData.password !== confirmPassword) ? 'is-invalid' : ''
                      }`}
                      value={confirmPassword}
                      onChange={(e) => {
                        setConfirmPassword(e.target.value);
                        if (regErrors.confirmPassword) setRegErrors((p) => ({ ...p, confirmPassword: '' }));
                      }}
                      placeholder="Confirm password"
                      autoComplete="new-password"
                      required
                      minLength={6}
                    />
                    {(regErrors.confirmPassword || (confirmPassword && regData.password !== confirmPassword)) && (
                      <div className="text-danger small mt-1">
                        {regErrors.confirmPassword || 'Password and Confirm Password do not match.'}
                      </div>
                    )}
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
