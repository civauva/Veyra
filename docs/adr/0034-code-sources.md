# 0034. Code sources: the code around a stack frame, and how often it failed there

Date: 2026-11-30
Status: Accepted

## Context

A record's stack trace names the file and line where an exception passed, for example
`D:\Build\src\Shop.API\Controllers\SettingsController.cs:line 161`. Since VEY-117 the inspector shows the trace as
frames, with the service's own frames standing out. Two questions follow every such frame, and Veyra answers neither:

- **What is the code there?** Today a person copies the path, finds the repository, opens the file, and scrolls to the
  line. The path in the trace is the build machine's, not the repository's.
- **How often did it fail there?** The query language (ADR 0024) matches words of the message and whole attribute
  values. The stack trace is one long attribute, `exception.stacktrace`, so no query finds the records that passed one
  line of code.

Error trackers answer both by linking a service to its repository. Veyra is self-hosted, the repositories may be on
GitHub, GitLab, Azure DevOps, or Bitbucket, in the cloud or on a company's own server, and most are private.

## Decision

Admins link a service to its repository on Settings, a **code source**. The inspector then shows the code around a
frame, read by the server, and how often the service failed at that frame in the time range.

### Code sources

- A code source names a **service** and its **repository**: the provider (GitHub, GitLab, Azure DevOps, or Bitbucket),
  the server's address for one that runs on a company's own server, the repository, the **branch**, and the **path
  prefix**: the build machine's folder that the traces put in front of the repository's paths, such as `D:\Build\`.
- A **read-only access token** is stored encrypted with ASP.NET Data Protection, as webhook addresses are (ADR 0009).
  The API accepts it and never returns it. A public repository needs none.
- The Query module owns code sources: a table in its schema, and the API under `/api/v1/code-sources`. Every signed-in
  person reads them, without the token; Admins add, change, and remove them.
- Settings lists them in a **Code sources** section. A wrong token, prefix, or folder shows where the code would be,
  in the provider's words, such as "GitHub has no file src/Settings.cs at main".

### The code around a frame

- `GET /api/v1/code` takes the service, the frame's file and line, and, for a trace without folders (Java), its
  method. The server finds the service's code source, turns the file into a path in the repository, reads the file
  from the provider's API, and returns the lines around the frame: seven before and seven after.
- **Which revision**: the commit the record's resource names in `vcs.ref.head.revision`, the OpenTelemetry convention,
  when it does; otherwise the code source's branch. The answer says which, and the inspector says that the lines on a
  branch may differ from the build that wrote the record.
- **The path comes from telemetry**, which anyone with an ingestion key can write. The server only ever joins it to the
  configured repository, strips the prefix, refuses a path that climbs with `..`, and escapes it in the provider's
  address. It reads only from the provider's address the Admin set.
- Files are kept in memory for ten minutes, per source, revision, and path, up to 1 MB each and 32 MB in all, so
  stepping through records of one failure reads each file once. A read waits at most five seconds.
- Seeing the code needs only Viewer: whoever sees the logs sees the lines they point at. Settings says so next to the
  token.

### How often it failed there

- The query language gains one term, **`stack:"…"`**: records whose stack trace contains the phrase, ignoring case. It
  matches `exception.stacktrace`. Like words and attributes, it counts raw records (ADR 0015).
- The inspector counts `service:<service> stack:"<file>:<line>"` over the time range through the logs summary, with its
  first and last record, and links to the Logs screen with that query. The phrase is the file's name and line as the
  trace writes them, such as `SettingsController.cs:line 161` in .NET or `OrderService.java:42` in Java.

## Alternatives considered

- **Links to the repository's web page only.** Simple, and needs no token, but it sends the person away from the
  record and still needs the path mapped. Asked which they wanted, people chose the code shown in place and the count.
- **Fetch the code in the browser.** The token would have to reach every browser, and the providers do not allow
  cross-origin reads of private files with a token in any case.
- **Mirror the repository on the Veyra server.** Fast and offline, but it needs git, disk, and a way to keep the clone
  current, for every service. Reading the one file a frame names, when it is asked for, is enough.
- **Count with a new endpoint of its own.** The query language already counts, budgets, and pages raw records; a term
  gives the count, the first and last record, and the link to the records for free, and people can type it.
- **Match the whole frame line.** It holds the build machine's path and the method's arguments, so it is long, and a
  rebuild in another folder no longer matches. The file's name and line are short and say the same.

## Consequences

- A service whose traces carry file paths (.NET with symbols, Node.js, Python) shows its code once an Admin adds its
  code source. Java traces name only the file, so its path comes from the method's package and the prefix.
- The lines on a branch can be newer than the build that failed. A service that sends `vcs.ref.head.revision` always
  gets the lines it ran.
- Veyra makes outbound requests to the providers that Admins configure. An installation without outbound access
  cannot show code; it still counts.
- A token that can read a repository is stored in Veyra's database, encrypted with the keys in the `veyra-keys`
  volume. Admins should give it read access to that repository only.
