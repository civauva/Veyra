using System.Net;
using System.Text;
using System.Text.RegularExpressions;

namespace Veyra.Query.Code;

/// <summary>
/// Reads the code around a stack frame from the service's repository (ADR 0034). The frame's file becomes a path in
/// the configured repository only, the provider is given five seconds, files of more than 1 MB are not read, and what
/// was read is kept for ten minutes.
/// </summary>
/// <param name="store">The code sources.</param>
/// <param name="tokens">Decrypts their tokens.</param>
/// <param name="clients">Gives the HTTP client for the providers.</param>
/// <param name="cache">Files read before.</param>
internal sealed partial class CodeReader(
    CodeSourceStore store,
    CodeTokenProtector tokens,
    IHttpClientFactory clients,
    CodeFileCache cache)
{
    /// <summary>The name of the HTTP client for the providers, which follows no redirects.</summary>
    public const string ClientName = "Veyra.Code";

    /// <summary>The largest file read, in bytes.</summary>
    public const int MaxFileBytes = 1024 * 1024;

    /// <summary>The lines returned before and after the frame's line.</summary>
    public const int Context = 7;

    /// <summary>How long a provider is given to answer; tests shorten it.</summary>
    public TimeSpan Timeout { get; init; } = TimeSpan.FromSeconds(5);

    /// <summary>Reads the lines around a frame.</summary>
    /// <param name="query">The service, the frame, and the record's commit if it names one.</param>
    /// <param name="cancellationToken">Cancels the read.</param>
    /// <returns>The lines, or what went wrong.</returns>
    /// <exception cref="CodeValidationException">The frame or the revision is not one Veyra reads.</exception>
    public async Task<CodeRead> ReadAsync(CodeQuery query, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(query);

        if (query.Line < 1)
        {
            throw new CodeValidationException("The line is a number from 1.");
        }

        if (query.Revision is { } given && !RevisionRule().IsMatch(given))
        {
            throw new CodeValidationException("The revision is a commit or a branch name.");
        }

        var source = await store.FindByServiceAsync(query.Service, cancellationToken);

        if (source is null)
        {
            return CodeRead.Failed(
                CodeReadOutcome.NoSource,
                $"No code source explains {query.Service}. An Admin can add one on Settings, under Code sources.");
        }

        var path = CodePaths.InRepository(query.File, query.Method, source.TracePrefix, source.RepositoryFolder);
        var revision = query.Revision ?? source.Branch;
        var text = cache.Find(source, revision, path);

        if (text is null)
        {
            var fetched = await FetchAsync(source, path, revision, cancellationToken);

            if (fetched.Problem is { } problem)
            {
                return problem;
            }

            text = fetched.Text!;
            cache.Keep(source, revision, path, text);
        }

        return Around(text, path, revision, query.Line) with { Source = source };
    }

    private async Task<(string? Text, CodeRead? Problem)> FetchAsync(
        CodeSource source,
        string path,
        string revision,
        CancellationToken cancellationToken)
    {
        var provider = ProviderName(source.Provider);
        var token = source.TokenProtected is { } stored ? tokens.Unprotect(stored) : null;

        if (source.TokenProtected is not null && token is null)
        {
            return (null, CodeRead.Failed(
                CodeReadOutcome.Refused,
                "The code source's token can no longer be read, because Veyra's keys were replaced. Give it again on "
                + "Settings."));
        }

        using var request = CodeRequests.ForFile(source, token, path, revision);
        using var timeout = CancellationTokenSource.CreateLinkedTokenSource(cancellationToken);
        timeout.CancelAfter(Timeout);

        try
        {
            using var client = clients.CreateClient(ClientName);
            using var response = await client.SendAsync(
                request,
                HttpCompletionOption.ResponseHeadersRead,
                timeout.Token);

            if (response.StatusCode is HttpStatusCode.NotFound)
            {
                return (null, CodeRead.Failed(
                    CodeReadOutcome.NotFound,
                    $"{provider} has no file {path} at {revision}. Check the code source's path prefix and folder."));
            }

            if (response.StatusCode is HttpStatusCode.Unauthorized or HttpStatusCode.Forbidden)
            {
                return (null, CodeRead.Failed(
                    CodeReadOutcome.Refused,
                    $"{provider} refused to show {path} ({(int)response.StatusCode}). The code source needs a token "
                    + "that can read the repository."));
            }

            if (!response.IsSuccessStatusCode)
            {
                return (null, CodeRead.Failed(
                    CodeReadOutcome.Failed,
                    $"{provider} answered {(int)response.StatusCode} {response.ReasonPhrase} for {path}."));
            }

            if (response.Content.Headers.ContentLength > MaxFileBytes)
            {
                return (null, TooLarge(path));
            }

            var bytes = await ReadLimitedAsync(response.Content, timeout.Token);

            return bytes is null ? (null, TooLarge(path)) : (Decode(bytes), null);
        }
        catch (OperationCanceledException) when (!cancellationToken.IsCancellationRequested)
        {
            return (null, CodeRead.Failed(
                CodeReadOutcome.Failed,
                $"{provider} did not answer within {Timeout.TotalSeconds:0.#} seconds."));
        }
        catch (HttpRequestException error)
        {
            return (null, CodeRead.Failed(CodeReadOutcome.Failed, $"{provider} could not be reached: {error.Message}"));
        }
    }

    /// <summary>Reads a body up to the limit; <see langword="null"/> when it is longer.</summary>
    private static async Task<byte[]?> ReadLimitedAsync(HttpContent content, CancellationToken cancellationToken)
    {
        await using var stream = await content.ReadAsStreamAsync(cancellationToken);
        using var buffer = new MemoryStream();
        var chunk = new byte[81_920];
        int read;

        while ((read = await stream.ReadAsync(chunk, cancellationToken)) > 0)
        {
            if (buffer.Length + read > MaxFileBytes)
            {
                return null;
            }

            buffer.Write(chunk, 0, read);
        }

        return buffer.ToArray();
    }

    private static string Decode(byte[] bytes)
    {
        var text = Encoding.UTF8.GetString(bytes);

        return text.Length > 0 && text[0] == '﻿' ? text[1..] : text;
    }

    private static CodeRead Around(string text, string path, string revision, int line)
    {
        var lines = text.Split('\n').Select(each => each.TrimEnd('\r')).ToList();

        // A file that ends with a line break has no line after it.
        if (lines.Count > 1 && lines[^1].Length == 0)
        {
            lines.RemoveAt(lines.Count - 1);
        }

        if (line > lines.Count)
        {
            return CodeRead.Failed(
                CodeReadOutcome.OutOfRange,
                $"{path} has {lines.Count} lines at {revision}, fewer than line {line}. "
                + "The build that wrote the record may be older or newer.");
        }

        var first = Math.Max(1, line - Context);
        var last = Math.Min(lines.Count, line + Context);

        return new CodeRead(
            CodeReadOutcome.Read,
            null,
            new CodeLines(path, revision, CodeRequests.IsCommit(revision), line, first, lines[(first - 1)..last]));
    }

    private static CodeRead TooLarge(string path) =>
        CodeRead.Failed(CodeReadOutcome.TooLarge, $"{path} is larger than 1 MB, so Veyra does not read it.");

    private static string ProviderName(CodeProvider provider) => provider switch
    {
        CodeProvider.AzureDevOps => "Azure DevOps",
        _ => provider.ToString(),
    };

    [GeneratedRegex("^[A-Za-z0-9][A-Za-z0-9._/-]{0,199}$")]
    private static partial Regex RevisionRule();
}
