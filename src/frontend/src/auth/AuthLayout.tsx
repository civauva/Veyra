import type { ReactNode } from "react";

import { BrandMark } from "../ui/BrandMark";
import "./auth.css";

/** Props for {@link AuthLayout}. */
interface AuthLayoutProps {
  /** The heading of the card, for example "Sign in to Veyra". */
  title: string;
  /** The form. */
  children: ReactNode;
  /** A wider card, for setting up a second factor next to its QR code. */
  wide?: boolean;
}

/** The centred card that the sign-in and setup screens share. */
export function AuthLayout({ title, children, wide = false }: AuthLayoutProps) {
  return (
    <main className="auth">
      <div className={wide ? "auth-card wide" : "auth-card"}>
        <div className="auth-brand">
          {/* One column as wide as the logo, so the tagline lines up with it on both sides. */}
          <div className="auth-lockup">
            <BrandMark height={60} />
            <span className="visually-hidden">Veyra</span>
            {/* The kit's outlined tagline, in the artwork for the theme on screen. */}
            <img className="auth-tagline on-light" src="/brand/tagline-light.svg" alt="See Everything. Fix Faster." />
            <img className="auth-tagline on-dark" src="/brand/tagline-dark.svg" alt="" />
          </div>
        </div>
        <h1>{title}</h1>
        {children}
      </div>
    </main>
  );
}
