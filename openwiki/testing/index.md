# Files

- [Testing and validation across the monorepo](testing-and-validation.md) - How tests are organised across the design tool (bun test, with Postgres-backed API, scoring, rubric and attempt-event suites), the shared TypeScript packages (schema, markup, graphing, renderer), and the Swift SecureTestCore package, with the narrowest validation command per area, which suites need DATABASE_URL, and the cross-language drift tests that keep the server and the client in agreement.
