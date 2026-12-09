import React, { useEffect, useState } from 'react';
import { apiFetch, setTabAuth } from '../services/api';
import { KPC_BRAND } from '../constants';
import PasswordInput from './PasswordInput';

export default function AuthModal({ show, onClose, onLoginSuccess, initialRole = 'CUSTOMER', authNotice = '' }) {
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

  useEffect(() => {
    if (show) {
      setLoginRole(initialRole || 'CUSTOMER');
      setMode('login');
      setError('');
    }
  }, [show, initialRole]);

  if (!show) return null;

  const selectRole = (role) => {
    setLoginRole(role);
    if (role !== 'CUSTOMER') {
      setMode('login');
    }
    setError('');
  };

  const performLogin = async (loginEmail, loginPassword) => {
    setError('');
    setLoading(true);
    try {
      const data = await apiFetch('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ email: loginEmail, password: loginPassword }),
      });
      setTabAuth(data.access_token, data.user);
      onLoginSuccess(data.user);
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
    if (regData.password !== confirmPassword) {
      setError('Password and Confirm Password do not match.');
      return;
    }
    setLoading(true);
    try {
      const data = await apiFetch('/api/auth/register', {
        method: 'POST',
        body: JSON.stringify(regData),
      });
      setTabAuth(data.access_token, data.user);
      onLoginSuccess(data.user);
      onClose();
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="modal d-block" style={{ backgroundColor: 'rgba(15, 44, 89, 0.68)', zIndex: 1060 }}>
      <div className="modal-dialog modal-lg modal-dialog-centered">
        <div className="modal-content border-0 shadow-lg overflow-hidden">
          <div className="modal-header bg-kpc-slate text-white">
            <div className="d-flex align-items-center gap-2">
              <span className="kpc-logo-badge">{KPC_BRAND.initials}</span>
              <div>
                <h5 className="modal-title mb-0">{KPC_BRAND.name} — Sign In</h5>
                <small className="text-white-50">
                  Industrial E-Commerce Checkout, Custom CAD RFQs &amp; Workshop Portal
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

            {/* Clear Role Selector */}
            <div className="row g-2 mb-3">
              <div className="col-sm-5">
                <button
                  type="button"
                  onClick={() => selectRole('CUSTOMER')}
                  className={`w-100 text-start p-3 rounded-3 border transition ${
                    loginRole === 'CUSTOMER'
                      ? 'border-2 border-primary bg-primary bg-opacity-10'
                      : 'bg-light border-secondary border-opacity-25'
                  }`}
                >
                  <div className="fw-bold text-kpc-slate small">
                    <i className="bi bi-person-badge me-1 text-kpc-cobalt"></i>👤 Customer
                  </div>
                  <div className="text-muted" style={{ fontSize: '0.75rem' }}>
                    Buy Patterns, Track Orders &amp; Custom RFQs
                  </div>
                </button>
              </div>
              <div className="col-sm-5">
                <button
                  type="button"
                  onClick={() => selectRole('EMPLOYEE')}
                  className={`w-100 text-start p-3 rounded-3 border transition ${
                    loginRole === 'EMPLOYEE'
                      ? 'border-2 border-primary bg-primary bg-opacity-10'
                      : 'bg-light border-secondary border-opacity-25'
                  }`}
                >
                  <div className="fw-bold text-kpc-slate small">
                    <i className="bi bi-wrench-adjustable me-1 text-kpc-cobalt"></i>🛠 Employee
                  </div>
                  <div className="text-muted" style={{ fontSize: '0.75rem' }}>
                    Workshop &amp; CNC Staff Login
                  </div>
                </button>
              </div>
              <div className="col-sm-2">
                <button
                  type="button"
                  onClick={() => selectRole('ADMIN')}
                  className={`w-100 h-100 text-center p-2 rounded-3 border ${
                    loginRole === 'ADMIN'
                      ? 'border-2 border-dark bg-kpc-slate text-white'
                      : 'bg-white text-muted border-secondary border-opacity-25'
                  }`}
                  title="Master Administrator Login"
                >
                  <i className="bi bi-shield-lock d-block fs-6 mb-1"></i>
                  <span style={{ fontSize: '0.72rem' }} className="fw-semibold">Admin</span>
                </button>
              </div>
            </div>

            {loginRole === 'CUSTOMER' && (
              <div className="d-flex justify-content-between align-items-center bg-light rounded px-3 py-2 mb-3 border">
                <span className="small text-muted">
                  {mode === 'login' ? 'New customer looking to order tooling?' : 'Already have a KPC customer account?'}
                </span>
                <button
                  type="button"
                  className="btn btn-sm btn-outline-kpc-cobalt fw-semibold"
                  onClick={() => {
                    setMode(mode === 'login' ? 'register' : 'login');
                    setError('');
                  }}
                >
                  {mode === 'login' ? 'New Customer? Create Account' : 'Back to Customer Sign In'}
                </button>
              </div>
            )}

            {loginRole === 'EMPLOYEE' && (
              <div className="alert alert-light border small py-2 mb-3 text-muted">
                <i className="bi bi-building-lock me-2 text-kpc-cobalt"></i>
                Employee accounts are issued by KPC Admin. Contact Odhav Unit-1 Supervisor for credential resets.
              </div>
            )}

            {loginRole === 'ADMIN' && (
              <div className="alert alert-light border small py-2 mb-3 text-muted">
                <i className="bi bi-shield-check me-2 text-kpc-cobalt"></i>
                Khodel Pattern Craft Administration &amp; Operations Sign In.
              </div>
            )}

            {error && <div className="alert alert-danger py-2 small">{error}</div>}

            {mode === 'login' ? (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  performLogin(email, password);
                }}
              >
                <div className="mb-3">
                  <label className="form-label small fw-semibold">
                    {loginRole === 'EMPLOYEE'
                      ? 'Workshop Staff Email'
                      : loginRole === 'ADMIN'
                      ? 'Administrator Email'
                      : 'Customer Email'}
                  </label>
                  <input
                    type="email"
                    className="form-control"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder={
                      loginRole === 'EMPLOYEE'
                        ? 'employee@khodelpattern.com'
                        : loginRole === 'ADMIN'
                        ? 'admin@khodelpattern.com'
                        : 'customer@company.com'
                    }
                    required
                  />
                </div>
                <div className="mb-3">
                  <label className="form-label small fw-semibold">Password</label>
                  <PasswordInput
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Enter password"
                    autoComplete="current-password"
                    required
                  />
                </div>
                <button type="submit" disabled={loading} className="btn btn-kpc-navy w-100 fw-semibold py-2">
                  {loading
                    ? 'Authenticating...'
                    : `Sign In as ${loginRole === 'ADMIN' ? 'Admin' : loginRole === 'EMPLOYEE' ? 'Employee' : 'Customer'}`}
                </button>
              </form>
            ) : (
              <form onSubmit={handleRegister}>
                <div className="row g-2">
                  <div className="col-md-6">
                    <label className="form-label small fw-semibold">Full Name</label>
                    <input
                      type="text"
                      className="form-control"
                      value={regData.full_name}
                      onChange={(e) => setRegData({ ...regData, full_name: e.target.value })}
                      required
                    />
                  </div>
                  <div className="col-md-6">
                    <label className="form-label small fw-semibold">Work Email</label>
                    <input
                      type="email"
                      className="form-control"
                      value={regData.email}
                      onChange={(e) => setRegData({ ...regData, email: e.target.value })}
                      required
                    />
                  </div>
                  <div className="col-md-6">
                    <label className="form-label small fw-semibold">Company / Foundry Name</label>
                    <input
                      type="text"
                      className="form-control"
                      value={regData.company_name}
                      onChange={(e) => setRegData({ ...regData, company_name: e.target.value })}
                      required
                    />
                  </div>
                  <div className="col-md-6">
                    <label className="form-label small fw-semibold">GSTIN (Optional)</label>
                    <input
                      type="text"
                      className="form-control"
                      value={regData.gstin}
                      onChange={(e) => setRegData({ ...regData, gstin: e.target.value })}
                      placeholder="24AAAAA0000A1Z5"
                    />
                  </div>
                  <div className="col-md-6">
                    <label className="form-label small fw-semibold">Phone</label>
                    <input
                      type="text"
                      className="form-control"
                      value={regData.phone}
                      onChange={(e) => setRegData({ ...regData, phone: e.target.value })}
                    />
                  </div>
                  <div className="col-md-6">
                    <label className="form-label small fw-semibold">Password (min 6 chars)</label>
                    <PasswordInput
                      value={regData.password}
                      onChange={(e) => setRegData({ ...regData, password: e.target.value })}
                      placeholder="Create password"
                      autoComplete="new-password"
                      required
                      minLength={6}
                    />
                  </div>
                  <div className="col-md-6">
                    <label className="form-label small fw-semibold">Confirm Password</label>
                    <PasswordInput
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      placeholder="Confirm password"
                      autoComplete="new-password"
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
