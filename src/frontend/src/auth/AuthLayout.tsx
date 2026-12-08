import type { ReactNode } from "react";

import { BrandMark } from "../ui/BrandMark";
import { AuthPulse } from "./AuthPulse";
import "./auth.css";

/** Props for {@link AuthLayout}. */
interface AuthLayoutProps {
  /** The heading of the form, for example "Welcome back". */
  title: string;
  /** One line under the heading that says what the step is for. */
  subtitle?: string;
  /** The form. */
  children: ReactNode;
  /** A wider form side, for setting up a second factor next to its QR code. */
  wide?: boolean;
}

/**
 * The page that the sign-in and setup screens share (VEY-213): the brand side in navy, with the tagline, the pulse,
 * and what Veyra watches, and the form alone beside it. On a phone the brand side becomes a band above the form.
 */
export function AuthLayout({ title, subtitle, children, wide = false }: AuthLayoutProps) {
  return (
    <main className="auth">
      <aside className="auth-side" aria-label="About Veyra">
        <div className="auth-side-brand">
          <BrandMark height={40} />
          <span className="visually-hidden">Veyra</span>
        </div>
        <p className="auth-side-tagline">
          <span>See everything.</span> <span className="auth-side-accent">Fix faster.</span>
        </p>
        <AuthPulse />
        <p className="auth-side-signals">Logs · Metrics · Traces · Incidents · Alerts</p>
        <p className="auth-side-foot">Self-hosted observability</p>
      </aside>
      <div className="auth-pane">
        <div className={wide ? "auth-card wide" : "auth-card"}>
          <h1>{title}</h1>
          {subtitle && <p className="auth-subtitle">{subtitle}</p>}
          {children}
        </div>
      </div>
    </main>
  );
}
