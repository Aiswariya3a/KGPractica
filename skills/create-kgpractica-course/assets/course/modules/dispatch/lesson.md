# Plan the next van

## The shift brief

A driver must load a queue in order. You have one scan to plan every departure.

Keep two pieces of state, the current load and the departures already counted. Start a new van only when the next parcel would overflow. The parcel that triggered the change belongs on the new van.

## Compare two shipments

Choose an example, advance the scanner, then switch to the other shipment. Follow the value from left to right.

:::interactive{type="scene" id="shift"}
:::

**Exact fit** — Four plus six fits exactly. The three-kilogram parcel starts the second van.

**No reordering** — Four and seven cannot share a van. Neither can seven and six. The queue prevents pairing four with six.

## Predict the result

Why does the third parcel start a new van? Write down the value you expect before you run the trace.

```python trace
loads = [0]
for w in [4, 6, 3]:
    if loads[-1] + w > 10:
        loads.append(0)
    loads[-1] += w
print(loads)
```

## Check the state

The first two exactly fill the van. Index -1 selects the latest van. A list preserves every load, while two counters can do the job in constant extra space.

Step backwards to the line that decided the result. Change one input in the practice editor and predict what will change.

## Your dispatch ticket

Read positive weights up to 10. With capacity 10 and no reordering, print the final van load. Input is nonempty.

Input comes in as text. Use int to read a number, split to separate words, and print only the requested result. The starter reads a list of numbers using map to convert each word.

| Input | Output |
| --- | --- |
| 4 6 3 | 3 |
| 5 5 | 10 |

Explain one edge case to a teammate before starting the checkpoint.
