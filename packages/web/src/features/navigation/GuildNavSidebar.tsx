import React, { useEffect, useState } from 'react';
import { displayName } from '@cheets/core';
import { EQUIPMENT_PAGES, useApp, type PageKey } from '../../context/AppContext.js';
import { CheetsEmblem } from '../../components/brand/CheetsEmblem.js';

export const GuildNavSidebar: React.FC = () => {
  const {
    screen,
    document: doc,
    store,
    activePage,
    selectPage,
    navCollapsed,
    toggleNavCollapsed
  } = useApp();

  const [isDesktop, setIsDesktop] = useState(() =>
    typeof window !== 'undefined' ? window.matchMedia('(min-width: 721px)').matches : true
  );

  useEffect(() => {
    const mq = window.matchMedia('(min-width: 721px)');
    const onChange = () => setIsDesktop(mq.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  const isWorkspace = screen === 'workspace';
  const shouldCollapse = navCollapsed && isDesktop;
  const char = doc.character;
  const appearance = doc.sheetAppearance;

  const isHidden = (sectionId: string) => Boolean(appearance.components[`section:${sectionId}`]?.hidden);
  const allEquipmentHidden = EQUIPMENT_PAGES.every(id => isHidden(id));

  const profiles = store.getSystemProfiles();
  const profile = profiles.find(item => item.id === char.systemId);
  const builtInNames: Record<string, string> = { dnd5e: 'D&D 5e', tormenta20: 'Tormenta20' };
  const systemName =
    profile?.title || char.systemTitle || builtInNames[char.systemId] || char.systemId || '';

  const characterName = char.info.name?.trim() || 'Caçador';
  const photo = char.info.photo || '';
  const initial = characterName.charAt(0).toLocaleUpperCase('pt-BR');

  const labelFor = (key: PageKey, fallback: string) =>
    key === 'calculations' || key === 'sheets'
      ? fallback
      : displayName(char, appearance, `section:${key}`, fallback);

  const handleLinkClick = (key: PageKey) => (event: React.MouseEvent) => {
    if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey || event.button !== 0) return;
    event.preventDefault();
    if (key === 'equipment' && isHidden('equipment')) {
      const nextEquip = EQUIPMENT_PAGES.find(id => !isHidden(id)) || 'guild-card';
      selectPage(nextEquip, { focus: true, push: true });
      return;
    }
    selectPage(key, { focus: true, push: true });
  };

  const handleKeyDown = (event: React.KeyboardEvent<HTMLElement>) => {
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return;
    const target = event.target as HTMLElement;
    if (!target.matches('[data-page-link]')) return;
    event.preventDefault();
    const nav = event.currentTarget;
    const visible = Array.from(nav.querySelectorAll<HTMLElement>('[data-page-link]')).filter(
      el => !el.hidden && !el.hasAttribute('data-component-hidden')
    );
    const index = visible.indexOf(target);
    const next =
      event.key === 'Home'
        ? 0
        : event.key === 'End'
          ? visible.length - 1
          : (index + (event.key === 'ArrowDown' ? 1 : -1) + visible.length) % visible.length;
    visible[next]?.focus();
  };

  const toggleLabel = shouldCollapse ? 'Ampliar menu de navegação' : 'Minimizar menu de navegação';

  const navItems: Array<{ key: PageKey; fallback: string; icon: React.ReactNode; hidden?: boolean }> = [
    {
      key: 'sheets',
      fallback: 'Fichas',
      icon: (
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d="M5 4h14v16H5zM9 8h6M9 12h6M9 16h4" />
        </svg>
      )
    },
    {
      key: 'guild-card',
      fallback: 'Visão geral',
      icon: (
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <rect x="3" y="3" width="7" height="7" rx="1.5" />
          <rect x="14" y="3" width="7" height="7" rx="1.5" />
          <rect x="3" y="14" width="7" height="7" rx="1.5" />
          <rect x="14" y="14" width="7" height="7" rx="1.5" />
        </svg>
      )
    },
    {
      key: 'dnd-rules',
      fallback: 'Perícias',
      hidden: isHidden('dnd-rules'),
      icon: (
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d="M12 3 20 6v6c0 5-8 9-8 9s-8-4-8-9V6z" />
          <path d="M12 7v10M8 12h8" />
        </svg>
      )
    },
    {
      key: 'equipment',
      fallback: 'Equipamento',
      hidden: allEquipmentHidden,
      icon: (
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d="m8 3-5 5 4 4v9h10v-9l4-4-5-5-4 3z" />
          <path d="M9 3a3 3 0 0 0 6 0" />
        </svg>
      )
    },
    {
      key: 'records',
      fallback: 'Registros',
      hidden: isHidden('records'),
      icon: (
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d="M4 4h12v16H4zM8 8h4M8 12h4M8 16h3M19 4v11l2 3 2-3V4z" />
        </svg>
      )
    },
    {
      key: 'temporal',
      fallback: 'Efeitos',
      hidden: isHidden('temporal'),
      icon: (
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d="M13 2 4 14h7l-1 8 10-13h-7z" />
        </svg>
      )
    }
  ];

  return (
    <>
      <a
        className="skip-link"
        href="#page-title"
        hidden={!isWorkspace}
        onClick={event => {
          event.preventDefault();
          document.getElementById('page-title')?.focus();
        }}
      >
        Ir para o conteúdo
      </a>

      <nav
        className="guild-nav"
        id="guild-navigation"
        aria-label="Páginas da ficha"
        hidden={!isWorkspace || shouldCollapse}
        onKeyDown={handleKeyDown}
      >
        <a
          className="guild-nav__brand"
          href="#guild-card"
          aria-label="CHEETS — visão geral"
          onClick={handleLinkClick('guild-card')}
        >
          <CheetsEmblem variant="compact" className="guild-nav__symbol" />
          <span className="guild-nav__brand-copy">
            <span className="guild-nav__wordmark">CHEETS</span>
            <small className="guild-nav__submark">Códice RPG</small>
          </span>
        </a>

        <div className="guild-nav__links">
          {navItems.map(item => {
            const label = labelFor(item.key, item.fallback);
            const selected =
              item.key === activePage ||
              (item.key === 'equipment' && EQUIPMENT_PAGES.includes(activePage));
            return (
              <a
                key={item.key}
                className="guild-nav__link"
                data-page-link=""
                data-nav-area={item.key}
                data-component-hidden={item.hidden ? '' : undefined}
                href={`#${item.key}`}
                aria-controls={`page-${item.key}`}
                aria-current={selected ? 'page' : undefined}
                aria-label={label}
                title={label}
                onClick={handleLinkClick(item.key)}
              >
                {item.icon}
                <span data-nav-label="">{label}</span>
              </a>
            );
          })}
        </div>

        <div className="guild-nav__settings">
          <button
            type="button"
            className="guild-nav__link"
            data-page-link=""
            data-page-key="calculations"
            data-nav-area="calculations"
            aria-controls="page-calculations"
            aria-current={activePage === 'calculations' ? 'page' : undefined}
            aria-label="Configurações"
            title="Configurações"
            onClick={handleLinkClick('calculations')}
          >
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="m9 3-1 3-3 1-2 4 2 3v4l4 2 3-1 3 1 4-2v-4l2-3-2-4-3-1-1-3z" />
              <circle cx="12" cy="12" r="3" />
            </svg>
            <span data-nav-label="">Configurações</span>
          </button>
        </div>

        <section className="guild-nav__system" id="nav-system-card" hidden={!systemName} aria-label="Sistema ativo">
          <CheetsEmblem variant="compact" className="guild-nav__system-mark" />
          <span className="guild-nav__system-copy">
            <small>Sistema ativo</small>
            <strong id="nav-system-name">{systemName}</strong>
          </span>
        </section>

        <div className="guild-nav__profile" aria-label="Personagem atual">
          <span className="guild-nav__avatar">
            <img id="nav-character-photo" src={photo || undefined} alt="" hidden={!photo} />
            <span id="nav-character-initial" aria-hidden="true" hidden={Boolean(photo)}>
              {initial}
            </span>
          </span>
          <span className="guild-nav__profile-copy">
            <strong id="nav-character-name">{characterName}</strong>
            <small>Personagem</small>
          </span>
        </div>
      </nav>

      <button
        className="guild-nav-toggle"
        id="guild-nav-toggle"
        type="button"
        aria-controls="guild-navigation"
        aria-expanded={!shouldCollapse}
        aria-label={toggleLabel}
        title={toggleLabel}
        hidden={!isWorkspace}
        onClick={toggleNavCollapsed}
      >
        <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <path d="m15 5-7 7 7 7" />
        </svg>
      </button>
    </>
  );
};
