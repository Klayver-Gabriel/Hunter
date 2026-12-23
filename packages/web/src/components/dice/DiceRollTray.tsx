import React, { useEffect, useRef, useState } from 'react';
import {
  describeCriticalDamageEffect,
  parseWeaponRollTarget,
  signed
} from '@cheets/core';
import { useApp, type VirtualTableRoll } from '../../context/AppContext.js';
import { ContextualRollDialog } from './ContextualRollDialog.js';

interface SimDie {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  angle: number;
  omega: number;
  radius: number;
  sides: number;
  finalValue: number;
  sign: 1 | -1;
  settled: boolean;
  cycleTick: number;
}

function createSeededRng(seedKey: string): () => number {
  let seed = 2166136261;
  for (let i = 0; i < seedKey.length; i++) {
    seed ^= seedKey.charCodeAt(i);
    seed = Math.imul(seed, 16777619) >>> 0;
  }
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 0x100000000;
  };
}

function spawnDiceBodies(
  roll: VirtualTableRoll,
  width: number,
  height: number
): SimDie[] {
  const rand = createSeededRng(`${roll.rollId}:${roll.timestamp}:${roll.total}`);
  const radius = 17;
  const pad = radius + 6;
  const w = Math.max(width, 220);
  const h = Math.max(height, 140);

  // Pick a random throw wall: 0=left, 1=right, 2=top, 3=bottom
  const edge = Math.floor(rand() * 4);

  return roll.dice.slice(0, 15).map((die, idx) => {
    let x: number;
    let y: number;

    // Aim generally toward a random landing zone across the entire tray
    const targetX = pad + rand() * (w - pad * 2);
    const targetY = pad + rand() * (h - pad * 2);

    if (edge === 0) {
      x = pad + (idx % 2) * 14;
      y = pad + rand() * (h - pad * 2);
    } else if (edge === 1) {
      x = w - pad - (idx % 2) * 14;
      y = pad + rand() * (h - pad * 2);
    } else if (edge === 2) {
      x = pad + rand() * (w - pad * 2);
      y = pad + (idx % 2) * 12;
    } else {
      x = pad + rand() * (w - pad * 2);
      y = h - pad - (idx % 2) * 12;
    }

    const dx = targetX - x;
    const dy = targetY - y;
    const dist = Math.hypot(dx, dy) || 1;
    const speed = 260 + rand() * 340;
    const vx = (dx / dist) * speed + (rand() - 0.5) * 90;
    const vy = (dy / dist) * speed + (rand() - 0.5) * 90;

    return {
      x,
      y,
      z: 24 + rand() * 34 + idx * 4,
      vx,
      vy,
      vz: 40 + rand() * 90,
      angle: rand() * 360,
      omega: (rand() > 0.5 ? 1 : -1) * (360 + rand() * 520),
      radius,
      sides: die.sides,
      finalValue: die.value,
      sign: die.sign,
      settled: false,
      cycleTick: 0
    };
  });
}

