---
name: python-testing
description: Python testing strategies using pytest, TDD methodology, fixtures, mocking, parametrization, and coverage requirements.
origin: ECC
---

# Python Testing Patterns

Comprehensive testing strategies for Python applications using pytest, TDD methodology, and best practices.

## When to Activate

- Writing new Python code (follow TDD: red, green, refactor)
- Designing test suites for Python projects
- Reviewing Python test coverage
- Setting up testing infrastructure

## Core Testing Philosophy

### Test-Driven Development (TDD)

Always follow the TDD cycle:

1. **RED**: Write a failing test for the desired behavior
2. **GREEN**: Write minimal code to make the test pass
3. **REFACTOR**: Improve code while keeping tests green

```python
# Step 1: Write failing test (RED)
def test_add_numbers():
    result = add(2, 3)
    assert result == 5

# Step 2: Write minimal implementation (GREEN)
def add(a, b):
    return a + b

# Step 3: Refactor if needed (REFACTOR)
```

### Coverage Requirements

- **Target**: 80%+ code coverage
- **Critical paths**: 100% coverage required
- Use `pytest --cov` to measure coverage

```bash
pytest --cov=mypackage --cov-report=term-missing --cov-report=html
```

---

## Detailed References

Full patterns, examples, and code blocks live in `references/`.
Read the specific reference file when you hit that topic — do not skim.

- **pytest Fundamentals** → `references/pytest-fundamentals.md`
- **Fixtures** → `references/fixtures.md`
- **Parametrization** → `references/parametrization.md`
- **Markers and Test Selection** → `references/markers-and-test-selection.md`
- **Mocking and Patching** → `references/mocking-and-patching.md`
- **Testing Async Code** → `references/testing-async-code.md`
- **Testing Exceptions** → `references/testing-exceptions.md`
- **Testing Side Effects** → `references/testing-side-effects.md`
- **Test Organization** → `references/test-organization.md`
- **Best Practices** → `references/best-practices.md`
- **Common Patterns** → `references/common-patterns.md`
- **pytest Configuration** → `references/pytest-configuration.md`
- **Running Tests** → `references/running-tests.md`
- **Quick Reference** → `references/quick-reference.md`

