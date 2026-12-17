# Basics

## Concept

A variable name refers to a value. See the [course readme](README.md) or [the docs](https://example.org/docs).

:::callout{type="important" title="Remember"}
Names refer to values.
:::

:::image{src="assets/images/diagram.png" alt="Two names referring to one value"}
:::

```mermaid
graph TD
  A[Start] --> B{Check}
  B -->|Yes| C[Done]
```

The diagram shows a start step, a check, and a finish step.

```python trace
total = 0
for n in [1, 2, 3]:
    total += n
```

:::interactive{type="dsa" id="stack-demo"}
:::

:::interactive{type="scene" id="push-flow"}
:::

:::video-link{url="https://example.org/intro" title="Introduction" transcript="assets/transcripts/intro.md"}
:::

```c
int main(void) { return 0; }
```
