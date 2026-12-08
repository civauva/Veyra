import { useEffect, useState } from "react";
import { Link, NavLink, Outlet, useLocation } from "react-router";

import type { Session } from "../../../api/types";
import { alertCounts } from "../../../app/alertCounts";
import type { ShellContext, ShellScene } from "../../../app/shellContext";
import { useDrawer } from "../../../app/useDrawer";
import { useLiveRate } from "../../../app/useLiveRate";
import { useShellFrame } from "../../../app/useShellFrame";
import { useShellTime } from "../../../app/useShellTime";
import { ReleaseNotesDialog } from "../../../about/ReleaseNotesDialog";
import { UpdateNotice } from "../../../about/UpdateNotice";
import { useAbout } from "../../../about/useAbout";
import { AssistantButton, AssistantPanel, useAssistant } from "../../../assistant";
import { Skyline } from "../../../city/Skyline";
import { useCity } from "../../../city/useCity";
import { useSession } from "../../../session/useSession";
import { BrandMark } from "../../../ui/BrandMark";
import { partOfVeyraWords } from "../../../ui/hidden";
import { fromMenu } from "../../../ui/wayBack";
import { ConsoleAccount } from "../ConsoleAccount";
import { ConsoleEnvironment } from "../ConsoleEnvironment";
import { ConsoleHelp, ShortcutsDialog } from "../ConsoleHelp";
import { ConsoleIcon } from "../ConsoleIcon";
import { typing } from "../ConsoleMenu";
import { ConsoleSearch } from "../ConsoleSearch";
import { SectionTabs } from "../SectionTabs";
import { ConsoleSidebar } from "../ConsoleSidebar";
import { ConsoleRefresh, ConsoleTime } from "../ConsoleTime";
import { rateWords } from "../Shell";
import { useConsoleForm } from "../useConsoleForm";
import { CityMenuBar } from "./CityMenuBar";
import { useCityMenuBar } from "./useCityMenuBar";
import { cityNav } from "./nav";
import "./city.css";

/** Props for {@link CityShell}. */
interface CityShellProps {
  /** The signed-in person. */
  session: Session;
}

/** Where City files the screens of a host, a service, and a database server: under its resources, as Console does. */
const trailParents: ShellContext["trailParents"] = {
  host: { label: "Hosts", to: "/hosts" },
  service: { label: "Services", to: "/services" },
  database: { label: "Databases", to: "/databases" },
};

/**
 * The City frame (VEY-153, ADR 0053): Console's variant with one top bar. On wide desktops the bar holds the brand, the
 * city, and the menu's parts as drop-down menus (ADR 0058), then Console's controls: the environment, the
 * search, the time range, refresh, Live, Simple and Advanced, the open alerts, help, and the person. On smaller
 * screens a menu button opens Console's sidebar as a drawer. Under the bar, on every screen but the city itself, the
 * skyline band shows the city from the street and leads back to it.
 *
 * It sets `data-look="city"` on the page while it is drawn, which gives the screens Console's type and shapes and the
 * city's colours: night in the dark theme and day in the light one.
 *
 * @param props - The signed-in person.
 */
