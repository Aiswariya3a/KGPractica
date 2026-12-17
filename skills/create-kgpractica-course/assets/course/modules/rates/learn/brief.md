# Build a pricing rule

## The shift brief

Two desks quote the same service. Move their shared calculation into one function.

A function call binds arguments to local parameters. return passes a result to the caller. Printing inside a function would send output before the caller can combine fees.

## Compare two shipments

Choose an example, advance the scanner, then switch to the other shipment. Follow the value from left to right.

:::interactive{type="scene" id="shift"}
:::

**One parcel** — The fixed charge is applied once for a single four-kilogram parcel.

**Two parcels** — The weight is identical. Calling the fee function twice introduces a second fixed charge.

## Predict the result

How many base charges are applied? Write down the value you expect before you run the trace.

```python trace
def fee(kg):
    return 4 + kg * 2

a = fee(3)
b = fee(1)
print(a + b)
```

## Check the state

Each call adds its own 4. Charging once for the combined weight would yield a different bill.

Step backwards to the line that decided the result. Change one input in the practice editor and predict what will change.

## Your dispatch ticket

Define fee(kg) to charge 5 plus 3 per kg. Read one weight and print its fee.

Input comes in as text. Use int to read a number, split to separate words, and print only the requested result. The starter reads a list of numbers using map to convert each word.

| Input | Output |
| --- | --- |
| 2 | 11 |
| 0 | 5 |

Explain one edge case to a teammate before starting the checkpoint.
