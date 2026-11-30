using System.Globalization;
using System.Xml;
using System.Xml.Linq;

namespace Veyra.Query.Queries.Advice;

/// <summary>
/// Reads from a SQL Server execution plan (showplan XML) what the tuning advisor's rules need (ADR 0044): lookups,
/// scans of large tables for few rows, conditions that cannot seek, scalar functions, costly sorts, columns without
/// statistics, missing indexes, an optimizer timeout, and a memory grant warning. Pure; tested without a database.
/// </summary>
/// <remarks>
/// A cached plan has estimates, not actual row counts, so every fact rests on SQL Server's estimates. Nothing is
/// guessed beyond the plan's own elements and attributes.
/// </remarks>
internal static class PlanFactsReader
{
    /// <summary>The fewest rows a table has for a scan of it to be worth an index.</summary>
    public const double LargeTable = 10_000;

    /// <summary>The largest share of a large table's rows a scan keeps for an index to be worth it.</summary>
    public const double FewRows = 0.1;

    /// <summary>The share of the plan's cost from which a sort is worth an index.</summary>
    public const double CostlySort = 0.25;

    private static readonly XNamespace _plan = "http://schemas.microsoft.com/sqlserver/2004/07/showplan";

    private static readonly string[] _scans = ["Table Scan", "Clustered Index Scan", "Index Scan"];

    private static readonly string[] _lookups = ["Key Lookup", "RID Lookup"];

    // Functions that, around a column, keep SQL Server from seeking that column's index.
    private static readonly HashSet<string> _wrapping = new(
        [
            "isnull", "coalesce", "upper", "lower", "ltrim", "rtrim", "trim", "substring", "left", "right", "replace",
            "len", "datalength", "datepart", "datename", "year", "month", "day", "dateadd", "datediff", "abs", "floor",
            "ceiling", "round", "cast", "convert",
        ],
        StringComparer.OrdinalIgnoreCase);

    /// <summary>Reads a plan.</summary>
    /// <param name="xml">The plan's XML.</param>
    /// <returns>Its facts; <see cref="PlanFacts.None"/> for a plan that is empty or not XML.</returns>
    public static PlanFacts Read(string? xml)
    {
        if (string.IsNullOrWhiteSpace(xml))
        {
            return PlanFacts.None;
        }

        XDocument document;

        try
        {
            document = XDocument.Parse(xml, LoadOptions.None);
        }
        catch (XmlException)
        {
            return PlanFacts.None;
        }

        var operators = document.Descendants(_plan + "RelOp").ToList();
        var top = operators.FirstOrDefault();
        var total = top is null ? 0 : Number(top, "EstimatedTotalSubtreeCost");

        return new PlanFacts(
            operators.Where(op => _lookups.Contains(Op(op))).Select(Lookup).OfType<PlanLookup>().ToList(),
            operators.Where(op => _scans.Contains(Op(op))).Select(Scan).OfType<PlanScan>().ToList(),
            operators.Where(op => _scans.Contains(Op(op)) || Op(op).EndsWith("Seek", StringComparison.Ordinal))
                .SelectMany(Unseekable)
                .DistinctBy(one => (one.Table, one.Column, one.Function))
                .ToList(),
            document.Descendants(_plan + "UserDefinedFunction")
                .Select(function => Plain((string?)function.Attribute("FunctionName") ?? ""))
                .Select(name => string.Join('.', name.Split('.').TakeLast(2)))
                .Where(name => name.Length > 0)
                .Distinct(StringComparer.OrdinalIgnoreCase)
                .ToList(),
            operators.Where(op => Op(op) is "Sort" or "Top N Sort")
                .Select(op => Sort(op, total))
                .OfType<PlanSort>()
                .ToList(),
            document.Descendants(_plan + "ColumnsWithNoStatistics")
                .SelectMany(warning => warning.Elements(_plan + "ColumnReference"))
                .Select(Column)
                .OfType<PlanColumn>()
                .Distinct()
                .ToList(),
            document.Descendants(_plan + "MissingIndexGroup").Select(Missing).OfType<PlanMissingIndex>().ToList(),
            document.Descendants(_plan + "StmtSimple")
                .Any(statement => (string?)statement.Attribute("StatementOptmEarlyAbortReason") == "TimeOut"),
            document.Descendants(_plan + "MemoryGrantWarning").Any());
    }

