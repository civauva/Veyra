import { Link } from "react-router";

/**
 * Settings → Front ends (ADR 0087): front ends are added and changed where people look at them, on the Front ends
 * page in Inventory, so Settings only points there.
 *
 * @returns The pointer.
 */
export function FrontEndsMoved() {
  return (
    <div className="settings-card">
      <h3>Front ends are on their own page</h3>
      <p>
        Add a front end, change its sites and limits, give it a new key, or remove it on the Front ends page in
        Inventory. Adding takes three steps there: name it, put two values in the app, open it.
      </p>
      <p>
        <Link className="button primary" to="/front-ends">
          Open Front ends
        </Link>
      </p>
    </div>
  );
}
