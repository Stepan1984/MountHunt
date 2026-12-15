/**
 * Decorative margin hint: resort lists read north → south (top → bottom).
 * Shown only in wide side gutters; does not cover the content column.
 */
export function PageMarginCompass() {
  return (
    <div className="page-margin-compass" aria-hidden="true">
      <svg
        className="page-margin-compass__svg"
        width="52"
        height="52"
        viewBox="0 0 52 52"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
      >
        <circle
          cx="26"
          cy="26"
          r="22.5"
          className="page-margin-compass__ring"
        />
        <path
          d="M26 5 L39.5 26 L26 26 L12.5 26 Z"
          className="page-margin-compass__facet page-margin-compass__facet--north"
        />
        <path
          d="M26 47 L39.5 26 L26 26 L12.5 26 Z"
          className="page-margin-compass__facet page-margin-compass__facet--south"
        />
        <path
          d="M26 5 L39.5 26 L26 47 L12.5 26 Z"
          className="page-margin-compass__diamond"
        />
        <text
          x="26"
          y="8.5"
          textAnchor="middle"
          className="page-margin-compass__north-label"
        >
          N
        </text>
      </svg>
    </div>
  )
}