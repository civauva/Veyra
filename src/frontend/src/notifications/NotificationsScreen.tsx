import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router";

import { api } from "../api/client";
import type { ChannelList, EmailServer, NotificationChannel } from "../api/types";
import { useAssistantPage } from "../assistant";
import { ReadOnlyNotice } from "../session/ReadOnlyNotice";
import { useAdminOnly } from "../session/useAdminOnly";
import { HelpTip } from "../ui/HelpTip";
import { ScreenBar } from "../ui/ScreenBar";
import { ChannelCard } from "./ChannelCard";
import { ChannelEditor } from "./ChannelEditor";
import { notificationsAssistant } from "./NotificationsScreen.assistant";
import "./notifications.css";

/** The message of anything thrown. */
function messageOf(failure: unknown): string {
  return failure instanceof Error ? failure.message : String(failure);
}

/** What is open in the side panel: nothing, a new channel, or one being changed. */
type Editing = { channel: NotificationChannel | null } | null;

/**
 * Where Veyra tells people about alerts, for administrators: the email server from the settings, and one card per
 * webhook or email channel. Channels are added and changed in a side panel. A person whose teams open Settings to view
 * reads the channels without changing them, and so does an Admin's preview (ADR 0047).
 */
export function NotificationsScreen() {
  const [list, setList] = useState<ChannelList | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [editing, setEditing] = useState<Editing>(null);
  const { mayChange } = useAdminOnly();

  useAssistantPage(notificationsAssistant, list, null);

  const reload = useCallback(() => {
    api
      .listChannels()
      .then((next) => {
        setList(next);
        setLoadError(null);
      })
      .catch((failure: unknown) => setLoadError(messageOf(failure)));
  }, []);

  useEffect(reload, [reload]);

  const close = useCallback(() => setEditing(null), []);

  return (
    <main className="notifications">
      <ScreenBar trail={[{ label: "Notifications" }]} />
      <div className="notifications-head" data-assistant-part="head">
        <div>
          <h1>Notifications</h1>
          <p>
            Where Veyra tells people about alerts: when one opens, gets worse, or clears. Each channel chooses which
            severities it wants.
          </p>
        </div>
        {mayChange && (
          <button type="button" className="button primary" onClick={() => setEditing({ channel: null })}>
            + Add channel
          </button>
        )}
      </div>

      <ReadOnlyNotice />

      {list && <EmailServerStrip server={list.emailServer} />}
      {list && <PersonalLine people={list.personalChannels} />}

      {loadError && (
        <p className="notifications-error" role="alert">
          {loadError}
        </p>
      )}

      {list && list.channels.length === 0 && (
        <p className="notifications-empty">
          No channels yet. Add a webhook for your team&apos;s chat, or an email for the people on call. Until then,
          alerts show only on the home.
        </p>
      )}

      {list && list.channels.length > 0 && (
        <div className="channels-head">
          <h2>Channels</h2>
          <HelpTip label="Channels">
            Each card is one channel. Sends shows which alerts it is told of: critical alerts (act now), warnings (needs
            care within a day), and resolutions; advice is never sent. The bars are the last 14 days of messages, sent
            and failed, and a day lists the alerts of that day; a failed message is tried again for about 25 minutes,
            and the card says why it failed.
          </HelpTip>
        </div>
      )}
      {list && list.channels.length > 0 && (
        <div className="channel-cards" data-assistant-part="channels">
          {list.channels.map((channel) => (
            <ChannelCard
              key={channel.id}
              channel={channel}
              emailServer={list.emailServer}
              onEdit={() => setEditing({ channel })}
              onChanged={reload}
            />
          ))}
        </div>
      )}

      {mayChange && editing && (
        <ChannelEditor
          channel={editing.channel}
          onClose={close}
          onSaved={() => {
            setEditing(null);
            reload();
          }}
        />
      )}
    </main>
  );
}

/**
 * How many people get their own emails (ADR 0065). Their channels are not listed here: each person sets theirs on the
 * Account page, and an Admin only needs to know they exist.
 */
function PersonalLine({ people }: { people: number }) {
  return (
    <p className="personal-line" data-assistant-part="personal">
      <span>
        {people === 0
          ? "Nobody gets their own emails yet"
          : `${people} ${people === 1 ? "person gets" : "people get"} their own emails`}
      </span>
      <HelpTip label="Personal emails">
        Besides these channels, anyone signed in may ask for their own emails in Account → My notifications: about the
        things they follow or everything their teams see, at their account&apos;s address, with their own levels and
        quiet hours. Each person hears only of what they may see. They go through the email server above.
      </HelpTip>
    </p>
  );
}

/** How each SMTP security setting reads on the screen. */
const securityWords: Record<EmailServer["security"], string> = {
  Auto: "TLS when offered",
  StartTls: "STARTTLS",
  SslOnConnect: "TLS",
  None: "no encryption",
};

/** The SMTP server email channels send through, which is set on the Settings screen (ADR 0017). */
function EmailServerStrip({ server }: { server: EmailServer }) {
  return (
    <p className={server.configured ? "email-server" : "email-server missing"} data-assistant-part="email">
      <i aria-hidden="true" />
      {server.configured ? (
        <span>
          <b>Email server</b> · <code>{`${server.host ?? ""}:${server.port}`}</code> · {securityWords[server.security]}{" "}
          · from <code>{server.from}</code>
        </span>
      ) : (
        <span>
          <b>No email server</b> · email channels cannot send until a server and a sender are set
        </span>
      )}
      <span className="grow" />
      <Link className="email-server-where" to="/settings?section=Email">
        Change in Settings
      </Link>
    </p>
  );
}
