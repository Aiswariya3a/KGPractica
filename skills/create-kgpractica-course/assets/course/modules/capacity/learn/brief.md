# Route a delivery

## The shift brief

A van has a weight limit. A wrong boundary sends a safe load back to the depot.

A comparison produces True or False. Only the indented block under the matching branch runs. <= includes equality.

## Compare two shipments

Choose an example, advance the scanner, then switch to the other shipment. Follow the value from left to right.

:::interactive{type="scene" id="shift"}
:::

**Exactly full** — The weight is equal to the limit. The comparison succeeds, so dispatch can send the van.

**One over** — One more kilogram changes the decision. Hold the load for another van.

## Predict the result

What happens at exactly ten? Write down the value you expect before you run the trace.

```python trace
load = 10
if load <= 10:
    print('go')
else:
    print('hold')
```

## Check the state

The equal case goes through the first branch. Replacing <= with < would put that load on hold.

Step backwards to the line that decided the result. Change one input in the practice editor and predict what will change.

## Your dispatch ticket

Read the weight. Print ok up to and including 25, otherwise split.

Input comes in as text. Use int to read a number, split to separate words, and print only the requested result. The starter reads one number.

| Input | Output |
| --- | --- |
| 24 | ok |
| 25 | ok |

Explain one edge case to a teammate before starting the checkpoint.
