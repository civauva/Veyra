using Veyra.Query.Topology;

namespace Veyra.Query.Tests.Topology;

/// <summary>How a call's target names a machine or a service, as the map and an incident's cause both join it.</summary>
public sealed class HostNamesTests
{
    [Theory]
    [InlineData("sql-01", "SQL-01", true)]
    [InlineData("sql-01.corp.local", "sql-01", true)]
    [InlineData("sql-01:1433", "sql-01", true)]
    [InlineData(@"sql-01\SHOP", "sql-01", true)]
    [InlineData("sql-02", "sql-01", false)]
    public void Same_TwoNames_AreOneMachineByTheirFirstLabel(string a, string b, bool same) =>
        Assert.Equal(same, HostNames.Same(a, b));

    [Theory]
    [InlineData("orders:8080", "orders", true)]
    [InlineData("orders.shop.svc", "Orders", true)]
    [InlineData("orders.shop.svc:8080", "orders", true)]
    [InlineData("payments:443", "orders", false)]
    public void NamesService_HttpHost_IsTheServiceByItsWholeNameOrFirstLabel(string host, string service, bool names) =>
        Assert.Equal(names, HostNames.NamesService(host, service));
}
