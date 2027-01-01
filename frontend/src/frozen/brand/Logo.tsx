/** Two hairpins sharing one stem base: the same molecule in two states. */
export function Logo() {
  return (
    <svg className="logo" viewBox="0 0 48 48" aria-hidden="true" focusable="false">
      <defs>
        <linearGradient id="logo-tile" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#4f46e5" />
          <stop offset="0.55" stopColor="#7c3aed" />
          <stop offset="1" stopColor="#db2777" />
        </linearGradient>
      </defs>
      <rect width="48" height="48" rx="13" fill="url(#logo-tile)" />
      <rect x="1" y="1" width="46" height="46" rx="12" fill="none" stroke="#fff" strokeOpacity=".22" />
      <g fill="none" strokeLinecap="round" strokeWidth="3">
        <path d="M11 39V22c0-4-3-5-3-9a7.5 7.5 0 0 1 15 0c0 4-3 5-3 9v17" stroke="#fff" />
        <path d="M28 39V28c0-3-2.5-3.5-2.5-7a7 7 0 0 1 14 0c0 3.5-2.500 4-2.500 7v11" stroke="#8ff0e0" />
        <path d="M11 27h9M11 33h9" stroke="#fff" strokeOpacity=".7" strokeWidth="2" />
        <path d="M28 33h9" stroke="#8ff0e0" strokeOpacity=".75" strokeWidth="2" />
      </g>
    </svg>
  );
}
