import type { Setting, SettingsHistory, SettingsListing, SettingsListingChoices, SettingsPage } from "../api/types";

/** A setting with sensible fields; tests override what they need. */
export function setting(
  fields: Partial<Setting> & Pick<Setting, "key" | "section" | "group" | "label" | "kind">,
): Setting {
  return {
    help: `What ${fields.label.toLowerCase()} does.`,
    unit: null,
    minimum: null,
    maximum: null,
    choices: [],
    effect: "None",
    optional: false,
    advanced: false,
    environmentVariable: null,
    value: null,
    isSet: true,
    default: null,
    defaultSource: { kind: "code", name: null },
    saved: false,
    savedBy: null,
    savedAt: null,
    ...fields,
  };
}

/** A Settings page shaped like the API's answer, with a setting of every kind. */
export const settingsPage: SettingsPage = {
  version: 7,
  // The server counts the rules (VEY-68).
  rules: 1,
  rulesOn: 1,
  settings: [
    setting({
      key: "Veyra:Storage:LogRetentionDays",
      section: "Data",
      group: "Logs",
      label: "Keep",
      kind: "WholeNumber",
      unit: "days",
      minimum: 1,
      maximum: 3650,
      effect: "DeletesData",
      environmentVariable: "VEYRA_LOG_RETENTION_DAYS",
      value: "14",
      default: "14",
      defaultSource: { kind: "environment", name: "VEYRA_LOG_RETENTION_DAYS" },
    }),
    setting({
      key: "Veyra:Storage:MaxLogStorageGigabytes",
      section: "Data",
      group: "Logs",
      label: "Size budget",
      kind: "Number",
      unit: "GB",
      minimum: 0.1,
      optional: true,
      effect: "DeletesData",
      isSet: false,
    }),
    setting({
      key: "Veyra:Alerting:ErrorRate:Enabled",
      section: "Rules",
      group: "Error rate",
      label: "On",
      kind: "Switch",
      value: "true",
      default: "true",
    }),
    setting({
      key: "Veyra:Alerting:ErrorRate:WarningRatio",
      section: "Rules",
      group: "Error rate",
      label: "Warning from",
      kind: "Ratio",
      unit: "%",
      minimum: 0,
      maximum: 100,
      value: "0.01",
      default: "0.01",
    }),
    setting({
      key: "Veyra:Alerting:ErrorRate:CriticalRatio",
      section: "Rules",
      group: "Error rate",
      label: "Critical from",
      kind: "Ratio",
      unit: "%",
      minimum: 0,
      maximum: 100,
      value: "0.05",
      default: "0.05",
    }),
    setting({
      key: "Veyra:Alerting:Latency:CriticalSeconds",
      section: "Rules",
      group: "Latency",
      label: "Critical from",
      kind: "Number",
      unit: "s",
      minimum: 0,
      value: "2",
      default: "3",
      saved: true,
      savedBy: "Lena Adler",
      savedAt: "2026-11-13T09:42:00Z",
    }),
    setting({
      key: "Veyra:Alerting:EvaluationInterval",
      section: "Rules",
      group: "Checking",
      label: "Check the rules every",
      kind: "Duration",
      advanced: true,
      unit: "s",
      minimum: 1,
      value: "00:00:30",
      default: "00:00:30",
    }),
    setting({
      key: "Veyra:Alerting:Notifications:Smtp:Host",
      section: "Email",
      group: "Email server",
      label: "Server",
      kind: "Text",
      optional: true,
      environmentVariable: "VEYRA_SMTP_HOST",
      value: "smtp.example.com",
      default: "smtp.example.com",
      defaultSource: { kind: "environment", name: "VEYRA_SMTP_HOST" },
    }),
    setting({
      key: "Veyra:Alerting:Notifications:Smtp:Security",
      section: "Email",
      group: "Email server",
      label: "Security",
      kind: "Choice",
      choices: ["Auto", "StartTls", "SslOnConnect", "None"],
      value: "Auto",
      default: "Auto",
    }),
    setting({
      key: "Veyra:Alerting:Notifications:Smtp:Password",
      section: "Email",
      group: "Email server",
      label: "Password",
      kind: "Secret",
      optional: true,
      isSet: true,
    }),
    setting({
      key: "Veyra:Access:DefaultLook",
      section: "Appearance",
      group: "Look",
      label: "Default look",
      kind: "Choice",
      choices: ["forecast", "console"],
      value: "forecast",
      default: "forecast",
    }),
    setting({
      key: "Veyra:Access:PeopleChooseLook",
      section: "Appearance",
      group: "Look",
      label: "Let people choose their look",
      kind: "Switch",
      value: "true",
      default: "true",
    }),
    setting({
      key: "Veyra:Access:LockoutThreshold",
      section: "Security",
      group: "Lockout",
      label: "Lock an account after",
      kind: "WholeNumber",
      unit: "wrong passwords",
      minimum: 1,
      effect: "MayLockOut",
      value: "5",
      default: "5",
    }),
    setting({
      key: "Veyra:Ingestion:MaxQueueLength",
      section: "Ingestion",
      group: "Queues",
      label: "Log records waiting",
      kind: "WholeNumber",
      advanced: true,
      unit: "log records",
      minimum: 1,
      value: "10000",
      default: "10000",
    }),
    setting({
      key: "Veyra:Query:MaxPageSize",
      section: "Advanced",
      group: "Paging",
      label: "Rows per request at most",
      kind: "WholeNumber",
      advanced: true,
      unit: "rows",
      minimum: 1,
      value: "1000",
      default: "1000",
      defaultSource: { kind: "file", name: "appsettings.json" },
    }),
  ],
  system: [
    { label: "Database", value: "veyra on postgres:5432", source: "deploy/.env (POSTGRES_PASSWORD)" },
    { label: "Environment", value: "Production", source: "ASPNETCORE_ENVIRONMENT" },
  ],
};

