using System.Diagnostics;
using System.Globalization;
using OpenTelemetry.Proto.Collector.Logs.V1;
using OpenTelemetry.Proto.Common.V1;
using OpenTelemetry.Proto.Logs.V1;
using Veyra.Core.Alerts;
using Veyra.Core.Telemetry;
using Veyra.Ingestion.Otlp;
using static Veyra.Ingestion.Tests.Otlp.OtlpRequests;

namespace Veyra.Ingestion.Tests.Otlp;

public class OtlpLogMapperTests
{
    private static readonly DateTimeOffset _receivedAt = Noon.AddSeconds(1);

    [Fact]
    public void Map_TypicalRecord_KeepsMessageSeverityServiceAndEnvironment()
    {
        var request = Single("payments", "production", Record("Payment declined", SeverityNumber.Error));

        var record = Assert.Single(OtlpLogMapper.Map(request, _receivedAt));

        Assert.Equal("Payment declined", record.Body);
        Assert.Equal(LogSeverity.Error, record.Severity);
        Assert.Equal("Error", record.SeverityText);
        Assert.Equal("payments", record.ServiceName);
        Assert.Equal("production", record.Environment);
        Assert.Equal(Noon, record.Timestamp);
        Assert.Equal(Noon.AddMilliseconds(5), record.ObservedTimestamp);
        Assert.Equal("payments", record.ResourceAttributes["service.name"]);
        Assert.Equal("Payments.Api", record.Attributes["otel.scope.name"]);
    }

    [Fact]
    public void Map_MapWithTheSameKeyTwice_KeepsTheLastAndNeverThrows()
    {
        var body = new AnyValue { KvlistValue = new KeyValueList() };
        body.KvlistValue.Values.Add(new KeyValue { Key = "a", Value = new AnyValue { StringValue = "first" } });
        body.KvlistValue.Values.Add(new KeyValue { Key = "a", Value = new AnyValue { StringValue = "last" } });
        var record = Record("x");
        record.Body = body;

        var mapped = Assert.Single(OtlpLogMapper.Map(Single("payments", null, record), _receivedAt));

        Assert.Equal("""{"a":"last"}""", mapped.Body);
    }

    [Fact]
    public void Map_MessageTemplate_BecomesTheEventTypeAndLeavesTheAttributes()
    {
        // Microsoft.Extensions.Logging sends its template as {OriginalFormat} (ADR 0060, section 6).
        var line = Record("Order 7 paid in 120 ms");
        line.Attributes.Add(Attribute("{OriginalFormat}", "Order {OrderId} paid in {Elapsed} ms"));
        line.Attributes.Add(Attribute("OrderId", "7"));
        var plain = Record("Started");

        var records = OtlpLogMapper.Map(Single("orders", null, line, plain), _receivedAt);

        Assert.Equal(LogTemplate.Of("Order {OrderId} paid in {Elapsed} ms"), records[0].Template);
        Assert.False(records[0].Attributes.ContainsKey("{OriginalFormat}"));
        Assert.Equal("7", records[0].Attributes["OrderId"]);
        Assert.Null(records[1].Template);
    }

    [Fact]
    public void Map_MessageTemplates_CostUnderAMicrosecondALine()
    {
        // ADR 0060 section 9: rules and template hashing together cost at most 5% of the ingestion ceiling. Both sides
        // are warmed up, then measured in turns, and the best round of each is compared, so the JIT and a busy
        // machine slow both sides alike.
        var templated = Lines(withTemplate: true);
        var plain = Lines(withTemplate: false);
        var bestTemplated = double.MaxValue;
        var bestPlain = double.MaxValue;

        OtlpLogMapper.Map(templated, _receivedAt);
        OtlpLogMapper.Map(plain, _receivedAt);

        for (var round = 0; round < 15; round++)
        {
            bestTemplated = Math.Min(bestTemplated, Microseconds(templated));
            bestPlain = Math.Min(bestPlain, Microseconds(plain));
        }

        var extra = bestTemplated - bestPlain;

        Assert.True(extra < 1.0, $"A template cost {extra:F2} µs a line.");
    }

    [Fact]
    public void Map_ScopeAttributes_AreKeptWithTheRecordsOwnWinning()
    {
        // A Collector's own logs name the failing component only in scope attributes (ADR 0019).
        var request = Single("otelcol-contrib", null, Record("Error scraping metrics"));
        var scope = request.ResourceLogs[0].ScopeLogs[0].Scope;
        scope.Attributes.Add(Attribute("otelcol.component.id", "sqlserver/a1"));
        scope.Attributes.Add(Attribute("otelcol.component.kind", "receiver"));
        request.ResourceLogs[0].ScopeLogs[0].LogRecords[0].Attributes.Add(Attribute("otelcol.component.kind", "own"));

        var record = Assert.Single(OtlpLogMapper.Map(request, _receivedAt));

        Assert.Equal("sqlserver/a1", record.Attributes["otelcol.component.id"]);
        Assert.Equal("own", record.Attributes["otelcol.component.kind"]);
    }

    [Fact]
    public void Map_OlderEnvironmentAttribute_IsUsedWhenTheNewOneIsMissing()
    {
        var request = Single("payments", null, Record("x"));
        request.ResourceLogs[0].Resource.Attributes.Add(Attribute("deployment.environment", "staging"));

        Assert.Equal("staging", Assert.Single(OtlpLogMapper.Map(request, _receivedAt)).Environment);
    }

