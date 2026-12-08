---
title: A Year of Cycling in One City
subtitle: Open-format ride data shows how commuting habits slowly shift
lang: en
theme: studio
author: Sample data
date: 2026-11
---

This report uses made-up sample data to show what AnyToX does with an ordinary Markdown file: tables turn into charts, figures are computed from the table, and when you edit the table, the chart and the numbers follow.

## The year at a glance

| Month | Rides (k) | Avg minutes |
| --- | --- | --- |
| Jan | 420 | 14 |
| Feb | 380 | 13 |
| Mar | 550 | 15 |
| Apr | 710 | 17 |
| May | 860 | 18 |
| Jun | 920 | 18 |
| Jul | 880 | 16 |
| Aug | 900 | 16 |
| Sep | 970 | 18 |
| Oct | 940 | 17 |
| Nov | 730 | 16 |
| Dec | 510 | 14 |

- **Rides this year:** =sum(Rides (k)) k
- **Busiest month:** =max(Rides (k)) k
- **Average ride:** =mean(Avg minutes) min

> [!TIP]
> Open Edit, change December to 800, and watch the chart and the figures above update.

## Where people ride

- Commuting: more than half of all rides happen at rush hour
- Metro connections: short last-mile hops are the most common trip
- Leisure: long weekend rides along the river and through parks

> People didn't start cycling because of a campaign. They started when the lanes connected.
> — A city planner

## One ride, step by step

```flow
flow LR
A[Open the app] --> B[Unlock a bike]
B --> C{Where to?}
C -- Metro --> D[Short hop]
C -- Office --> E[Commute]
D --> F[Park]
E --> F
```

## What comes next

1. Close the 12 km gap in the main corridor
2. More parking around metro stations
3. Better lighting for winter evenings

<!-- notes: Point at the September peak here -->
