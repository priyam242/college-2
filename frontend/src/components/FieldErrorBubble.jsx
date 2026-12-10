import React from 'react';

/**
 * Compact floating speech-bubble validation error popup anchored directly beneath an invalid input.
 */
export default function FieldErrorBubble({ message, className = '' }) {
  if (!message) return null;
  return (
    <div className={`kpc-error-bubble ${className}`.trim()} role="alert" aria-live="polite">
      <span className="kpc-error-bubble-icon" aria-hidden="true">⚠</span>
      <span>{message}</span>
    </div>
  );
}
