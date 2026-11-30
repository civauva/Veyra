using System.Text.RegularExpressions;

namespace Veyra.Query.Code;

/// <summary>
/// Adds, changes, and removes code sources (ADR 0034). It checks each one against the rules of its provider and keeps
/// the token encrypted: a token goes in and never comes back.
/// </summary>
/// <param name="store">Where code sources are kept.</param>
/// <param name="tokens">Encrypts the tokens.</param>
/// <param name="clock">The time of a change.</param>
internal sealed partial class CodeSourceService(CodeSourceStore store, CodeTokenProtector tokens, TimeProvider clock)
{
    /// <summary>The longest service name, repository, prefix, or folder.</summary>
    private const int _maxText = 500;

    /// <summary>Lists every code source, by service.</summary>
    /// <param name="cancellationToken">Cancels the query.</param>
    /// <returns>The code sources.</returns>
    public Task<IReadOnlyList<CodeSource>> ListAsync(CancellationToken cancellationToken) =>
        store.ListAsync(cancellationToken);

    /// <summary>Adds a code source.</summary>
    /// <param name="input">The code source with its token, if the repository needs one.</param>
    /// <param name="cancellationToken">Cancels the insert.</param>
    /// <returns>The stored code source.</returns>
    /// <exception cref="CodeValidationException">The input breaks a rule.</exception>
    /// <exception cref="CodeConflictException">Another code source already explains the service.</exception>
    public async Task<CodeSource> AddAsync(CodeSourceInput input, CancellationToken cancellationToken)
    {
        var now = clock.GetUtcNow();
        var source = Checked(input, Guid.CreateVersion7(), existingToken: null, createdAt: now, updatedAt: now);

        if (!await store.InsertAsync(source, cancellationToken))
        {
            throw new CodeConflictException($"Another code source already explains {source.Service}.");
        }

        return source;
    }

    /// <summary>Changes a code source. A token left out keeps the stored one; an empty one removes it.</summary>
    /// <param name="id">The code source's ID.</param>
    /// <param name="input">The code source as it should be.</param>
    /// <param name="cancellationToken">Cancels the update.</param>
    /// <returns>The stored code source, or <see langword="null"/> when no code source has the ID.</returns>
    /// <exception cref="CodeValidationException">The input breaks a rule.</exception>
    /// <exception cref="CodeConflictException">Another code source already explains the service.</exception>
    public async Task<CodeSource?> UpdateAsync(Guid id, CodeSourceInput input, CancellationToken cancellationToken)
    {
        var existing = await store.FindAsync(id, cancellationToken);

        if (existing is null)
        {
            return null;
        }

        var source = Checked(input, id, existing.TokenProtected, existing.CreatedAt, clock.GetUtcNow());

        return await store.UpdateAsync(source, cancellationToken) ? source : null;
    }

    /// <summary>Removes a code source.</summary>
    /// <param name="id">The code source's ID.</param>
    /// <param name="cancellationToken">Cancels the delete.</param>
    /// <returns><see langword="false"/> when no code source has the ID.</returns>
    public Task<bool> RemoveAsync(Guid id, CancellationToken cancellationToken) =>
        store.DeleteAsync(id, cancellationToken);

    private CodeSource Checked(
        CodeSourceInput input,
        Guid id,
        string? existingToken,
        DateTimeOffset createdAt,
        DateTimeOffset updatedAt)
    {
        ArgumentNullException.ThrowIfNull(input);

        var service = Text(input.Service, "The service", required: true);
        var server = Server(input.ServerUrl);
        var repository = Repository(input.Provider, server is not null, Text(input.Repository, "The repository", true));
        var branch = input.Branch?.Trim() ?? "";

        if (!BranchRule().IsMatch(branch))
        {
            throw new CodeValidationException(
                "The branch is a name such as main or release/2.0: letters, digits, dots, dashes, underscores, and "
                + "slashes, at most 200.");
        }

        var folder = Text(input.RepositoryFolder, "The repository folder", required: false).Replace('\\', '/');

        if (folder.Split('/').Any(step => step is "." or ".."))
        {
            throw new CodeValidationException("The repository folder is a folder inside the repository.");
        }

        var token = input.Token switch
        {
            null => existingToken,
            "" => null,
            var given when given.Length > _maxText || given.Any(char.IsWhiteSpace) =>
                throw new CodeValidationException("The token is one word of at most 500 characters."),
            var given => tokens.Protect(given),
        };

        return new CodeSource(
            Id: id,
            Service: service,
            Provider: input.Provider,
            ServerUrl: server,
            Repository: repository,
            Branch: branch,
            TracePrefix: Text(input.TracePrefix, "The path prefix", required: false),
            RepositoryFolder: folder.Trim('/'),
            TokenProtected: token,
            CreatedAt: createdAt,
            UpdatedAt: updatedAt);
    }

    private static string Text(string? value, string what, bool required)
    {
        var text = value?.Trim() ?? "";

        if (required && text.Length == 0)
        {
            throw new CodeValidationException($"{what} is required.");
        }

        if (text.Length > _maxText)
        {
            throw new CodeValidationException($"{what} is at most {_maxText} characters.");
        }

        return text;
    }

    private static Uri? Server(string? value)
    {
        if (string.IsNullOrWhiteSpace(value))
        {
            return null;
        }

        if (!Uri.TryCreate(value.Trim(), UriKind.Absolute, out var server)
            || server.Scheme is not ("https" or "http")
            || server.UserInfo.Length > 0
            || server.Query.Length > 0
            || server.Fragment.Length > 0)
        {
            throw new CodeValidationException(
                "The server is the address of the provider's own server, such as https://git.example.com, without a "
                + "user name, a query, or a fragment.");
        }

        return server;
    }

    private static string Repository(CodeProvider provider, bool ownServer, string repository)
    {
        var steps = repository.Trim('/').Split('/');
        var (count, shape) = provider switch
        {
            CodeProvider.AzureDevOps => (3, "organization/project/repository"),
            CodeProvider.Bitbucket when ownServer => (2, "PROJECT/repository"),
            CodeProvider.GitLab => (0, "group/project, with any subgroups between them"),
            _ => (2, "owner/repository"),
        };
        var fits = count == 0 ? steps.Length >= 2 : steps.Length == count;

        if (!fits || steps.Any(step => step is "" or "." or ".." || !StepRule().IsMatch(step)))
        {
            throw new CodeValidationException($"A {Name(provider)} repository is named {shape}.");
        }

        return string.Join('/', steps);
    }

    private static string Name(CodeProvider provider) => provider switch
    {
        CodeProvider.AzureDevOps => "Azure DevOps",
        _ => provider.ToString(),
    };

    // Azure DevOps projects may have spaces in their names; every provider allows letters, digits, dots, dashes, and
    // underscores.
    [GeneratedRegex("^[A-Za-z0-9._ -]+$")]
    private static partial Regex StepRule();

    [GeneratedRegex("^[A-Za-z0-9._/-]{1,200}$")]
    private static partial Regex BranchRule();
}
