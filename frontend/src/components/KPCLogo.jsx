import React from 'react';

/**
 * Authentic Khodel Pattern Craft (KPC) SVG Emblem
 * - Bold rounded vertical/diagonal Royal Cobalt Blue (#0077C8) letter "K"
 * - Framed inside a brushed metallic silver border
 * - Split horizontally across the center with "KPC" in bold industrial steel-grey typography
 */
export default function KPCLogo({ size = 44, customLogoUrl = null, showWordmark = false, darkBg = true }) {
  const uid = React.useId().replace(/:/g, '');

  const emblem = customLogoUrl ? (
    <img
      src={customLogoUrl}
      alt="Khodel Pattern Craft Logo"
      style={{
        width: size,
        height: size,
        objectFit: 'contain',
        borderRadius: 10,
        backgroundColor: '#FFFFFF',
        padding: 3,
        border: '1.5px solid #94A3B8',
      }}
    />
  ) : (
    <svg
      width={size}
      height={size}
      viewBox="0 0 80 80"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      role="img"
      aria-label="Khodel Pattern Craft Emblem"
    >
      <defs>
        <linearGradient id={`silverFrame-${uid}`} x1="0" y1="0" x2="80" y2="80" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#F8FAFC" />
          <stop offset="35%" stopColor="#CBD5E1" />
          <stop offset="68%" stopColor="#94A3B8" />
          <stop offset="100%" stopColor="#E2E8F0" />
        </linearGradient>
        <linearGradient id={`cobaltK-${uid}`} x1="18" y1="12" x2="64" y2="68" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#0284C7" />
          <stop offset="55%" stopColor="#0077C8" />
          <stop offset="100%" stopColor="#0369A1" />
        </linearGradient>
        <linearGradient id={`steelBand-${uid}`} x1="6" y1="33" x2="74" y2="47" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FFFFFF" />
          <stop offset="50%" stopColor="#F1F5F9" />
          <stop offset="100%" stopColor="#E2E8F0" />
        </linearGradient>
      </defs>

      {/* Outer Brushed Metallic Silver Frame */}
      <rect
        x="2"
        y="2"
        width="76"
        height="76"
        rx="16"
        fill="#FFFFFF"
        stroke={`url(#silverFrame-${uid})`}
        strokeWidth="4.5"
      />
      <rect
        x="6.5"
        y="6.5"
        width="67"
        height="67"
        rx="12"
        fill="#F8FAFC"
        stroke="#CBD5E1"
        strokeWidth="1"
      />

      {/* Bold Rounded Cobalt Blue "K" Upper & Lower Split Geometries */}
      <path
        d="M21 15 C21 12.8 22.8 11 25 11 H31 C33.2 11 35 12.8 35 15 V28.5 L51.5 12.4 C53 11 55.2 11 57 11 H60.5 C63.2 11 64.5 14.2 62.6 16.1 L43 33.5 H21 V15 Z"
        fill={`url(#cobaltK-${uid})`}
      />
      <path
        d="M21 46.5 H43 L62.8 63.9 C64.7 65.7 63.4 69 60.7 69 H56.8 C55 69 53.3 68.3 52 67 L35 50.8 V65 C35 67.2 33.2 69 31 69 H25 C22.8 69 21 67.2 21 65 V46.5 Z"
        fill={`url(#cobaltK-${uid})`}
      />

      {/* Horizontal Center Split Band with Steel-Grey "KPC" Typography */}
      <rect
        x="7"
        y="33.5"
        width="66"
        height="13"
        rx="2"
        fill={`url(#steelBand-${uid})`}
        stroke="#94A3B8"
        strokeWidth="0.9"
      />
      <text
        x="40"
        y="43.5"
        textAnchor="middle"
        fontFamily="'Plus Jakarta Sans', 'Inter', sans-serif"
        fontWeight="800"
        fontSize="11.5"
        letterSpacing="3.2"
        fill="#334155"
      >
        KPC
      </text>
    </svg>
  );

  if (!showWordmark) {
    return emblem;
  }

  return (
    <div className="d-inline-flex align-items-center gap-2">
      {emblem}
      <div className="lh-sm">
        <div
          className="fw-bold"
          style={{
            fontFamily: "'Plus Jakarta Sans', sans-serif",
            color: darkBg ? '#FFFFFF' : '#0B132B',
            fontSize: '1.05rem',
            letterSpacing: '0.01em',
          }}
        >
          KHODEL PATTERN CRAFT
        </div>
        <div
          className="font-mono"
          style={{
            fontSize: '0.67rem',
            color: darkBg ? '#93C5FD' : '#475569',
            letterSpacing: '0.05em',
          }}
        >
          WOODEN &amp; METALLIC PATTERNS • AHMEDABAD
        </div>
      </div>
    </div>
  );
}
