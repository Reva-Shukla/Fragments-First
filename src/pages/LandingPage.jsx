import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ShieldCheck,
  Lock,
  Heart,
  ArrowRight,
  Brain,
  CheckCircle2,
  FileText,
  Fingerprint,
  Stethoscope,
  Feather,
  Sparkles,
  Pause,
  Play,
} from 'lucide-react';
import KintsugiHeartEmblem from '../components/landing/KintsugiHeartEmblem';
import { useDemoRoles } from '../hooks/useDemoRoles';

function DemoLinks() {
  const roles = useDemoRoles();
  return (
    <>
      {roles.includes('victim') && (
        <Link to="/patient/login" className="hero-signin-link hero-signin-cta landing-focus-ring">
          Patient Demo
        </Link>
      )}
      {roles.includes('investigator') && (
        <Link to="/professional/login" className="hero-signin-link hero-signin-cta landing-focus-ring">
          Professional Demo
        </Link>
      )}
    </>
  );
}

const HOW_IT_WORKS_STEPS = [
  {
    number: '01',
    title: 'Express',
    description: 'Write or speak in your own words, at your own pace.',
    icon: Feather,
  },
  {
    number: '02',
    title: 'Clarify',
    description: 'Optional prompts can help add details. Skip anything uncertain.',
    icon: FileText,
  },
  {
    number: '03',
    title: 'Reconstruct',
    description: 'AI organizes the patient-reported narrative, not clinical findings.',
    icon: Sparkles,
  },
  {
    number: '04',
    title: 'Review',
    description: 'Correct, reject, approve, or request a revision.',
    icon: CheckCircle2,
  },
  {
    number: '05',
    title: 'Share',
    description: 'Manage sharing consent separately from narrative approval.',
    icon: ShieldCheck,
  },
];

const CURRENT_YEAR = new Date().getFullYear();

