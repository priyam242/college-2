import React, { useRef, useState } from 'react';
import { apiFetch } from '../services/api';
import { findFirstFieldError, validatePasswordRule } from '../utils/validators';
import PasswordInput from './PasswordInput';

/**
 * Reusable "Change Password" form with Current & New Password eye toggles for Admin, Employee, and Customer portals.
 */
export default function ChangePasswordCard({ compact = false }) {
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmNewPassword, setConfirmNewPassword] = useState('');
  const [saving, setSaving] = useState(false);
  const [successMsg, setSuccessMsg] = useState('');
  const [fieldErrors, setFieldErrors] = useState({});
  const formRef = useRef(null);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setSuccessMsg('');
    const diffErr =
      newPassword && currentPassword && newPassword === currentPassword
        ? 'New password must be different from your current password.'
        : null;
    const confirmErr = !confirmNewPassword
      ? 'Please confirm your new password.'
      : newPassword !== confirmNewPassword
      ? 'New password and confirmation do not match.'
      : null;

    const firstErr = findFirstFieldError(
      [
        { field: 'currentPassword', error: validatePasswordRule(currentPassword, 1, 'Current password', true) },
        { field: 'newPassword', error: validatePasswordRule(newPassword, 6, 'New password', false) || diffErr },
        { field: 'confirmNewPassword', error: confirmErr },
      ],
      formRef
    );
    if (firstErr) {
      setFieldErrors({ [firstErr.field]: firstErr.message });
      return;
    }
    setFieldErrors({});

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
      setSuccessMsg(res.message || 'Password changed successfully.');
    } catch (err) {
      setFieldErrors({ currentPassword: err.message });
      formRef.current?.querySelector?.('[data-field="currentPassword"]')?.focus();
    } finally {
      setSaving(false);
    }
  };

  const ctrlClass = compact ? 'form-control form-control-sm' : 'form-control';

  return (
    <form ref={formRef} noValidate onSubmit={handleSubmit} className="kpc-card p-3 p-md-4">
      <h6 className="fw-bold text-kpc-slate mb-1">
        <i className="bi bi-shield-lock text-kpc-cobalt me-2"></i>Change Account Password
      </h6>
      <p className="small text-muted mb-3">
        Update your login credentials securely. Use the eye icon to verify typed characters.
      </p>

      {successMsg && (
        <div className="alert alert-success py-2 small">{successMsg}</div>
      )}

      <div className="d-grid gap-2">
        <div>
          <label className="form-label small fw-semibold mb-1">Current Password</label>
          <PasswordInput
            dataField="currentPassword"
            className={`${ctrlClass} ${fieldErrors.currentPassword ? 'is-invalid' : ''}`}
            value={currentPassword}
            onChange={(e) => {
              setCurrentPassword(e.target.value);
              if (fieldErrors.currentPassword) setFieldErrors({});
            }}
            placeholder="Enter current password"
            autoComplete="current-password"
            error={fieldErrors.currentPassword || ''}
            required
          />
        </div>
        <div>
          <label className="form-label small fw-semibold mb-1">New Password (min 6 chars)</label>
          <PasswordInput
            dataField="newPassword"
            className={`${ctrlClass} ${fieldErrors.newPassword ? 'is-invalid' : ''}`}
            value={newPassword}
            onChange={(e) => {
              setNewPassword(e.target.value);
              if (fieldErrors.newPassword) setFieldErrors({});
            }}
            placeholder="Enter new password"
            minLength={6}
            autoComplete="new-password"
            error={fieldErrors.newPassword || ''}
            required
          />
        </div>
        <div>
          <label className="form-label small fw-semibold mb-1">Confirm New Password</label>
          <PasswordInput
            dataField="confirmNewPassword"
            className={`${ctrlClass} ${fieldErrors.confirmNewPassword ? 'is-invalid' : ''}`}
            value={confirmNewPassword}
            onChange={(e) => {
              setConfirmNewPassword(e.target.value);
              if (fieldErrors.confirmNewPassword) setFieldErrors({});
            }}
            placeholder="Re-enter new password"
            minLength={6}
            autoComplete="new-password"
            error={fieldErrors.confirmNewPassword || ''}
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
