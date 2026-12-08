# PSX Widget

An iPhone home screen widget for stocks on the Pakistan Stock Exchange (PSX), built with [Scriptable](https://scriptable.app). It lets you check your favourite stocks without logging in to a broker app. No Xcode, developer account or API key needed.

## Features

- Search all listed PSX stocks by name or symbol, then add, remove and reorder them
- KSE100, KSE30 and KMI30 across the top
- Price and % change, green or red
- A chart widget: one month for a stock, or the KSE100 as it gets recorded
- A live screen that updates every 60 seconds while open
- Saved prices (marked `*`) when PSX doesn't respond

## Install

1. Install **Scriptable** from the App Store.
2. Create a new script, paste in [`src/psx-widget.js`](src/psx-widget.js) and name it `PSX`.
3. Run it, pick your stocks, then close the screen.
4. Add a Scriptable widget to your home screen, set **Script** to `PSX` and **When Interacting** to **Run Script**.

## Widget options

| Parameter | Shows |
|---|---|
| (empty) | Your list: 4 stocks on small, 8 on medium, 10 on large |
| `chart` | KSE100 chart |
| A symbol, e.g. `MEBL` | That stock's chart |
| Symbols, e.g. `MEBL,SYS,OGDC` | Those stocks instead of your saved list |

To change the indices shown, edit `INDICES` near the top of the script.

## Data and limitations

- Prices and indices are read from the public pages of the [PSX Data Portal](https://dps.psx.com.pk). This is not an official API, so a site redesign can break the widget.
- Stock chart history comes from Yahoo Finance's unofficial endpoint. Some symbols have none.
- The KSE100 chart starts almost empty and fills in as the widget records values.
- iOS decides when widgets refresh, so prices are **not real time**.
- PSX can be slow or drop connections. In testing, one mobile data connection failed while Wi-Fi worked.

This is a personal project. It is not affiliated with PSX, Yahoo or any broker, and nothing in it is financial advice.