function stepPhysics(bodies: SimDie[], width: number, height: number, dt: number): boolean {
  const gravity = 980;
  const wallRestitution = 0.62;
  const floorRestitution = 0.42;
  const dieRestitution = 0.74;
  const pad = 6;
  let anyMoving = false;

  for (const b of bodies) {
    // 1. Vertical motion & felt bounce
    if (b.z > 0 || b.vz !== 0) {
      b.vz -= gravity * dt;
      b.z += b.vz * dt;
      if (b.z <= 0) {
        b.z = 0;
        if (Math.abs(b.vz) > 45) {
          b.vz = -b.vz * floorRestitution;
          b.omega += (b.vx * 0.45 - b.vy * 0.35);
        } else {
          b.vz = 0;
        }
      }
    }

    // 2. Horizontal motion & felt friction
    b.x += b.vx * dt;
    b.y += b.vy * dt;
    b.angle += b.omega * dt;

    const airDrag = b.z > 1 ? 0.992 : 0.942;
    const spinDrag = b.z > 1 ? 0.99 : 0.92;
    const frameFactor = dt * 60;
    b.vx *= Math.pow(airDrag, frameFactor);
    b.vy *= Math.pow(airDrag, frameFactor);
    b.omega *= Math.pow(spinDrag, frameFactor);

    // 3. Wooden rail wall collisions
    const minX = pad + b.radius;
    const maxX = width - pad - b.radius;
    const minY = pad + b.radius;
    const maxY = height - pad - b.radius;

    if (b.x < minX) {
      b.x = minX;
      b.vx = Math.abs(b.vx) * wallRestitution;
      b.omega += b.vy * 1.1;
    } else if (b.x > maxX) {
      b.x = maxX;
      b.vx = -Math.abs(b.vx) * wallRestitution;
      b.omega -= b.vy * 1.1;
    }

    if (b.y < minY) {
      b.y = minY;
      b.vy = Math.abs(b.vy) * wallRestitution;
      b.omega -= b.vx * 1.1;
    } else if (b.y > maxY) {
      b.y = maxY;
      b.vy = -Math.abs(b.vy) * wallRestitution;
      b.omega += b.vx * 1.1;
    }
  }

  // 4. Pairwise die-to-die elastic collisions
  for (let i = 0; i < bodies.length; i++) {
    for (let j = i + 1; j < bodies.length; j++) {
      const a = bodies[i]!;
      const b = bodies[j]!;
      if (Math.abs(a.z - b.z) > 26) continue;

      let dx = b.x - a.x;
      let dy = b.y - a.y;
      let dist = Math.hypot(dx, dy);
      const minDist = a.radius + b.radius + 2;

      if (dist < minDist) {
        if (dist < 0.001) {
          dx = 1;
          dy = 0;
          dist = 1;
        }
        const nx = dx / dist;
        const ny = dy / dist;
        const overlap = (minDist - dist) * 0.52;

        a.x -= nx * overlap;
        a.y -= ny * overlap;
        b.x += nx * overlap;
        b.y += ny * overlap;

        const rvx = b.vx - a.vx;
        const rvy = b.vy - a.vy;
        const velAlongNormal = rvx * nx + rvy * ny;

        if (velAlongNormal < 0) {
          const impulse = (-(1 + dieRestitution) * velAlongNormal) / 2;
          const ix = impulse * nx;
          const iy = impulse * ny;
          a.vx -= ix;
          a.vy -= iy;
          b.vx += ix;
          b.vy += iy;

          // Tangential spin exchange on clack
          const tx = -ny;
          const ty = nx;
          const tangential = rvx * tx + rvy * ty;
          a.omega -= tangential * 0.9;
          b.omega += tangential * 0.9;
        }
      }
    }
  }

  // 5. Clamp after separation & evaluate rest condition
  for (const b of bodies) {
    b.x = Math.max(pad + b.radius, Math.min(width - pad - b.radius, b.x));
    b.y = Math.max(pad + b.radius, Math.min(height - pad - b.radius, b.y));
    const speed = Math.hypot(b.vx, b.vy);
    if (speed < 8 && Math.abs(b.omega) < 16 && b.z === 0 && b.vz === 0) {
      b.vx = 0;
      b.vy = 0;
      b.omega = 0;
      b.settled = true;
    } else {
      b.settled = false;
      anyMoving = true;
    }
  }

  return anyMoving;
}

