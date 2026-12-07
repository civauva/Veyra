import { useState } from "react";
import { Link } from "react-router";

import { HelpTip } from "../ui/HelpTip";
import { followOf, useFollows } from "./useFollows";
import "./things.css";

/** Where a person decides whether the things they follow send them email (ADR 0065). */
export const myNotificationsPath = "/account#my-notifications";

/** Props for {@link FollowButton}. */
interface FollowButtonProps {
  /** The thing's id, `kind:environment:name`, as its pin names it. */
  id: string;
}

/**
 * "Follow" on a thing's page, and "Following" once the person does (ADR 0065): a service, host, database server,
 * container, or uptime check. Following sends the person email about its incidents when My notifications on their
 * account is on; the button says so, and once followed a line leads there. A job, or anything else that cannot be
 * followed, gets no button. When the server refuses, as it does a thing the person cannot see, the button goes back and
 * says why.
 */
export function FollowButton({ id }: FollowButtonProps) {
  const thing = followOf(id);
  const { isFollowed, setFollowed } = useFollows();
  const [error, setError] = useState<string | null>(null);
  const [justFollowed, setJustFollowed] = useState(false);

  if (!thing) {
    return null;
  }

  const following = isFollowed(thing);

  function toggle(target: NonNullable<typeof thing>) {
    setError(null);
    setJustFollowed(false);
    setFollowed(target, !following)
      .then(() => setJustFollowed(!following))
      .catch((reason: unknown) =>
        setError(reason instanceof Error ? reason.message : "The follow could not be saved."),
      );
  }

  return (
    <span className="thing-pin-wrap thing-follow-wrap">
      <button
        type="button"
        className={following ? "thing-pin on" : "thing-pin"}
        aria-pressed={following}
        title={
          following
            ? "Following: you get email about it if My notifications is on"
            : "Follow it: you get email about it if My notifications is on"
        }
        onClick={() => toggle(thing)}
      >
        <span aria-hidden="true">{following ? "✓ " : "+ "}</span>
        {following ? "Following" : "Follow"}
      </button>
      <HelpTip label="Follow">
        Follow a thing to get email about its incidents: when it opens, gets worse, and resolves. Email comes only if My
        notifications on your account is on, and you hear only of what you may see. Set it in{" "}
        <Link to={myNotificationsPath}>Account → My notifications</Link>.
      </HelpTip>
      {justFollowed && (
        <span className="thing-follow-note" role="status">
          Following. <Link to={myNotificationsPath}>My notifications</Link> decides whether email comes.
        </span>
      )}
      {error && (
        <span className="thing-pin-error" role="alert">
          {error}
        </span>
      )}
    </span>
  );
}
