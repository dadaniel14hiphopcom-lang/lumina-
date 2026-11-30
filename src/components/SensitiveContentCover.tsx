import { AlertTriangle, Eye, EyeOff } from 'lucide-react';
import React from 'react';

interface SensitiveContentCoverProps {
  covered: boolean;
  revealed: boolean;
  onReveal: (e: React.MouseEvent) => void;
  onHide?: (e: React.MouseEvent) => void;
  reason?: string;
  compact?: boolean;
  children: React.ReactNode;
}

export function SensitiveContentCover({
  covered,
  revealed,
  onReveal,
  onHide,
  reason,
  compact = false,
  children,
}: SensitiveContentCoverProps) {
  if (!covered) {
    return <>{children}</>;
  }

  return (
    <div className="relative h-full w-full overflow-hidden">
      <div
        className={`h-full w-full transition-all duration-300 ${
          revealed ? '' : 'pointer-events-none scale-105 blur-2xl brightness-50 saturate-50'
        }`}
      >
        {children}
      </div>

      {!revealed ? (
        <div
          onClick={(e) => e.stopPropagation()}
          className="absolute inset-0 z-20 flex flex-col items-center justify-center bg-zinc-950/75 p-4 text-center text-white backdrop-blur-md"
        >
          <div className="flex max-w-[270px] flex-col items-center">
            <span
              className={`flex items-center justify-center rounded-full bg-amber-500/20 text-amber-300 ${
                compact ? 'mb-2 h-8 w-8' : 'mb-3 h-11 w-11'
              }`}
            >
              <AlertTriangle className={compact ? 'h-4 w-4' : 'h-5 w-5'} />
            </span>
            <p className={compact ? 'text-xs font-bold' : 'text-sm font-bold'}>
              Conteúdo sensível
            </p>
            {!compact && (
              <p className="mt-1 text-xs leading-relaxed text-zinc-300">
                {reason ||
                  'Esta publicação contém conteúdo possivelmente violento e foi coberta pela moderação.'}
              </p>
            )}
            {!compact && (
              <button
                type="button"
                onClick={onReveal}
                className="mt-3.5 inline-flex items-center gap-1.5 rounded-xl bg-white/15 px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-white/25"
              >
                <Eye className="h-3.5 w-3.5" />
                <span>Mostrar conteúdo</span>
              </button>
            )}
          </div>
        </div>
      ) : (
        onHide &&
        !compact && (
          <button
            type="button"
            onClick={onHide}
            aria-label="Ocultar conteúdo sensível"
            className="absolute top-3 left-3 z-20 inline-flex items-center gap-1.5 rounded-full bg-black/65 px-3 py-1 text-[11px] font-semibold text-white backdrop-blur-xs hover:bg-black/85"
          >
            <EyeOff className="h-3 w-3" />
            <span>Ocultar aviso</span>
          </button>
        )
      )}
    </div>
  );
}
