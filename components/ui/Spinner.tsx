import React from 'react';
import type { LucideIcon, LucideProps } from 'lucide-react';

/** The one "working on it" mark: a faint ring with a moving arc, in the colour of the text around it. Fits wherever an icon does. */
const Spinner: LucideIcon = React.forwardRef<SVGSVGElement, LucideProps>(function Spinner(
  { size = 16, className = '', strokeWidth: _strokeWidth, absoluteStrokeWidth: _absolute, ...rest },
  ref,
) {
  const labelled = !!(rest['aria-label'] || rest['aria-labelledby']);
  return (
    <svg
      ref={ref}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={3}
      strokeLinecap="round"
      role={labelled ? 'img' : undefined}
      aria-hidden={labelled ? undefined : true}
      className={`ilios-spinner shrink-0 ${className}`}
      {...rest}
    >
      <circle cx="12" cy="12" r="9" opacity="0.2" />
      <path d="M12 3a9 9 0 0 1 9 9" />
    </svg>
  );
});

export default Spinner;
