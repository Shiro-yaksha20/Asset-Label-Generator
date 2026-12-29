# Asset Label Generator

Turn a spreadsheet of assets into printable QR labels. It all runs in your browser, so the spreadsheet never leaves your computer.

**[Open the app](https://shiro-yaksha20.github.io/Asset-Label-Generator/)**

![The app showing a sample label with its settings](assets/screenshot.png)

## How to use it

1. Choose a `.csv`, `.xlsx` or `.xls` file. Sample labels show until you do.
2. Set the QR code link. `{id}` in the link becomes each asset's own ID, so `https://example.com/assets/{id}` gives every label its own page.
3. Add a logo, company name and footer if you want them.
4. Pick a label size and A4 or A3 paper, then export a PDF or PNG.

## Input Format

Use these column headers (case-insensitive):

| Header | Required | Description |
|---|---|---|
| `Asset ID` | Yes | Unique asset identifier |
| `Serial Number` | Yes | Device serial number |
| `Device Type` | No | Device category (e.g. Laptop) |
| `Department` | No | Owning department |
| `Location` | No | Physical location |

Rows missing `Asset ID` or `Serial Number` are skipped with warnings.

## Local Development

No build step is required.

Clone the repository and open `index.html` in a browser. The libraries are in `vendor/`, so it also works offline.

## Hosting on GitHub Pages

1. Push this project to a GitHub repository.
2. Go to **Settings → Pages**.
3. Set source to **Deploy from a branch**.
4. Select the `main` branch and root (`/`) folder.
5. Save and wait for deployment.

## License

MIT (see `LICENSE`).

## Contributing

Contributions are welcome. Please open an issue for bugs/feature ideas and submit focused pull requests.
