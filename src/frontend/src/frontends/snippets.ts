/** The frameworks the Connect step has a snippet for. */
export const frameworks = ["Blazor", "React", "Angular", "Other"] as const;

/** One of {@link frameworks}. */
export type Framework = (typeof frameworks)[number];

/** A framework's snippet: what to paste, what to do next, and its guide. */
export interface Snippet {
  /** The configuration to paste, holding Veyra's address and the key. */
  text: string;
  /** The one sentence on what comes after it. */
  then: string;
  /** The framework's guide in Veyra's documentation. */
  guide: string;
}

// The same guides the help menu leads to.
const docs = "https://github.com/civauva/Veyra/blob/main/docs/integrations";

/**
 * The setup a framework needs for a front end: its configuration with Veyra's one address and the key (ADR 0087).
 *
 * @param framework - The app's framework.
 * @param address - Veyra's address, the one servers send to.
 * @param key - The front end's send key.
 * @returns The snippet.
 */
export function snippetOf(framework: Framework, address: string, key: string): Snippet {
  switch (framework) {
    case "Blazor":
      return {
        text: `// wwwroot/appsettings.json\n{ "Telemetry": {\n    "Endpoint": "${address}",\n    "Key": "${key}" } }`,
        then: "Then load otel.js in index.html, two lines.",
        guide: `${docs}/blazor-webassembly.md`,
      };
    case "React":
      return {
        text: `# .env\nVITE_VEYRA_ENDPOINT=${address}\nVITE_VEYRA_KEY=${key}`,
        then: "Then call start() from otel.ts in main.tsx, before the first render.",
        guide: `${docs}/react.md`,
      };
    case "Angular":
      return {
        text: `// src/environments/environment.ts\nexport const environment = {\n  veyra: { endpoint: "${address}", key: "${key}" },\n};`,
        then: "Then call start() from otel.ts in main.ts, before bootstrapApplication.",
        guide: `${docs}/angular.md`,
      };
    case "Other":
      return {
        text: `OTLP over HTTP to ${address}\n  /v1/traces  /v1/logs  /v1/metrics\nAuthorization: Bearer ${key}`,
        then: "Any OpenTelemetry web SDK sends there; Veyra marks what it sends as from the browser.",
        guide: `${docs}/browser-apps.md`,
      };
  }
}
