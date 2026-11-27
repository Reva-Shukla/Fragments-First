import { useId } from 'react';

/**
 * KintsugiHeartEmblem
 * A central SVG emblem composed of six irregular, mathematically interlocking
 * fragments in Midnight Trust tones (#172D46, #294D6B, #385C77) surrounding a
 * metallic antique-gold core fragment (#F3DDA9 -> #C5A77B -> #A98045), joined
 * by delicate antique-gold kintsugi seams.
 *
 * Choreography (9s seamless ease-in-out cycle):
 * - 0.00s – 0.90s (0%–10%):   Six fragments visibly separated with distinct offsets/rotations
 * - 0.90s – 4.05s (10%–45%):  Smoothly glide into exact interlocking heart geometry; center light warms
 * - 4.05s – 6.75s (45%–75%):  Complete heart remains assembled with luminous gold seams & center glow
 * - 6.75s – 9.00s (75%–100%): Fragments gently separate back to initial positions
 */

const SURROUNDING_FRAGMENTS = [
  {
    id: 'heart-frag-1',
    className: 'kintsugi-frag kintsugi-frag-1',
    // Upper-left crown lobe
    d: 'M 120 74 C 106 50, 82 48, 66 60 Q 88 83, 112 98 Q 119 86, 120 74 Z',
    seam: 'M 66 60 Q 88 83, 112 98 Q 119 86, 120 74',
    fill: '#294D6B',
    stroke: '#172D46',
  },
  {
    id: 'heart-frag-2',
    className: 'kintsugi-frag kintsugi-frag-2',
    // Upper-right crown lobe
    d: 'M 120 74 Q 119 86, 112 98 Q 126 104, 138 106 Q 158 84, 174 60 C 158 48, 134 50, 120 74 Z',
    seam: 'M 120 74 Q 119 86, 112 98 Q 126 104, 138 106 Q 158 84, 174 60',
    fill: '#172D46',
    stroke: '#0F2033',
  },
  {
    id: 'heart-frag-3',
    className: 'kintsugi-frag kintsugi-frag-3',
    // Left flank
    d: 'M 66 60 C 48 74, 44 92, 52 106 Q 76 114, 96 128 Q 102 112, 112 98 Q 88 83, 66 60 Z',
    seam: 'M 52 106 Q 76 114, 96 128 Q 102 112, 112 98 Q 88 83, 66 60',
    fill: '#385C77',
    stroke: '#223D54',
  },
  {
    id: 'heart-frag-5',
    className: 'kintsugi-frag kintsugi-frag-5',
    // Right flank
    d: 'M 174 60 C 192 74, 196 92, 188 106 Q 158 126, 124 140 Q 134 124, 138 106 Q 158 84, 174 60 Z',
    seam: 'M 188 106 Q 158 126, 124 140 Q 134 124, 138 106 Q 158 84, 174 60',
    fill: '#385C77',
    stroke: '#223D54',
  },
  {
    id: 'heart-frag-6',
    className: 'kintsugi-frag kintsugi-frag-6',
    // Lower apex
    d: 'M 52 106 C 64 132, 94 154, 120 174 C 146 154, 176 132, 188 106 Q 158 126, 124 140 Q 108 136, 96 128 Q 76 114, 52 106 Z',
    seam: 'M 52 106 Q 76 114, 96 128 Q 108 136, 124 140 Q 158 126, 188 106',
    fill: '#172D46',
    stroke: '#0F2033',
  },
];

const CORE_FRAGMENT = {
  id: 'heart-frag-4',
  className: 'kintsugi-frag kintsugi-frag-4',
  d: 'M 112 98 Q 126 104, 138 106 Q 134 124, 124 140 Q 108 136, 96 128 Q 102 112, 112 98 Z',
  seam: 'M 112 98 Q 126 104, 138 106 Q 134 124, 124 140 Q 108 136, 96 128 Q 102 112, 112 98 Z',
};

const HEART_OUTLINE_PATH =
  'M 120 74 C 106 50, 82 48, 66 60 C 48 74, 44 92, 52 106 C 64 132, 94 154, 120 174 C 146 154, 176 132, 188 106 C 196 92, 192 74, 174 60 C 158 48, 134 50, 120 74 Z';

