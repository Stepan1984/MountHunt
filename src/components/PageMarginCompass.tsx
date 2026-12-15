/**
 * Decorative margin hint: resort lists read north → south (top → bottom).
 * Shown only in wide side gutters; does not cover the content column.
 */
export function PageMarginCompass() {
  return (
    <div className="page-margin-compass" aria-hidden="true">
      <svg
        className="page-margin-compass__svg"
        width="28"
        height="132"
        viewBox="0 0 28 132"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
      >
        <path
          d="M14 22v88"
          stroke="currentColor"
          strokeWidth="1.25"
          strokeLinecap="round"
          opacity="0.45"
        />
        <path
          d="M14 8 L10 18 L18 18 Z"
          fill="currentColor"
          opacity="0.7"
        />
        <path
          d="M14 124 L10 114 L18 114 Z"
          fill="currentColor"
          opacity="0.45"
        />
        <text
          x="14"
          y="4"
          textAnchor="middle"
          className="page-margin-compass__label"
        >
          С
        </text>
        <text
          x="14"
          y="131"
          textAnchor="middle"
          className="page-margin-compass__label page-margin-compass__label--south"
        >
          Ю
        </text>
      </svg>
    </div>
  )
}