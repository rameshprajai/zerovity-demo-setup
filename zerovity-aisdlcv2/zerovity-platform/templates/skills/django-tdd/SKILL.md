---
name: django-tdd
description: Django testing strategies with pytest-django, TDD methodology, factory_boy, mocking, coverage, and testing Django REST Framework APIs.
origin: ECC
---

# Django Testing with TDD

Test-driven development for Django applications using pytest, factory_boy, and Django REST Framework.

## When to Activate

- Writing new Django applications
- Implementing Django REST Framework APIs
- Testing Django models, views, and serializers
- Setting up testing infrastructure for Django projects

## TDD Workflow for Django

### Red-Green-Refactor Cycle

```python
# Step 1: RED - Write failing test
def test_user_creation():
    user = User.objects.create_user(email='test@example.com', password='testpass123')
    assert user.email == 'test@example.com'
    assert user.check_password('testpass123')
    assert not user.is_staff

# Step 2: GREEN - Make test pass
# Create User model or factory

# Step 3: REFACTOR - Improve while keeping tests green
```

---

## Detailed References

Full patterns, examples, and code blocks live in `references/`.
Read the specific reference file when you hit that topic — do not skim.

- **Setup** → `references/setup.md`
- **Factory Boy** → `references/factory-boy.md`
- **Model Testing** → `references/model-testing.md`
- **View Testing** → `references/view-testing.md`
- **DRF API Testing** → `references/drf-api-testing.md`
- **Mocking and Patching** → `references/mocking-and-patching.md`
- **Integration Testing** → `references/integration-testing.md`
- **Testing Best Practices** → `references/testing-best-practices.md`
- **Coverage** → `references/coverage.md`
- **Quick Reference** → `references/quick-reference.md`