    private static PlanLookup? Lookup(XElement op)
    {
        if (TableOf(op) is not { } table)
        {
            return null;
        }

        var columns = (op.Element(_plan + "OutputList")?.Elements(_plan + "ColumnReference") ?? [])
            .Select(column => Plain((string?)column.Attribute("Column") ?? ""))
            .Where(column => column.Length > 0)
            .Distinct(StringComparer.OrdinalIgnoreCase)
            .ToList();

        if (columns.Count == 0)
        {
            return null;
        }

        // The index sought before the lookup sits beside it under the same nested loops, on the same table.
        var loop = op.Ancestors(_plan + "RelOp").FirstOrDefault();
        var sought = loop?.Descendants(_plan + "RelOp")
            .Where(other => other != op && Op(other).EndsWith("Seek", StringComparison.Ordinal))
            .Select(other => other.Elements().Elements(_plan + "Object").FirstOrDefault())
            .FirstOrDefault(target => target is not null && TableOf(target) == table);
        var index = sought is null ? null : Plain((string?)sought.Attribute("Index") ?? "");
        var rows = Number(op, "EstimateExecutions") is > 0 and var executions
            ? executions * Math.Max(1, Number(op, "EstimateRows"))
            : Number(op, "EstimateRows");

        return new PlanLookup(table, string.IsNullOrEmpty(index) ? null : index, columns, rows);
    }

    private static PlanScan? Scan(XElement op)
    {
        var rows = Number(op, "TableCardinality");
        var kept = Number(op, "EstimateRows");
        var predicate = op.Elements().Elements(_plan + "Predicate").FirstOrDefault();

        if (predicate is null || rows < LargeTable || kept > rows * FewRows || TableOf(op) is not { } table)
        {
            return null;
        }

        var columns = predicate.Descendants(_plan + "ColumnReference")
            .Where(column => SameTable(column, table))
            .Select(column => Plain((string?)column.Attribute("Column") ?? ""))
            .Where(column => column.Length > 0)
            .Distinct(StringComparer.OrdinalIgnoreCase)
            .ToList();

        return columns.Count == 0 ? null : new PlanScan(table, rows, kept, columns, ScalarString(predicate));
    }

    private static IEnumerable<PlanUnseekable> Unseekable(XElement op)
    {
        if (TableOf(op) is not { } table)
        {
            yield break;
        }

        var conditions = op.Elements().Elements()
            .Where(element => element.Name == _plan + "Predicate" || element.Name == _plan + "SeekPredicates");

        foreach (var condition in conditions)
        {
            var expression = ScalarString(condition);

            foreach (var function in condition.Descendants(_plan + "Intrinsic"))
            {
                var name = (string?)function.Attribute("FunctionName") ?? "";
                var column = DirectColumn(function, table);

                if (column is null)
                {
                    continue;
                }

                if (_wrapping.Contains(name))
                {
                    yield return new PlanUnseekable(table, column, expression, name.ToLowerInvariant());
                }
                else if (name.Equals("like", StringComparison.OrdinalIgnoreCase) && LeadingWildcard(function))
                {
                    yield return new PlanUnseekable(table, column, expression, "like");
                }
            }

            // An explicit CAST or CONVERT; the implicit ones are the plan's own warning.
            foreach (var convert in condition.Descendants(_plan + "Convert")
                .Where(convert => (string?)convert.Attribute("Implicit") is "0" or "false"))
            {
                if (DirectColumn(convert, table) is { } column)
                {
                    yield return new PlanUnseekable(table, column, expression, "convert");
                }
            }
        }
    }

    private static PlanSort? Sort(XElement op, double total)
    {
        var children = op.Elements().Elements(_plan + "RelOp");
        var own = Number(op, "EstimatedTotalSubtreeCost")
            - children.Sum(child => Number(child, "EstimatedTotalSubtreeCost"));
        var share = total > 0 ? Math.Max(0, own) / total : 0;

        if (share < CostlySort)
        {
            return null;
        }

        var columns = op.Descendants(_plan + "OrderByColumn")
            .Where(column => column.Ancestors(_plan + "RelOp").First() == op)
            .Select(column => column.Element(_plan + "ColumnReference"))
            .OfType<XElement>()
            .ToList();
        var first = columns.Select(Column).OfType<PlanColumn>().FirstOrDefault();

        return new PlanSort(
            share,
            first?.Table,
            columns.Select(column => Plain((string?)column.Attribute("Column") ?? ""))
                .Where(name => name.Length > 0)
                .ToList());
    }

