import { useState } from "react";

import { api } from "../api/client";
import type { EmailServer, NotificationChannel } from "../api/types";
import { formatClock, formatCount } from "../logs/format";
import { localDayName } from "../time/zone";
import { TimeChart } from "../ui/instruments";
import { useAdminOnly } from "../session/useAdminOnly";
import {
  activitySummary,
  audienceSummary,
  channelTarget,
  lastTry,
  sendSummary,
  skippedOf,
  testOutcome,
  toggledInput,
} from "./channelFormat";
import { ChannelIcon } from "./ChannelIcon";

/** Props for {@link ChannelCard}. */
interface ChannelCardProps {
  /** The channel. */
  channel: NotificationChannel;
  /** The email server, so an email channel can say when it cannot send. */
  emailServer: EmailServer;
  /** Called when the person wants to change it. */
  onEdit(): void;
  /** Called after it was switched on or off, or deleted, so the list is read again. */
  onChanged(): void;
}

/** Ends an error from the API with a full stop, so the next sentence can follow it. */
function sentence(text: string | null): string {
  const trimmed = (text ?? "").trim();

  return /[.!?]$/.test(trimmed) ? trimmed : `${trimmed}.`;
}

/** A day's noon, where its bar sits, so the axis names the day on any calendar near the server's. */
function noonOf(day: string): string {
  return `${day}T12:00:00.000Z`;
}

/** The message of anything thrown. */
function messageOf(failure: unknown): string {
  return failure instanceof Error ? failure.message : String(failure);
}

/**
 * One channel: where it sends, what it hears of and how (ADR 0064), who it is for, its areas and quiet hours
 * (ADR 0065), what it did over 14 days, and whether its last try
 * failed. Skipped messages are counted apart, in a neutral colour: nothing needed them, so they are not failures. A
 * switch turns it off without losing it; a test message checks it now. Only Admins change it: anyone else sees the switch as
 * it stands, switched off, and no actions (ADR 0047).
 */
