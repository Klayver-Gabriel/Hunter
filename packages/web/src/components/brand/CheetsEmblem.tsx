import React, { useEffect, useId, useRef, useState } from 'react';

export interface CheetsEmblemProps {
  variant?: 'hero' | 'rail' | 'compact';
  loading?: boolean;
  interactive?: boolean;
  className?: string;
  decorative?: boolean;
}

function whisperForRoll(value: number): string | null {
  if (value === 20) return '20 natural · Crítico!';
  if (value === 1) return '1 natural · Falha crítica!';
  return null;
}

export const CheetsEmblem: React.FC<CheetsEmblemProps> = ({
  variant = 'compact',
  loading = false,
  interactive = false,
  className = '',
  decorative = !interactive
}) => {
  const glowId = useId();
  const [rollState, setRollState] = useState<{ count: number; value: number } | null>(null);
  const [isRolling, setIsRolling] = useState(false);
  const rollTimerRef = useRef<number | null>(null);
  const clearTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (rollTimerRef.current) window.clearTimeout(rollTimerRef.current);
      if (clearTimerRef.current) window.clearTimeout(clearTimerRef.current);
    };
  }, []);

  const triggerRoll = () => {
    if (!interactive) return;
    const value = Math.floor(Math.random() * 20) + 1;
    setRollState(prev => ({ count: (prev?.count ?? 0) + 1, value }));
    setIsRolling(false);
    if (rollTimerRef.current) window.clearTimeout(rollTimerRef.current);
    if (clearTimerRef.current) window.clearTimeout(clearTimerRef.current);
    requestAnimationFrame(() => {
      setIsRolling(true);
      rollTimerRef.current = window.setTimeout(() => setIsRolling(false), 700);
    });
    clearTimerRef.current = window.setTimeout(() => setRollState(null), 2600);
  };

  const classes = [
    'cheets-emblem',
    `cheets-emblem--${variant}`,
    loading ? 'cheets-emblem--loading' : '',
    interactive ? 'cheets-emblem--interactive' : '',
    isRolling ? 'is-rolling' : '',
    className
  ]
    .filter(Boolean)
    .join(' ');

  const svg = (
    <svg
      className="cheets-emblem__svg"
      viewBox="0 0 240 240"
      fill="none"
      aria-hidden={decorative ? 'true' : undefined}
    >
      <defs>
        <radialGradient id={glowId} cx="120" cy="120" r="64" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#23B8D0" stopOpacity=".36" />
          <stop offset=".58" stopColor="#D8B443" stopOpacity=".12" />
          <stop offset="1" stopColor="#23B8D0" stopOpacity="0" />
        </radialGradient>
      </defs>

      {/* Outer astrolabe ring, degree ticks, 12-point geometric star, and orbital nodes */}
      <g className="cheets-emblem__outer">
        <g stroke="#65738D" strokeLinecap="round" strokeLinejoin="round">
          <circle cx="120" cy="120" r="110" strokeWidth="1.8" />
          <circle cx="120" cy="120" r="103" strokeWidth="1" />
          <path
            d="M128.98 17.39L129.37 12.91M137.89 18.56L138.67 14.13M146.66 20.51L147.82 16.16M155.23 23.21L156.77 18.98M163.53 26.65L165.43 22.57M179.08 35.63L181.66 31.94M186.21 41.1L189.1 37.65M192.83 47.17L196.01 43.99M198.9 53.79L202.35 50.9M204.37 60.92L208.06 58.34M213.35 76.47L217.43 74.57M216.79 84.77L221.02 83.23M219.49 93.34L223.84 92.18M221.44 102.11L225.87 101.33M222.61 111.02L227.09 110.63M222.61 128.98L227.09 129.37M221.44 137.89L225.87 138.67M219.49 146.66L223.84 147.82M216.79 155.23L221.02 156.77M213.35 163.53L217.43 165.43M204.37 179.08L208.06 181.66M198.9 186.21L202.35 189.1M192.83 192.83L196.01 196.01M186.21 198.9L189.1 202.35M179.08 204.37L181.66 208.06M163.53 213.35L165.43 217.43M155.23 216.79L156.77 221.02M146.66 219.49L147.82 223.84M137.89 221.44L138.67 225.87M128.98 222.61L129.37 227.09M111.02 222.61L110.63 227.09M102.11 221.44L101.33 225.87M93.34 219.49L92.18 223.84M84.77 216.79L83.23 221.02M76.47 213.35L74.57 217.43M60.92 204.37L58.34 208.06M53.79 198.9L50.9 202.35M47.17 192.83L43.99 196.01M41.1 186.21L37.65 189.1M35.63 179.08L31.94 181.66M26.65 163.53L22.57 165.43M23.21 155.23L18.98 156.77M20.51 146.66L16.16 147.82M18.56 137.89L14.13 138.67M17.39 128.98L12.91 129.37M17.39 111.02L12.91 110.63M18.56 102.11L14.13 101.33M20.51 93.34L16.16 92.18M23.21 84.77L18.98 83.23M26.65 76.47L22.57 74.57M35.63 60.92L31.94 58.34M41.1 53.79L37.65 50.9M47.17 47.17L43.99 43.99M53.79 41.1L50.9 37.65M60.92 35.63L58.34 31.94M76.47 26.65L74.57 22.57M84.77 23.21L83.23 18.98M93.34 20.51L92.18 16.16M102.11 18.56L101.33 14.13M111.02 17.39L110.63 12.91"
            strokeWidth="1"
            opacity=".7"
          />
          <path d="M120 17L223 120L120 223L17 120Z" strokeWidth="1" opacity=".6" />
          <path d="M171.5 30.8L209.2 171.5L68.5 209.2L30.8 68.5Z" strokeWidth="1" opacity=".6" />
          <path d="M209.2 68.5L171.5 209.2L30.8 171.5L68.5 30.8Z" strokeWidth="1" opacity=".6" />
        </g>
        <g fill="#0D1628" stroke="#23B8D0" strokeWidth="1.8">
          <circle cx="120" cy="10" r="4.2" />
          <circle cx="175" cy="24.74" r="3" />
          <circle cx="215.26" cy="65" r="3" />
          <circle cx="230" cy="120" r="4.2" />
          <circle cx="215.26" cy="175" r="3" />
          <circle cx="175" cy="215.26" r="3" />
          <circle cx="120" cy="230" r="4.2" />
          <circle cx="65" cy="215.26" r="3" />
          <circle cx="24.74" cy="175" r="3" />
          <circle cx="10" cy="120" r="4.2" />
          <circle cx="24.74" cy="65" r="3" />
          <circle cx="65" cy="24.74" r="3" />
        </g>
      </g>

      {/* Mandala dual lotus petals counter-rotating gently */}
      <g className="cheets-emblem__petals">
        <path
          d="M120 49C107.29 40.3 111.39 26.38 120 20C128.61 26.38 132.71 40.3 120 49ZM155.5 58.51C148.84 44.62 159.35 34.62 170 33.4C174.27 43.23 170.86 57.33 155.5 58.51ZM181.49 84.5C182.67 69.14 196.77 65.73 206.6 70C205.38 80.65 195.38 91.16 181.49 84.5ZM191 120C199.7 107.29 213.62 111.39 220 120C213.62 128.61 199.7 132.71 191 120ZM181.49 155.5C195.38 148.84 205.38 159.35 206.6 170C196.77 174.27 182.67 170.86 181.49 155.5ZM155.5 181.49C170.86 182.67 174.27 196.77 170 206.6C159.35 205.38 148.84 195.38 155.5 181.49ZM120 191C132.71 199.7 128.61 213.62 120 220C111.39 213.62 107.29 199.7 120 191ZM84.5 181.49C91.16 195.38 80.65 205.38 70 206.6C65.73 196.77 69.14 182.67 84.5 181.49ZM58.51 155.5C57.33 170.86 43.23 174.27 33.4 170C34.62 159.35 44.62 148.84 58.51 155.5ZM49 120C40.3 132.71 26.38 128.61 20 120C26.38 111.39 40.3 107.29 49 120ZM58.51 84.5C44.62 91.16 34.62 80.65 33.4 70C43.23 65.73 57.33 69.14 58.51 84.5ZM84.5 58.51C69.14 57.33 65.73 43.23 70 33.4C80.65 34.62 91.16 44.62 84.5 58.51Z"
          fill="#0D1628"
          stroke="#65738D"
          strokeWidth="1.5"
          strokeLinejoin="round"
        />
        <path
          d="M120 42L120 29M159 52.45L165.5 41.19M187.55 81L198.81 74.5M198 120L211 120M187.55 159L198.81 165.5M159 187.55L165.5 198.81M120 198L120 211M81 187.55L74.5 198.81M52.45 159L41.19 165.5M42 120L29 120M52.45 81L41.19 74.5M81 52.45L74.5 41.19"
          stroke="#23B8D0"
          strokeWidth="1.4"
          strokeLinecap="round"
        />
        <path
          d="M138.38 51.42C132.96 44.07 137.55 35.85 143.29 33.07C146.88 38.35 146.74 47.76 138.38 51.42ZM170.2 69.8C169.19 60.72 177.27 55.9 183.64 56.36C184.1 62.73 179.28 70.81 170.2 69.8ZM188.58 101.62C192.24 93.26 201.65 93.12 206.93 96.71C204.15 102.45 195.93 107.04 188.58 101.62ZM188.58 138.38C195.93 132.96 204.15 137.55 206.93 143.29C201.65 146.88 192.24 146.74 188.58 138.38ZM170.2 170.2C179.28 169.19 184.1 177.27 183.64 183.64C177.27 184.1 169.19 179.28 170.2 170.2ZM138.38 188.58C146.74 192.24 146.88 201.65 143.29 206.93C137.55 204.15 132.96 195.93 138.38 188.58ZM101.62 188.58C107.04 195.93 102.45 204.15 96.71 206.93C93.12 201.65 93.26 192.24 101.62 188.58ZM69.8 170.2C70.81 179.28 62.73 184.1 56.36 183.64C55.9 177.27 60.72 169.19 69.8 170.2ZM51.42 138.38C47.76 146.74 38.35 146.88 33.07 143.29C35.85 137.55 44.07 132.96 51.42 138.38ZM51.42 101.62C44.07 107.04 35.85 102.45 33.07 96.71C38.35 93.12 47.76 93.26 51.42 101.62ZM69.8 69.8C60.72 70.81 55.9 62.73 56.36 56.36C62.73 55.9 70.81 60.72 69.8 69.8ZM101.62 51.42C93.26 47.76 93.12 38.35 96.71 33.07C102.45 35.85 107.04 44.07 101.62 51.42Z"
          fill="#0D1628"
          stroke="#D8B443"
          strokeWidth="1.4"
          strokeLinejoin="round"
        />
        <g fill="#D8B443">
          <circle cx="120" cy="20" r="2" />
          <circle cx="170" cy="33.4" r="2" />
          <circle cx="206.6" cy="70" r="2" />
          <circle cx="220" cy="120" r="2" />
          <circle cx="206.6" cy="170" r="2" />
          <circle cx="170" cy="206.6" r="2" />
          <circle cx="120" cy="220" r="2" />
          <circle cx="70" cy="206.6" r="2" />
          <circle cx="33.4" cy="170" r="2" />
          <circle cx="20" cy="120" r="2" />
          <circle cx="33.4" cy="70" r="2" />
          <circle cx="70" cy="33.4" r="2" />
        </g>
      </g>

      {/* Inner arcane seal ring & directional gold diamonds */}
      <g className="cheets-emblem__seal">
        <circle cx="120" cy="120" r="66" stroke="#23B8D0" strokeWidth="2" />
        <circle
          cx="120"
          cy="120"
          r="62"
          stroke="#65738D"
          strokeWidth="1"
          strokeDasharray="1.5 4"
          strokeLinecap="round"
        />
        <path
          d="M120 66L120 54M166.77 93L177.16 87M166.77 147L177.16 153M120 174L120 186M73.23 147L62.84 153M73.23 93L62.84 87"
          stroke="#D8B443"
          strokeWidth="1.6"
          strokeLinecap="round"
        />
        <path
          d="M120 49.4L123 54L120 58.6L117 54ZM181.14 84.7L178.66 89.6L173.17 89.3L175.66 84.4ZM181.14 155.3L175.66 155.6L173.17 150.7L178.66 150.4ZM120 190.6L117 186L120 181.4L123 186ZM58.86 155.3L61.34 150.4L66.83 150.7L64.34 155.6ZM58.86 84.7L64.34 84.4L66.83 89.3L61.34 89.6Z"
          fill="#0D1628"
          stroke="#D8B443"
          strokeWidth="1.6"
          strokeLinejoin="round"
        />
      </g>

      {/* Breathing glow under central die */}
      <circle className="cheets-emblem__core-glow" cx="120" cy="120" r="62" fill={`url(#${glowId})`} />

      {/* Central spinning d20 embedded inside the mandala */}
      <g className="cheets-emblem__die-orbit">
        <g className="cheets-emblem__die-tumble">
          <path d="M120 70L163.3 95L163.3 145L120 170L76.7 145L76.7 95Z" fill="#0D1628" />
          <g fill="#23B8D0">
            <path className="cheets-emblem__facet-a" d="M120 91L145.11 134.5L163.3 95Z" fillOpacity="0.22" />
            <path className="cheets-emblem__facet-b" d="M145.11 134.5L94.89 134.5L120 170Z" fillOpacity="0.14" />
            <path className="cheets-emblem__facet-c" d="M94.89 134.5L120 91L76.7 95Z" fillOpacity="0.3" />
          </g>
          <g fill="#23B8D0" fillOpacity=".08">
            <path d="M120 91L76.7 95L120 70Z" />
            <path d="M120 91L120 70L163.3 95Z" />
            <path d="M145.11 134.5L163.3 95L163.3 145Z" />
            <path d="M145.11 134.5L163.3 145L120 170Z" />
            <path d="M94.89 134.5L120 170L76.7 145Z" />
            <path d="M94.89 134.5L76.7 145L76.7 95Z" />
          </g>
          <path d="M120 91L145.11 134.5L94.89 134.5Z" fill="#D8B443" fillOpacity=".22" />
          <g strokeLinecap="round" strokeLinejoin="round">
            <path
              d="M120 91L120 70M120 91L76.7 95M120 91L163.3 95M145.11 134.5L163.3 145M145.11 134.5L163.3 95M145.11 134.5L120 170M94.89 134.5L76.7 145M94.89 134.5L120 170M94.89 134.5L76.7 95"
              stroke="#23B8D0"
              strokeWidth="1.6"
            />
            <path d="M120 91L145.11 134.5L94.89 134.5Z" stroke="#D8B443" strokeWidth="2" />
            <path d="M120 70L163.3 95L163.3 145L120 170L76.7 145L76.7 95Z" stroke="#D8B443" strokeWidth="2.6" />
          </g>
          <g fill="#F0C75E">
            <circle cx="120" cy="70" r="2.3" />
            <circle cx="163.3" cy="95" r="2.3" />
            <circle cx="163.3" cy="145" r="2.3" />
            <circle cx="120" cy="170" r="2.3" />
            <circle cx="76.7" cy="145" r="2.3" />
            <circle cx="76.7" cy="95" r="2.3" />
          </g>
        </g>
      </g>

      {/* Subtle rolled face readout stays upright while die rotates underneath */}
      {rollState && (
        <text
          key={rollState.count}
          className="cheets-emblem__roll-face"
          x="120"
          y="120"
          aria-hidden="true"
        >
          {rollState.value}
        </text>
      )}
    </svg>
  );

  if (interactive) {
    return (
      <button
        type="button"
        className={classes}
        aria-label="Símbolo Cheets — girar o dado na mandala"
        title="Girar o d20 da mandala"
        onClick={triggerRoll}
      >
        {(variant === 'hero' || variant === 'rail') && (
          <span className="cheets-emblem__aura" aria-hidden="true" />
        )}
        {svg}
        {rollState && whisperForRoll(rollState.value) && (
          <span
            key={rollState.count}
            className="cheets-emblem__whisper"
            role="status"
            aria-live="polite"
          >
            {whisperForRoll(rollState.value)}
          </span>
        )}
      </button>
    );
  }

  return (
    <span className={classes} aria-hidden={decorative ? 'true' : undefined}>
      {(variant === 'hero' || variant === 'rail') && (
        <span className="cheets-emblem__aura" aria-hidden="true" />
      )}
      {svg}
    </span>
  );
};
