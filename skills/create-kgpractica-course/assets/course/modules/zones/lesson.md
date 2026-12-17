# Group by destination

## The shift brief

Every scanner reports a zone. The dispatch board needs one count for each zone.

A dictionary maps a key to a value. get(key, 0) supplies zero on the first visit. Assignment updates just that zone.

## Compare two shipments

Choose an example, advance the scanner, then switch to the other shipment. Follow the value from left to right.

:::interactive{type="scene" id="shift"}
:::

**Repeat zone** — The third scan updates N without creating another key. Two distinct destinations remain.

**New zone** — E has no earlier entry. Begin at zero and add one to create the third key.

## Predict the result

When does the second key appear? Write down the value you expect before you run the trace.

```python trace
counts = {}
for zone in ['N', 'S', 'N']:
    counts[zone] = counts.get(zone, 0) + 1
print(counts['N'])
```

## Check the state

S enters on pass two. Pass three updates N in place. A direct lookup of a missing zone would raise KeyError.

Step backwards to the line that decided the result. Change one input in the practice editor and predict what will change.

## Your dispatch ticket

Read zone codes separated by spaces. Print the number of distinct zones.

Input comes in as text. Use int to read a number, split to separate words, and print only the requested result. The starter reads zone names.

| Input | Output |
| --- | --- |
| N S N | 2 |
| E E | 1 |

Explain one edge case to a teammate before starting the checkpoint.
