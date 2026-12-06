import { createContext, useContext, type ComponentProps, type ReactNode } from "react";
import { useParams, type Params } from "react-router";

/**
 * A thing's page drawn inside another page (ADR 0058): an incident opens a thing under its strip with the area its alert
 * is about, as the thing's own page draws it. The page then takes its address's parts from here, and leaves out what
 * belongs to its own address: its bar with the trail, its row, and its strip.
 */
export interface EmbeddedPage {
  /**
   * The parts of the address the page reads, as its route names them, such as `{ host: "web-01", area: "disks" }`; a
   * service's also names its `environment`, which its own page reads from the query.
   */
  params: Params<string>;
}

const EmbeddedContext = createContext<EmbeddedPage | null>(null);

/** Props for {@link Embedded}. */
export interface EmbeddedProps {
  /** The parts of the address the page inside reads. */
  params: Params<string>;
  /** The page. */
  children: ReactNode;
}

/**
 * Draws a page inside another, with the parts of the address it reads.
 *
 * @param props - The parts of the address, and the page.
 */
export function Embedded({ params, children }: EmbeddedProps) {
  return <EmbeddedContext value={{ params }}>{children}</EmbeddedContext>;
}

/**
 * Whether the page is drawn inside another.
 *
 * @returns The embedding, or null on a page of its own.
 */
export function useEmbedded(): EmbeddedPage | null {
  return useContext(EmbeddedContext);
}

/**
 * The parts of the address a page reads: its own route's, or those it was given inside another page.
 *
 * @returns The parts, by the route's names.
 */
export function usePageParams(): Readonly<Params<string>> {
  const embedded = useEmbedded();
  const own = useParams();

  return embedded ? embedded.params : own;
}

/**
 * What only a page of its own shows: its row and its strip. Inside another page, nothing.
 *
 * @param props.children - The parts.
 */
export function OwnPageOnly({ children }: { children: ReactNode }) {
  return useEmbedded() ? null : children;
}

/**
 * A page's root: `main` on a page of its own, and a section inside another page, which has its own `main`.
 *
 * @param props - The root's attributes, its ref, and its content.
 */
export function PageRoot({ children, ...props }: ComponentProps<"main">) {
  const embedded = useEmbedded();

  return embedded ? (
    <section {...props} className={[props.className, "embedded-page"].filter(Boolean).join(" ")}>
      {children}
    </section>
  ) : (
    <main {...props}>{children}</main>
  );
}
