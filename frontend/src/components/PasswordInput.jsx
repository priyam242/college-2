import React, { useState } from 'react';
import FieldErrorBubble from './FieldErrorBubble';

/**
 * Reusable password input with an accessible inline Eye / Eye-Slash toggle inside the right edge.
 */
export default function PasswordInput({
  label,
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
  inputRef,
  dataField,
  error = '',
}) {
  const [visible, setVisible] = useState(false);
  const resolvedClass = `kpc-password-input ${className} ${error && !className.includes('is-invalid') ? 'is-invalid' : ''}`.trim();

  return (
    <div>
      {label && (
        <label className="form-label small fw-semibold mb-1" htmlFor={id}>
          {label}
        </label>
      )}
      <div className="position-relative kpc-field-wrap">
        <input
          ref={inputRef}
          id={id}
          name={name}
          data-field={dataField}
          type={visible ? 'text' : 'password'}
          className={resolvedClass}
          style={{ paddingRight: '2.5rem' }}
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
        <FieldErrorBubble message={error} />
      </div>
    </div>
  );
}
