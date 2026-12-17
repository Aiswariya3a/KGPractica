# Scan a batch

## The shift brief

A scanner sends a whole line of weights. How much did the driver load?

A list holds values in order. A for loop binds the next item on each pass. Initialise a running total before the loop so earlier work survives.

## Compare two shipments

Choose an example, advance the scanner, then switch to the other shipment. Follow the value from left to right.

:::interactive{type="scene" id="shift"}
:::

**Two scans** — Start at zero. Add three, keep the result, then add seven.

**Zero reading** — An empty scan still takes one pass. Adding zero leaves the running value unchanged.

## Predict the result

Which step leaves the total unchanged? Write down the value you expect before you run the trace.

```python trace
total = 0
for weight in [3, 0, 7]:
    total += weight
print(total)
```

## Check the state

The middle parcel adds zero. Moving total = 0 inside the loop would discard every earlier parcel.

Step backwards to the line that decided the result. Change one input in the practice editor and predict what will change.

## Your dispatch ticket

Read space-separated weights. Print how many exceed 10.

Input comes in as text. Use int to read a number, split to separate words, and print only the requested result. The starter reads a list of numbers using map to convert each word.

| Input | Output |
| --- | --- |
| 3 11 12 | 2 |
| 10 | 0 |

Explain one edge case to a teammate before starting the checkpoint.
