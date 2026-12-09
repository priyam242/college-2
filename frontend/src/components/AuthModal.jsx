import React, { useState } from 'react';
import { apiFetch, setTabAuth } from '../services/api';
import { KPC_BRAND } from '../constants';
import PasswordInput from './PasswordInput';

export default function AuthModal({ show, onClose, onLoginSuccess }) {
  const [mode, setMode] = useState('login');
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

  if (!show) return null;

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
    <div className="modal d-block" style={{ backgroundColor: 'rgba(15, 44, 89, 0.65)' }}>
      <div className="modal-dialog modal-lg modal-dialog-centered">
        <div className="modal-content border-0 shadow-lg">
          <div className="modal-header bg-kpc-slate text-white">
            <div className="d-flex align-items-center gap-2">
              <span className="kpc-logo-badge">{KPC_BRAND.initials}</span>
              <div>
                <h5 className="modal-title mb-0">{KPC_BRAND.name} — Partner Portal</h5>
                <small className="text-white-50">
                  Authorized Customer, Engineering Staff &amp; Management Access
                </small>
              </div>
            </div>
            <button type="button" className="btn-close btn-close-white" onClick={onClose}></button>
          </div>

          <div className="modal-body p-4">
            <ul className="nav nav-pills kpc-nav-pills mb-3">
              <li className="nav-item">
                <button
                  className={`nav-link ${mode === 'login' ? 'active' : ''}`}
                  onClick={() => {
                    setMode('login');
                    setError('');
                  }}
                >
                  Partner Sign In
                </button>
              </li>
              <li className="nav-item">
                <button
                  className={`nav-link ${mode === 'register' ? 'active' : ''}`}
                  onClick={() => {
                    setMode('register');
                    setError('');
                  }}
                >
                  New B2B Customer Registration
                </button>
              </li>
            </ul>

            {error && <div className="alert alert-danger py-2 small">{error}</div>}

            {mode === 'login' ? (
              <>
                <p className="small text-muted mb-3">
                  Sign in with your registered foundry customer account, workshop engineer credentials, or administrator login.
                </p>

                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    performLogin(email, password);
                  }}
                >
                  <div className="mb-3">
                    <label className="form-label small fw-semibold">Registered Email</label>
                    <input
                      type="email"
                      className="form-control"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="name@company.com"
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
                  <button type="submit" disabled={loading} className="btn btn-kpc-navy w-100 fw-semibold">
                    {loading ? 'Authenticating...' : 'Login to Portal'}
                  </button>
                </form>
              </>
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
                    <label className="form-label small fw-semibold">Billing Address</label>
                    <input
                      type="text"
                      className="form-control"
                      value={regData.billing_address}
                      onChange={(e) => setRegData({ ...regData, billing_address: e.target.value })}
                    />
                  </div>
                </div>
                <button type="submit" disabled={loading} className="btn btn-kpc-cobalt w-100 mt-3 fw-semibold">
                  {loading ? 'Creating Account...' : 'Register & Enter Customer Portal'}
                </button>
              </form>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
