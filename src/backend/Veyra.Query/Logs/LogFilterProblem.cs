namespace Veyra.Query.Logs;

/// <summary>
/// Why the filters of a logs request cannot be used; the endpoints answer it as <c>400</c>, or <c>404</c> for an
/// environment the person does not see.
/// </summary>
/// <param name="Title">The problem's title, a sentence that can be shown as it is.</param>
/// <param name="Position">For a query that does not parse, where in <c>q</c> the problem is.</param>
/// <param name="Expected">For a query that does not parse, what was expected there.</param>
/// <param name="Status">The status the endpoints answer it with.</param>
internal sealed record LogFilterProblem(string Title, int? Position = null, string? Expected = null, int Status = 400)
{
    /// <summary>
    /// The filters name an environment outside the person's scope, as a parameter or an <c>env:</c> term (ADR 0047):
    /// not found, so nobody learns that it exists.
    /// </summary>
    public static LogFilterProblem OutOfScope { get; } = new("Not found.", Status: 404);
}
