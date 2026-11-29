// Profile portraits for the marketing page illustrations. Uses the team-generated photo set in public/assets/avatars/
// when a person has one; otherwise falls back to an illustrated portrait drawn in code.

const PHOTOS = new Set(['Alex Morgan', 'Maya Chen', 'Daniel Okafor', 'Priya Nair', 'Lucas Silva', 'Amara Diallo', 'Thomas Reed', 'Nur Aisyah', 'Emma Carter', 'Ryan Teo']);
const slug = (n: string) => n.toLowerCase().replace(/[^a-z]+/g, '-');

type Hair = 'short' | 'long' | 'bob' | 'bun' | 'curly' | 'hijab' | 'buzz';
export interface Face { skin: string; hair: Hair; hairColor: string; shirt: string; bg: string; glasses?: boolean; beard?: boolean }

export const PEOPLE: Record<string, Face> = {
  'Maya Chen': { skin: '#F3D2B5', hair: 'bob', hairColor: '#1F1A17', shirt: '#F2366B', bg: '#FBD6E0' },
  'Daniel Okafor': { skin: '#8A5A3C', hair: 'buzz', hairColor: '#1B1411', shirt: '#2F6FD6', bg: '#D3E3F8', beard: true },
  'Priya Nair': { skin: '#B97E58', hair: 'long', hairColor: '#1D1512', shirt: '#F2A93B', bg: '#F8E9AE' },
  'Lucas Silva': { skin: '#D9A47E', hair: 'short', hairColor: '#4A2E1F', shirt: '#13A26B', bg: '#CFEBD6', glasses: true },
  'Amara Diallo': { skin: '#6E4530', hair: 'curly', hairColor: '#1B1411', shirt: '#B8CAF5', bg: '#FAD9C5' },
  'Sofia Rossi': { skin: '#F1CFB2', hair: 'long', hairColor: '#8C3F23', shirt: '#121318', bg: '#D3E3F8' },
  'Wei Jie': { skin: '#EBC7A4', hair: 'short', hairColor: '#17120F', shirt: '#F6B9CD', bg: '#EFE7D9', glasses: true },
  'Siti Aminah': { skin: '#C99272', hair: 'hijab', hairColor: '#9BD8A9', shirt: '#9BD8A9', bg: '#F8E9AE' },
  'Ryan Teo': { skin: '#EDC9A8', hair: 'short', hairColor: '#2A1E17', shirt: '#F9C3A8', bg: '#B8CAF5' },
  'Arjun Prasad': { skin: '#A9714D', hair: 'short', hairColor: '#15100D', shirt: '#121318', bg: '#CFEBD6', beard: true },
  'Alex Morgan': { skin: '#E8BF9C', hair: 'bun', hairColor: '#6B4632', shirt: '#121318', bg: '#FDE99B' },
};

function HairBack({ f }: { f: Face }) {
  if (f.hair === 'long') return <path d="M10.5 19C10.5 8 29.5 8 29.5 19V30C27 28 24 27.5 20 27.5S13 28 10.5 30Z" fill={f.hairColor} />;
  if (f.hair === 'bob') return <path d="M11 19C11 8.5 29 8.5 29 19V25.5C27 26.5 24.5 27 20 27S13 26.5 11 25.5Z" fill={f.hairColor} />;
  if (f.hair === 'hijab') return <path d="M8 40C8 29 11 9 20 8.5S32 29 32 40Z" fill={f.hairColor} />;
  return null;
}

function HairFront({ f }: { f: Face }) {
  switch (f.hair) {
    case 'short':
    case 'long':
    case 'bob':
      return <path d="M12.3 16.5C12.3 9.5 17 7.6 20 7.6S27.7 9.5 27.7 16.5C26.4 13 23.5 11.6 20.6 11.8 17.5 11.6 14 13.2 12.3 16.5Z" fill={f.hairColor} />;
    case 'bun':
      return (<g fill={f.hairColor}><circle cx="20" cy="6.2" r="3.6" /><path d="M12.3 16.5C12.3 9.5 17 7.8 20 7.8S27.7 9.5 27.7 16.5C26.4 13 23.5 11.8 20.6 12 17.5 11.8 14 13.2 12.3 16.5Z" /></g>);
    case 'curly':
      return (<g fill={f.hairColor}>{[[13.5, 12.5], [16.5, 9.5], [20, 8.6], [23.5, 9.5], [26.5, 12.5], [12.6, 16], [27.4, 16]].map(([x, y]) => <circle key={`${x}${y}`} cx={x} cy={y} r="3.4" />)}</g>);
    case 'buzz':
      return <path d="M12.6 15.5C12.8 10 16.4 8.4 20 8.4S27.2 10 27.4 15.5C25.5 12.8 23 12.2 20 12.2S14.5 12.8 12.6 15.5Z" fill={f.hairColor} opacity=".85" />;
    case 'hijab':
      return <path d="M11.6 19.5C11.6 11 15.5 9.2 20 9.2S28.4 11 28.4 19.5C27 14.5 24 13 20 13S13 14.5 11.6 19.5Z" fill={f.hairColor} opacity=".55" />;
  }
}

export function Avatar({ name, size = 36, className = '' }: { name: string; size?: number; className?: string }) {
  if (PHOTOS.has(name)) {
    return <img src={`/assets/avatars/${slug(name)}.webp`} width={size} height={size} alt={name} loading="lazy" className={`shrink-0 rounded-full object-cover ${className}`} style={{ width: size, height: size }} />;
  }
  const f = PEOPLE[name] ?? PEOPLE['Alex Morgan']!;
  return (
    <svg viewBox="0 0 40 40" width={size} height={size} className={`shrink-0 rounded-full ${className}`} role="img" aria-label={name}>
      <circle cx="20" cy="20" r="20" fill={f.bg} />
      <HairBack f={f} />
      <path d="M6 40C6 31 12 27.5 20 27.5S34 31 34 40Z" fill={f.hair === 'hijab' ? f.hairColor : f.shirt} />
      <rect x="17.2" y="22" width="5.6" height="6.5" rx="2" fill={f.skin} />
      <ellipse cx="20" cy="17.4" rx="7.6" ry="8.6" fill={f.skin} />
      <HairFront f={f} />
      {f.beard && <path d="M13.2 18.5C13.6 24.5 16.5 26.2 20 26.2S26.4 24.5 26.8 18.5C25.5 21.8 23 22.6 20 22.6S14.5 21.8 13.2 18.5Z" fill="#1B1411" opacity=".8" />}
      <circle cx="17.2" cy="17.6" r=".95" fill="#1B1411" />
      <circle cx="22.8" cy="17.6" r=".95" fill="#1B1411" />
      <path d="M18 21.2C19.2 22.2 20.8 22.2 22 21.2" stroke="#7A3B2A" strokeWidth=".9" fill="none" strokeLinecap="round" />
      {f.glasses && <g fill="none" stroke="#1B1411" strokeWidth=".8"><circle cx="17.2" cy="17.6" r="2.4" /><circle cx="22.8" cy="17.6" r="2.4" /><path d="M19.6 17.6H20.4" /></g>}
    </svg>
  );
}

export function AvatarStack({ names, size = 28 }: { names: string[]; size?: number }) {
  return (
    <div className="flex -space-x-2">
      {names.map((n) => <span key={n} className="rounded-full ring-2 ring-white"><Avatar name={n} size={size} /></span>)}
    </div>
  );
}
