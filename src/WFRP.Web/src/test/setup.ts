import '@testing-library/jest-dom/vitest';

// vitest-axe's custom matcher predates Vitest 5's type system (it augments
// a `Vi.Assertion` namespace Vitest 5 no longer uses), so tests assert on
// `results.violations` directly instead of registering `toHaveNoViolations`
// — same axe-core scan, no broken type shim.
