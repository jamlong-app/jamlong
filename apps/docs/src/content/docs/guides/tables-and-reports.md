---
title: Tables and reports
description: Take results to a spreadsheet, bring times from one, and send a report to others.
---

## Take a table along

**CSV** at the top of the lower panel saves what the open tab shows, for Excel or any other spreadsheet:

- **Results**: every total of the last run, also those of each object.
- **Output**: every line of the run, with the filters that are on. It can be [very long](../large-models/).
- **Runs**: one line for each run.

The experiment window saves two tables: the averages of each scenario with their intervals, and every number of every run.

Times are in seconds and shares go from 0 to 1, so that you can calculate with them.

## Bring times into a Schedule

A shift plan is often in a spreadsheet already. Save it as CSV, select the **Schedule**, and press **From a CSV file**. The first column is a time of the day and the second one a number:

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
