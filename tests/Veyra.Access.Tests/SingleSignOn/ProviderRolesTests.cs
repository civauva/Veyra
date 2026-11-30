using Veyra.Access.SingleSignOn;
using Veyra.Core.Security;

namespace Veyra.Access.Tests.SingleSignOn;

/// <summary>A person's role from the roles their identity provider sends (VEY-13, ADR 0008).</summary>
public class ProviderRolesTests
{
    [Fact]
    public void Map_AdminValue_GivesAdminOverAnyOther()
    {
        var role = ProviderRoles.Map(["Veyra.Viewer", "Veyra.Admin", "Veyra.Editor"], new SingleSignOnOptions());

        Assert.Equal(VeyraRole.Admin, role);
    }

    [Fact]
    public void Map_ValuesIgnoreCaseAndSpaces()
    {
        var options = new SingleSignOnOptions { EditorValues = " ops , Veyra.Editor " };

        Assert.Equal(VeyraRole.Editor, ProviderRoles.Map(["OPS"], options));
    }

    [Fact]
    public void Map_NoValueMatches_GivesTheDefaultRole()
    {
        Assert.Equal(VeyraRole.Viewer, ProviderRoles.Map(["Finance"], new SingleSignOnOptions()));
        Assert.Equal(
            VeyraRole.Editor,
            ProviderRoles.Map([], new SingleSignOnOptions { DefaultRole = "Editor" }));
    }

    [Fact]
    public void Map_NoValueMatchesAndNoDefault_RefusesThePerson()
    {
        Assert.Null(ProviderRoles.Map(["Finance"], new SingleSignOnOptions { DefaultRole = "None" }));
    }
}
