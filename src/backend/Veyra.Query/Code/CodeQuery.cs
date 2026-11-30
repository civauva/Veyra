namespace Veyra.Query.Code;

/// <summary>A request for the code around a stack frame (ADR 0034).</summary>
/// <param name="Service">The service that wrote the record, whose code source is read.</param>
/// <param name="File">The frame's file, as the trace names it.</param>
/// <param name="Line">The frame's line, from 1.</param>
/// <param name="Method">
/// The frame's method, which gives a Java file its folders; <see langword="null"/> for none.
/// </param>
/// <param name="Revision">
/// The commit the record's resource names in <c>vcs.ref.head.revision</c>, or <see langword="null"/> to read the code
/// source's branch.
/// </param>
internal sealed record CodeQuery(string Service, string File, int Line, string? Method, string? Revision);