export default function LandingPage() {
  const [reducedMotion, setReducedMotion] = useState(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return false;
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  });
  const [motionPaused, setMotionPaused] = useState(false);
  const [howRevealed, setHowRevealed] = useState(false);
  const [footerRevealed, setFooterRevealed] = useState(false);

  const howItWorksRef = useRef(null);
  const footerRef = useRef(null);

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return undefined;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const onChange = (event) => setReducedMotion(event.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  useEffect(() => {
    if (reducedMotion || typeof window === 'undefined' || !('IntersectionObserver' in window)) {
      return undefined;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (!entry.isIntersecting) return;
          if (entry.target === howItWorksRef.current) {
            setHowRevealed(true);
            observer.unobserve(entry.target);
          } else if (entry.target === footerRef.current) {
            setFooterRevealed(true);
            observer.unobserve(entry.target);
          }
        });
      },
      { threshold: 0.14, rootMargin: '0px 0px -32px 0px' }
    );

    if (howItWorksRef.current) observer.observe(howItWorksRef.current);
    if (footerRef.current) observer.observe(footerRef.current);

    return () => observer.disconnect();
  }, [reducedMotion]);

  const revealWithoutObserver =
    typeof window === 'undefined' || !('IntersectionObserver' in window);
  const showHowSection = reducedMotion || howRevealed || revealWithoutObserver;
  const showFooterSection = reducedMotion || footerRevealed || revealWithoutObserver;

  return (
    <div
      className={`landing-page${reducedMotion ? ' landing-reduced-motion' : ''}${
        motionPaused ? ' landing-motion-paused' : ''
      }`}
    >
      {/* Top Navigation */}
      <nav className="landing-nav relative z-20" aria-label="Primary navigation">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-[#294D6B] to-[#172D46] border border-[#C5A77B]/60 flex items-center justify-center text-[#C5A77B] shadow-sm shrink-0">
            <Heart className="w-5 h-5 stroke-[2]" aria-hidden="true" />
          </div>
          <div className="min-w-0">
            <span className="font-brand text-xl font-bold tracking-tight text-white whitespace-nowrap">
              Fragments First
            </span>
            <span className="hidden lg:inline-block ml-3 font-mono text-[10px] text-[#C5A77B] tracking-wider uppercase">
              Patient History Reconstruction &amp; Clinical Communication
            </span>
          </div>
        </div>

        <div className="landing-nav-actions flex items-center gap-2.5 sm:gap-3 shrink-0">
          <Link
            to="/authority/login"
            className="landing-authority-nav-link inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/15 border border-white/20 text-xs font-medium text-[#E8E4DC] transition-all landing-focus-ring"
            id="landing-authority-nav-btn"
          >
            <ShieldCheck className="w-3.5 h-3.5 text-[#C5A77B] shrink-0" aria-hidden="true" />
            <span>Professional Portal</span>
          </Link>
          <Link to="/victim/register" className="btn btn-rose btn-sm landing-focus-ring" id="landing-register-btn">
            Patient Portal
          </Link>
        </div>
      </nav>

      {/* Hero Section */}
      <section className="landing-hero relative z-10">
        <div className="hero-badge landing-enter-badge">
          <Lock className="w-3.5 h-3.5 text-[#C5A77B]" aria-hidden="true" />
          <span>Trauma-Informed · Patient-Reported · AI-Assisted</span>
        </div>

        {/* Single Central Animated Kintsugi Heart Emblem (metallic gold core) */}
        <KintsugiHeartEmblem paused={motionPaused} reducedMotion={reducedMotion} />

        <h1 className="hero-title landing-enter-title">
          Your words matter.
          <br />
          <span className="gradient-word">Even the broken ones.</span>
        </h1>

        <p className="hero-desc landing-enter-desc">
          Health experiences can be fragmented or difficult to recount. Fragments First helps patients organize their own words into clearer histories for clinical communication—not diagnosis or treatment decisions.
        </p>

        <div className="hero-actions-stack landing-enter-actions">
          <Link to="/victim/register" className="btn btn-rose btn-lg landing-focus-ring" id="hero-get-started-btn">
            <span>Start your health history</span>
            <ArrowRight className="w-4 h-4 ml-1" aria-hidden="true" />
          </Link>

          <Link to="/victim/login" className="hero-signin-link landing-focus-ring" id="hero-signin-link">
            <span>Already have an account? </span>
            <span className="hero-signin-cta">Patient Portal sign in</span>
          </Link>
          <DemoLinks />
        </div>

        {/* Selective Alex Brush Artistic Phrase with Antique Gold Flourish */}
        <div className="hero-editorial-whisper landing-enter-whisper" aria-hidden="true">
          <span className="editorial-flourish-line" />
          <span className="editorial-flourish-diamond" />
          <span className="editorial-flourish-line editorial-flourish-line-right" />
        </div>
        <p className="font-script hero-script-phrase landing-enter-whisper">
          Every fragment deserves to be heard.
        </p>

        <div className="mt-4 flex justify-center landing-enter-notice">
          <div className="notice notice-muted hero-privacy-notice max-w-xl text-left shadow-xs">
            <div className="flex items-start gap-2.5">
              <ShieldCheck className="w-4 h-4 text-[#C5A77B] shrink-0 mt-0.5" aria-hidden="true" />
              <div>
                <strong className="text-[#172D46] font-semibold">Privacy &amp; Consent Controls:</strong>
                <span className="text-xs text-[#243E57] block mt-0.5 leading-relaxed">
                  Review, correction, and approval are patient-controlled. Sharing consent is separate; professional access also depends on assignment.
                </span>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Portal Cards — Equal Height Unified Doors */}
      <section className="hero-cards relative z-10 landing-enter-cards" aria-label="Portal Access">
        {/* Patient Door */}
        <Link to="/victim/register" className="entry-card victim-card group landing-focus-ring" id="landing-victim-card">
          <div className="entry-card-top">
            <div className="entry-card-header-row">
              <div className="entry-card-icon">
                <Heart className="w-6 h-6 stroke-[2]" aria-hidden="true" />
              </div>
              <ArrowRight className="entry-card-arrow text-[#294D6B] w-5 h-5" aria-hidden="true" />
            </div>
            <h2 className="entry-card-title">Patient Portal</h2>
            <p className="entry-card-desc">
              Document fragmented or incomplete health experiences at your pace. Review, correct, approve, or reject AI-assisted organization; manage sharing consent separately.
            </p>
          </div>
          <div className="entry-card-badges">
            <span className="badge badge-blue">Patient-Controlled</span>
            <span className="badge badge-amber">Self-Paced</span>
          </div>
        </Link>

        {/* Professional Door */}
        <Link to="/authority/login" className="entry-card authority-card group landing-focus-ring" id="landing-authority-card">
          <div className="entry-card-top">
            <div className="entry-card-header-row">
              <div className="entry-card-icon">
                <Fingerprint className="w-6 h-6 stroke-[2]" aria-hidden="true" />
              </div>
              <ArrowRight className="entry-card-arrow text-[#C5A77B] w-5 h-5" aria-hidden="true" />
            </div>
            <h2 className="entry-card-title">Professional Portal</h2>
            <p className="entry-card-desc">
              Review clearer patient-reported histories and AI-assisted narratives when authorized. Built for clinical documentation and communication—not diagnosis or treatment decisions.
            </p>
          </div>
          <div className="entry-card-badges">
            <span className="badge badge-amber">Clinical Documentation</span>
            <span className="badge badge-blue">Consent-Based Access</span>
          </div>
        </Link>
      </section>

      {/* Editorial How It Works Section */}
      <section
        id="how-it-works"
        ref={howItWorksRef}
        className={`how-it-works-section relative z-10${showHowSection ? ' is-revealed' : ''}`}
        aria-labelledby="how-it-works-heading"
      >
        <div className="how-it-works-inner">
          <div className="how-it-works-header">
            <p className="how-kicker">PATIENT-LED HISTORY RECONSTRUCTION</p>
            <h2 id="how-it-works-heading" className="how-heading">
              From fragments to clarity.
            </h2>
            <div className="how-heading-flourish" aria-hidden="true">
              <span className="how-flourish-wing" />
              <span className="how-flourish-node" />
              <span className="how-flourish-wing" />
            </div>
          </div>

          <div className="how-steps-wrapper">
            {/* Desktop Horizontal Animated Gold Connector */}
            <div className="how-connector-desktop" aria-hidden="true">
              <div className="how-connector-track">
                <div className="how-connector-fill" />
              </div>
            </div>

            {/* Five patient-led steps */}
            <div className="how-steps-grid">
              {HOW_IT_WORKS_STEPS.map((step, index) => {
                const Icon = step.icon;
                return (
                  <article
                    key={step.number}
                    className={`how-step-item how-step-delay-${index + 1}`}
                  >
                    <div className="how-step-marker-row">
                      <div className="how-step-icon-circle" aria-hidden="true">
                        <Icon className="w-4 h-4 text-[#294D6B]" aria-hidden="true" />
                      </div>
                      <span className="how-step-number">{step.number}</span>
                    </div>
                    <h3 className="how-step-title">
                      <span className="how-step-title-dash" aria-hidden="true">—</span> {step.title}
                    </h3>
                    <p className="how-step-desc">{step.description}</p>
                  </article>
                );
              })}
            </div>
          </div>
        </div>
      </section>

      {/* Retained Responsible-AI Principles Strip */}
      <section className="principles-strip relative z-10" aria-label="Responsible AI Principles">
        <div className="max-w-6xl mx-auto flex flex-wrap items-center justify-center gap-x-8 gap-y-3 text-xs text-[#243E57]">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-[#C5A77B] shrink-0" aria-hidden="true" />
            <span className="font-medium text-[#172D46]">No credibility scoring</span>
          </div>
          <div className="flex items-center gap-2">
            <FileText className="w-4 h-4 text-[#294D6B] shrink-0" aria-hidden="true" />
            <span className="font-medium text-[#172D46]">Original words preserved verbatim</span>
          </div>
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-[#1E6B52] shrink-0" aria-hidden="true" />
            <span className="font-medium text-[#172D46]">Patient approval is separate from sharing consent</span>
          </div>
          <div className="flex items-center gap-2">
            <Brain className="w-4 h-4 text-[#C5A77B] shrink-0" aria-hidden="true" />
            <span className="font-medium text-[#172D46]">AI assists, humans decide</span>
          </div>
          <div className="flex items-center gap-2">
            <Stethoscope className="w-4 h-4 text-[#294D6B] shrink-0" aria-hidden="true" />
            <span className="font-medium text-[#172D46]">Patient-reported; not a diagnosis</span>
          </div>
        </div>
      </section>

      {/* Full-Width Midnight Navy Editorial Footer */}
      <footer
        ref={footerRef}
        className={`landing-footer relative z-10 mt-auto${showFooterSection ? ' is-revealed' : ''}`}
      >
        <div className="landing-footer-container">
          <div className="landing-footer-grid">
            {/* Brand & Tagline Column */}
            <div className="landing-footer-brand-col">
              <div className="landing-footer-brand-row">
                <KintsugiHeartEmblem staticEmblem size="sm" />
                <span className="font-brand text-xl font-bold tracking-tight text-white">
                  Fragments First
                </span>
              </div>
              <p className="font-script landing-footer-tagline">Every fragment matters.</p>
              <p className="landing-footer-summary">
                Fragments First helps patients organize fragmented health experiences into clearer patient-reported histories for clinical communication. It supports documentation, not diagnosis or treatment decisions.
              </p>
            </div>

            {/* Explore Links Column */}
            <div className="landing-footer-col">
              <h3 className="landing-footer-col-title">Explore</h3>
              <ul className="landing-footer-list">
                <li>
                  <Link to="/victim/register" className="landing-footer-nav-link landing-focus-ring" id="footer-patient-link">
                    Patient Portal
                  </Link>
                </li>
                <li>
                  <Link to="/authority/login" className="landing-footer-nav-link landing-focus-ring" id="footer-professional-link">
                    Professional Portal
                  </Link>
                </li>
                <li>
                  <a href="#how-it-works" className="landing-footer-nav-link landing-focus-ring" id="footer-how-link">
                    How It Works
                  </a>
                </li>
                <li>
                  <Link to="/ai-transparency" className="landing-footer-nav-link landing-focus-ring" id="footer-ai-transparency-link">
                    AI Transparency &amp; Evaluation
                  </Link>
                </li>
              </ul>
            </div>

            {/* Our Principles Column */}
            <div className="landing-footer-col">
              <h3 className="landing-footer-col-title">Our Principles</h3>
              <ul className="landing-footer-list">
                <li className="landing-footer-principle">Consent-Based Access</li>
                <li className="landing-footer-principle">Responsible AI</li>
                <li className="landing-footer-principle">Human Oversight</li>
              </ul>
            </div>
          </div>

          <div className="landing-footer-bottom">
            <div className="landing-footer-legal">
              <span>&copy; {CURRENT_YEAR} Fragments First.</span>
              <span className="landing-footer-sep" aria-hidden="true">·</span>
              <span>Supports documentation and communication—not diagnosis or treatment decisions.</span>
            </div>

            {!reducedMotion && (
              <button
                type="button"
                id="landing-motion-toggle"
                aria-pressed={motionPaused}
                onClick={() => setMotionPaused((prev) => !prev)}
                className="landing-motion-toggle landing-motion-toggle-dark landing-focus-ring"
              >
                {motionPaused ? (
                  <>
                    <Play className="w-3 h-3 text-[#F3DDA9]" aria-hidden="true" />
                    <span>Resume motion</span>
                  </>
                ) : (
                  <>
                    <Pause className="w-3 h-3 text-[#F3DDA9]" aria-hidden="true" />
                    <span>Pause motion</span>
                  </>
                )}
              </button>
            )}
          </div>
        </div>
      </footer>
    </div>
  );
}
