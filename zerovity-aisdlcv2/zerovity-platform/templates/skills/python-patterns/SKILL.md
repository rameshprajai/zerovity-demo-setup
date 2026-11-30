---
name: python-patterns
description: Pythonic idioms, PEP 8 standards, type hints, and best practices for building robust, efficient, and maintainable Python applications.
origin: ECC
---

# Python Development Patterns

Idiomatic Python patterns and best practices for building robust, efficient, and maintainable applications.

## When to Activate

- Writing new Python code
- Reviewing Python code
- Refactoring existing Python code
- Designing Python packages/modules

## Core Principles

### 1. Readability Counts

Python prioritizes readability. Code should be obvious and easy to understand.

```python
# Good: Clear and readable
def get_active_users(users: list[User]) -> list[User]:
    """Return only active users from the provided list."""
    return [user for user in users if user.is_active]


# Bad: Clever but confusing
def get_active_users(u):
    return [x for x in u if x.a]
```

### 2. Explicit is Better Than Implicit

Avoid magic; be clear about what your code does.

```python
# Good: Explicit configuration
import logging

logging.basicConfig(
    level=logging.INFO,
    format='%(asctime)s - %(name)s - %(levelname)s - %(message)s'
)

# Bad: Hidden side effects
import some_module
some_module.setup()  # What does this do?
```

### 3. EAFP - Easier to Ask Forgiveness Than Permission

Python prefers exception handling over checking conditions.

```python
# Good: EAFP style
def get_value(dictionary: dict, key: str) -> Any:
    try:
        return dictionary[key]
    except KeyError:
        return default_value

# Bad: LBYL (Look Before You Leap) style
def get_value(dictionary: dict, key: str) -> Any:
    if key in dictionary:
        return dictionary[key]
    else:
        return default_value
```

---

## Detailed References

Full patterns, examples, and code blocks live in `references/`.
Read the specific reference file when you hit that topic — do not skim.

- **Type Hints** → `references/type-hints.md`
- **Error Handling Patterns** → `references/error-handling-patterns.md`
- **Context Managers** → `references/context-managers.md`
- **Comprehensions and Generators** → `references/comprehensions-and-generators.md`
- **Data Classes and Named Tuples** → `references/data-classes-and-named-tuples.md`
- **Decorators** → `references/decorators.md`
- **Concurrency Patterns** → `references/concurrency-patterns.md`
- **Package Organization** → `references/package-organization.md`
- **Memory and Performance** → `references/memory-and-performance.md`
- **Python Tooling Integration** → `references/python-tooling-integration.md`
- **Quick Reference: Python Idioms** → `references/quick-reference-python-idioms.md`
- **Anti-Patterns to Avoid** → `references/anti-patterns-to-avoid.md`