export function CityShell({ session }: CityShellProps) {
  const { signOut } = useSession();
  const { status, times, theme, setTheme } = useShellFrame(session);
  const form = useConsoleForm();
  const wide = useCityMenuBar();
  const { open: drawerOpen, show, close, menuRef, closeRef } = useDrawer(!wide);
  const [, setScene] = useState<ShellScene | null>(null);
  const [bar, setBar] = useState<HTMLDivElement | null>(null);
  const [viewSlot, setViewSlot] = useState<HTMLDivElement | null>(null);
  const time = useShellTime();
  const { pathname } = useLocation();
  const home = pathname === "/";
  const context: ShellContext = {
    status,
    setScene,
    bar,
    time,
    timeInBar: true,
    viewSlot: form === "drawer" ? null : viewSlot,
    viewSwitch: true,
    trailParents,
  };
  const counts = alertCounts(status.snapshot);
  const rate = useLiveRate(time.live, status.environment);
  const counted =
    rate && rate.logs !== null && rate.spans !== null && rate.points !== null
      ? { logs: rate.logs, spans: rate.spans, points: rate.points }
      : null;
  const city = useCity({ enabled: !home }, { status, time });
  const [shortcuts, setShortcuts] = useState(false);
  const about = useAbout();
  const assistant = useAssistant();
  const [notes, setNotes] = useState(false);
  const { live, setLive } = time;

  // L switches Live, and ? shows the shortcuts, from anywhere but a field, as in Console.
  useEffect(() => {
    function keyed(event: KeyboardEvent) {
      if (event.ctrlKey || event.metaKey || event.altKey || typing(event)) {
        return;
      }

      if (event.key.toLowerCase() === "l") {
        setLive(!live);
      } else if (event.key === "?") {
        setShortcuts(true);
      }
    }

    document.addEventListener("keydown", keyed);

    return () => document.removeEventListener("keydown", keyed);
  }, [live, setLive]);

  useEffect(() => {
    document.documentElement.dataset.look = "city";

    return () => {
      delete document.documentElement.dataset.look;
    };
  }, []);

  return (
    <div
      className="cn ct"
      data-form={wide ? "city" : "drawer"}
      data-zone={times.zone}
      data-assistant={assistant.open ? "open" : undefined}
    >
      {!wide && (
        <ConsoleSidebar
          session={session}
          status={status}
          form="drawer"
          open={drawerOpen}
          onClose={close}
          closeRef={closeRef}
          counts={counts}
          version={about.version}
          newer={about.newer !== null}
          onNotes={() => setNotes(true)}
          nav={cityNav}
          homeIcon="city"
        />
      )}
      {drawerOpen && <div className="cn-scrim" aria-hidden="true" onClick={close} />}
      <div className="cn-main">
        <header className="cn-top ct-top" data-shell-bar>
          {!wide && (
            <button
              ref={menuRef}
              type="button"
              className="cn-icon"
              aria-label="Menu"
              aria-expanded={drawerOpen}
              aria-controls="cn-sidebar"
              onClick={show}
            >
              <ConsoleIcon name="menu" size={18} />
            </button>
          )}
          <Link to="/" state={fromMenu} className="ct-brand">
            <BrandMark height={26} />
            <span className="visually-hidden">Veyra: the city</span>
          </Link>
          {wide && (
            <CityMenuBar
              session={session}
              environment={status.environment}
              counts={counts}
              answering={status.error === null}
              version={about.version}
              newer={about.newer !== null}
              onNotes={() => setNotes(true)}
            />
          )}
          <span className="ct-gap" />
          <ConsoleEnvironment snapshot={status.snapshot} environment={status.environment} onChoose={status.choose} />
          <ConsoleSearch environment={status.environment} time={time.choice} />
          <ConsoleTime time={time} zone={times.zone} />
          <ConsoleRefresh time={time} />
          <button
            type="button"
            className={time.live ? "cn-control cn-live on" : "cn-control cn-live"}
            aria-pressed={time.live}
            title={
              counted
                ? `${rateWords(counted.logs)} logs, ${rateWords(counted.spans)} spans, ${rateWords(counted.points)} points per second`
                : rate
                  ? partOfVeyraWords
                  : undefined
            }
            onClick={() => time.setLive(!time.live)}
          >
            {time.live ? <span className="cn-dot ok" aria-hidden="true" /> : <ConsoleIcon name="play" size={12} />}
            Live
          </button>
          {form !== "drawer" && <div ref={setViewSlot} className="cn-view-slot" />}
          <NavLink
            to="/alerts"
            state={fromMenu}
            className="cn-icon cn-bell"
            aria-describedby={counts ? "ct-bell-description" : undefined}
          >
            <ConsoleIcon name="alerts" size={16} />
            <span className="visually-hidden">Open alerts</span>
            {counts && counts.critical + counts.warning > 0 && (
              <em className={counts.critical > 0 ? "cn-badge critical" : "cn-badge warning"} aria-hidden="true">
                {counts.critical + counts.warning}
              </em>
            )}
          </NavLink>
          {counts && (
            <span id="ct-bell-description" className="visually-hidden">
              {counts.words}
            </span>
          )}
          <AssistantButton className="cn-icon" />
          <ConsoleHelp onShortcuts={() => setShortcuts(true)} />
          <ConsoleAccount
            session={session}
            theme={theme}
            onTheme={setTheme}
            times={times}
            onSignOut={() => void signOut()}
          />
        </header>
        {!home && <Skyline city={city.data} />}
        <SectionTabs session={session} nav={cityNav} />
        <div ref={setBar} className="screen-bar" />
        {/* As in every look: the UTC switch starts the screen over in the other zone, as on a reload. */}
        <Outlet key={times.utc ? "utc" : "local"} context={context} />
        {shortcuts && <ShortcutsDialog onClose={() => setShortcuts(false)} />}
        <UpdateNotice about={about} onNotes={() => setNotes(true)} />
        {notes && <ReleaseNotesDialog current={about.version} onClose={() => setNotes(false)} />}
      </div>
      <AssistantPanel />
    </div>
  );
}