    [Fact]
    public void Map_NoServiceName_UsesUnknownService()
    {
        var request = Single("ignored", null, Record("x"));
        request.ResourceLogs[0].Resource.Attributes.Clear();

        // The OpenTelemetry specification names services without a name "unknown_service".
        Assert.Equal("unknown_service", Assert.Single(OtlpLogMapper.Map(request, _receivedAt)).ServiceName);
    }

    [Fact]
    public void Map_SqlServerEvent_IsFiledUnderTheDatabaseServerWithItsEventName()
    {
        var sample = Record("");
        sample.EventName = "db.server.query_sample";
        var request = Single("ignored", "production", sample);
        var resource = request.ResourceLogs[0].Resource.Attributes;
        resource.Clear();
        resource.Add(Attribute("db.system.name", "microsoft.sql_server"));
        resource.Add(Attribute("server.address", "sql-prod-01"));
        resource.Add(Attribute("deployment.environment.name", "production"));
        resource.Add(Attribute("host.name", "db-host-01"));

        var record = Assert.Single(OtlpLogMapper.Map(request, _receivedAt));

        Assert.Equal(AlertBlockKind.Database, record.BlockKind);
        Assert.Equal("microsoft.sql_server sql-prod-01", record.ServiceName);
        Assert.Equal("db-host-01", record.HostName);
        Assert.Equal("db.server.query_sample", record.Attributes["event.name"]);
    }

    [Fact]
    public void Map_ServiceRecord_IsAServiceBlockWithItsHost()
    {
        var request = Single("payments", "production", Record("x"));
        request.ResourceLogs[0].Resource.Attributes.Add(Attribute("host.name", "web-01"));

        var record = Assert.Single(OtlpLogMapper.Map(request, _receivedAt));

        Assert.Equal((AlertBlockKind.Service, "payments", "web-01"), (record.BlockKind, record.ServiceName, record.HostName));
        Assert.False(record.Attributes.ContainsKey("event.name"));
    }

    [Fact]
    public void Map_MissingTimestamps_FallBackToObservedThenReceivedTime()
    {
        var onlyObserved = Record("observed only");
        onlyObserved.TimeUnixNano = 0;
        var neither = Record("neither");
        neither.TimeUnixNano = 0;
        neither.ObservedTimeUnixNano = 0;

        var records = OtlpLogMapper.Map(Single("payments", null, onlyObserved, neither), _receivedAt);

        Assert.Equal(Noon.AddMilliseconds(5), records[0].Timestamp);
        Assert.Equal(_receivedAt, records[1].Timestamp);
        Assert.Equal(_receivedAt, records[1].ObservedTimestamp);
    }

    [Fact]
    public void Map_TraceAndSpanIds_BecomeLowerCaseHex()
    {
        var record = Record("traced");
        record.TraceId = Bytes("4BF92F3577B34DA6A3CE929D0E0E4736");
        record.SpanId = Bytes("00F067AA0BA902B7");

        var mapped = Assert.Single(OtlpLogMapper.Map(Single("payments", null, record), _receivedAt));

        Assert.Equal("4bf92f3577b34da6a3ce929d0e0e4736", mapped.TraceId);
        Assert.Equal("00f067aa0ba902b7", mapped.SpanId);
    }

    [Fact]
    public void Map_AllZeroTraceId_IsTreatedAsNoTrace()
    {
        var record = Record("not traced");
        record.TraceId = Bytes("00000000000000000000000000000000");

        Assert.Null(Assert.Single(OtlpLogMapper.Map(Single("payments", null, record), _receivedAt)).TraceId);
    }

    [Fact]
    public void Map_NonStringValues_AreStoredAsText()
    {
        var record = Record("x");
        record.Attributes.Add(new KeyValue { Key = "retry", Value = new AnyValue { IntValue = 3 } });
        record.Attributes.Add(new KeyValue { Key = "ok", Value = new AnyValue { BoolValue = true } });
        record.Attributes.Add(new KeyValue { Key = "ratio", Value = new AnyValue { DoubleValue = 0.25 } });
        var list = new ArrayValue();
        list.Values.Add(new AnyValue { StringValue = "a" });
        list.Values.Add(new AnyValue { IntValue = 1 });
        record.Body = new AnyValue { ArrayValue = list };

        var mapped = Assert.Single(OtlpLogMapper.Map(Single("payments", null, record), _receivedAt));

        Assert.Equal("3", mapped.Attributes["retry"]);
        Assert.Equal("true", mapped.Attributes["ok"]);
        Assert.Equal("0.25", mapped.Attributes["ratio"]);
        Assert.Equal("[\"a\",1]", mapped.Body);
    }

    private static ExportLogsServiceRequest Lines(bool withTemplate)
    {
        var records = Enumerable.Range(0, 2_000).Select(index =>
        {
            var line = Record($"Order {index} paid in 120 ms");
            line.Attributes.Add(Attribute("OrderId", index.ToString(CultureInfo.InvariantCulture)));

            if (withTemplate)
            {
                line.Attributes.Add(Attribute("{OriginalFormat}", "Order {OrderId} paid in {Elapsed} ms"));
            }

            return line;
        });

        return Single("orders", "production", [.. records]);
    }

    private static double Microseconds(ExportLogsServiceRequest request)
    {
        var started = Stopwatch.GetTimestamp();
        OtlpLogMapper.Map(request, _receivedAt);

        var lines = request.ResourceLogs[0].ScopeLogs[0].LogRecords.Count;

        return Stopwatch.GetElapsedTime(started).TotalMicroseconds / lines;
    }
}
