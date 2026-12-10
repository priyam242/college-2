import React, { useState } from 'react';
import { apiFetch } from '../services/api';
import { validatePasswordRule } from '../utils/validators';
import PasswordInput from './PasswordInput';

/**
 * Reusable "Change Password" form with Current & New Password eye toggles for Admin, Employee, and Customer portals.
 */
export default function ChangePasswordCard({ compact = false }) {
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmNewPassword, setConfirmNewPassword] = useState('');
  const [saving, setSaving] = useState(false);
  const [status, setStatus] = useState({ type: '', text: '' });

  const handleSubmit = async (e) => {
    e.preventDefault();
    setStatus({ type: '', text: '' });
    const curErr = validatePasswordRule(currentPassword, 1, 'Current password', true);
    if (curErr) {
      setStatus({ type: 'danger', text: curErr });
      return;
    }
    const newErr = validatePasswordRule(newPassword, 6, 'New password', false);
    if (newErr) {
      setStatus({ type: 'danger', text: newErr });
      return;
    }
    if (newPassword === currentPassword) {
      setStatus({ type: 'danger', text: 'New password must be different from your current password.' });
      return;
    }
    if (newPassword !== confirmNewPassword) {
      setStatus({ type: 'danger', text: 'New password and confirmation do not match.' });
      return;
    }

    setSaving(true);
    try {
      const res = await apiFetch('/api/auth/change-password', {
        method: 'POST',
        body: JSON.stringify({
          current_password: currentPassword,
          new_password: newPassword,
        }),
      });
      setCurrentPassword('');
      setNewPassword('');
      setConfirmNewPassword('');
      setStatus({ type: 'success', text: res.message || 'Password changed successfully.' });
    } catch (err) {
      setStatus({ type: 'danger', text: err.message });
    } finally {
      setSaving(false);
    }
  };

  const ctrlClass = compact ? 'form-control form-control-sm' : 'form-control';

  return (
    <form noValidate onSubmit={handleSubmit} className="kpc-card p-3 p-md-4">
      <h6 className="fw-bold text-kpc-slate mb-1">
        <i className="bi bi-shield-lock text-kpc-cobalt me-2"></i>Change Account Password
      </h6>
      <p className="small text-muted mb-3">
        Update your login credentials securely. Use the eye icon to verify typed characters.
      </p>

      {status.text && (
        <div className={`alert alert-${status.type} py-2 small`}>{status.text}</div>
      )}

      <div className="d-grid gap-2">
        <div>
          <label className="form-label small fw-semibold mb-1">Current Password</label>
          <PasswordInput
            className={ctrlClass}
            value={currentPassword}
            onChange={(e) => setCurrentPassword(e.target.value)}
            placeholder="Enter current password"
            autoComplete="current-password"
            required
          />
        </div>
        <div>
          <label className="form-label small fw-semibold mb-1">New Password (min 6 chars)</label>
          <PasswordInput
            className={ctrlClass}
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
            placeholder="Enter new password"
            minLength={6}
            autoComplete="new-password"
            required
          />
        </div>
        <div>
          <label className="form-label small fw-semibold mb-1">Confirm New Password</label>
          <PasswordInput
            className={ctrlClass}
            value={confirmNewPassword}
            onChange={(e) => setConfirmNewPassword(e.target.value)}
            placeholder="Re-enter new password"
            minLength={6}
            autoComplete="new-password"
            required
          />
        </div>
      </div>

      <button type="submit" disabled={saving} className="btn btn-sm btn-kpc-cobalt mt-3">
        <i className="bi bi-key me-1"></i>{saving ? 'Updating...' : 'Update Password'}
      </button>
    </form>
  );
}
