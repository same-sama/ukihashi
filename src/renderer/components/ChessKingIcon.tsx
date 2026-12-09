import React from 'react';

/**
 * Monochrome outline Staunton Chess King (♔) icon for coordinator Lead agent.
 */
export const ChessKingIcon: React.FC<React.SVGProps<SVGSVGElement>> = ({
  className = 'h-3.5 w-3.5',
  strokeWidth = 1.65,
  ...props
}) => (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth={strokeWidth}
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
    className={className}
    {...props}
  >
    <path d="M12 2v6.75" />
    <path d="M9.5 4.25h5" />
    <path d="M12 8.75c-.65-.95-1.65-1.5-2.8-1.5-2.05 0-3.45 1.55-3.45 3.65 0 1.65.9 3.15 2.35 3.95h7.8c1.45-.8 2.35-2.3 2.35-3.95 0-2.1-1.4-3.65-3.45-3.65-1.15 0-2.15.55-2.8 1.5Z" />
    <path d="M8.6 14.85l-.95 3.65h8.7l-.95-3.65" />
    <path d="M5.75 21.5h12.5v-1.25A1.75 1.75 0 0 0 16.5 18.5h-9a1.75 1.75 0 0 0-1.75 1.75V21.5Z" />
  </svg>
);
