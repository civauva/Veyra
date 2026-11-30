/**
 * Which parts of a team's access the server enforces (VEY-134, ADR 0047). Areas and environments held from part 1.
 * Since part 3 the server also keeps a team's members to its block scope (its systems, services, hosts, and databases)
 * and hides the sensitive data it turns off (SQL text, log bodies, and request details), so the team editor, the Teams
 * list, and a person's effective access offer and show them. A part set to false here is neither offered nor shown, so
 * nobody sets a rule that the server does not apply.
 */
export const enforced = {
  /** Whether the server keeps a team's members to its systems and blocks. */
  blocks: true,
  /** Whether the server hides the sensitive kinds a team turns off. */
  sensitiveData: true,
} as const;