const DieShapeSvg: React.FC<{ sides: number }> = ({ sides }) => {
  if (sides === 4) {
    return (
      <svg className="dice-token__poly" viewBox="0 0 40 40" aria-hidden="true">
        <polygon points="20,4 36,33 4,33" className="dice-token__body" />
        <path d="M20 4L20 24M20 24L4 33M20 24L36 33" className="dice-token__facet" />
      </svg>
    );
  }
  if (sides === 6) {
    return (
      <svg className="dice-token__poly" viewBox="0 0 40 40" aria-hidden="true">
        <rect x="6" y="6" width="28" height="28" rx="6" className="dice-token__body" />
        <rect x="10" y="10" width="20" height="20" rx="3" className="dice-token__facet" />
      </svg>
    );
  }
  if (sides === 8) {
    return (
      <svg className="dice-token__poly" viewBox="0 0 40 40" aria-hidden="true">
        <polygon points="20,3 36,20 20,37 4,20" className="dice-token__body" />
        <polygon points="20,9 30,20 20,31 10,20" className="dice-token__facet" />
      </svg>
    );
  }
  if (sides === 10 || sides === 100) {
    return (
      <svg className="dice-token__poly" viewBox="0 0 40 40" aria-hidden="true">
        <polygon points="20,3 35,17 29,34 11,34 5,17" className="dice-token__body" />
        <path d="M20 3L29 34M20 3L11 34M5 17H35" className="dice-token__facet" />
      </svg>
    );
  }
  if (sides === 12) {
    return (
      <svg className="dice-token__poly" viewBox="0 0 40 40" aria-hidden="true">
        <polygon points="20,3 33,10 36,24 27,36 13,36 4,24 7,10" className="dice-token__body" />
        <polygon points="20,10 28,16 25,27 15,27 12,16" className="dice-token__facet" />
      </svg>
    );
  }
  return (
    <svg className="dice-token__poly" viewBox="0 0 40 40" aria-hidden="true">
      <polygon points="20,3 35,11.5 35,28.5 20,37 5,28.5 5,11.5" className="dice-token__body" />
      <polygon points="20,10 29,26 11,26" className="dice-token__facet" />
      <path d="M20 3V10M35 11.5L29 26M5 11.5L11 26M20 37L29 26M20 37L11 26" className="dice-token__facet" />
    </svg>
  );
};

