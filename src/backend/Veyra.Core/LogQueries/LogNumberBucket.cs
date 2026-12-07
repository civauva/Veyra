namespace Veyra.Core.LogQueries;

/// <summary>One bucket of an indexed number's sketch: how many values fell in it and their exact figures.</summary>
/// <param name="Bucket">The bucket, from <see cref="LogNumberSketch.BucketOf"/>.</param>
/// <param name="Records">How many values.</param>
/// <param name="Total">Their sum.</param>
/// <param name="Least">The least of them.</param>
/// <param name="Most">The greatest of them.</param>
public sealed record LogNumberBucket(int Bucket, long Records, double Total, double Least, double Most);
