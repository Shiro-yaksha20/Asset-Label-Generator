# Asset Label Generator

Turn a spreadsheet of assets into printable QR labels. It all runs in your browser, so the spreadsheet never leaves your computer.

**[Open the app](https://shiro-yaksha20.github.io/Asset-Label-Generator/)**

![The app showing a sample label with its settings](assets/screenshot.png)

## How to use it

1. Choose a `.csv`, `.xlsx` or `.xls` file. Sample labels show until you do.
2. Set the QR code link. `{id}` in the link becomes each asset's own ID, so `https://example.com/assets/{id}` gives every label its own page.
3. Add a logo, company name and footer if you want them.
4. Pick a label size and A4 or A3 paper. If some stickers on the first sheet are already used, say how many.
5. Export a PDF or PNG.

Your settings are remembered in this browser. The spreadsheet and the logo are not.

## Input Format

The table can be on any sheet of the file, and there can be a title above it. Capital letters do not matter.

| Column | Required | Also understood |
|---|---|---|
| `Asset ID` | Yes | Asset Tag, Asset No, Asset Number, Asset Code |
| `Serial Number` | Yes | Serial No, Serial, S/N |
| `Device Type` | No | Type, Asset Type, Category |
| `Department` | No | Dept |
| `Location` | No | Site, Branch |

Rows without an asset ID or serial number are left out, and the page tells you which ones. It also tells you when an asset ID appears twice.

## Local Development

No build step is required.

Clone the repository and open `index.html` in a browser. The libraries are in `vendor/`, so it also works offline.

The tests open the page in Chromium and scan the QR codes it makes:

```
npm install
npx playwright install chromium
npm test
```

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
