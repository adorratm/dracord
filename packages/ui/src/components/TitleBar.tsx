'use client';

import type { CSSProperties, ReactNode } from 'react';
import { cn } from '../lib/cn';
import { Logo } from './Logo';

export type TitleBarNavId = 'servers' | 'direct-messages' | 'voice' | 'settings';

const NAV_ITEMS: { id: TitleBarNavId; label: string }[] = [
  { id: 'servers', label: 'Sunucular' },
  { id: 'direct-messages', label: 'Direkt mesajlar' },
  { id: 'voice', label: 'Ses' },
  { id: 'settings', label: 'Ayarlar' },
];

export interface TitleBarWindowControls {
  onMinimize?: () => void;
  onMaximize?: () => void;
  onClose?: () => void;
  /** pencere büyütülmüş: büyüt simgesi "geri al" olur */
  maximized?: boolean;
}

/** Electron: çerçevesiz pencerede başlık çubuğunun boş alanları pencereyi sürükler */
const DRAG = { WebkitAppRegion: 'drag' } as CSSProperties;
const NO_DRAG = { WebkitAppRegion: 'no-drag' } as CSSProperties;

const winBtn =
  'h-10 w-[46px] flex items-center justify-center text-on-surface-variant transition-colors duration-100 focus-visible:outline-none focus-visible:bg-surface-container';

export interface TitleBarProps {
  activeNav?: TitleBarNavId;
  onNavClick?: (id: TitleBarNavId) => void;
  subtitle?: string;
  leading?: ReactNode;
  trailing?: ReactNode;
  windowControls?: TitleBarWindowControls;
  /** boş alanlardan pencereyi sürükle (çerçevesiz masaüstü penceresi) */
  draggable?: boolean;
  className?: string;
}

export function TitleBar({
  activeNav = 'servers',
  onNavClick,
  subtitle = 'Dracord',
  leading,
  trailing,
  windowControls,
  draggable = false,
  className,
}: TitleBarProps) {
  const showWindowControls =
    windowControls &&
    (windowControls.onMinimize || windowControls.onMaximize || windowControls.onClose);

  return (
    <header
      className={cn(
        'h-10 bg-surface-container-lowest flex items-center justify-between px-space-md shadow-bar z-50 select-none',
        showWindowControls && 'pr-0',
        className,
      )}
      style={draggable ? DRAG : undefined}
    >
      <div className="flex items-center gap-space-sm min-w-0">
        {leading ? <div style={draggable ? NO_DRAG : undefined}>{leading}</div> : null}
        <Logo size={28} showBackground />
        <span className="font-label-md text-label-md text-on-surface-variant uppercase tracking-wider truncate">
          {subtitle}
        </span>
      </div>

      <nav
        className="hidden md:flex items-center gap-space-sm"
        aria-label="Ana gezinme"
        data-tour="nav"
        style={draggable ? NO_DRAG : undefined}
      >
        {NAV_ITEMS.map((item) => {
          const active = item.id === activeNav;
          const tourKey =
            item.id === 'direct-messages'
              ? 'dms'
              : item.id === 'voice'
                ? 'voice'
                : item.id === 'settings'
                  ? 'settings'
                  : undefined;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onNavClick?.(item.id)}
              data-tour={tourKey}
              className={cn(
                'font-body-sm text-body-sm px-space-sm py-space-xs rounded-lg transition-[color,background-color,transform] duration-200 ease-out motion-reduce:transition-none',
                active
                  ? 'bg-surface-container-high text-on-surface font-bold'
                  : 'text-on-surface-variant hover:text-on-surface',
              )}
            >
              {item.label}
            </button>
          );
        })}
      </nav>

      <div className="flex items-center gap-space-md h-full">
        {trailing ? <div style={draggable ? NO_DRAG : undefined}>{trailing}</div> : null}
        {showWindowControls && (
          <div className="flex items-center h-full" style={draggable ? NO_DRAG : undefined}>
            {windowControls.onMinimize && (
              <button
                type="button"
                onClick={windowControls.onMinimize}
                className={cn(winBtn, 'hover:bg-surface-container-high hover:text-on-surface')}
                aria-label="Küçült"
                title="Küçült"
              >
                <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true">
                  <path d="M0 5.5h10" stroke="currentColor" strokeWidth="1" />
                </svg>
              </button>
            )}
            {windowControls.onMaximize && (
              <button
                type="button"
                onClick={windowControls.onMaximize}
                className={cn(winBtn, 'hover:bg-surface-container-high hover:text-on-surface')}
                aria-label={windowControls.maximized ? 'Önceki boyut' : 'Büyüt'}
                title={windowControls.maximized ? 'Önceki boyut' : 'Büyüt'}
              >
                {windowControls.maximized ? (
                  <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true" fill="none">
                    <path d="M2.5 2.5V.5h7v7h-2" stroke="currentColor" strokeWidth="1" />
                    <rect x=".5" y="2.5" width="7" height="7" stroke="currentColor" strokeWidth="1" />
                  </svg>
                ) : (
                  <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true" fill="none">
                    <rect x=".5" y=".5" width="9" height="9" stroke="currentColor" strokeWidth="1" />
                  </svg>
                )}
              </button>
            )}
            {windowControls.onClose && (
              <button
                type="button"
                onClick={windowControls.onClose}
                className={cn(winBtn, 'hover:bg-[#c42b1c] hover:text-white')}
                aria-label="Kapat"
                title="Kapat"
              >
                <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true">
                  <path d="M.5.5l9 9M9.5.5l-9 9" stroke="currentColor" strokeWidth="1" />
                </svg>
              </button>
            )}
          </div>
        )}
      </div>
    </header>
  );
}
