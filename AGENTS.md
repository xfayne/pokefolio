# Pokefolio working agreement

Read README.md and PROJECT_CONTEXT.md before implementation. Communicate with
the owner in Hebrew; use English for code and repository documentation.

## Calculation changes require explicit owner approval

Never change a calculation method, formula, financial metric definition, FX
policy, date source, cost inclusion rule, allocation or missing-data fallback
without the owner's explicit approval of that specific change. A bug report is
authorization to restore agreed behavior, not to redefine the calculation.
Explain the proposed semantic change and wait for approval before implementing
it. Preserve historical acquisition-date FX; do not substitute current exchange
rates or add fallback logic to hide a data-integrity problem without approval.

Prefer repairing confirmed inconsistent source data through an approved,
backed-up, verified process. Preserve existing known acquisition dates. Never
touch legacy production data during Pokefolio development.
