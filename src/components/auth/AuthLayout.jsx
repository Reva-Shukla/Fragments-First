import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, Heart, ShieldCheck } from 'lucide-react';
import KintsugiHeartEmblem from '../landing/KintsugiHeartEmblem';

/**
 * AuthLayout
 * Shared two-column Midnight Trust authentication shell for Patient Login,
 * Patient Registration, and Professional Portal Login.
 *
 * Desktop: Balanced split presentation (editorial Kintsugi branding left,
 *          warm ivory form card right).
 * Mobile:  Clean vertical stack with natural scroll behavior.
 */
export default function AuthLayout({
  variant = 'patient',
  badgeLabel,
  headline,
  cursiveAccent,
  supportingText,
  asideNote,
  asideNoteTitle,
  children,
  footerLinks,
}) {
  const [reducedMotion, setReducedMotion] = useState(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return false;
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  });

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return undefined;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const onChange = (event) => setReducedMotion(event.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  const isProfessional = variant === 'professional';

  return (
    <div
      className={`auth-shell${isProfessional ? ' auth-shell-professional' : ''}${
        reducedMotion ? ' auth-reduced-motion' : ''
      }`}
    >
      {/* Subtle Paper Canvas Depth over Midnight Navy (preserves original texture without distraction) */}
      <div className="auth-backdrop-texture" aria-hidden="true" />
      <div className="auth-ambient-glow auth-ambient-glow-left" aria-hidden="true" />
      <div className="auth-ambient-glow auth-ambient-glow-right" aria-hidden="true" />

      {/* Discreet Top Navigation Back to Landing */}
      <header className="auth-topbar">
        <Link to="/" className="auth-brand-home-link auth-focus-ring" id="auth-home-brand-link">
          <span className="auth-brand-home-icon" aria-hidden="true">
            <Heart className="w-4 h-4 text-[#C5A77B] stroke-[2]" />
          </span>
          <span className="font-brand auth-brand-home-wordmark">Fragments First</span>
          <span className="auth-brand-home-return">
            <ArrowLeft className="w-3 h-3" aria-hidden="true" />
            <span>Home</span>
          </span>
        </Link>

        <div className="auth-topbar-portal-tag">
          {isProfessional ? (
            <ShieldCheck className="w-3.5 h-3.5 text-[#C5A77B] shrink-0" aria-hidden="true" />
          ) : (
            <Heart className="w-3.5 h-3.5 text-[#C5A77B] shrink-0" aria-hidden="true" />
          )}
          <span>{badgeLabel}</span>
        </div>
      </header>

      {/* Main Split Composition */}
      <main className="auth-main">
        <div className="auth-split-grid">
          {/* Left Column: Artistic Kintsugi Branding & Editorial Welcome */}
          <section className="auth-brand-pane" aria-label="Portal Introduction">
            <div className="auth-heart-stage">
              <KintsugiHeartEmblem assembleOnce reducedMotion={reducedMotion} />
            </div>

            <div className="auth-editorial-copy">
              <h1 className="auth-brand-headline">{headline}</h1>
              <p className="font-script auth-brand-cursive">{cursiveAccent}</p>

              <div className="auth-editorial-flourish" aria-hidden="true">
                <span className="auth-flourish-line" />
                <span className="auth-flourish-node" />
                <span className="auth-flourish-line auth-flourish-line-right" />
              </div>

              <p className="auth-brand-summary">{supportingText}</p>

              {asideNote && (
                <div className="auth-aside-note">
                  {asideNoteTitle && <div className="auth-aside-note-title">{asideNoteTitle}</div>}
                  <p className="auth-aside-note-body">{asideNote}</p>
                </div>
              )}
            </div>
          </section>

          {/* Right Column: Warm Ivory Form Card */}
          <section className="auth-form-pane">
            <div className={`auth-card${isProfessional ? ' auth-card-professional' : ''}`}>
              <div
                className={`auth-card-topline${isProfessional ? ' auth-card-topline-professional' : ''}`}
                aria-hidden="true"
              />
              {children}
            </div>

            {footerLinks && <div className="auth-below-card-links">{footerLinks}</div>}
          </section>
        </div>
      </main>
    </div>
  );
}
