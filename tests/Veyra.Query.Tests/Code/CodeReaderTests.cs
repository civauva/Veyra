using System.Net;
using Microsoft.AspNetCore.DataProtection;
using Microsoft.Extensions.Time.Testing;
using Npgsql;
using Veyra.Query.Code;
using Veyra.Testing;

namespace Veyra.Query.Tests.Code;

/// <summary>
/// The server reads a frame's file from the service's repository and returns the lines around it (ADR 0034).
/// </summary>
[Collection(PostgresGroup.Name)]
public sealed class CodeReaderTests(PostgresFixture postgres) : IDisposable
{
    private const string _frame = "D:\\Build\\src\\Settings.cs";

    private const string _commit = "0123456789abcdef0123456789abcdef01234567";

    private readonly EphemeralDataProtectionProvider _keys = new();

    private readonly FakeCodeHost _host = new()
    {
        File = string.Join("\r\n", Enumerable.Range(1, 40).Select(line => $"line {line}")),
    };

    private readonly CodeFileCache _cache = new();

    [Fact]
    public async Task ReadAsync_Frame_ReturnsSevenLinesEitherSideFromTheBranch()
    {
        await using var database = await CreateAsync("ghp_secret");

        var read = await Reader(database).ReadAsync(Query(line: 20), default);

        Assert.Equal(CodeReadOutcome.Read, read.Outcome);
        var lines = read.Lines!;
        Assert.Equal(("src/Settings.cs", "main", false), (lines.Path, lines.Revision, lines.IsCommit));
        Assert.Equal((20, 13), (lines.Line, lines.FirstLine));
        Assert.Equal(Enumerable.Range(13, 15).Select(line => $"line {line}"), lines.Lines);
        Assert.Equal("Bearer ghp_secret", Assert.Single(_host.Received).Headers.Authorization!.ToString());
    }

    [Fact]
    public async Task ReadAsync_RecordNamesItsCommit_ReadsThatCommit()
    {
        await using var database = await CreateAsync();

        var read = await Reader(database).ReadAsync(Query(line: 2) with { Revision = _commit }, default);

        Assert.True(read.Lines!.IsCommit);
        Assert.Equal(1, read.Lines.FirstLine);
        Assert.Contains($"ref={_commit}", Assert.Single(_host.Received).RequestUri!.Query, StringComparison.Ordinal);
    }

    [Fact]
    public async Task ReadAsync_SameFileAgain_IsReadOnce()
    {
        await using var database = await CreateAsync();
        var reader = Reader(database);

        await reader.ReadAsync(Query(line: 5), default);
        var again = await reader.ReadAsync(Query(line: 30), default);

        Assert.Equal(30, again.Lines!.Line);
        Assert.Single(_host.Received);
    }

    [Fact]
    public async Task ReadAsync_ServiceWithoutCodeSource_SaysSo()
    {
        await using var database = await CreateAsync();

        var read = await Reader(database).ReadAsync(Query(line: 5) with { Service = "billing" }, default);

        Assert.Equal(CodeReadOutcome.NoSource, read.Outcome);
        Assert.Contains("billing", read.Problem, StringComparison.Ordinal);
        Assert.Empty(_host.Received);
    }

    [Theory]
    [InlineData(HttpStatusCode.NotFound, CodeReadOutcome.NotFound)]
    [InlineData(HttpStatusCode.Unauthorized, CodeReadOutcome.Refused)]
    [InlineData(HttpStatusCode.Forbidden, CodeReadOutcome.Refused)]
    [InlineData(HttpStatusCode.InternalServerError, CodeReadOutcome.Failed)]
    public async Task ReadAsync_ProviderAnswersAnError_SaysWhatHappened(HttpStatusCode status, CodeReadOutcome outcome)
    {
        await using var database = await CreateAsync();
        _host.Answer = (_, _) => Task.FromResult(new HttpResponseMessage(status));

        var read = await Reader(database).ReadAsync(Query(line: 5), default);

        Assert.Equal(outcome, read.Outcome);
        Assert.Contains("GitHub", read.Problem, StringComparison.Ordinal);
    }

    [Fact]
    public async Task ReadAsync_ProviderTooSlow_Fails()
    {
        await using var database = await CreateAsync();
        _host.Answer = async (_, cancellationToken) =>
        {
            await Task.Delay(Timeout.Infinite, cancellationToken);

            return new HttpResponseMessage(HttpStatusCode.OK);
        };

        var read = await Reader(database, TimeSpan.FromMilliseconds(50)).ReadAsync(Query(line: 5), default);

        Assert.Equal(CodeReadOutcome.Failed, read.Outcome);
    }

    [Fact]
    public async Task ReadAsync_FileOverOneMegabyte_IsNotRead()
    {
        await using var database = await CreateAsync();
        _host.File = new string('x', CodeReader.MaxFileBytes + 1);

        var read = await Reader(database).ReadAsync(Query(line: 1), default);

        Assert.Equal(CodeReadOutcome.TooLarge, read.Outcome);
    }

    [Fact]
    public async Task ReadAsync_LineBeyondTheFile_SaysTheFileIsShorter()
    {
        await using var database = await CreateAsync();

        var read = await Reader(database).ReadAsync(Query(line: 41), default);

        Assert.Equal(CodeReadOutcome.OutOfRange, read.Outcome);
        Assert.Contains("40", read.Problem, StringComparison.Ordinal);
    }

    [Theory]
    [InlineData("main; rm -rf")]
    [InlineData("../main")]
    public async Task ReadAsync_RevisionThatIsNoRevision_IsRefused(string revision)
    {
        await using var database = await CreateAsync();

        await Assert.ThrowsAsync<CodeValidationException>(
            () => Reader(database).ReadAsync(Query(line: 5) with { Revision = revision }, default));
    }

    /// <inheritdoc />
    public void Dispose()
    {
        _cache.Dispose();
        _host.Dispose();
    }

    private CodeReader Reader(NpgsqlDataSource database, TimeSpan? timeout = null) =>
        new(new CodeSourceStore(database), new CodeTokenProtector(_keys), _host, _cache)
        {
            Timeout = timeout ?? TimeSpan.FromSeconds(5),
        };

    private async Task<NpgsqlDataSource> CreateAsync(string? token = null)
    {
        var database = await postgres.CreateMigratedDatabaseAsync(new QueryMigrations());
        var service = new CodeSourceService(
            new CodeSourceStore(database),
            new CodeTokenProtector(_keys),
            new FakeTimeProvider());
        await service.AddAsync(
            new CodeSourceInput("shop-api", CodeProvider.GitHub, null, "shop/api", "main", "D:\\Build\\", "", token),
            default);

        return database;
    }

    private static CodeQuery Query(int line) => new("shop-api", _frame, line, Method: null, Revision: null);
}
