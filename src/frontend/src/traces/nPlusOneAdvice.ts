import type { TraceRepeat } from "../api/types";

/** One step of the fix for an N+1, with code to start from when there is a usual way to write it. */
export interface AdviceStep {
  /** What to do, in a sentence or two. */
  text: string;
  /** Code in the service's language, with the statement's own table and column where they could be read. */
  code?: string;
}

/** How to fix an N+1 (VEY-166): why it happens, the steps, and how much time the fix could save. */
export interface NPlusOneAdvice {
  /** Why the statement ran so often, in one sentence. */
  why: string;
  /** The steps, the most likely fix first. */
  steps: AdviceStep[];
  /** The time the runs took above the slowest one, in milliseconds: about what one query instead could save. */
  savingMs: number;
}

/** The table a keyed read reads and the column it is keyed on. */
export interface StatementShape {
  /** The table, without its schema or quotes. */
  table: string;
  /** The column of the WHERE clause, without its table alias or quotes. */
  column: string;
}

// A name as SQL writes it: bare, [bracketed], "quoted", or `ticked`.
const name = '(?:[\\w$]+|\\[[^\\]]+\\]|"[^"]+"|`[^`]+`)';
const keyedRead = new RegExp(
  `\\bFROM\\s+(${name}(?:\\.${name})*)(?:\\s+(?:AS\\s+)?(?!WHERE\\b)${name})?\\s+WHERE\\s+(?:${name}\\.)?(${name})\\s*=\\s*(?:@|\\$\\d|:|\\?)`,
  "i",
);
const parameter = /@\w+|\$\d+|(?<![\w:]):\w+|\?/;

/**
 * The table and column of a statement that reads rows by one key, such as `... FROM Logistik.Deployment d WHERE
 * d.WeekId = @p0`, so the advice can name them. Null for a summary, a hidden statement, or anything else.
 *
 * @param statement - The statement as the trace names it.
 * @returns The shape, or null.
 */
export function statementShape(statement: string): StatementShape | null {
  const match = keyedRead.exec(statement);

  if (!match?.[1] || !match[2]) {
    return null;
  }

  const parts = match[1].match(new RegExp(name, "g")) ?? [match[1]];

  return { table: unquote(parts[parts.length - 1] ?? match[1]), column: unquote(match[2]) };
}

/**
 * How to fix an N+1 found in a trace (VEY-166), in the terms of the service's language and database: the usual fix
 * first, with code that names the statement's table and column where they could be read, then the other ways.
 *
 * @param repeat - The N+1, as the server found it.
 * @returns The advice.
 */
export function nPlusOneAdvice(repeat: TraceRepeat): NPlusOneAdvice {
  const shape = statementShape(repeat.statement);
  const parameterized = shape !== null || parameter.test(repeat.statement);
  const times = repeat.count.toLocaleString("en-US");
  const why = parameterized
    ? `The statement differs only in its parameters and ran ${times} times under one span: one query for each item of a loop.`
    : `The same statement ran ${times} times under one span: one query for each item of a loop, or a lazy load that reads one row at a time.`;
  const table = shape?.table ?? "Items";
  const column = shape?.column ?? "ParentId";

  return {
    why,
    steps: [...languageSteps(repeat.language, repeat.dbSystem, table, column), cacheStep],
    savingMs: Math.max(0, Math.round(repeat.totalMs - repeat.maxMs)),
  };
}

const cacheStep: AdviceStep = {
  text: "If it reads the same few rows every time, such as a lookup table, keep them in memory for the request instead.",
};

function languageSteps(language: string | null, dbSystem: string | null, table: string, column: string): AdviceStep[] {
  const postgres = dbSystem === "postgresql";

  switch (language) {
    case "dotnet":
      return [
        {
          text: "Read every item's rows in one query, before the loop, then look them up in memory.",
          code: [
            "var ids = items.Select(item => item.Id).ToList();",
            `var rows = await db.${table}`,
            `    .Where(row => ids.Contains(row.${column}))`,
            "    .ToListAsync(cancellationToken);",
            `var byKey = rows.ToLookup(row => row.${column});`,
          ].join("\n"),
        },
        {
          text: "If a navigation property reads them, load them with the parent with .Include(...), and turn lazy loading off for this read.",
        },
        {
          text:
            dbSystem === "mssql"
              ? "SQL Server takes at most 2,100 parameters in one statement: read longer lists of IDs in batches of about 1,000."
              : postgres
                ? "On PostgreSQL, EF Core sends the IDs as one array parameter, so even a long list stays one query."
                : "For very long lists of IDs, read them in batches of about 1,000.",
        },
      ];
    case "java":
      return [
        {
          text: "Fetch the related rows with their parents in one query: JOIN FETCH, or an entity graph on the repository.",
          code: [
            `@EntityGraph(attributePaths = "${camel(table)}")`,
            "List<Parent> findAllByIdIn(Collection<Long> ids);",
          ].join("\n"),
        },
        {
          text: "Or mark the association with @BatchSize(size = 100), so Hibernate reads it a hundred parents at a time.",
        },
      ];
    case "python":
      return [
        {
          text: "Load the related rows with their parents: selectinload in SQLAlchemy reads them all in one more query.",
          code: `stmt = select(Parent).options(selectinload(Parent.${snake(table)}))`,
        },
        { text: "In Django, use select_related for a foreign key and prefetch_related for a list." },
      ];
    case "nodejs":
    case "javascript":
    case "typescript":
      return [
        {
          text: "Read every item's rows in one query, before the loop, then look them up in memory.",
          code: postgres
            ? `const { rows } = await db.query("SELECT * FROM ${table} WHERE ${column} = ANY($1)", [ids]);`
            : `const rows = await db.query("SELECT * FROM ${table} WHERE ${column} IN (?)", [ids]);`,
        },
        { text: "With an ORM, load them with the parent: include in Prisma or Sequelize, relations in TypeORM." },
        { text: "In a GraphQL resolver, a DataLoader gathers the keys of one request into one query." },
      ];
    case "go":
      return [
        {
          text: "Read every item's rows in one query, before the loop, then look them up in a map.",
          code: postgres
            ? `rows, err := db.QueryContext(ctx, "SELECT * FROM ${table} WHERE ${column} = ANY($1)", pq.Array(ids))`
            : `query, args, err := sqlx.In("SELECT * FROM ${table} WHERE ${column} IN (?)", ids)`,
        },
      ];
    case "ruby":
      return [
        {
          text: "Load the association with its parents in one more query.",
          code: `Parent.includes(:${snake(table)}).where(id: ids)`,
        },
      ];
    case "php":
      return [
        {
          text: "Load the relation with its parents: eager loading in Eloquent, a fetch join in Doctrine.",
          code: `$parents = Parent::with('${camel(table)}')->get();`,
        },
      ];
    default:
      return [
        {
          text: "Read what it reads in one query, before the loop, instead of once for each item, then look the rows up in memory.",
          code: `SELECT ... FROM ${table} WHERE ${postgres ? `${column} = ANY($1)` : `${column} IN (@id1, @id2, ...)`}`,
        },
        { text: "If an ORM loads it one row at a time, have it load the related rows with their parents." },
      ];
  }
}

function unquote(value: string): string {
  return value.replace(/^[[`"]|[\]`"]$/g, "");
}

function camel(value: string): string {
  return value.charAt(0).toLowerCase() + value.slice(1);
}

function snake(value: string): string {
  return value.replace(/([a-z0-9])([A-Z])/g, "$1_$2").toLowerCase();
}
