# marketing

The Veyra brand and what is made from it. This folder is the source; the app takes copies of only the few files it
needs.

- `brand-kit/` is the approved brand kit, Pulse 03 / Rounded 01. It holds the logos, the tagline, the app icons, the
  palette, and the brand guide. Its own `README.md` gives the rules for using them.
- `Branding.png` is the approved branding board the kit was made from.

## Where the app uses the kit (VEY-92)

- **The mark.** `src/frontend/src/ui/BrandMark.tsx` draws the signal ribbon and the wordmark. Their vector paths come
  unchanged from `brand-kit/admin/sidebar-logo-dark.svg` and are kept in `ui/brandPaths.ts`. The wordmark takes the
  text colour, so one drawing serves both themes.
- **Icons.** `src/frontend/public/` holds `favicon.svg` (`admin/app-icon-dark.svg`), `favicon.ico`, `icon-32.png`,
  `icon-180.png`, `icon-192.png`, `icon-512.png`, and `manifest.webmanifest`.
- **The tagline.** `src/frontend/public/brand/` holds `tagline-dark.svg` and `tagline-light.svg`, from
  `logos/tagline-only-*.svg`. Only the sign-in card shows the tagline.
- **The palette.** The Console look's colours in `looks/console/console.css` and the sign-in card's in `auth/auth.css`:
  - Dark: navy `#0B1525`, ink `#131D2C`, and cyan `#05D8F4`.
  - Light: Light `#F5F8FC` and blue `#0066EF`.

When the kit changes, copy the changed files to those places again. Do not redraw, stretch, or add a glow to the mark.
