namespace WFRP.Api.Endpoints;

/// <summary>Stable code + human text + optional field, the one error shape this API returns.</summary>
public record ErrorEnvelope(string Code, string Message, string? Field);
