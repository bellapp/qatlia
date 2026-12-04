import type { SVGProps } from 'react';

/**
 * A quarter turn of the piece itself: a standing piece, an arrow, and the
 * same piece lying (its width and height swapped). It stands for
 * « Permuter » (height ↔ width), which turns the piece by 90°.
 *
 * Owner's requests: 2026-12-03, the circle arrow did not say « 90° »;
 * 2026-12-04, the right angle that replaced it still read as « rotation » on a
 * phone, and the owner picked this drawing. The lying piece is a solid line:
 * dashes turn into grey dots at 14 px.
 *
 * Drawn like a lucide icon (24 × 24, stroke currentColor) so it takes the
 * same classes as its neighbours.
 */
export default function QuarterTurnIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      {...props}
    >
      {/* The piece standing, top-left. */}
      <rect x="2" y="2" width="7" height="12" rx="1" />
      {/* The quarter-circle arrow, from the standing piece to the lying one. */}
      <path d="M12 3A9 9 0 0 1 21 12" />
      <path d="M18.6 10L21 12.6L23 9.8" />
      {/* The same piece lying, bottom-right. */}
      <rect x="10" y="15" width="12" height="7" rx="1" />
    </svg>
  );
}
