# Count the parcels

## The shift brief

A depot receives two vans. How many boxes need shelf space?

A variable names a value. Python evaluates the expression on the right of = before it binds the name on the left. print sends the current value to the console.

## Compare two shipments

Choose an example, advance the scanner, then switch to the other shipment. Follow the value from left to right.

:::interactive{type="scene" id="shift"}
:::

**New delivery** — Add three boxes to the four already counted. The shelf now holds seven.

**Empty van** — Zero is a number. The three waiting boxes still count even when no new stock arrives.

## Predict the result

Does changing van change shelf? Write down the value you expect before you run the trace.

```python trace
van = 4
shelf = van + 3
van = 1
print(shelf)
```

## Check the state

The second line saves 7. Reassigning van leaves the previously calculated number alone.

Step backwards to the line that decided the result. Change one input in the practice editor and predict what will change.

## Your dispatch ticket

Read a box count and print the number of items if each box contains 6 items.

Input comes in as text. Use int to read a number, split to separate words, and print only the requested result. The starter reads one number.

| Input | Output |
| --- | --- |
| 2 | 12 |
| 0 | 0 |

Explain one edge case to a teammate before starting the checkpoint.
