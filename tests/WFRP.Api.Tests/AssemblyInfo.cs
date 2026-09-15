using Xunit;

// One shared Postgres container, and refusal tests capture process-wide Console.Out —
// both need serial execution, not per-test parallelism.
[assembly: CollectionBehavior(DisableTestParallelization = true)]
