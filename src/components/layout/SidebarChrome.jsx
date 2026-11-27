import { Fragment } from 'react';
import { Link } from 'react-router-dom';
import { X } from 'lucide-react';
import KintsugiHeartEmblem from '../landing/KintsugiHeartEmblem';

/**
 * Shared top branding block matching the Midnight Trust Sidebar design:
 * compact centered gold-outlined Kintsugi heart, two-line Fragments First serif heading,
 * uppercase antique-gold portal subtitle, delicate divider, and optional compact user slot.
 */
export function SidebarBrandHeader({
  subtitle,
  homeTo,
  onNavigate,
  onCloseMobile,
  showCloseButton = false,
  badgeSlot = null,
}) {
  return (
    <div className="ff-sidebar-header flex flex-col items-center text-center shrink-0 relative">
      {showCloseButton && onCloseMobile && (
        <button
          type="button"
          onClick={onCloseMobile}
          aria-label="Close navigation menu"
          className="ff-sidebar-close-btn"
        >
          <X className="w-4 h-4" aria-hidden="true" />
        </button>
      )}

      <Link
        to={homeTo}
        onClick={onNavigate}
        className="ff-sidebar-brand-link"
        aria-label="Fragments First workspace home"
      >
        <div className="ff-sidebar-emblem flex items-center justify-center">
          <KintsugiHeartEmblem staticEmblem outlineSilhouette />
        </div>

        <h1 className="font-brand ff-sidebar-title">
          Fragments
          <br />
          First
        </h1>
      </Link>

      <p className="ff-sidebar-subtitle">{subtitle}</p>

      {/* Subtle Horizontal Antique-Gold Divider */}
      <div className="ff-sidebar-divider" aria-hidden="true" />

      {badgeSlot}
    </div>
  );
}

/**
 * Shared bottom decorative block: antique-gold Alex Brush quote, delicate arc flourish,
 * and layered Midnight Trust blue waves. Fits comfortably alongside all navigation items
 * without obscuring links or logout controls.
 */
export function SidebarDecorativeFooter({ quoteLines }) {
  return (
    <div className="ff-sidebar-bottom-art relative text-center shrink-0 select-none" aria-hidden="true">
      <div className="ff-sidebar-quote-wrap">
        <p className="font-script ff-sidebar-quote">
          {quoteLines.map((line, index) => (
            <Fragment key={line}>
              {line}
              {index < quoteLines.length - 1 && <br />}
            </Fragment>
          ))}
        </p>

        {/* Subtle Arc Line Flourish */}
        <div className="ff-sidebar-flourish flex justify-center">
          <svg width="92" height="10" viewBox="0 0 100 12" fill="none">
            <path
              d="M10 2 Q50 14 90 2"
              stroke="#C5A77B"
              strokeWidth="1"
              strokeOpacity="0.48"
              strokeLinecap="round"
            />
          </svg>
        </div>
      </div>

      {/* Overlapping Layered Waves in Midnight Trust Tones */}
      <div className="ff-sidebar-waves w-full overflow-hidden relative">
        <svg
          className="w-full h-full absolute bottom-0 left-0"
          viewBox="0 0 256 56"
          fill="none"
          preserveAspectRatio="none"
        >
          {/* Back Wave */}
          <path
            d="M0 34 C60 18 120 48 180 28 C215 16 240 32 256 24 L256 56 L0 56 Z"
            fill="#1B3550"
            opacity="0.8"
          />
          {/* Mid Wave */}
          <path
            d="M0 40 C50 26 110 46 170 32 C210 22 240 38 256 32 L256 56 L0 56 Z"
            fill="#244563"
            opacity="0.7"
          />
          {/* Front Wave */}
          <path
            d="M0 46 C70 34 140 50 200 40 C230 34 250 44 256 40 L256 56 L0 56 Z"
            fill="#294D6B"
            opacity="0.6"
          />
        </svg>
      </div>
    </div>
  );
}
