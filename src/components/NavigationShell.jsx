import { Moon, Sun } from 'lucide-react';
import { NovaMark } from './NovaLogo.jsx';

export function NavigationShell({
  onGoHome,
  surfaceMode,
  onToggleTheme,
  children,
}) {
  const isLight = surfaceMode === 'light';

  return (
    <div className="min-h-screen bg-[var(--nova-canvas)] text-[var(--nova-text-primary)] flex flex-col transition-colors duration-200">
      {/* Slim top header bar (no left sidebar) */}
      <header className="sticky top-0 z-30 border-b border-[var(--nova-border)] bg-[var(--nova-rail-translucent)] backdrop-blur-md transition-colors duration-200">
        <div className="max-w-4xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
          <button
            type="button"
            onClick={onGoHome}
            className="flex items-center gap-3 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500 rounded-xl p-1"
          >
            <NovaMark size={34} />
            <div>
              <span className="block text-base sm:text-lg font-extrabold tracking-[0.16em] text-[var(--nova-text)] leading-none">
                NOVA
              </span>
              <span className="hidden sm:block text-[11px] font-medium tracking-[0.12em] text-[var(--nova-accent-text)] mt-1">
                Smart Media Downloader
              </span>
            </div>
          </button>

          {onToggleTheme && (
            <button
              type="button"
              onClick={onToggleTheme}
              aria-label={isLight ? 'Switch to dark mode' : 'Switch to light mode'}
              className="min-h-[42px] px-3.5 py-2 rounded-xl border border-[var(--nova-border)] bg-[var(--nova-card)] hover:bg-[var(--nova-elevated)] text-xs font-medium text-[var(--nova-text-secondary)] hover:text-[var(--nova-text)] flex items-center gap-2 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500"
            >
              {isLight ? (
                <>
                  <Moon className="w-4 h-4 text-[var(--nova-accent-text)]" />
                  <span className="hidden sm:inline">Dark</span>
                </>
              ) : (
                <>
                  <Sun className="w-4 h-4 text-[var(--nova-accent-text)]" />
                  <span className="hidden sm:inline">Light</span>
                </>
              )}
            </button>
          )}
        </div>
      </header>

      {/* Single-window centered content */}
      <main className="flex-1 w-full">
        <div className="max-w-4xl mx-auto px-4 sm:px-6 py-6 sm:py-10">
          {children}
        </div>
      </main>
    </div>
  );
}
