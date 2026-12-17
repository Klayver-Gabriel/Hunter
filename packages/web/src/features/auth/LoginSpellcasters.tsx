import React, { useEffect, useRef, useState } from 'react';

type CasterId = 'occultist' | 'mage' | 'warrior' | 'arcanist';

interface CasterSpec {
  id: CasterId;
  role: string;
  spellName: string;
  ariaLabel: string;
  positionClass: string;
}

interface ActiveProjectile {
  uid: number;
  casterId: CasterId;
}

const CASTERS: readonly CasterSpec[] = [
  {
    id: 'occultist',
    role: 'Ocultista',
    spellName: 'Decadência',
    ariaLabel: 'Stickman ocultista — clique para lançar Decadência',
    positionClass: 'login-caster--tl'
  },
  {
    id: 'mage',
    role: 'Mago',
    spellName: 'Bola de Fogo',
    ariaLabel: 'Stickman mago — clique para lançar Bola de Fogo',
    positionClass: 'login-caster--tr'
  },
  {
    id: 'warrior',
    role: 'Guerreiro',
    spellName: 'Onda de Corte',
    ariaLabel: 'Stickman guerreiro — clique para lançar Onda de Corte',
    positionClass: 'login-caster--bl'
  },
  {
    id: 'arcanist',
    role: 'Arcanista',
    spellName: 'Raio Arcano',
    ariaLabel: 'Stickman arcanista — clique para lançar Raio Arcano',
    positionClass: 'login-caster--br'
  }
];

function renderStickman(id: CasterId, casting: boolean): React.ReactNode {
  const facingLeft = id === 'mage' || id === 'arcanist';
  const armEndX = facingLeft ? (casting ? 8 : 13) : (casting ? 48 : 43);
  const armEndY = casting ? 26 : 36;
  const backArmX = facingLeft ? 39 : 17;

  return (
    <svg
      className="login-stickman"
      viewBox="0 0 56 72"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {/* Head */}
      <circle cx="28" cy="18" r="6" />
      {/* Body */}
      <path d="M28 24v21" />
      {/* Legs */}
      <path d="M28 45L20 64M28 45L36 64" />
      {/* Back arm */}
      <path d={`M28 31L${backArmX} 40`} />
      {/* Casting arm */}
      <path d={`M28 31L${armEndX} ${armEndY}`} />

      {/* Minimal iconic RPG prop per stickman */}
      {id === 'mage' && (
        <>
          {/* Pointed wizard hat */}
          <path d="M19 13h18L28 2Z" stroke="#ff9d4d" strokeWidth="1.8" />
          {/* Tiny staff with ember tip */}
          <path d={`M${armEndX} ${armEndY - 9}v22`} stroke="#c98543" strokeWidth="1.8" />
          <circle cx={armEndX} cy={armEndY - 11} r="2.6" fill="#ff7b29" stroke="none" />
        </>
      )}

      {id === 'occultist' && (
        <>
          {/* Subtle hood outline */}
          <path d="M20 20c0-6 3.5-10 8-10s8 4 8 10" stroke="#cbb88c" strokeWidth="1.6" />
          {/* Tiny spiral spark at hand */}
          <path
            d={`M${armEndX + 2} ${armEndY}c0-2 2-3 3.5-3 2 0 3.5 1.5 3.5 3.5 0 2.5-2 4.5-4.5 4.5`}
            stroke="#d6c59c"
            strokeWidth="1.5"
          />
        </>
      )}

      {id === 'warrior' && (
        <>
          {/* Minimal sword in hand */}
          <path
            d={casting ? `M${armEndX} ${armEndY}L${armEndX + 7} ${armEndY - 12}` : `M${armEndX} ${armEndY}L${armEndX + 9} ${armEndY - 8}`}
            stroke="#f0ce82"
            strokeWidth="2.1"
          />
          <path d={`M${armEndX - 2} ${armEndY - 2}L${armEndX + 3} ${armEndY + 2}`} stroke="#c7a05a" strokeWidth="1.8" />
        </>
      )}

      {id === 'arcanist' && (
        <>
          {/* Wand & cyan spark */}
          <path d={`M${armEndX} ${armEndY}L${armEndX - 7} ${armEndY - 7}`} stroke="#7be0f2" strokeWidth="1.8" />
          <circle cx={armEndX - 8} cy={armEndY - 8} r="2.5" fill="#4ad2eb" stroke="none" />
        </>
      )}
    </svg>
  );
}

