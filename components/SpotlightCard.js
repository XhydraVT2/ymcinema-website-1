"use client";

/**
 * Lightweight card wrapper.
 * The previous implementation recalculated pointer position and wrote four
 * CSS variables on every pointer move. The visual spotlight is now CSS-based,
 * avoiding per-pointer JavaScript work while preserving the hover treatment.
 */
export default function SpotlightCard({ children, className = "" }) {
  return <div className={`spotlight-shell ${className}`}>{children}</div>;
}