/**
 * A history page with a SQL Server whose port and password changed, an agent added, a change, a hidden secret change,
 * and an import.
 */
export const settingsHistory: SettingsHistory = {
  changes: [
    {
      id: 14,
      key: "sql-prod-01",
      label: "sql-prod-01",
      group: "SQL Server",
      section: "Databases",
      oldValue: null,
      newValue: null,
      secret: false,
      kind: "Changed",
      changedBy: "u1",
      changedByName: "Lena Adler",
      changedAt: "2026-11-13T10:05:00Z",
      origin: null,
      canRevert: false,
      subject: "SqlServer",
      fields: ["port", "password"],
    },
    {
      id: 13,
      key: "Company network",
      label: "Company network",
      group: "Agent",
      section: "Agents",
      oldValue: null,
      newValue: null,
      secret: false,
      kind: "Added",
      changedBy: "u2",
      changedByName: "Tom Okafor",
      changedAt: "2026-11-13T10:01:00Z",
      origin: null,
      canRevert: false,
      subject: "Agent",
      fields: [],
    },
    {
      id: 12,
      key: "Veyra:Alerting:Latency:CriticalSeconds",
      label: "Critical from",
      group: "Latency",
      section: "Rules",
      oldValue: "3",
      newValue: "2",
      secret: false,
      kind: "Changed",
      changedBy: "u1",
      changedByName: "Lena Adler",
      changedAt: "2026-11-13T09:42:00Z",
      origin: null,
      canRevert: true,
    },
    {
      id: 11,
      key: "Veyra:Alerting:Notifications:Smtp:Password",
      label: "Password",
      group: "Email server",
      section: "Email",
      oldValue: null,
      newValue: null,
      secret: true,
      kind: "Changed",
      changedBy: "u2",
      changedByName: "Tom Okafor",
      changedAt: "2026-11-12T16:04:00Z",
      origin: null,
      canRevert: false,
    },
    {
      id: 10,
      key: "Veyra:Query:MaxPageSize",
      label: "Rows per request at most",
      group: "Paging",
      section: "Advanced",
      oldValue: null,
      newValue: "500",
      secret: false,
      kind: "Imported",
      changedBy: "u1",
      changedByName: "Lena Adler",
      changedAt: "2026-11-02T11:00:00Z",
      origin: "veyra-settings-staging.json",
      canRevert: true,
    },
  ],
  next: null,
};

/** The cards of the rules in {@link settingsPage}, by rule, as the server tags each setting with its rule (VEY-235). */
const ruleCards: Record<string, string> = { "error-rate": "Error rate", "latency-p95": "Latency" };

/**
 * What the server lists for these choices, by the server's own rule (VEY-67), so the screen tests answer as it does: a
 * search looks through every setting in either view; a section shows its basics in the Simple view unless it has none;
 * a rule shows just its card.
 *
 * @param page - Every setting.
 * @param choices - The search, the section, and the view asked for.
 * @returns The listing.
 */
export function listingOf(page: SettingsPage, choices: SettingsListingChoices): SettingsListing {
  const words = choices.search.toLowerCase().split(/\s+/).filter(Boolean);
  const advanced = choices.view === "advanced";
  const inSection = page.settings.filter((setting) => setting.section === choices.section);
  const basics = inSection.filter((setting) => !setting.advanced);
  const card = choices.rule ? ruleCards[choices.rule] : undefined;
  const shown = choices.rule
    ? page.settings.filter((setting) => setting.section === "Rules" && setting.group === card)
    : words.length > 0
      ? page.settings.filter((setting) => {
          const haystack = `${setting.label} ${setting.group} ${setting.help} ${setting.key}`.toLowerCase();

          return words.every((word) => haystack.includes(word));
        })
      : advanced || basics.length === 0
        ? inSection
        : basics;
  const withSettings = [
    ...new Set(page.settings.filter((setting) => advanced || !setting.advanced).map((setting) => setting.section)),
  ];

  return {
    keys: shown.map((setting) => setting.key),
    sections: [
      ...withSettings,
      "Logs",
      "Databases",
      "Agents",
      "AiAccess",
      "Code",
      "Browser",
      ...(advanced ? ["System"] : []),
    ],
  };
}
