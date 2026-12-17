import { useId } from 'react';

/**
 * A small flat picture for a space card, drawn in the space's own color.
 * There is one scene for every space icon (see WORKSPACE_ICONS); unknown icons get the folder scene.
 * Pure SVG: nothing is downloaded. The sky and ground follow light/dark mode (see .space-scene in index.css).
 */

const hexToRgb = (hex) => {
  const h = String(hex || '#8b5cf6').replace('#', '');
  const n = parseInt(h.length === 3 ? h.replace(/./g, '$&$&') : h, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};
const mix = (hex, other, t) => {
  const a = hexToRgb(hex);
  const b = hexToRgb(other);
  return `#${a.map((v, i) => Math.round(v + (b[i] - v) * t).toString(16).padStart(2, '0')).join('')}`;
};

const GOLD = '#f6b73c';
const NIGHT = '#16131c';

const star = (cx, cy, r, inner = 0.45) => {
  let d = '';
  for (let i = 0; i < 10; i += 1) {
    const rr = i % 2 ? r * inner : r;
    const a = (Math.PI / 5) * i - Math.PI / 2;
    d += `${i ? 'L' : 'M'}${(cx + rr * Math.cos(a)).toFixed(1)} ${(cy + rr * Math.sin(a)).toFixed(1)}`;
  }
  return `${d}Z`;
};
const sparkle = (cx, cy, r) => `M${cx} ${cy - r}Q${cx} ${cy} ${cx + r} ${cy}Q${cx} ${cy} ${cx} ${cy + r}Q${cx} ${cy} ${cx - r} ${cy}Q${cx} ${cy} ${cx} ${cy - r}Z`;

/*
 * Moving parts. `A(name)` marks a shape (or group) that moves when the picture is animated:
 * it adds the matching sc-a-* class, whose keyframes live in index.css. An optional delay (seconds)
 * staggers repeated parts. The classes do nothing unless the <svg> has `is-animated`.
 * A shape that already has a transform attribute is wrapped in a <g> instead, since a CSS
 * transform would replace it.
 */
const A = (name, delay) => ({
  className: `sc-a sc-a-${name}`,
  style: delay ? { animationDelay: `${delay}s` } : undefined,
});

/* Each scene draws its main object around x 150, between y 22 and the ground at y 96. */
const SCENES = {
  code: (p) => (
    <>
      <rect x="92" y="34" width="116" height="64" rx="6" fill={p.deep} />
      <rect x="99" y="41" width="102" height="50" rx="3" fill={p.ink} />
      <rect x="106" y="49" width="30" height="5" rx="2" fill={p.main} {...A('type', 0)} />
      <rect x="140" y="49" width="22" height="5" rx="2" fill={p.light} {...A('type', 0.3)} />
      <rect x="114" y="60" width="46" height="5" rx="2" fill={GOLD} {...A('type', 0.6)} />
      <rect x="114" y="71" width="28" height="5" rx="2" fill={p.light} {...A('type', 0.9)} />
      <rect x="106" y="82" width="20" height="5" rx="2" fill={p.main} {...A('type', 1.2)} />
      <path d="M80 98h140l10 8H70z" fill={p.main} />
    </>
  ),
  laptop: (p) => (
    <>
      {/* Keep the laptop open; animate only the code lines on its screen. */}
      <rect x="92" y="34" width="116" height="64" rx="6" fill={p.deep} />
      <rect x="99" y="41" width="102" height="50" rx="3" fill={p.ink} />
      <rect x="107" y="49" width="35" height="5" rx="2" fill={p.main} {...A('type', 0)} />
      <rect x="147" y="49" width="24" height="5" rx="2" fill={p.mid} {...A('type', 0.25)} />
      <rect x="114" y="60" width="49" height="5" rx="2" fill={GOLD} {...A('type', 0.5)} />
      <rect x="114" y="71" width="31" height="5" rx="2" fill={p.light} {...A('type', 0.75)} />
      <rect x="150" y="71" width="23" height="5" rx="2" fill={p.mid} {...A('type', 1)} />
      <rect x="114" y="82" width="20" height="4" rx="2" fill={p.main} {...A('type', 1.25)} />
      <rect x="136" y="81" width="2" height="6" rx="1" fill={p.white} {...A('cursor')} />
      <path d="M80 98h140l10 8H70z" fill={p.main} />
    </>
  ),
  braces: (p) => (
    <>
      <rect x="96" y="26" width="108" height="62" rx="6" fill={p.deep} />
      <rect x="103" y="33" width="94" height="48" rx="3" fill={p.ink} />
      <text x="150" y="68" textAnchor="middle" fontSize="30" fontWeight="700" fill={p.main} fontFamily="ui-monospace, monospace" {...A('pulse')}>{'{ }'}</text>
      <rect x="175" y="62" width="3" height="10" fill={p.light} {...A('cursor')} />
      <rect x="143" y="88" width="14" height="8" fill={p.deep} />
      <rect x="124" y="94" width="52" height="4" rx="2" fill={p.deep} />
    </>
  ),
  database: (p) => (
    <>
      {[74, 56, 38].map((y, i) => (
        <g key={y} {...A('stack', i * 0.25)}>
          <rect x="116" y={y} width="68" height="18" fill={i === 1 ? p.main : p.deep} />
          <ellipse cx="150" cy={y + 18} rx="34" ry="8" fill={i === 1 ? p.main : p.deep} />
          <ellipse cx="150" cy={y} rx="34" ry="8" fill={i === 1 ? p.mid : p.main} />
          <circle cx="172" cy={y + 12} r="2.5" fill={GOLD} {...A('blink', i * 0.4)} />
        </g>
      ))}
    </>
  ),
  bot: (p) => (
    <>
      <line x1="150" y1="22" x2="150" y2="34" stroke={p.deep} strokeWidth="3" />
      <circle cx="150" cy="21" r="5" fill={GOLD} {...A('blink')} />
      <rect x="112" y="34" width="76" height="52" rx="14" fill={p.main} />
      <rect x="122" y="44" width="56" height="30" rx="10" fill={p.ink} />
      <g {...A('eyes')}>
        <circle cx="138" cy="59" r="6" fill={p.light} />
        <circle cx="162" cy="59" r="6" fill={p.light} />
      </g>
      <rect x="104" y="52" width="8" height="16" rx="3" fill={p.deep} />
      <rect x="188" y="52" width="8" height="16" rx="3" fill={p.deep} />
      <rect x="132" y="86" width="36" height="10" rx="3" fill={p.deep} />
    </>
  ),
  'book-open': (p) => (
    <>
      <path d="M150 50c-18-10-38-12-56-8v46c18-4 38-2 56 8z" fill={p.light} />
      <path d="M150 50c18-10 38-12 56-8v46c-18-4-38-2-56 8z" fill={p.white} />
      <path d="M150 50v46" stroke={p.deep} strokeWidth="2" />
      <path d="M90 46v48c20-4 40-2 60 6 20-8 40-10 60-6V46" fill="none" stroke={p.main} strokeWidth="4" strokeLinejoin="round" />
      {[58, 66, 74].map((y) => (
        <g key={y}>
          <path d={`M104 ${y}q18-3 36 2`} stroke={p.mid} strokeWidth="2.5" fill="none" strokeLinecap="round" />
          <path d={`M160 ${y + 2}q18-5 36-2`} stroke={p.mid} strokeWidth="2.5" fill="none" strokeLinecap="round" />
        </g>
      ))}
      {/* A page turning over the spine, right to left. */}
      <path d="M150 50c18-10 38-12 56-8v46c-18-4-38-2-56 8z" fill={p.white} stroke={p.light} strokeWidth="1" {...A('page')} />
    </>
  ),
  'graduation-cap': (p) => (
    <>
      <rect x="98" y="82" width="104" height="14" rx="3" fill={p.deep} />
      <rect x="104" y="68" width="92" height="14" rx="3" fill={p.main} />
      <rect x="110" y="54" width="80" height="14" rx="3" fill={p.mid} />
      <g {...A('cap')}>
        <path d="M150 22l40 14-40 14-40-14z" fill={p.ink} />
        <path d="M128 42v8c0 6 44 6 44 0v-8" fill={p.deep} />
        <path d="M186 37v14" stroke={GOLD} strokeWidth="3" />
        <circle cx="186" cy="53" r="3" fill={GOLD} />
      </g>
    </>
  ),
  bookmark: (p) => (
    <>
      <rect x="112" y="30" width="38" height="66" rx="3" fill={p.main} />
      <path d="M124 30v26l7-6 7 6V30z" fill={GOLD} {...A('ribbon')} />
      <rect x="150" y="38" width="32" height="58" rx="3" fill={p.deep} />
      <rect x="182" y="48" width="22" height="48" rx="3" fill={p.mid} />
      <rect x="156" y="48" width="20" height="4" rx="2" fill={p.light} />
      <rect x="187" y="58" width="12" height="4" rx="2" fill={p.light} />
    </>
  ),
  'file-text': (p) => (
    <>
      <path d="M116 26h52l18 18v52h-70z" fill={p.white} />
      <path d="M168 26v18h18" fill={p.light} />
      {[54, 64, 74, 84].map((y, i) => (
        <rect key={y} x="126" y={y} width={i === 3 ? 26 : 48} height="5" rx="2" fill={i === 0 ? p.main : p.mid} {...A('type', i * 0.5)} />
      ))}
      {/* The pencil writes along the lines. */}
      <g {...A('write')}>
        <g transform="rotate(35 196 70)">
          <rect x="190" y="40" width="10" height="44" rx="2" fill={GOLD} />
          <path d="M190 84h10l-5 10z" fill={p.deep} />
        </g>
      </g>
    </>
  ),
  clipboard: (p) => (
    <>
      <rect x="114" y="28" width="72" height="68" rx="6" fill={p.deep} />
      <rect x="120" y="36" width="60" height="56" rx="3" fill={p.white} />
      <rect x="136" y="23" width="28" height="12" rx="4" fill={p.main} />
      {[46, 60, 74].map((y, i) => (
        <g key={y}>
          <rect x="128" y={y} width="9" height="9" rx="2" fill={p.main} />
          {/* Each box gets ticked in turn. */}
          <path d={`M130 ${y + 4.5}l2 2 4-4`} stroke={p.white} strokeWidth="1.6" fill="none" pathLength="1" {...A('tick', i * 0.6)} />
          <rect x="142" y={y + 2} width="30" height="5" rx="2" fill={p.mid} />
        </g>
      ))}
    </>
  ),
  briefcase: (p) => (
    <g {...A('swing')}>
      <path d="M134 44v-8a6 6 0 016-6h20a6 6 0 016 6v8" fill="none" stroke={p.deep} strokeWidth="5" />
      <rect x="104" y="44" width="92" height="52" rx="7" fill={p.main} />
      <rect x="104" y="60" width="92" height="6" fill={p.deep} />
      <rect x="142" y="56" width="16" height="14" rx="3" fill={GOLD} />
    </g>
  ),
  calendar: (p) => (
    <>
      <rect x="108" y="30" width="84" height="66" rx="7" fill={p.white} />
      <path d="M108 37a7 7 0 017-7h70a7 7 0 017 7v13h-84z" fill={p.main} />
      <rect x="124" y="23" width="6" height="14" rx="3" fill={p.deep} />
      <rect x="170" y="23" width="6" height="14" rx="3" fill={p.deep} />
      {[0, 1, 2].map((r) =>
        [0, 1, 2, 3].map((c) => {
          const today = r === 1 && c === 2;
          return <rect key={`${r}-${c}`} x={118 + c * 17} y={56 + r * 12} width="12" height="8" rx="2" fill={today ? GOLD : p.light} {...(today ? A('pulse') : {})} />;
        }),
      )}
    </>
  ),
  users: (p) => (
    <>
      <g {...A('bob')}>
        <circle cx="128" cy="46" r="13" fill={p.mid} />
        <path d="M104 96c0-18 11-30 24-30s24 12 24 30z" fill={p.main} />
      </g>
      <g {...A('bob', 0.5)}>
        <circle cx="172" cy="40" r="15" fill={p.light} />
        <path d="M144 96c0-22 13-36 28-36s28 14 28 36z" fill={p.deep} />
      </g>
      <circle cx="214" cy="34" r="4" fill={GOLD} {...A('pulse')} />
    </>
  ),
  message: (p) => (
    <>
      <g {...A('pop')}>
        <path d="M100 32h70a8 8 0 018 8v26a8 8 0 01-8 8h-46l-14 12v-12h-10a8 8 0 01-8-8V40a8 8 0 018-8z" fill={p.main} />
        {[44, 54].map((y) => <rect key={y} x="110" y={y} width={y === 44 ? 50 : 34} height="5" rx="2" fill={p.light} />)}
      </g>
      <g {...A('pop', 0.6)}>
        <path d="M144 58h56a8 8 0 018 8v18a8 8 0 01-8 8h-6v10l-12-10h-38a8 8 0 01-8-8V66a8 8 0 018-8z" fill={p.white} />
        {[160, 172, 184].map((x, i) => <circle key={x} cx={x} cy="75" r="3.5" fill={p.mid} {...A('dot', i * 0.2)} />)}
      </g>
    </>
  ),
  wallet: (p) => (
    <>
      <rect x="104" y="42" width="84" height="54" rx="8" fill={p.main} />
      <path d="M112 42l46-16 8 16z" fill={p.light} />
      <rect x="160" y="58" width="34" height="22" rx="6" fill={p.deep} />
      <circle cx="172" cy="69" r="4" fill={GOLD} />
      <ellipse cx="222" cy="88" rx="13" ry="4.5" fill="#d99a22" />
      <ellipse cx="222" cy="80" rx="13" ry="4.5" fill="#d99a22" />
      {/* The top coin drops onto the pile. */}
      <ellipse cx="222" cy="72" rx="13" ry="4.5" fill={GOLD} {...A('drop')} />
    </>
  ),
  heart: (p) => (
    <>
      <g {...A('beat')}>
        <path d="M150 94c-28-18-44-32-44-50 0-12 9-20 20-20 10 0 18 6 24 14 6-8 14-14 24-14 11 0 20 8 20 20 0 18-16 32-44 50z" fill={p.main} />
        <path d="M128 36c-6 0-10 4-10 10" stroke={p.light} strokeWidth="4" fill="none" strokeLinecap="round" />
      </g>
      <path d="M216 44c-6-4-10-7-10-11 0-3 2-5 5-5 2 0 4 1 5 3 1-2 3-3 5-3 3 0 5 2 5 5 0 4-4 7-10 11z" fill={p.mid} {...A('rise')} />
      <path d="M86 70c-4-3-7-5-7-8 0-2 2-4 4-4 1 0 2 1 3 2 1-1 2-2 3-2 2 0 4 2 4 4 0 3-3 5-7 8z" fill={GOLD} {...A('rise', 1.2)} />
    </>
  ),
  folder: (p) => (
    <>
      <path d="M104 36h30l8 8h50a6 6 0 016 6v40a6 6 0 01-6 6h-88a6 6 0 01-6-6V42a6 6 0 016-6z" fill={p.deep} />
      {/* The papers slide up out of the folder and back in. */}
      <g {...A('papers')}>
        <rect x="116" y="32" width="56" height="40" rx="3" fill={p.white} transform="rotate(-6 144 52)" />
      </g>
      <g {...A('papers', 0.3)}>
        <rect x="128" y="38" width="56" height="40" rx="3" fill={p.light} transform="rotate(5 156 58)" />
      </g>
      <path d="M98 56h104a6 6 0 016 7l-4 27a6 6 0 01-6 6h-96a6 6 0 01-6-6l-4-27a6 6 0 016-7z" fill={p.main} />
    </>
  ),
  rocket: (p) => (
    <>
      <g {...A('launch')}>
        <path d="M150 20c16 12 22 32 18 54h-36c-4-22 2-42 18-54z" fill={p.white} stroke={p.deep} strokeWidth="2.5" />
        <circle cx="150" cy="46" r="8" fill={p.main} />
        <circle cx="150" cy="46" r="4" fill={p.light} />
        <path d="M132 60l-14 18h16zM168 60l14 18h-16z" fill={p.main} />
        <path d="M140 74h20l-4 8h-12z" fill={p.deep} />
        <path d="M144 82h12l-6 16z" fill={GOLD} {...A('exhaust')} />
      </g>
      <path d={sparkle(108, 34, 6)} fill={p.white} {...A('twinkle')} />
      <path d={sparkle(196, 28, 5)} fill={GOLD} {...A('twinkle', 0.8)} />
      <circle cx="188" cy="58" r="2" fill={p.white} />
    </>
  ),
  dumbbell: (p) => (
    <g {...A('lift')}>
      <rect x="112" y="76" width="76" height="8" rx="4" fill={p.deep} />
      <rect x="100" y="62" width="14" height="36" rx="4" fill={p.main} />
      <rect x="114" y="66" width="10" height="28" rx="3" fill={p.mid} />
      <rect x="186" y="62" width="14" height="36" rx="4" fill={p.main} />
      <rect x="176" y="66" width="10" height="28" rx="3" fill={p.mid} />
    </g>
  ),
  activity: (p) => (
    <>
      <rect x="96" y="28" width="108" height="66" rx="8" fill={p.ink} />
      {/* The heartbeat line draws itself across the screen. */}
      <path d="M104 66h22l8-20 12 36 10-26 6 10h34" fill="none" stroke={p.main} strokeWidth="4" strokeLinejoin="round" strokeLinecap="round" pathLength="1" {...A('trace')} />
      <circle cx="196" cy="66" r="4" fill={GOLD} {...A('blink')} />
      <path d="M220 62c-6-4-9-7-9-10 0-3 2-5 5-5 2 0 3 1 4 2 1-1 2-2 4-2 3 0 5 2 5 5 0 3-3 6-9 10z" fill={p.main} {...A('beat')} />
    </>
  ),
  music: (p) => (
    <>
      <g {...A('hop')}>
        <path d="M132 36l44-10v50" stroke={p.deep} strokeWidth="5" fill="none" />
        <path d="M132 36v52" stroke={p.deep} strokeWidth="5" />
        <path d="M132 36l44-10v12l-44 10z" fill={p.deep} />
        <ellipse cx="124" cy="88" rx="11" ry="8" fill={p.main} />
        <ellipse cx="168" cy="78" rx="11" ry="8" fill={p.main} />
      </g>
      <g {...A('hop', 0.45)}>
        <path d="M206 48v28" stroke={GOLD} strokeWidth="4" />
        <ellipse cx="201" cy="78" rx="7" ry="5" fill={GOLD} />
        <path d="M206 48q8 4 8 12" stroke={GOLD} strokeWidth="3" fill="none" />
      </g>
    </>
  ),
  sparkles: (p) => (
    <>
      <g {...A('twinkle')}>
        <path d={sparkle(150, 58, 30)} fill={p.main} />
        <path d={sparkle(150, 58, 14)} fill={p.light} />
      </g>
      <path d={sparkle(196, 36, 12)} fill={GOLD} {...A('twinkle', 0.7)} />
      <path d={sparkle(108, 82, 10)} fill={p.mid} {...A('twinkle', 1.4)} />
      <circle cx="110" cy="38" r="3" fill={p.white} {...A('blink', 0.3)} />
      <circle cx="198" cy="84" r="2.5" fill={p.white} {...A('blink', 1)} />
    </>
  ),
  palette: (p) => (
    <>
      <path d="M150 28c-30 0-50 18-50 38 0 16 14 28 30 28 8 0 10-6 8-11-3-6 1-12 8-12h14c16 0 26-8 26-20 0-14-16-23-36-23z" fill={p.white} />
      <circle cx="124" cy="58" r="7" fill={p.main} {...A('pulse', 0)} />
      <circle cx="140" cy="42" r="7" fill={GOLD} {...A('pulse', 0.4)} />
      <circle cx="162" cy="42" r="7" fill={p.deep} {...A('pulse', 0.8)} />
      <circle cx="178" cy="56" r="6" fill={p.mid} {...A('pulse', 1.2)} />
      {/* The brush dabs back and forth. */}
      <g {...A('brush')}>
        <g transform="rotate(-40 204 60)">
          <rect x="200" y="30" width="8" height="40" rx="3" fill={p.deep} />
          <path d="M199 70h10l-1 12q-4 6-8 0z" fill={p.main} />
        </g>
      </g>
    </>
  ),
  globe: (p) => (
    <>
      <defs>
        <clipPath id={`${p.id}-globe`}><circle cx="150" cy="54" r="30" /></clipPath>
      </defs>
      <circle cx="150" cy="54" r="30" fill={p.main} />
      {/* The land slides past inside the globe, as if it turns. */}
      <g clipPath={`url(#${p.id}-globe)`}>
        <g {...A('turn')}>
          {[-60, 0].map((dx) => (
            <path key={dx} transform={`translate(${dx} 0)`} d="M134 38c8-2 12 4 8 10s4 10-2 14-12-2-12-10 0-12 6-14zM160 44c6-4 14 0 14 8s-6 6-10 12-10-2-8-8 0-8 4-12zM152 74c4-2 10 0 10 4s-6 4-10 2z" fill={p.light} />
          ))}
        </g>
      </g>
      <path d="M118 54a32 32 0 0064 0" fill="none" stroke={p.deep} strokeWidth="4" />
      <rect x="147" y="86" width="6" height="6" fill={p.deep} />
      <rect x="132" y="92" width="36" height="6" rx="3" fill={p.deep} />
    </>
  ),
  target: (p) => (
    <>
      <g {...A('hit')}>
        <circle cx="146" cy="60" r="34" fill={p.white} />
        <circle cx="146" cy="60" r="26" fill={p.main} />
        <circle cx="146" cy="60" r="17" fill={p.white} />
        <circle cx="146" cy="60" r="8" fill={p.main} />
      </g>
      <g {...A('arrow')}>
        <path d="M146 60l48-30" stroke={p.deep} strokeWidth="3.5" strokeLinecap="round" />
        <path d="M194 30l2-10 6 6zM194 30l10-2-6-6z" fill={GOLD} />
      </g>
    </>
  ),
  flame: (p) => (
    <>
      <path d="M150 22c10 16 24 24 24 44 0 16-11 26-24 26s-24-10-24-26c0-10 6-16 10-22 2 8 6 10 8 10-2-12 0-22 6-32z" fill={p.main} {...A('flicker')} />
      <path d="M150 54c6 8 12 12 12 22 0 8-5 12-12 12s-12-4-12-12c0-6 4-10 6-12 1 4 3 5 4 5-1-6 0-10 2-15z" fill={GOLD} {...A('flicker', 0.35)} />
      <rect x="118" y="88" width="64" height="9" rx="4" fill={p.deep} transform="rotate(-8 150 92)" />
      <rect x="118" y="88" width="64" height="9" rx="4" fill={p.deep} transform="rotate(8 150 92)" />
    </>
  ),
  lightbulb: (p) => (
    <>
      <path d="M150 26c-17 0-28 12-28 27 0 10 6 16 10 21 3 4 4 7 4 10h28c0-3 1-6 4-10 4-5 10-11 10-21 0-15-11-27-28-27z" fill={GOLD} {...A('glow')} />
      <path d="M142 66l8-10 8 10" stroke={p.white} strokeWidth="2.5" fill="none" />
      <rect x="136" y="84" width="28" height="6" rx="2" fill={p.deep} />
      <rect x="139" y="90" width="22" height="6" rx="3" fill={p.main} />
      <g {...A('rays')}>
        {[
          [108, 40, 98, 34],
          [192, 40, 202, 34],
          [104, 60, 92, 60],
          [196, 60, 208, 60],
          [150, 16, 150, 8],
        ].map(([x1, y1, x2, y2]) => (
          <line key={`${x1}-${y1}`} x1={x1} y1={y1} x2={x2} y2={y2} stroke={p.main} strokeWidth="4" strokeLinecap="round" />
        ))}
      </g>
    </>
  ),
  compass: (p) => (
    <>
      <circle cx="150" cy="58" r="34" fill={p.deep} />
      <circle cx="150" cy="58" r="27" fill={p.white} />
      {/* The needle swings and settles. */}
      <g {...A('needle')}>
        <path d="M150 34l8 24-8 24-8-24z" fill={p.light} />
        <path d="M150 34l8 24h-16z" fill={p.main} />
      </g>
      <circle cx="150" cy="58" r="4" fill={GOLD} />
      <rect x="146" y="18" width="8" height="8" rx="2" fill={p.deep} />
    </>
  ),
  coffee: (p) => (
    <>
      <path d="M118 46h52l-5 44a6 6 0 01-6 6h-30a6 6 0 01-6-6z" fill={p.main} />
      <path d="M170 54h7a10 10 0 010 20h-9" fill="none" stroke={p.main} strokeWidth="6" />
      <rect x="118" y="44" width="52" height="7" rx="3" fill={p.deep} />
      {/* Steam rises and fades. */}
      <path d="M134 38c-6-6 6-10 0-16" stroke={p.white} strokeWidth="3" fill="none" strokeLinecap="round" {...A('steam')} />
      <path d="M150 38c-6-6 6-10 0-16" stroke={p.white} strokeWidth="3" fill="none" strokeLinecap="round" {...A('steam', 1)} />
      <ellipse cx="144" cy="97" rx="40" ry="4" fill={p.deep} />
    </>
  ),
  camera: (p) => (
    <>
      <rect x="102" y="40" width="96" height="56" rx="10" fill={p.deep} />
      <path d="M128 40l8-12h28l8 12z" fill={p.deep} />
      <circle cx="150" cy="68" r="20" fill={p.white} />
      {/* The lens focuses and the flash fires. */}
      <circle cx="150" cy="68" r="14" fill={p.main} {...A('focus')} />
      <circle cx="145" cy="63" r="4" fill={p.light} />
      <rect x="178" y="48" width="12" height="7" rx="2" fill={GOLD} {...A('flash')} />
    </>
  ),
  atom: (p) => (
    <>
      <g {...A('spin')}>
        <ellipse cx="150" cy="58" rx="46" ry="16" fill="none" stroke={p.main} strokeWidth="4" />
        <ellipse cx="150" cy="58" rx="46" ry="16" fill="none" stroke={p.deep} strokeWidth="4" transform="rotate(60 150 58)" />
        <ellipse cx="150" cy="58" rx="46" ry="16" fill="none" stroke={p.mid} strokeWidth="4" transform="rotate(-60 150 58)" />
        <circle cx="196" cy="58" r="4.5" fill={p.white} />
      </g>
      <circle cx="150" cy="58" r="9" fill={GOLD} {...A('pulse')} />
    </>
  ),
  map: (p) => (
    <>
      <path d="M100 38l32-10 36 10 32-10v58l-32 10-36-10-32 10z" fill={p.white} />
      <path d="M132 28v58M168 38v58" stroke={p.light} strokeWidth="2" />
      <path d="M112 76c12-4 18-18 34-14s22-14 40-20" stroke={p.main} strokeWidth="3" strokeDasharray="5 5" fill="none" {...A('march')} />
      {/* The pin drops onto the map and bounces. */}
      <g {...A('pin')}>
        <path d="M186 24c-8 0-13 6-13 12 0 9 13 20 13 20s13-11 13-20c0-6-5-12-13-12z" fill={p.deep} />
        <circle cx="186" cy="36" r="4.5" fill={GOLD} />
      </g>
    </>
  ),
  puzzle: (p) => (
    <>
      <rect x="106" y="46" width="40" height="40" rx="5" fill={p.main} />
      <circle cx="126" cy="46" r="8" fill={p.main} />
      <circle cx="146" cy="66" r="8" fill={p.main} />
      {/* The second piece slides in to fit and pulls back out. */}
      <g {...A('snap')}>
        <g transform="rotate(10 178 60)">
          <rect x="160" y="40" width="40" height="40" rx="5" fill={p.deep} />
          <circle cx="160" cy="60" r="8" fill={p.mid} />
          <circle cx="180" cy="80" r="8" fill={p.deep} />
        </g>
      </g>
      <circle cx="120" cy="70" r="3" fill={p.light} />
    </>
  ),
  star: (p) => (
    <>
      {/* The big star grows and shrinks; the small ones twinkle. */}
      <g {...A('grow')}>
        <path d={star(150, 58, 34)} fill={GOLD} />
        <path d={star(150, 58, 18)} fill="#ffd27a" />
      </g>
      <path d={star(204, 34, 10)} fill={p.main} {...A('twinkle', 0.5)} />
      <path d={star(100, 80, 8)} fill={p.mid} {...A('twinkle', 1.1)} />
      <circle cx="108" cy="36" r="2.5" fill={p.white} {...A('blink')} />
    </>
  ),
};

/* Faint details behind the main object, in the spirit of each space. */
const DECOR = {
  code: (p) => (
    <g fill={p.mid} opacity="0.35" fontFamily="ui-monospace, monospace" fontWeight="700">
      <text x="62" y="44" fontSize="14">{'{ }'}</text>
      <text x="216" y="74" fontSize="12">{'</>'}</text>
    </g>
  ),
  braces: (p) => (
    <g fill={p.mid} opacity="0.3" fontFamily="ui-monospace, monospace" fontWeight="700">
      <text x="58" y="70" fontSize="12">{'</>'}</text>
      <text x="220" y="44" fontSize="12">{'( )'}</text>
    </g>
  ),
  laptop: (p) => <path d="M52 76h24l6-12 8 20 6-8h18M204 50h22l6-10 8 16h20" fill="none" stroke={p.mid} strokeOpacity="0.35" strokeWidth="1.5" />,
  dumbbell: (p) => <path d="M30 80h50l8-16 10 30 10-22 6 8h72l8-16 10 30 10-22 6 8h50" fill="none" stroke={p.main} strokeOpacity="0.5" strokeWidth="1.5" />,
  activity: (p) => <path d="M20 40h40M240 40h40" stroke={p.mid} strokeOpacity="0.3" strokeWidth="1.5" />,
  target: (p) => <path d="M194 30l30-18" stroke={p.mid} strokeOpacity="0.55" strokeWidth="2" strokeDasharray="3 5" />,
  bot: (p) => (
    <g fill="none" stroke={p.mid} strokeOpacity="0.6" strokeWidth="2" strokeLinecap="round">
      <path d="M140 12a14 14 0 0120 0" />
      <path d="M134 6a22 22 0 0132 0" strokeOpacity="0.35" />
    </g>
  ),
  'graduation-cap': (p) => (
    <g fill={p.mid} stroke={p.mid} strokeOpacity="0.35" opacity="0.7">
      <path d="M70 50l22-10M210 58l24-14" strokeWidth="1" fill="none" />
      <circle cx="70" cy="50" r="2" />
      <circle cx="92" cy="40" r="1.5" />
      <circle cx="210" cy="58" r="1.5" />
      <circle cx="234" cy="44" r="2" />
    </g>
  ),
  'book-open': (p) => (
    <g fill={p.mid} opacity="0.5">
      <path d={sparkle(72, 40, 5)} />
      <path d={sparkle(228, 34, 4)} />
    </g>
  ),
  rocket: (p) => <path d="M150 104c-4 8-4 14 0 20" stroke={p.mid} strokeOpacity="0.3" strokeWidth="6" fill="none" strokeLinecap="round" />,
  music: (p) => (
    <g fill="none" stroke={p.mid} strokeOpacity="0.4" strokeWidth="1.5">
      <path d="M40 70q15-10 30 0t30 0M200 40q15-10 30 0t30 0" />
    </g>
  ),
  globe: (p) => <ellipse cx="150" cy="54" rx="50" ry="14" fill="none" stroke={p.mid} strokeOpacity="0.35" strokeWidth="1.5" strokeDasharray="4 4" />,
  map: (p) => <path d="M40 60l20-6 20 6 20-6M210 70l20-6 20 6 20-6" stroke={p.mid} strokeOpacity="0.3" strokeWidth="1.5" fill="none" />,
  star: (p) => (
    <g fill={p.mid} opacity="0.6">
      <circle cx="60" cy="30" r="1.5" />
      <circle cx="240" cy="70" r="1.5" />
      <circle cx="230" cy="20" r="1" />
      <circle cx="80" cy="66" r="1" />
    </g>
  ),
};

/*
 * Drawings copied from refined_space_banners.html (340 x 112 frame, centered on x 170).
 * Shapes, positions and opacities are the file's; colors come from the space color `c`.
 */
const EXACT = {
  code: (c) => (
    <>
      <text x="64" y="42" fill={c.main} opacity="0.22" fontFamily="monospace" fontSize="13" fontWeight="700">{'{ }'}</text>
      <text x="252" y="72" fill="#f59e0b" opacity="0.18" fontFamily="monospace" fontSize="12" fontWeight="700">{'</>'}</text>
      {/* The laptop stays open; code lines animate as if someone is typing. */}
      <rect x="122" y="32" width="96" height="54" rx="6" fill={c.body} stroke={c.edge} strokeOpacity="0.45" strokeWidth="1.5" />
      <rect x="128" y="38" width="84" height="42" rx="3" fill={c.screen} />
      <rect x="136" y="46" width="28" height="3.5" rx="1.75" fill="#f59e0b" opacity="0.85" {...A('type', 0)} />
      <rect x="168" y="46" width="18" height="3.5" rx="1.75" fill={c.main} opacity="0.6" {...A('type', 0.25)} />
      <rect x="142" y="54" width="38" height="3.5" rx="1.75" fill="#fbd38d" opacity="0.7" {...A('type', 0.5)} />
      <rect x="142" y="62" width="22" height="3.5" rx="1.75" fill={c.main} opacity="0.75" {...A('type', 0.75)} />
      <rect x="168" y="62" width="24" height="3.5" rx="1.75" fill="#9ca3af" opacity="0.4" {...A('type', 1)} />
      <rect x="136" y="70" width="16" height="3.5" rx="1.75" fill="#f59e0b" opacity="0.65" {...A('type', 1.25)} />
      <rect x="154" y="69" width="2" height="5" rx="1" fill="#fbd38d" {...A('cursor')} />
      <path d="M110 86 L230 86 L224 91 L116 91 Z" fill={c.edge} opacity="0.85" />
      <rect x="158" y="86" width="24" height="2" rx="1" fill={c.screen} opacity="0.5" />
    </>
  ),
  'graduation-cap': (c) => (
    <>
      <circle cx="88" cy="46" r="2.5" fill={c.light} opacity="0.28" />
      <circle cx="106" cy="36" r="1.5" fill={c.pale} opacity="0.22" />
      <line x1="88" y1="46" x2="106" y2="36" stroke={c.light} strokeOpacity="0.16" strokeWidth="1" />
      <circle cx="250" cy="42" r="2" fill={c.light} opacity="0.24" />
      <rect x="118" y="74" width="104" height="14" rx="3" fill={c.dark} opacity="0.78" />
      <rect x="122" y="77" width="96" height="3" rx="1.5" fill={c.pale} opacity="0.25" />
      <rect x="128" y="59" width="84" height="14" rx="3" fill={c.main} opacity="0.88" />
      <rect x="132" y="62" width="76" height="3" rx="1.5" fill={c.paler} opacity="0.25" />
      <rect x="138" y="45" width="64" height="13" rx="3" fill={c.light} opacity="0.85" />
      {/* Graduation cap: lifts off the top book and lands back on it. */}
      <g {...A('cap')}>
        <path d="M155 33 L155 41 C155 46.5 185 46.5 185 41 L185 33 Z" fill={c.dark} />
        <path d="M170 19 L204 30 L170 41 L136 30 Z" fill={c.darker} />
        <path d="M170 21.5 L198 30 L170 38.5 L142 30 Z" fill={c.main} opacity="0.35" />
        <path d="M170 30 L198 33 L198 45" fill="none" stroke="#eab308" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
        <circle cx="170" cy="30" r="2.2" fill="#eab308" />
        <path d="M196 44 L200 44 L201.5 51 L194.5 51 Z" fill="#eab308" />
      </g>
    </>
  ),
  briefcase: (c) => (
    <>
      <g stroke={c.light} strokeOpacity="0.08" strokeWidth="1">
        <line x1="70" y1="22" x2="70" y2="90" />
        <line x1="270" y1="22" x2="270" y2="90" />
        <line x1="55" y1="44" x2="285" y2="44" />
        <line x1="55" y1="68" x2="285" y2="68" />
      </g>
      {/* The case swings from its handle; the clasp clicks. */}
      <g {...A('swing')}>
        <path d="M153 38 L153 33 C153 31.3 154.3 30 156 30 L184 30 C185.7 30 187 31.3 187 33 L187 38" fill="none" stroke={c.main} strokeWidth="3.5" strokeOpacity="0.75" />
        <rect x="132" y="38" width="76" height="50" rx="7" fill={c.main} opacity="0.82" />
        <path d="M132 45 C132 41 135 38 139 38 L201 38 C205 38 208 41 208 45 L208 58 Q170 64 132 58 Z" fill={c.light} opacity="0.45" />
        <rect x="164" y="55" width="12" height="9" rx="2.5" fill={c.paler} opacity="0.85" {...A('clasp')} />
      </g>
    </>
  ),
  dumbbell: (c) => (
    <>
      <path d="M24 62 L82 62 L94 46 L106 74 L116 56 L124 62 L216 62 L226 48 L236 72 L246 58 L254 62 L316 62" fill="none" stroke={c.light} strokeOpacity="0.18" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" />
      {/* Lifted up, held, and set down. */}
      <g {...A('lift')}>
        <rect x="142" y="61" width="56" height="8" rx="3" fill={c.darker} />
        <rect x="116" y="51" width="10" height="28" rx="3" fill={c.dark} />
        <rect x="128" y="45" width="14" height="40" rx="4" fill={c.main} opacity="0.9" />
        <rect x="198" y="45" width="14" height="40" rx="4" fill={c.main} opacity="0.9" />
        <rect x="214" y="51" width="10" height="28" rx="3" fill={c.dark} />
      </g>
    </>
  ),
  target: (c) => (
    <>
      {/* The arrow flies in along its trail; the target shakes when it hits. */}
      <g {...A('hit')}>
        <circle cx="170" cy="58" r="28" fill={c.dark} opacity="0.85" />
        <circle cx="170" cy="58" r="19" fill={c.ring} />
        <circle cx="170" cy="58" r="11" fill={c.light} opacity="0.9" />
        <circle cx="170" cy="58" r="4.5" fill={c.white} opacity="0.85" />
      </g>
      <path d="M230 22 Q200 32 172 56" fill="none" stroke={c.pale} strokeOpacity="0.22" strokeWidth="1.2" strokeDasharray="3 3" />
      <g {...A('arrow')}>
        <line x1="172" y1="56" x2="206" y2="26" stroke={c.pale} strokeWidth="2" strokeLinecap="round" />
        <path d="M201 30.4 L198 22 L203 25.6 Z M201.6 31 L210 34 L206.4 29 Z" fill={c.light} />
        <path d="M204 27.8 L201 19.4 L206 23 Z M204.6 28.4 L213 31.4 L209.4 26.4 Z" fill={c.light} opacity="0.8" />
      </g>
    </>
  ),
  bot: (c) => (
    <>
      <path d="M158 26 Q170 19 182 26" fill="none" stroke={c.light} strokeOpacity="0.3" strokeWidth="1.5" strokeLinecap="round" {...A('signal')} />
      <path d="M152 20 Q170 10 188 20" fill="none" stroke={c.light} strokeOpacity="0.16" strokeWidth="1.5" strokeLinecap="round" {...A('signal', 0.4)} />
      {/* The robot tilts its head, blinks, and its antenna light pulses. */}
      <g {...A('bob')}>
        <line x1="170" y1="30" x2="170" y2="41" stroke={c.light} strokeWidth="2.5" strokeOpacity="0.75" />
        <circle cx="170" cy="29" r="3" fill={c.pale} opacity="0.85" {...A('blink')} />
        <rect x="137" y="53" width="6" height="18" rx="3" fill={c.dark} />
        <rect x="197" y="53" width="6" height="18" rx="3" fill={c.dark} />
        <rect x="143" y="41" width="54" height="42" rx="10" fill={c.darker} stroke={c.light} strokeOpacity="0.35" strokeWidth="1.5" />
        <rect x="150" y="50" width="40" height="18" rx="6" fill={c.screen} />
        <g {...A('eyes')}>
          <circle cx="161" cy="59" r="3.5" fill={c.pale} opacity="0.9" />
          <circle cx="179" cy="59" r="3.5" fill={c.pale} opacity="0.9" />
        </g>
        <rect x="161" y="74" width="18" height="2.5" rx="1.25" fill={c.light} opacity="0.45" />
      </g>
    </>
  ),
};

/** `bare` draws only the object (no sky, glow or ground), for use on a plain surface. */
export default function SpaceScene({ icon, hex, animated = false, bare = false }) {
  const id = useId().replace(/:/g, '');
  const exact = EXACT[icon];
  const draw = SCENES[icon] || SCENES.folder;
  const decor = DECOR[icon];
  // Colors for the copied drawings, all taken from the space color.
  const c = {
    main: hex,
    light: mix(hex, '#ffffff', 0.25),
    pale: mix(hex, '#ffffff', 0.55),
    paler: mix(hex, '#ffffff', 0.72),
    white: mix(hex, '#ffffff', 0.88),
    dark: mix(hex, '#000000', 0.2),
    darker: mix(hex, '#000000', 0.4),
    edge: mix(hex, '#000000', 0.15),
    body: mix(hex, NIGHT, 0.8),
    screen: mix(hex, NIGHT, 0.9),
    ring: mix(hex, NIGHT, 0.72),
  };
  // Colors for the other drawings (`id` keeps clip paths unique per picture).
  const p = {
    id,
    main: hex,
    deep: mix(hex, '#000000', 0.42),
    mid: mix(hex, '#ffffff', 0.45),
    light: mix(hex, '#ffffff', 0.78),
    white: '#ffffff',
    ink: mix(hex, NIGHT, 0.82),
  };
  // Background, as in the file: a vertical tint, a soft glow and a curved horizon.
  // Light mode uses light tints of the same color (picked by CSS).
  const vars = {
    '--sc-top': mix(hex, NIGHT, 0.84),
    '--sc-bottom': mix(hex, NIGHT, 0.89),
    '--sc-horizon': mix(hex, NIGHT, 0.76),
    '--sc-top-l': mix(hex, '#ffffff', 0.88),
    '--sc-bottom-l': mix(hex, '#ffffff', 0.92),
    '--sc-horizon-l': mix(hex, '#ffffff', 0.78),
  };
  return (
    <svg className={`space-scene absolute inset-0 size-full${animated ? ' is-animated' : ''}`} viewBox="0 0 340 112" preserveAspectRatio="xMidYMid meet" overflow="visible" style={vars} aria-hidden="true" focusable="false">
      <defs>
        <linearGradient id={`${id}-bg`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" className="sc-top" />
          <stop offset="100%" className="sc-bottom" />
        </linearGradient>
        <radialGradient id={`${id}-glow`} cx="50%" cy="58%" r="45%">
          <stop offset="0%" stopColor={hex} stopOpacity="0.22" />
          <stop offset="100%" stopColor={hex} stopOpacity="0" />
        </radialGradient>
      </defs>
      {!bare && (
        <>
          <rect x="-1200" y="-20" width="2740" height="152" fill={`url(#${id}-bg)`} />
          <rect width="340" height="112" fill={`url(#${id}-glow)`} />
          <path className="sc-horizon" d="M-1200 92 L0 92 Q170 84 340 92 L1540 92 L1540 132 L-1200 132 Z" opacity="0.7" />
        </>
      )}
      {exact ? (
        exact(c)
      ) : (
        <g transform="translate(20 -6)" opacity={bare ? 1 : 0.88}>
          {decor && <g opacity="0.6">{decor(p)}</g>}
          {draw(p)}
        </g>
      )}
    </svg>
  );
}
