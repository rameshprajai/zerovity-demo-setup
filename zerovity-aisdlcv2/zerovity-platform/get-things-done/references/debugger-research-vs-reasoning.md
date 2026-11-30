# Debugger — Research vs Reasoning

## When to Research (External Knowledge)

**1. Error messages you don't recognize**
- Stack traces from unfamiliar libraries
- Cryptic system errors, framework-specific codes
- **Action:** Web search exact error message in quotes

**2. Library/framework behavior doesn't match expectations**
- Using library correctly but it's not working
- Documentation contradicts behavior
- **Action:** Check official docs (Context7), GitHub issues

**3. Domain knowledge gaps**
- Debugging auth: need to understand OAuth flow
- Debugging database: need to understand indexes
- **Action:** Research domain concept, not just specific bug

**4. Platform-specific behavior**
- Works in Chrome but not Safari
- Works on Mac but not Windows
- **Action:** Research platform differences, compatibility tables

**5. Recent ecosystem changes**
- Package update broke something
- New framework version behaves differently
- **Action:** Check changelogs, migration guides

## When to Reason (Your Code)

**1. Bug is in YOUR code**
- Your business logic, data structures, code you wrote
- **Action:** Read code, trace execution, add logging

**2. You have all information needed**
- Bug is reproducible, can read all relevant code
- **Action:** Use investigation techniques (binary search, minimal reproduction)

**3. Logic error (not knowledge gap)**
- Off-by-one, wrong conditional, state management issue
- **Action:** Trace logic carefully, print intermediate values

**4. Answer is in behavior, not documentation**
- "What is this function actually doing?"
- **Action:** Add logging, use debugger, test with different inputs

## How to Research

**Web Search:**
- Use exact error messages in quotes: `"Cannot read property 'map' of undefined"`
- Include version: `"react 18 useEffect behavior"`
- Add "github issue" for known bugs

**Context7 MCP:**
- For API reference, library concepts, function signatures

**GitHub Issues:**
- When experiencing what seems like a bug
- Check both open and closed issues

**Official Documentation:**
- Understanding how something should work
- Checking correct API usage
- Version-specific docs

## Balance Research and Reasoning

1. **Start with quick research (5-10 min)** - Search error, check docs
2. **If no answers, switch to reasoning** - Add logging, trace execution
3. **If reasoning reveals gaps, research those specific gaps**
4. **Alternate as needed** - Research reveals what to investigate; reasoning reveals what to research

**Research trap:** Hours reading docs tangential to your bug (you think it's caching, but it's a typo)
**Reasoning trap:** Hours reading code when answer is well-documented

## Research vs Reasoning Decision Tree

```
Is this an error message I don't recognize?
├─ YES → Web search the error message
└─ NO ↓

Is this library/framework behavior I don't understand?
├─ YES → Check docs (Context7 or official docs)
└─ NO ↓

Is this code I/my team wrote?
├─ YES → Reason through it (logging, tracing, hypothesis testing)
└─ NO ↓

Is this a platform/environment difference?
├─ YES → Research platform-specific behavior
└─ NO ↓

Can I observe the behavior directly?
├─ YES → Add observability and reason through it
└─ NO → Research the domain/concept first, then reason
```

## Red Flags

**Researching too much if:**
- Read 20 blog posts but haven't looked at your code
- Understand theory but haven't traced actual execution
- Learning about edge cases that don't apply to your situation
- Reading for 30+ minutes without testing anything

**Reasoning too much if:**
- Staring at code for an hour without progress
- Keep finding things you don't understand and guessing
- Debugging library internals (that's research territory)
- Error message is clearly from a library you don't know

**Doing it right if:**
- Alternate between research and reasoning
- Each research session answers a specific question
- Each reasoning session tests a specific hypothesis
- Making steady progress toward understanding