export function ChannelCard({ channel, emailServer, onEdit, onChanged }: ChannelCardProps) {
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const [confirming, setConfirming] = useState(false);
  const { mayChange } = useAdminOnly();
  const { activity } = channel;
  const failing = activity.lastError !== null;
  const noServer = channel.kind === "Email" && !emailServer.configured;
  const last = lastTry(channel);
  const skipped = skippedOf(channel);

  async function act(action: () => Promise<void>) {
    setBusy(true);
    setNote(null);

    try {
      await action();
    } catch (failure) {
      setNote({ ok: false, text: messageOf(failure) });
    } finally {
      setBusy(false);
    }
  }

  const classes = ["channel-card", failing ? "failing" : "", channel.enabled ? "" : "off"].filter(Boolean).join(" ");

  return (
    <article className={classes} aria-labelledby={`channel-${channel.id}`}>
      <div className="channel-top">
        <span className={`channel-icon ${channel.kind.toLowerCase()}`}>
          <ChannelIcon kind={channel.kind} />
        </span>
        <div className="channel-name">
          <h2 id={`channel-${channel.id}`}>{channel.name}</h2>
          <p className="channel-target" title={channelTarget(channel)}>
            {channelTarget(channel)}
          </p>
        </div>
        <button
          type="button"
          role="switch"
          className="switch"
          aria-checked={channel.enabled}
          aria-label={`${channel.name} switched on`}
          disabled={busy || !mayChange}
          onClick={() =>
            void act(async () => {
              await api.updateChannel(channel.id, toggledInput(channel, !channel.enabled));
              onChanged();
            })
          }
        />
      </div>

      <p className="send-line">
        <span>Sends</span>
        <span className={channel.sendCritical ? "pill on critical" : "pill critical"}>
          <i aria-hidden="true" />
          Critical
        </span>
        <span className={channel.sendWarning ? "pill on warning" : "pill warning"}>
          <i aria-hidden="true" />
          Warning
        </span>
        <span className={channel.sendResolved ? "pill on resolved" : "pill resolved"}>
          <i aria-hidden="true" />
          Resolved
        </span>
        {channel.kind === "Email" && (
          <span className={channel.sendDigest ? "pill on digest" : "pill digest"}>
            <i aria-hidden="true" />
            Weekly digest
          </span>
        )}
        <span className="visually-hidden">
          {[
            channel.sendCritical ? "critical alerts" : null,
            channel.sendWarning ? "warnings" : null,
            channel.sendResolved ? "resolutions" : null,
            channel.sendDigest ? "the weekly digest" : null,
          ]
            .filter(Boolean)
            .join(", ")}
        </span>
      </p>

      <p className="mode-line">{sendSummary(channel)}</p>
      <p className="mode-line">{audienceSummary(channel)}</p>

      {channel.audience.team !== null && channel.teamName === null && (
        <p className="channel-problem">
          <b>Its team was deleted, so it hears nothing until a team is picked.</b>
          {mayChange ? " Edit it to pick a team, or Everyone." : " An Admin can pick a team for it."}
        </p>
      )}

      {noServer && (
        <p className="channel-problem">
          No email server is set up, so this channel cannot send. Set <code>VEYRA_SMTP_HOST</code> and{" "}
          <code>VEYRA_SMTP_FROM</code> in <code>deploy/.env</code>.
        </p>
      )}
      {failing && activity.lastAttemptAt && (
        <p className="channel-problem">
          <b>Last try failed at {formatClock(activity.lastAttemptAt)}.</b> {sentence(activity.lastError)}
          {activity.nextAttemptAt
            ? ` Veyra tries again at ${formatClock(activity.nextAttemptAt)}.`
            : " Veyra gave up on that message."}
        </p>
      )}
      {!channel.enabled && <p className="channel-off">Switched off. Nothing is sent while it is off.</p>}

      <div className="activity">
        <TimeChart
          title={`${activitySummary(channel)}, per day`}
          kind="bars"
          format={formatCount}
          height={72}
          series={[
            {
              name: "Sent",
              color: "color-mix(in srgb, var(--ok-fg) 60%, transparent)",
              latest: activity.sent,
              points: activity.days.map((day) => ({ at: noonOf(day.day), value: day.sent })),
            },
            {
              name: "Failed",
              color: "var(--error-fg)",
              latest: activity.failed,
              points: activity.days.map((day) => ({ at: noonOf(day.day), value: day.failed })),
            },
            {
              name: "Skipped",
              color: "color-mix(in srgb, var(--muted) 45%, transparent)",
              latest: skipped,
              points: activity.days.map((day) => ({ at: noonOf(day.day), value: day.skipped })),
            },
          ]}
          momentWords={(moment) => {
            const day = activity.days.find((one) => noonOf(one.day) === moment.at);

            return day
              ? `${localDayName(day.day, new Date())}: ${day.sent} sent, ${day.failed} failed${day.skipped > 0 ? `, ${day.skipped} skipped` : ""}`
              : moment.at.slice(0, 10);
          }}
          moment={(moment) => ({
            href: `/alerts?day=${moment.at.slice(0, 10)}`,
            says: "Click to list the alerts of that day",
          })}
        />
        <p className="activity-line">
          <span>{activitySummary(channel)}</span>
          {last && <b>{last}</b>}
        </p>
      </div>

      {note && (
        <p className={note.ok ? "channel-note ok" : "channel-note bad"} role="status">
          {note.text}
        </p>
      )}

      {mayChange && (
        <div className="channel-actions">
          <button
            type="button"
            className="button small"
            disabled={busy}
            onClick={() =>
              void act(async () => {
                const result = await api.testChannel(channel.id);
                setNote({ ok: result.succeeded, text: testOutcome(result) });
              })
            }
          >
            Send test
          </button>
          <button type="button" className="button small quiet" onClick={onEdit}>
            Edit
          </button>
          <span className="grow" />
          {confirming ? (
            <span className="channel-confirm">
              Delete it and its history?
              <button
                type="button"
                className="button small danger"
                disabled={busy}
                onClick={() =>
                  void act(async () => {
                    await api.deleteChannel(channel.id);
                    onChanged();
                  })
                }
              >
                Yes, delete
              </button>
              <button type="button" className="button small quiet" onClick={() => setConfirming(false)}>
                Keep
              </button>
            </span>
          ) : (
            <button type="button" className="button small quiet" onClick={() => setConfirming(true)}>
              Delete
            </button>
          )}
        </div>
      )}
    </article>
  );
}