export default function KintsugiHeartEmblem({
  paused = false,
  reducedMotion = false,
  staticEmblem = false,
  assembleOnce = false,
  outlineSilhouette = false,
  size = 'hero',
}) {
  const uid = useId().replace(/:/g, '');
  const goldGradId = `kintsugiGoldCore_${uid}`;
  const goldBorderId = `kintsugiGoldSeam_${uid}`;
  const centerAuraId = `kintsugiCenterAura_${uid}`;

  const isStatic = staticEmblem || reducedMotion;
  const fragmentsToRender = [
    ...SURROUNDING_FRAGMENTS.slice(0, 3),
    CORE_FRAGMENT,
    ...SURROUNDING_FRAGMENTS.slice(3),
  ];

  const modeClass = isStatic
    ? ' is-reduced'
    : assembleOnce
      ? ' kintsugi-heart-once'
      : '';

  return (
    <div
      className={`kintsugi-heart-wrapper${size === 'sm' ? ' kintsugi-heart-sm' : ''}${
        paused && !isStatic ? ' is-paused' : ''
      }${modeClass}`}
      aria-hidden="true"
    >
      {/* Restrained softly breathing antique-gold ambient glow behind the heart */}
      {!staticEmblem && <div className="kintsugi-heart-glow" />}

      <svg
        id={staticEmblem ? undefined : 'kintsugi-heart-svg'}
        className="kintsugi-heart-svg"
        viewBox={staticEmblem ? '34 42 172 142' : '-10 -6 260 232'}
        fill="none"
      >
        <defs>
          {/* Metallic antique-gold gradient for central heart core */}
          <linearGradient id={goldGradId} x1="96" y1="98" x2="140" y2="142" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#F3DDA9" />
            <stop offset="52%" stopColor="#C5A77B" />
            <stop offset="100%" stopColor="#A98045" />
          </linearGradient>

          {/* Soft golden hairline sheen for assembled kintsugi seams */}
          <linearGradient id={goldBorderId} x1="52" y1="54" x2="188" y2="162" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#C5A77B" />
            <stop offset="50%" stopColor="#F3DDA9" />
            <stop offset="100%" stopColor="#A98045" />
          </linearGradient>

          {/* Warm golden illumination radiating gently from the core during assembly */}
          <radialGradient id={centerAuraId} cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="#F3DDA9" stopOpacity="0.62" />
            <stop offset="45%" stopColor="#C5A77B" stopOpacity="0.28" />
            <stop offset="100%" stopColor="#C5A77B" stopOpacity="0" />
          </radialGradient>
        </defs>

        {/* Central golden illumination blooming softly as the heart assembles */}
        {!staticEmblem && (
          <circle
            cx="119"
            cy="115"
            r="68"
            fill={`url(#${centerAuraId})`}
            className="kintsugi-center-illumination"
          />
        )}

        {/* Six interlocking fragments (metallic gold center + navy/steel-blue surrounding pieces) */}
        {fragmentsToRender.map((frag) => {
          const isCore = frag.id === 'heart-frag-4';
          return (
            <g
              key={frag.id}
              id={staticEmblem ? undefined : frag.id}
              className={staticEmblem ? 'kintsugi-frag-static' : frag.className}
            >
              <path
                d={frag.d}
                fill={isCore ? `url(#${goldGradId})` : frag.fill}
                stroke={isCore ? '#8C6832' : frag.stroke}
                strokeWidth={isCore ? '0.9' : '0.75'}
                strokeLinejoin="round"
              />
              {/* Subtle metallic facet highlight inside the central gold fragment */}
              {isCore && (
                <path
                  d="M 113 102 Q 123 106, 132 108 Q 126 119, 118 128"
                  stroke="#FFF4D4"
                  strokeWidth="0.9"
                  strokeOpacity="0.45"
                  strokeLinecap="round"
                />
              )}
              {/* Thin gold fracture edge along each shard */}
              <path
                d={frag.seam}
                stroke={isCore ? '#F3DDA9' : '#C5A77B'}
                strokeWidth={isCore ? '1.35' : '1.25'}
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeOpacity={isCore ? '0.92' : '0.84'}
              />
            </g>
          );
        })}

        {/* Unified luminous antique-gold kintsugi seams & joinery nodes while assembled (45%–75%) */}
        <g className={staticEmblem ? 'kintsugi-assembled-seams-static' : 'kintsugi-assembled-seams'}>
          <path
            d="M 120 74 Q 119 86, 112 98 Q 126 104, 138 106 Q 158 84, 174 60"
            stroke={`url(#${goldBorderId})`}
            strokeWidth="1.95"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <path
            d="M 66 60 Q 88 83, 112 98 Q 102 112, 96 128 Q 76 114, 52 106"
            stroke={`url(#${goldBorderId})`}
            strokeWidth="1.95"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <path
            d="M 138 106 Q 134 124, 124 140 Q 108 136, 96 128"
            stroke={`url(#${goldBorderId})`}
            strokeWidth="1.95"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <path
            d="M 124 140 Q 158 126, 188 106"
            stroke={`url(#${goldBorderId})`}
            strokeWidth="1.95"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <circle cx="112" cy="98" r="2.2" fill="#F3DDA9" />
          <circle cx="138" cy="106" r="2.2" fill="#F3DDA9" />
          <circle cx="96" cy="128" r="2.2" fill="#F3DDA9" />
          <circle cx="124" cy="140" r="2.2" fill="#F3DDA9" />
        </g>

        {/* Continuous antique-gold perimeter outline for dark-navy sidebar instances */}
        {outlineSilhouette && (
          <path
            d={HEART_OUTLINE_PATH}
            stroke="#C5A77B"
            strokeWidth="1.9"
            strokeLinejoin="round"
            strokeLinecap="round"
          />
        )}
      </svg>
    </div>
  );
}
