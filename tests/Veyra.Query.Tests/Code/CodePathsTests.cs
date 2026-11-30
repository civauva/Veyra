using Veyra.Query.Code;

namespace Veyra.Query.Tests.Code;

/// <summary>A frame's file from a trace becomes a path in the repository, and nothing outside it (ADR 0034).</summary>
public class CodePathsTests
{
    [Fact]
    public void InRepository_WindowsPathUnderThePrefix_StripsThePrefixIgnoringCase()
    {
        var path = CodePaths.InRepository(
            "D:\\Build\\Shop\\src\\Shop.API\\Controllers\\SettingsController.cs",
            method: null,
            tracePrefix: "d:\\build\\shop",
            repositoryFolder: "");

        Assert.Equal("src/Shop.API/Controllers/SettingsController.cs", path);
    }

    [Fact]
    public void InRepository_RepositoryFolder_IsPutInFront()
    {
        var path = CodePaths.InRepository("/app/src/orders.js", null, "/app/", "services/web/");

        Assert.Equal("services/web/src/orders.js", path);
    }

    [Fact]
    public void InRepository_JavaFileWithoutFolders_TakesItsFoldersFromThePackage()
    {
        var path = CodePaths.InRepository(
            "OrderService.java",
            "com.shop.orders.OrderService.place",
            tracePrefix: "",
            repositoryFolder: "src/main/java");

        Assert.Equal("src/main/java/com/shop/orders/OrderService.java", path);
    }

    [Fact]
    public void InRepository_RelativePathWithoutPrefix_IsTakenAsItIs()
    {
        Assert.Equal("orders/views.py", CodePaths.InRepository("orders/views.py", "place", "", ""));
    }

    [Theory]
    [InlineData("C:\\Other\\SettingsController.cs", "D:\\Build\\")]
    [InlineData("/etc/passwd", "")]
    [InlineData("D:\\Build\\..\\secrets.txt", "D:\\Build\\")]
    [InlineData("D:\\Build\\src\\..\\..\\x.cs", "D:\\Build\\")]
    [InlineData("", "")]
    public void InRepository_PathOutsideTheRepository_IsRefused(string file, string prefix)
    {
        var error = Assert.Throws<CodeValidationException>(() => CodePaths.InRepository(file, null, prefix, ""));

        Assert.False(string.IsNullOrWhiteSpace(error.Message));
    }
}