export const DiceRollTray: React.FC = () => {
  const { screen, rollFeed, dismissRoll, clearRollFeed, rollTarget, document: doc } = useApp();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const tableRef = useRef<HTMLDivElement | null>(null);
  const tokenRefs = useRef<Array<HTMLSpanElement | null>>([]);
  const dieBodyRefs = useRef<Array<HTMLSpanElement | null>>([]);
  const shadowRefs = useRef<Array<HTMLSpanElement | null>>([]);
  const valueRefs = useRef<Array<HTMLSpanElement | null>>([]);

  const visible = (screen === 'workspace' || screen === 'picker') && rollFeed.length > 0;
  const activeRoll =
    rollFeed.find(item => item.rollId === selectedId) || rollFeed[0] || null;

  useEffect(() => {
    if (rollFeed[0]) {
      setSelectedId(rollFeed[0].rollId);
    }
  }, [rollFeed]);

  useEffect(() => {
    if (!visible) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && activeRoll) {
        dismissRoll(activeRoll.rollId);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [visible, activeRoll, dismissRoll]);

  // Run 2.5D tabletop rigid-body physics when activeRoll changes
  useEffect(() => {
    if (!visible || !activeRoll) return;
    const tableEl = tableRef.current;
    if (!tableEl) return;

    const rect = tableEl.getBoundingClientRect();
    const width = rect.width || 400;
    const height = rect.height || 185;
    const bodies = spawnDiceBodies(activeRoll, width, height);
    const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    const applyFrame = (revealFinal: boolean) => {
      bodies.forEach((b, idx) => {
        const tokenEl = tokenRefs.current[idx];
        const dieEl = dieBodyRefs.current[idx];
        const shadowEl = shadowRefs.current[idx];
        const valueEl = valueRefs.current[idx];
        if (!tokenEl || !dieEl) return;

        tokenEl.style.transform = `translate3d(${b.x.toFixed(1)}px, ${b.y.toFixed(1)}px, 0) translate(-50%, -50%)`;

        const liftScale = 1 + b.z * 0.0085;
        const liftY = -b.z * 0.55;
        dieEl.style.transform = `translate3d(0, ${liftY.toFixed(1)}px, 0) rotate(${b.angle.toFixed(1)}deg) scale(${liftScale.toFixed(3)})`;

        if (shadowEl) {
          const shadowScale = Math.max(0.55, 1 - b.z * 0.007);
          const shadowOpacity = Math.max(0.22, 0.72 - b.z * 0.008);
          shadowEl.style.transform = `translate(-50%, 0) scale(${shadowScale.toFixed(2)})`;
          shadowEl.style.opacity = shadowOpacity.toFixed(2);
        }

        if (valueEl) {
          const speed = Math.hypot(b.vx, b.vy);
          const tumbling = !revealFinal && (speed > 75 || b.z > 4);
          if (tumbling) {
            b.cycleTick += 1;
            if (b.cycleTick % 4 === 0) {
              const fake = ((Math.floor(Math.abs(b.angle) / 37) + b.cycleTick) % b.sides) + 1;
              valueEl.textContent = b.sign < 0 ? `-${fake}` : String(fake);
            }
          } else {
            valueEl.textContent = b.sign < 0 ? `-${b.finalValue}` : String(b.finalValue);
          }
        }
      });
    };

    if (reducedMotion) {
      // Pre-run simulation synchronously so dice land cleanly separated with zero animation
      for (let i = 0; i < 180; i++) {
        if (!stepPhysics(bodies, width, height, 1 / 60)) break;
      }
      applyFrame(true);
      return;
    }

    let rafId = 0;
    let lastTime = performance.now();
    let elapsed = 0;

    const tick = (now: number) => {
      const dt = Math.min(0.032, Math.max(0.004, (now - lastTime) / 1000));
      lastTime = now;
      elapsed += dt;

      const moving = stepPhysics(bodies, width, height, dt);
      const forceDone = elapsed >= 3.2;
      applyFrame(!moving || forceDone);

      if (moving && !forceDone) {
        rafId = window.requestAnimationFrame(tick);
      }
    };

    applyFrame(false);
    rafId = window.requestAnimationFrame(tick);

    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, [visible, activeRoll]);

  if (!visible || !activeRoll) return <ContextualRollDialog />;

  const displayedDice = activeRoll.dice.slice(0, 15);
  const overflowCount = activeRoll.dice.length - displayedDice.length;
  const rollKindLabel =
    activeRoll.rollKind === 'attack'
      ? 'Ataque'
      : activeRoll.rollKind === 'damage'
        ? 'Dano'
        : null;

  return (
    <>
      <ContextualRollDialog />
      <aside
        className={`dice-tray${activeRoll.critical?.outcome === 'critical_success' ? ' is-crit-success' : ''}${activeRoll.critical?.outcome === 'critical_failure' ? ' is-crit-failure' : ''}`}
        id="dice-roll-tray"
        role="region"
        aria-label="Mesa virtual de rolagem de dados"
        aria-live="polite"
      >
        <header className="dice-tray__header">
          <div className="dice-tray__identity">
            <div className="dice-tray__badges">
              <span className={`dice-tray__origin${activeRoll.isRemote ? ' is-remote' : ''}`}>
                {activeRoll.isRemote ? `Mesa · ${activeRoll.rollerName}` : 'Sua rolagem'}
              </span>
              {rollKindLabel && (
                <span className={`dice-tray__kind dice-tray__kind--${activeRoll.rollKind}`}>
                  {rollKindLabel}
                </span>
              )}
            </div>
            <strong>
              {activeRoll.characterName} · {activeRoll.targetLabel}
            </strong>
          </div>
        <div className="dice-tray__header-actions">
          {rollFeed.length > 1 && (
            <button
              type="button"
              className="btn btn--ghost btn--xs"
              onClick={clearRollFeed}
              title="Limpar histórico da mesa"
            >
              Limpar
            </button>
          )}
          <button
            type="button"
            className="dice-tray__close"
            aria-label="Fechar resultado da rolagem"
            onClick={() => dismissRoll(activeRoll.rollId)}
          >
            ×
          </button>
        </div>
      </header>

      {/* Live physics tabletop arena */}
      <div className="dice-tray__table" ref={tableRef} aria-hidden="true">
        <span className="dice-tray__felt-ring" />
        {displayedDice.map((die, idx) => {
          const isDropped = die.kept === false;
          const isMax = !isDropped && die.value === die.sides;
          const isMin = !isDropped && die.value === 1;
          return (
            <span
              key={`${activeRoll.rollId}-${idx}`}
              ref={el => {
                tokenRefs.current[idx] = el;
              }}
              className={`dice-token dice-token--physics${isMax ? ' is-crit' : ''}${isMin ? ' is-fumble' : ''}${die.sign < 0 ? ' is-negative' : ''}${isDropped ? ' is-dropped' : ''}`}
            >
              <span
                className="dice-token__shadow"
                ref={el => {
                  shadowRefs.current[idx] = el;
                }}
              />
              <span
                className="dice-token__die"
                ref={el => {
                  dieBodyRefs.current[idx] = el;
                }}
              >
                <DieShapeSvg sides={die.sides} />
                <span
                  className="dice-token__value"
                  ref={el => {
                    valueRefs.current[idx] = el;
                  }}
                >
                  {die.sign < 0 ? `-${die.value}` : die.value}
                </span>
              </span>
              <span className="dice-token__faces">d{die.sides}</span>
            </span>
          );
        })}
        {overflowCount > 0 && (
          <span className="dice-tray__overflow">+{overflowCount} dados</span>
        )}
      </div>

      {/* Accessible, verifiable numerical breakdown */}
      <div className="dice-tray__summary">
        <div className="dice-tray__details">
          <div className="dice-tray__formula" title="Fórmula final aplicada">
            <code>{activeRoll.formula}</code>
          </div>
          <div className="dice-tray__breakdown">
            <span className="dice-tray__dice-list">
              Dados:{' '}
              {activeRoll.dice
                .map(
                  d =>
                    `${d.sign < 0 ? '-' : ''}[d${d.sides}: ${d.value}${d.kept === false ? ' descartado' : ''}]`
                )
                .join(' ')}
            </span>
            {activeRoll.modifier !== 0 && (
              <span className="dice-tray__modifier">
                {activeRoll.modifierLabel}: {signed(activeRoll.modifier)}
              </span>
            )}
          </div>
        </div>
          <div className="dice-tray__total" aria-label={`Total da rolagem: ${activeRoll.total}`}>
            <small>Total</small>
            <strong>{activeRoll.total}</strong>
          </div>
        </div>

        {activeRoll.appliedModifications && activeRoll.appliedModifications.length > 0 && (
          <div className="dice-tray__mods" aria-label="Modificações aplicadas">
            <small>Modificações aplicadas:</small>
            <div className="dice-tray__mods-list">
              {activeRoll.appliedModifications.map(mod => (
                <span key={mod.id} className="dice-tray__mod-chip">
                  <strong>{mod.name}</strong> ({mod.source})
                  {mod.numericBonus !== 0 ? ` ${signed(mod.numericBonus)}` : ''}
                  {mod.diceExpression ? ` +${mod.diceExpression}` : ''}
                </span>
              ))}
            </div>
          </div>
        )}

        {activeRoll.critical && (
          <div
            className={`dice-tray__critical dice-tray__critical--${activeRoll.critical.outcome}`}
            role="status"
          >
            <div className="dice-tray__critical-head">
              <strong>{activeRoll.critical.label}</strong>
              <code>{activeRoll.critical.ruleUsed}</code>
            </div>
            <small>{activeRoll.critical.reason}</small>
            {(() => {
              if (
                activeRoll.isRemote ||
                activeRoll.rollKind !== 'attack' ||
                activeRoll.critical.outcome !== 'critical_success'
              ) {
                return null;
              }
              const parsed = parseWeaponRollTarget(activeRoll.targetId);
              if (!parsed || parsed.kind !== 'attack') return null;
              const weapon = doc.character.library.weapons.find(w => w.id === parsed.weaponId);
              if (!weapon) return null;
              const effSummary = describeCriticalDamageEffect(weapon.damageRoll?.criticalEffect);
              return (
                <button
                  type="button"
                  className="dice-tray__crit-cta"
                  onClick={() =>
                    rollTarget(
                      `weapon:${weapon.id}:damage_crit`,
                      `Dano Crítico · ${weapon.name}`
                    )
                  }
                >
                  <span aria-hidden="true">⚡</span>
                  <span>Rolar Dano Crítico ({effSummary})</span>
                </button>
              );
            })()}
          </div>
        )}

        {rollFeed.length > 1 && (
          <div className="dice-tray__history" role="tablist" aria-label="Rolagens recentes">
            {rollFeed.map(item => (
              <button
                key={item.rollId}
                type="button"
                role="tab"
                aria-selected={item.rollId === activeRoll.rollId}
                className="dice-tray__pill"
                onClick={() => setSelectedId(item.rollId)}
              >
                {item.rollKind === 'attack' && <em className="pill-tag">ATK</em>}
                {item.rollKind === 'damage' && <em className="pill-tag pill-tag--dmg">DMG</em>}
                <span>{item.targetLabel}</span>
                <strong>{item.total}</strong>
              </button>
            ))}
          </div>
        )}
      </aside>
    </>
  );
};
