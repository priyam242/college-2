import React, { useState } from 'react';

/**
 * Reusable password input with an accessible inline Eye / Eye-Slash toggle inside the right edge.
 */
export default function PasswordInput({
  value,
  onChange,
  placeholder = 'Enter password',
  className = 'form-control',
  required = false,
  minLength,
  id,
  name,
  autoComplete,
  disabled = false,
}) {
  const [visible, setVisible] = useState(false);

  return (
    <div className="position-relative">
      <input
        id={id}
        name={name}
        type={visible ? 'text' : 'password'}
        className={className}
        style={{ paddingRight: '2.45rem' }}
        value={value}
        onChange={onChange}
        placeholder={placeholder}
        required={required}
        minLength={minLength}
        autoComplete={autoComplete}
        disabled={disabled}
      />
      <button
        type="button"
        className="btn btn-link position-absolute top-50 end-0 translate-middle-y text-muted p-0 me-2 border-0 shadow-none"
        style={{ zIndex: 5, lineHeight: 1 }}
        onClick={() => setVisible((prev) => !prev)}
        aria-label={visible ? 'Hide password' : 'Show password'}
        title={visible ? 'Hide password' : 'Show password'}
        tabIndex={-1}
      >
        <i className={`bi ${visible ? 'bi-eye-slash' : 'bi-eye'} fs-6`}></i>
      </button>
    </div>
  );
}