function renderProjectile(id: CasterId): React.ReactNode {
  switch (id) {
    case 'mage':
      // Bolinha de fogo com rastro de chama
      return (
        <span className="roam-orb roam-orb--fire">
          <span className="roam-orb__tail" />
          <span className="roam-orb__core" />
        </span>
      );
    case 'occultist':
      // Espiral de Decadência vagando
      return (
        <svg className="roam-svg roam-svg--decay" viewBox="0 0 40 40" fill="none" aria-hidden="true">
          <circle cx="20" cy="20" r="15" fill="rgb(0 0 0 / 78%)" stroke="#8b7d5e" strokeWidth="1.2" />
          <path
            d="M20 20c0-2.5 2-4.5 4.5-4.5 3.5 0 6 3 6 6.5 0 5-4 9-9 9-6.5 0-11.5-5-11.5-11.5 0-7.5 6-13.5 13.5-13.5"
            stroke="#dfd0a8"
            strokeWidth="2"
            strokeLinecap="round"
          />
        </svg>
      );
    case 'warrior':
      // Onda cortante dourada deslizando
      return (
        <svg className="roam-svg roam-svg--slash" viewBox="0 0 44 44" fill="none" aria-hidden="true">
          <path
            d="M14 6C30 12 34 32 14 38C24 29 24 15 14 6Z"
            fill="#f0ce82"
            stroke="#fff3c4"
            strokeWidth="1.2"
          />
        </svg>
      );
    case 'arcanist':
      // Faísca / raio elétrico ziguezagueando
      return (
        <svg className="roam-svg roam-svg--lightning" viewBox="0 0 44 44" fill="none" aria-hidden="true">
          <circle cx="22" cy="22" r="11" fill="rgb(56 197 220 / 24%)" />
          <path
            d="M36 16L22 20L27 25L8 29"
            stroke="#b8f6ff"
            strokeWidth="2.4"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      );
  }
}

export const LoginSpellcasters: React.FC = () => {
  const [castingIds, setCastingIds] = useState<Partial<Record<CasterId, boolean>>>({});
  const [projectiles, setProjectiles] = useState<ActiveProjectile[]>([]);
  const nextUidRef = useRef(1);
  const timersRef = useRef<number[]>([]);

  useEffect(() => {
    const timers = timersRef.current;
    return () => {
      for (const t of timers) window.clearTimeout(t);
    };
  }, []);

  const castFrom = (id: CasterId) => {
    const uid = nextUidRef.current++;

    setCastingIds(prev => ({ ...prev, [id]: true }));
    setProjectiles(prev => [...prev.slice(-7), { uid, casterId: id }]);

    const poseTimer = window.setTimeout(() => {
      setCastingIds(prev => ({ ...prev, [id]: false }));
    }, 420);

    const removeTimer = window.setTimeout(() => {
      setProjectiles(prev => prev.filter(p => p.uid !== uid));
    }, 2700);

    timersRef.current.push(poseTimer, removeTimer);
  };

  return (
    <div className="login-casters">
      {CASTERS.map(caster => {
        const isCasting = Boolean(castingIds[caster.id]);
        return (
          <div key={caster.id} className={`login-caster ${caster.positionClass}`}>
            <button
              type="button"
              className={`login-caster__trigger${isCasting ? ' is-casting' : ''}`}
              aria-label={caster.ariaLabel}
              title={`${caster.role} · Clique para lançar ${caster.spellName}`}
              onClick={() => castFrom(caster.id)}
            >
              {renderStickman(caster.id, isCasting)}
              <span className="login-caster__tag">{caster.role}</span>
            </button>
          </div>
        );
      })}

      {/* Roaming spell projectiles traveling across the black backdrop */}
      <div className="login-projectiles" aria-hidden="true">
        {projectiles.map(item => (
          <div
            key={item.uid}
            className={`login-projectile login-projectile--${item.casterId}`}
          >
            {renderProjectile(item.casterId)}
          </div>
        ))}
      </div>
    </div>
  );
};
