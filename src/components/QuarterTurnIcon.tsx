import type { SVGProps } from 'react';

/**
 * A quarter turn: a right angle with its corner square, as on a technical
 * drawing, and an arrow going from one side to the other. It stands for
 * « Permuter » (height ↔ width), which turns the piece by 90°. Owner's
 * request 2026-12-03: a plain circle arrow did not say « 90° », and a
 * written « 90° » is unreadable at 12-14 px.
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
      {/* The two sides of the right angle, corner bottom-left. */}
      <path d="M4 20V5" />
      <path d="M4 20H19" />
      {/* The corner square that marks 90°. */}
      <path d="M4 15H9V20" />
      {/* The quarter circle from the upright side to the lying one, with
          its arrowhead at the end of the turn. */}
      <path d="M4 5A15 15 0 0 1 19 20" />
      <path d="M15.5 17L19 20.5L22 16.8" />
    </svg>
  );
}
