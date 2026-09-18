namespace WFRP.Api.Endpoints.Rules.Dtos;

public record RandomTableEntryDto(string? ColumnKey, int RollMin, int RollMax, string Result, string? ResultRef);

public record RandomTableDto(
    string Code, string Name, string? DieExpression, string? SupersededByCode,
    string Book, IReadOnlyList<RandomTableEntryDto> Entries);
