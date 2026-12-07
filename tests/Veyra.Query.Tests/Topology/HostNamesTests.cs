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

    [Theory]
    [InlineData("sql-01", "SQL-01", true)]
    [InlineData("sql-01.corp.local", "sql-01", true)]
    [InlineData("SQL-01", "sql-01.corp.local", true)]
    [InlineData("sql-01.corp.local", "SQL-01.CORP.LOCAL", true)]
    [InlineData("web.prod", "web.test", false)]
    [InlineData("sql-02", "sql-01", false)]
    [InlineData("10.0.0.5", "10.0.0.5", true)]
    [InlineData("10.0.0.5", "10.9.9.9", false)]
    [InlineData("10.0.0.5", "10", false)]
    public void SameMachine_TwoHostNames_AreOneWhenEqualOrAShortNameOfTheOther(string a, string b, bool same) =>
        Assert.Equal(same, HostNames.SameMachine(a, b));

    [Theory]
    [InlineData("sqlhost", "sqlhost", null, false, false)]
    [InlineData("tcp:sqlhost,1433", "sqlhost", null, false, false)]
    [InlineData("TCP:sqlhost.corp,1433", "sqlhost.corp", null, false, false)]
    [InlineData("sqlhost.corp:1433", "sqlhost.corp", null, false, false)]
    [InlineData(@"sqlhost\SHOP", "sqlhost", "SHOP", false, false)]
    [InlineData(@"tcp:sqlhost\SHOP,50000", "sqlhost", "SHOP", false, false)]
    [InlineData("10.0.0.5,1433", "10.0.0.5", null, false, true)]
    [InlineData("localhost", "localhost", null, true, false)]
    [InlineData(".", ".", null, true, false)]
    [InlineData(@".\SQLEXPRESS", ".", "SQLEXPRESS", true, false)]
    [InlineData("(local)", "(local)", null, true, false)]
    [InlineData("127.0.0.1", "127.0.0.1", null, true, true)]
    [InlineData("::1", "::1", null, true, true)]
    [InlineData("[::1]:5432", "::1", null, true, true)]
    public void Address_ServerAddress_IsItsMachineAndInstance(
        string address,
        string machine,
        string? instance,
        bool local,
        bool ip)
    {
        var parsed = HostNames.Address(address);

        Assert.Equal((machine, instance, local, ip), (parsed.Machine, parsed.Instance, parsed.IsLocal, parsed.IsIp));
    }
}
