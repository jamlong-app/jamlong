---
title: Tables and reports
description: Take results to a spreadsheet, bring data from one, and send a report to others.
---

## Take a table along

**CSV** at the top of the lower panel saves what the open tab shows, for Excel or any other spreadsheet:

- **Results**: every total of the last run, also those of each object and your own [statistics](../../reference/definitions/#statistics).
- **Output**: every line of the run, with the filters that are on. It can be [very long](../large-models/).
- **Runs**: one line for each run.

Each [report on costs](../../reference/costs/#reports) has a **Save as CSV** of its own, in the currency that it shows.

The experiment window saves two tables: the averages of each scenario with their intervals, and every number of every run.

Times are in seconds and shares go from 0 to 1, so that you can calculate with them. Money is in the currency of the model, and its code stands beside it.

## Bring in orders and products

In the **Database** tab, **From CSV** makes a table of your file. A Source can take its entities from it, and formulas can look up a row. See [Run the model with your own order list](../orders-from-a-list/). For data that changes, see [Take orders from a database](../orders-from-a-database/).

## Bring times into a schedule

A shift plan is often in a spreadsheet already. Save it as CSV, open **Schedules** in the Definitions tab, and press **From CSV** under **Hours**. The first column is a time of the day and the second one a number:

```text
From;People
08:00;2
10:00;4
17:00;1
```

Commas, semicolons and tabs all work, and a line with titles is left out.

## Send a report

**Save a report** in the File menu makes one file that opens in any browser, also without a network. It shows the floor, the comparison of your scenarios with their intervals, the tests, the last run and all settings. To get a PDF, open it and print it.

Run the experiment first. Without it, the report has one run only, and one run is not a forecast.
