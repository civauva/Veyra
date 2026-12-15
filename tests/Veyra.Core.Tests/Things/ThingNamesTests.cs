using Veyra.Core.Alerts;
using Veyra.Core.Things;

namespace Veyra.Core.Tests.Things;

public sealed class ThingNamesTests
{
    [Fact]
    public void Of_NameInAnotherCase_FindsItsDisplayName()
    {
        var names = new ThingNames([new ThingName(AlertBlockKind.Database, "microsoft.sql_server SQL-01", "Orders")]);

        Assert.Equal("Orders", names.Of(AlertBlockKind.Database, "microsoft.sql_server sql-01"));
    }

    [Fact]
    public void Of_SameNameOfAnotherKind_FindsNothing()
    {
        var names = new ThingNames([new ThingName(AlertBlockKind.Service, "web-01", "Web")]);

        Assert.Null(names.Of(AlertBlockKind.Host, "web-01"));
        Assert.False(names.IsEmpty);
        Assert.True(ThingNames.None.IsEmpty);
    }
}
