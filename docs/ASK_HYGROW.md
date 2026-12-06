# Ask HyGrow

In the production Coolify app, Ask HyGrow retrieves information from the signed-in Farmer account before answering. It uses the existing Gemini integration for questions that need interpretation and for turning an explicit edit request into a structured proposal. The application handles reads and confirmed writes with its own account and ownership checks.

## What it can use

| Domain | Evidence |
| --- | --- |
| Devices | Latest measured readings, freshness, firmware version, active crop, sensor limits, and recent trends when the question calls for them. Ask HyGrow can compare the account’s paired devices. Name one board to focus the answer. |
| Plant Logs | Relevant questions can retrieve keyword-ranked current and earlier crop cycles, dated daily averages with sample counts, and grower observations. Logs remain account-scoped after a board is removed. |
| Seasonal planning | City and state or a locality from Farm location, the current month in the locality’s time zone, NASA POWER monthly temperature, fresh air temperature from the account’s devices, and recent saved averages where available. |
| Inventory and marketplace | The farmer’s inventory quantities, prices, listing state, and order status summaries. |
| Settings | Sensor visibility and appearance preferences. |

Answers should identify the device, crop, or dated log they used, distinguish observations from measured values, and flag stale or missing data. The seasonal check derives a monthly comparison band from the crop’s day and night temperature limits. It uses the measurement’s local time for live device comparisons and honours saved thresholds for the assigned crop. Monthly climate estimates support preliminary outdoor planning. Check the forecast before planting outdoors and inspect actual day and night conditions for controlled growing.

## Leaf photo diagnosis

Disease Detection asks for a device and its active crop or a crop selected directly. The supported leaf classes are tomato, potato, and bell pepper. HyGrow sends the photo to the configured Hugging Face Space. The ONNX model reads a 224 × 224 RGB image and returns class scores. HyGrow checks whether the predicted crop matches the user’s selection before showing a possible diagnosis. The scores express model confidence. Inspect the crop to confirm the result.

## Confirmed edits

Ask for one edit at a time and name the device or item if there are several. Examples include:

- “Adjust the day pH range on Nursery to 5.8–6.3.”
- “Hide air humidity sensors.”
- “Set my appearance to dark mode.”
- “Change the stock for my Genovese Basil listing to 12.”
- “Unlist Genovese Basil.”

The preview specifies the operation and its target. Reply `Confirm <code>` in the same chat to execute it, or `Cancel <code>` to discard it. Codes expire in ten minutes and can be consumed once. Reopen the preview if the inventory item, crop cycle, or thresholds changed in the meantime.

The allowed writes are sensor target ranges, visibility, appearance, editable inventory fields, and public listing state. Use the owning screens for pairing, account credentials, firmware, owner transfer, harvesting, deleting data, payment, refunds, or fulfillment. Ask HyGrow does not operate pumps or lights.

## Data handling and evaluation

When an answer uses Gemini, relevant account data and excerpts from crop notes may be included as evidence. The application leaves out structured contact details, street addresses, payment data, pairing keys, and Wi-Fi secrets. Keep sensitive details out of free-text notes. The seasonal lookup sends a locality to Open-Meteo and coordinates to NASA POWER. Use city and state values for a dependable match.

Verify retrieval and writes with the seeded fixtures. Key cases are an unpaired account with saved crops, multiple devices with conflicting conditions, an old note matching today’s question, an exact date request, missing or ambiguous location, a stale reading, a mismatched confirmation account, a reused code, and a crop or inventory change between preview and confirmation. A useful recommendation names the evidence behind it and says when the data is insufficient.

[Research guidance on grounded retrieval and evaluation](https://learn.microsoft.com/en-us/azure/architecture/ai-ml/guide/rag/rag-prompt-engineering) · [NASA POWER climatology](https://power.larc.nasa.gov/docs/services/api/temporal/climatology/) · [Open-Meteo geocoding](https://open-meteo.com/en/docs/geocoding-api)
