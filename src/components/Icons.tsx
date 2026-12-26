import React from 'react';
import { ShapeId } from '../types';

interface IconProps {
  className?: string;
}

export const ShapeIcon: React.FC<{ shape: ShapeId; className?: string }> = ({ shape, className }) => {
  switch (shape) {
    case 'circle':
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" className={className} aria-hidden="true">
          <circle cx="12" cy="12" r="7.5" />
        </svg>
      );
    case 'roundedSquare':
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" className={className} aria-hidden="true">
          <rect x="4.5" y="4.5" width="15" height="15" rx="4.2" />
        </svg>
      );
    case 'pill':
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" className={className} aria-hidden="true">
          <rect x="3.5" y="8" width="17" height="8" rx="4" />
        </svg>
      );
    case 'triangle':
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinejoin="round" className={className} aria-hidden="true">
          <path d="M10.55 5.45a1.65 1.65 0 0 1 2.9 0l5.95 10.6A1.65 1.65 0 0 1 17.95 18.5H6.05a1.65 1.65 0 0 1-1.45-2.45l5.95-10.6Z" />
        </svg>
      );
    case 'diamond':
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinejoin="round" className={className} aria-hidden="true">
          <rect x="6.5" y="6.5" width="11" height="11" rx="2.1" transform="rotate(45 12 12)" />
        </svg>
      );
    case 'hexagon':
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinejoin="round" className={className} aria-hidden="true">
          <path d="M11.1 4.45a1.8 1.8 0 0 1 1.8 0l5.4 3.12a1.8 1.8 0 0 1 .9 1.56v6.24a1.8 1.8 0 0 1-.9 1.56l-5.4 3.12a1.8 1.8 0 0 1-1.8 0l-5.4-3.12a1.8 1.8 0 0 1-.9-1.56V9.13a1.8 1.8 0 0 1 .9-1.56l5.4-3.12Z" />
        </svg>
      );
    case 'pentagon':
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinejoin="round" className={className} aria-hidden="true">
          <path d="M10.95 4.7a1.75 1.75 0 0 1 2.1 0l5.9 4.35a1.75 1.75 0 0 1 .63 1.95l-2.25 6.9a1.75 1.75 0 0 1-1.66 1.2H8.33a1.75 1.75 0 0 1-1.66-1.2l-2.25-6.9a1.75 1.75 0 0 1 .63-1.95l5.9-4.35Z" />
        </svg>
      );
    case 'blob':
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" className={className} aria-hidden="true">
          <path d="M10.4 4.8c2.9-.3 5.4 1.6 7.1 4.6 1.7 3 2.1 6.7-.2 8.7-2.2 1.9-6.6 1.5-9.2-.6-2.7-2.2-3.4-6.3-1.8-9.3 1-1.9 2.2-3.2 4.1-3.4Z" />
        </svg>
      );
  }
};

export const UndoIcon: React.FC<IconProps> = ({ className }) => (
  <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
    <path d="M7.2 5.2 3.8 8.5l3.4 3.3" />
    <path d="M4.2 8.5h7.6a4.2 4.2 0 1 1 0 8.4H9.4" />
  </svg>
);

export const RedoIcon: React.FC<IconProps> = ({ className }) => (
  <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
    <path d="M12.8 5.2 16.2 8.5l-3.4 3.3" />
    <path d="M15.8 8.5H8.2a4.2 4.2 0 1 0 0 8.4h2.4" />
  </svg>
);

export const ShuffleIcon: React.FC<IconProps> = ({ className }) => (
  <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
    <path d="M14.5 4.2 17 6.7l-2.5 2.5" />
    <path d="M14.5 11.2 17 13.7l-2.5 2.5" />
    <path d="M3 13.7h2.4a3.5 3.5 0 0 0 2.9-1.5l2.8-4A3.5 3.5 0 0 1 14 6.7h3" />
    <path d="M3 6.7h2.4a3.5 3.5 0 0 1 2.9 1.5l.6.9" />
    <path d="M11.6 12.6a3.5 3.5 0 0 0 2.4 1.1h3" />
  </svg>
);

export const MagnetIcon: React.FC<IconProps> = ({ className }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.85" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
    <path d="m6 15-4-4 6.75-6.77a7.79 7.79 0 0 1 11 11L13 22l-4-4 6.39-6.36a2.14 2.14 0 0 0-3-3L6 15" />
    <path d="m5 8 4 4" />
    <path d="m12 15 4 4" />
  </svg>
);

export const PanelToggleIcon: React.FC<{ collapsed: boolean; className?: string }> = ({ collapsed, className }) => (
  <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
    <rect x="3" y="4" width="14" height="12" rx="2.5" />
    <path d="M12.2 4v12" />
    {collapsed ? (
      <path d="m9.4 8-2 2 2 2" />
    ) : (
      <path d="m7.4 8 2 2-2 2" />
    )}
  </svg>
);
