/** Primitivas do painel: cartão, vazio, esqueleto, erro com retry. */
import type { ComponentChildren } from "preact";

export function Card({
  children,
  onClick,
  as = "div",
}: {
  children: ComponentChildren;
  onClick?: () => void;
  as?: "div" | "button";
}) {
  if (as === "button") {
    return (
      <button type="button" class="panel-card panel-card-btn" onClick={onClick}>
        {children}
      </button>
    );
  }
  return <div class="panel-card">{children}</div>;
}

export function EmptyState({
  title,
  body,
  actionLabel,
  onAction,
}: {
  title: string;
  body: string;
  actionLabel?: string;
  onAction?: () => void;
}) {
  return (
    <div class="empty-state" role="status">
      <p class="empty-state-title">{title}</p>
      <p class="empty-state-body">{body}</p>
      {actionLabel && onAction && (
        <button type="button" class="btn-primary" style={{ marginTop: 16, maxWidth: 280 }} onClick={onAction}>
          {actionLabel}
        </button>
      )}
    </div>
  );
}

export function Skeleton({ rows = 3 }: { rows?: number }) {
  return (
    <div class="skeleton-stack" aria-busy="true" aria-label="Carregando">
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} class="skeleton-row">
          <div class="skeleton-line" style={{ width: i % 2 === 0 ? "72%" : "54%" }} />
          <div class="skeleton-line short" />
        </div>
      ))}
    </div>
  );
}

export function ErrorRetry({ erro, onRetry }: { erro: string; onRetry?: () => void }) {
  return (
    <div class="error-box" role="alert">
      <p style={{ margin: 0 }}>{erro}</p>
      {onRetry && (
        <button type="button" class="btn-secondary" style={{ height: 48, marginTop: 12 }} onClick={onRetry}>
          Tentar de novo
        </button>
      )}
    </div>
  );
}

export function ScreenTitle({ title, subtitle }: { title: string; subtitle?: string }) {
  return (
    <header class="screen-title">
      <h1>{title}</h1>
      {subtitle && <p>{subtitle}</p>}
    </header>
  );
}

export function OkBanner({ children }: { children: ComponentChildren }) {
  return <p class="ok-banner" role="status">{children}</p>;
}

export function BackButton({ onClick, label = "Voltar" }: { onClick: () => void; label?: string }) {
  return (
    <button type="button" class="btn-secondary back-btn" onClick={onClick}>
      {label}
    </button>
  );
}