    private static PlanMissingIndex? Missing(XElement group)
    {
        var index = group.Element(_plan + "MissingIndex");

        if (index is null || TableOf(index) is not { } table)
        {
            return null;
        }

        List<string> Columns(string usage) => index.Elements(_plan + "ColumnGroup")
            .Where(columns => (string?)columns.Attribute("Usage") == usage)
            .SelectMany(columns => columns.Elements(_plan + "Column"))
            .Select(column => Plain((string?)column.Attribute("Name") ?? ""))
            .Where(name => name.Length > 0)
            .ToList();

        var keys = Columns("EQUALITY").Concat(Columns("INEQUALITY")).ToList();

        return keys.Count == 0 ? null : new PlanMissingIndex(table, keys, Columns("INCLUDE"), Number(group, "Impact"));
    }

    // The column a function or conversion is applied to directly, when it belongs to the operator's table.
    private static string? DirectColumn(XElement function, PlanTable table) =>
        function.Elements(_plan + "ScalarOperator")
            .Select(argument => argument.Element(_plan + "Identifier")?.Element(_plan + "ColumnReference"))
            .Concat([function.Element(_plan + "ScalarOperator")?.Element(_plan + "Identifier")?.Element(_plan + "ColumnReference")])
            .OfType<XElement>()
            .Where(column => SameTable(column, table))
            .Select(column => Plain((string?)column.Attribute("Column") ?? ""))
            .FirstOrDefault(column => column.Length > 0);

    private static bool LeadingWildcard(XElement like) =>
        like.Descendants(_plan + "Const")
            .Select(constant => (string?)constant.Attribute("ConstValue") ?? "")
            .Any(value => value.StartsWith("N'%", StringComparison.Ordinal)
                || value.StartsWith("'%", StringComparison.Ordinal)
                || value.StartsWith("N'_", StringComparison.Ordinal)
                || value.StartsWith("'_", StringComparison.Ordinal));

    private static PlanTable? TableOf(XElement element)
    {
        var target = element.Name == _plan + "Object" || element.Name == _plan + "MissingIndex"
            ? element
            : element.Elements().Elements(_plan + "Object").FirstOrDefault();

        if (target is null)
        {
            return null;
        }

        var name = Plain((string?)target.Attribute("Table") ?? "");

        return name.Length == 0
            ? null
            : new PlanTable(
                Plain((string?)target.Attribute("Database") ?? ""),
                Plain((string?)target.Attribute("Schema") ?? "dbo") is { Length: > 0 } schema ? schema : "dbo",
                name);
    }

    private static PlanColumn? Column(XElement reference)
    {
        var table = Plain((string?)reference.Attribute("Table") ?? "");
        var column = Plain((string?)reference.Attribute("Column") ?? "");

        return table.Length == 0 || column.Length == 0
            ? null
            : new PlanColumn(
                new PlanTable(
                    Plain((string?)reference.Attribute("Database") ?? ""),
                    Plain((string?)reference.Attribute("Schema") ?? "dbo") is { Length: > 0 } schema ? schema : "dbo",
                    table),
                column);
    }

    private static bool SameTable(XElement column, PlanTable table) =>
        string.Equals(Plain((string?)column.Attribute("Table") ?? ""), table.Name, StringComparison.OrdinalIgnoreCase);

    private static string ScalarString(XElement condition) =>
        (string?)condition.Descendants(_plan + "ScalarOperator").FirstOrDefault()?.Attribute("ScalarString") ?? "";

    private static string Op(XElement op) => (string?)op.Attribute("PhysicalOp") ?? "";

    private static string Plain(string name) =>
        name.Replace("[", "", StringComparison.Ordinal).Replace("]", "", StringComparison.Ordinal);

    private static double Number(XElement element, string attribute) =>
        double.TryParse(
            (string?)element.Attribute(attribute),
            NumberStyles.Float,
            CultureInfo.InvariantCulture,
            out var value)
            ? value
            : 0;
}
